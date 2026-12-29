'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { randomBytes } = require('crypto');
const { spawn } = require('child_process');
const { lerEnv, escreverEnv, ignorarEnv } = require('./env');

const ARQUIVO = 'compose.yaml';
const OUTROS = ['compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
/** O texto depois desta linha é conferido inteiro: um arquivo de outra origem, ou mudado à mão, nunca é trocado nem usado. */
const MARCA = '# Feito pelo PHPTypes, na ferramenta Docker. Para mudar, use a tela. As senhas ficam no .env.';
const NOME = /^name: ([a-z0-9][a-z0-9-]*)$/m;
const LIMITE = 30 * 60_000; // as imagens são grandes
const DESLIGADO = /error during connect|cannot connect to the docker daemon|docker daemon is not running|failed to connect to the docker API/i;
/** O andamento de cada pedaço da imagem encheria a Saída. */
const BARULHO = /\b(?:Downloading|Extracting|Waiting|Verifying Checksum|Download complete|Pull complete|Already exists|Pulling fs layer)\b/;

/** prefixos: o primeiro que o .env do projeto ainda não usa dá nome às variáveis. */
const FERRAMENTAS = {
    mysql: {
        nome: 'MySQL', grupo: 'Banco de dados', porta: 3306, interna: 3306, prefixos: ['DB', 'MYSQL', 'DOCKER_MYSQL'], banco: true,
        servico: (p) => `    image: mysql:8.4
    environment:
      MYSQL_DATABASE: \${${p}_DATABASE}
      MYSQL_USER: \${${p}_USERNAME}
      MYSQL_PASSWORD: \${${p}_PASSWORD}
      MYSQL_ROOT_PASSWORD: \${${p}_PASSWORD}
    volumes:
      - mysql:/var/lib/mysql
${pronto('"mysqladmin", "ping", "-h", "127.0.0.1", "--silent"')}`,
    },
    postgres: {
        nome: 'PostgreSQL', grupo: 'Banco de dados', porta: 5432, interna: 5432, prefixos: ['DB', 'POSTGRES', 'DOCKER_POSTGRES'], banco: true,
        servico: (p) => `    image: postgres:17
    environment:
      POSTGRES_DB: \${${p}_DATABASE}
      POSTGRES_USER: \${${p}_USERNAME}
      POSTGRES_PASSWORD: \${${p}_PASSWORD}
    volumes:
      - postgres:/var/lib/postgresql/data
${pronto('"pg_isready", "-h", "127.0.0.1"')}`,
    },
    phpmyadmin: {
        nome: 'phpMyAdmin', grupo: 'Tela para o MySQL', porta: 8081, interna: 80, prefixos: ['PHPMYADMIN', 'DOCKER_PHPMYADMIN'], precisa: 'mysql', pagina: true,
        servico: () => `    image: phpmyadmin:5
    environment:
      PMA_HOST: mysql
    depends_on:
      - mysql
`,
    },
    redis: {
        nome: 'Redis', grupo: 'Cache', porta: 6379, interna: 6379, prefixos: ['REDIS', 'DOCKER_REDIS'],
        servico: () => `    image: redis:7
    volumes:
      - redis:/data
${pronto('"redis-cli", "ping"')}`,
    },
};

/** O Docker só diz que está pronto quando a ferramenta responde. */
function pronto(comando) {
    return `    healthcheck:
      test: ["CMD", ${comando}]
      interval: 3s
      timeout: 5s
      retries: 60
`;
}

/** As ferramentas do projeto, como um banco de dados, cada uma em um container. */
class Docker {
    /** @param {(pasta: string, texto: string) => void} escrever */
    constructor(escrever) {
        this.escrever = escrever;
        this.rodando = new Set();
        this.ocupado = new Set(); // pastas com uma mudança em andamento
    }

    /** @returns {?string} o docker desta máquina */
    programa() {
        return acharDocker();
    }

    /** O que a tela mostra. */
    async estado(pasta) {
        const catalogo = Object.entries(FERRAMENTAS).map(([id, { nome, grupo, precisa }]) => ({ id, nome, grupo, precisa: precisa ? FERRAMENTAS[precisa].nome : null }));
        const { situacao, ferramentas } = lerCompose(pasta);
        const programa = acharDocker();
        const { ligado, containers } = programa ? await this.containers(pasta, situacao) : { ligado: false, containers: {} };
        const env = lerDoProjeto(pasta);
        return {
            instalado: programa !== null, ligado, situacao, catalogo,
            ferramentas: ferramentas.map(({ id, prefixo }) => ({
                id, nome: FERRAMENTAS[id].nome, estado: estadoDe(containers[id]), porta: env.get(`${prefixo}_PORT`) ?? String(FERRAMENTAS[id].porta),
                pagina: Boolean(FERRAMENTAS[id].pagina), temSenha: Boolean(FERRAMENTAS[id].banco),
                conexao: variaveisDe(id, prefixo).map((nome) => ({ nome, valor: nome.endsWith('_PASSWORD') ? null : env.get(nome) ?? '' })), // a senha não vai para a tela
            })),
        };
    }

    async containers(pasta, situacao) {
        const { codigo, saida, texto } = situacao === 'nosso'
            ? await this.compose(pasta, ['ps', '--all', '--format', 'json'])
            : await this.executar(['version', '--format', '{{.Server.Version}}'], pasta, 20_000);
        if (codigo !== 0) {
            if (DESLIGADO.test(texto)) {
                return { ligado: false, containers: {} };
            }
            throw new Error(explicar(texto));
        }
        const linhas = situacao === 'nosso' ? saida.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)) : [];
        return { ligado: true, containers: Object.fromEntries(linhas.map((c) => [c.Service, c])) };
    }

    /** Põe no compose.yaml e no .env, e inicia. */
    adicionar(pasta, id) {
        return this.umaPorVez(pasta, async () => {
            const { situacao, nome, ferramentas } = lerCompose(pasta);
            const { precisa } = FERRAMENTAS[id];
            conferirSituacao(situacao);
            if (precisa && !ferramentas.some((f) => f.id === precisa)) {
                throw new Error(`O ${FERRAMENTAS[id].nome} usa o ${FERRAMENTAS[precisa].nome}. Adicione ele antes.`);
            }
            if (ferramentas.some((f) => f.id === id)) {
                return;
            }
            const prefixo = prefixoPara(pasta, id);
            await completarEnv(pasta, id, prefixo);
            escreverCompose(pasta, nome ?? nomeNovo(pasta), [...ferramentas, { id, prefixo }]);
            await this.subir(pasta, [id]);
        });
    }

    /** @param {string[]} ids */
    iniciar(pasta, ids) {
        return this.umaPorVez(pasta, async () => {
            const { situacao, ferramentas } = lerCompose(pasta);
            conferirSituacao(situacao);
            for (const { id, prefixo } of ferramentas) { // quem clonou o projeto ainda não tem o .env
                await completarEnv(pasta, id, prefixo);
            }
            await this.subir(pasta, ids);
        });
    }

    async subir(pasta, ids) {
        this.escrever(pasta, `\nIniciando ${ids.map((id) => FERRAMENTAS[id].nome).join(', ')} no Docker. Na primeira vez, ele baixa a ferramenta.\n`);
        await this.mudar(pasta, ['up', '--detach', ...ids]);
    }

    /** @param {string[]} ids */
    parar(pasta, ids) {
        return this.umaPorVez(pasta, () => {
            conferirSituacao(lerCompose(pasta).situacao);
            return this.mudar(pasta, ['stop', ...ids]);
        });
    }

    /** Sai do projeto. Os dados ficam no volume do Docker, e a senha deles, no .env. */
    tirar(pasta, id) {
        return this.umaPorVez(pasta, async () => {
            const { situacao, nome, ferramentas } = lerCompose(pasta);
            conferirSituacao(situacao);
            const usa = ferramentas.find((f) => FERRAMENTAS[f.id].precisa === id);
            if (usa) {
                throw new Error(`O ${FERRAMENTAS[usa.id].nome} usa o ${FERRAMENTAS[id].nome}. Tire ele antes.`);
            }
            await this.mudar(pasta, ['rm', '--stop', '--force', id]);
            escreverCompose(pasta, nome, ferramentas.filter((f) => f.id !== id));
        });
    }

    /** Os bancos do projeto, prontos para a ferramenta Bancos. */
    bancos(pasta) {
        const env = lerDoProjeto(pasta);
        return lerCompose(pasta).ferramentas.filter(({ id }) => FERRAMENTAS[id].banco).map(({ id, prefixo }) => ({
            banco: id, servidor: env.get(`${prefixo}_HOST`), porta: env.get(`${prefixo}_PORT`), usuario: env.get(`${prefixo}_USERNAME`),
            senha: env.get(`${prefixo}_PASSWORD`), base: env.get(`${prefixo}_DATABASE`), seguranca: 'nenhuma',
        }));
    }

    /** @returns {string} */
    senha(pasta, id) {
        const { prefixo } = lerCompose(pasta).ferramentas.find((f) => f.id === id) ?? {};
        const senha = lerDoProjeto(pasta).get(`${prefixo}_PASSWORD`);
        if (!senha) {
            throw new Error('A senha não está no .env do projeto.');
        }
        return senha;
    }

    /** @returns {string} */
    endereco(pasta, id) {
        const { prefixo } = lerCompose(pasta).ferramentas.find((f) => f.id === id && FERRAMENTAS[id].pagina) ?? {};
        const porta = lerDoProjeto(pasta).get(`${prefixo}_PORT`);
        if (!ehPorta(porta)) {
            throw new Error('A porta não está no .env do projeto.');
        }
        return `http://localhost:${porta}`;
    }

    async umaPorVez(pasta, fazer) {
        if (this.ocupado.has(pasta)) {
            throw new Error('O Docker ainda está trabalhando neste projeto. Espere terminar.');
        }
        if (acharDocker() === null) {
            throw new Error('O Docker não está instalado nesta máquina. Baixe em docker.com e abra a IDE de novo.');
        }
        this.ocupado.add(pasta);
        try {
            return await fazer();
        } finally {
            this.ocupado.delete(pasta);
        }
    }

    async mudar(pasta, argumentos) {
        const { codigo, texto } = await this.compose(pasta, argumentos, (linha) => BARULHO.test(linha) || this.escrever(pasta, `${linha}\n`));
        if (codigo !== 0) {
            throw new Error(explicar(texto));
        }
    }

    /** Só com o arquivo que a IDE escreveu, já conferido. */
    compose(pasta, argumentos, aoEscrever) {
        return this.executar(['compose', '--ansi', 'never', '--progress', 'plain', '--project-directory', pasta, '--file', path.join(pasta, ARQUIVO), ...argumentos], pasta, LIMITE, aoEscrever);
    }

    /** @returns {Promise<{ codigo: number, saida: string, texto: string }>} */
    executar(argumentos, pasta, timeout, aoEscrever = () => {}, entrada = null, signal = undefined) {
        return new Promise((resolve) => {
            // Uma variável do Windows com o mesmo nome valeria mais que a do .env.
            const doEnv = pasta ? lerDoProjeto(pasta) : new Map(); // sem pasta: nada de projeto
            const env = Object.fromEntries(Object.entries(process.env).filter(([nome]) => !doEnv.has(nome) && !nome.startsWith('COMPOSE_')));
            const p = spawn(acharDocker(), argumentos, { cwd: path.dirname(acharDocker()), windowsHide: true, timeout, env, signal, stdio: [entrada ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
            const partes = { saida: '', texto: '' };
            let resto = '';
            const juntar = (d) => {
                partes.texto += d;
                const linhas = (resto + d).split(/\r?\n/);
                resto = linhas.pop();
                linhas.forEach((l) => aoEscrever(l));
            };
            this.rodando.add(p);
            if (entrada) {
                p.stdin.on('error', () => {}); // o docker pode desistir no meio; o motivo vem na resposta dele
                entrada.on('error', (e) => { partes.texto += `\n${e.message}`; p.kill(); }).pipe(p.stdin);
            }
            p.stdout.setEncoding('utf8').on('data', (d) => { partes.saida += d; juntar(d); });
            p.stderr.setEncoding('utf8').on('data', juntar);
            const fim = (codigo) => { this.rodando.delete(p); entrada?.destroy(); resolve({ codigo: codigo ?? 1, ...partes }); };
            p.on('error', () => fim(1)).on('close', fim);
        });
    }

    /** Ao sair da IDE. Os containers continuam: quem cuida deles é o Docker. */
    cancelar() {
        this.rodando.forEach((p) => p.kill());
    }
}

// ---------- compose.yaml ----------

/** @returns {{ situacao: 'nenhum'|'nosso'|'outro'|'mudado', nome?: string, ferramentas: { id: string, prefixo: string }[] }} */
function lerCompose(pasta) {
    const caminho = path.join(pasta, ARQUIVO);
    if (!fs.existsSync(caminho)) {
        return { situacao: OUTROS.some((n) => fs.existsSync(path.join(pasta, n))) ? 'outro' : 'nenhum', ferramentas: [] };
    }
    const texto = fs.readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');
    if (!texto.startsWith(MARCA)) {
        return { situacao: 'outro', ferramentas: [] };
    }
    const nome = NOME.exec(texto)?.[1];
    const ferramentas = [...texto.matchAll(/^ {2}(\w+):\n {4}ports:\n {6}- "127\.0\.0\.1:\$\{([A-Z_]+)_PORT\}/gm)].map(([, id, prefixo]) => ({ id, prefixo }));
    const igual = nome && ferramentas.every(({ id }) => Object.hasOwn(FERRAMENTAS, id)) && textoDoCompose(nome, ferramentas) === texto;
    return igual ? { situacao: 'nosso', nome, ferramentas } : { situacao: 'mudado', ferramentas: [] };
}

function textoDoCompose(nome, ferramentas) {
    const servicos = ferramentas.map(({ id, prefixo }) => `  ${id}:
    ports:
      - "127.0.0.1:\${${prefixo}_PORT}:${FERRAMENTAS[id].interna}"
${FERRAMENTAS[id].servico(prefixo)}`).join('\n');
    const volumes = ferramentas.map(({ id }) => id).filter((id) => FERRAMENTAS[id].servico('X').includes(`- ${id}:/`));
    return `${MARCA}
name: ${nome}

${servicos === '' ? 'services: {}\n' : `services:\n${servicos}`}${volumes.length === 0 ? '' : `\nvolumes:\n${volumes.map((v) => `  ${v}:\n`).join('')}`}`;
}

const escreverCompose = (pasta, nome, ferramentas) => fs.writeFileSync(path.join(pasta, ARQUIVO), textoDoCompose(nome, ferramentas));

const apelido = (pasta, separador) => path.basename(pasta).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, separador).replace(/^[^a-z]+|[^a-z0-9]+$/g, '').slice(0, 30) || 'projeto';

/** Dois projetos com o mesmo nome de pasta não podem dividir os dados. */
const nomeNovo = (pasta) => `${apelido(pasta, '-')}-${randomBytes(3).toString('hex')}`;

function conferirSituacao(situacao) {
    if (situacao === 'outro') {
        throw new Error('Este projeto já tem um arquivo do Docker Compose, que não foi feito pela IDE. Ela não mexe nele.');
    }
    if (situacao === 'mudado') {
        throw new Error('O compose.yaml foi mudado à mão, e a IDE não mexe nele. Para usar a tela, desfaça a mudança.');
    }
}

// ---------- .env ----------

const lerDoProjeto = (pasta) => {
    const caminho = path.join(pasta, '.env');
    return new Map((fs.existsSync(caminho) ? lerEnv(fs.readFileSync(caminho, 'utf8')) : []).map(({ nome, valor }) => [nome, valor]));
};

const comentario = (id) => `# ${FERRAMENTAS[id].nome} no Docker, feito pelo PHPTypes`;

const variaveisDe = (id, prefixo) => (FERRAMENTAS[id].pagina ? ['PORT'] : FERRAMENTAS[id].banco ? ['HOST', 'PORT', 'DATABASE', 'USERNAME', 'PASSWORD'] : ['HOST', 'PORT'])
    .map((n) => `${prefixo}_${n}`);

/** Uma ferramenta que volta usa as mesmas variáveis: os dados guardados abrem com a senha antiga. As de outra origem ficam como estão. */
function prefixoPara(pasta, id) {
    const { prefixos, nome } = FERRAMENTAS[id];
    const caminho = path.join(pasta, '.env');
    const texto = fs.existsSync(caminho) ? fs.readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n') : '';
    const depois = texto.split(`${comentario(id)}\n`)[1];
    const antigo = depois && prefixos.find((p) => depois.startsWith(`${p}_`));
    const usadas = [...lerDoProjeto(pasta).keys()];
    const prefixo = antigo ?? prefixos.find((p) => !usadas.some((v) => v.startsWith(`${p}_`)));
    if (!prefixo) {
        throw new Error(`O .env já usa todos os nomes que a IDE daria ao ${nome}. Tire de lá as variáveis ${prefixos.at(-1)}_ e tente de novo.`);
    }
    return prefixo;
}

/** Acrescenta só o que falta, e deixa o .env fora do Git. */
async function completarEnv(pasta, id, prefixo) {
    const env = lerDoProjeto(pasta);
    const padrao = {
        HOST: '127.0.0.1', DATABASE: apelido(pasta, '_'), USERNAME: 'app', PASSWORD: randomBytes(12).toString('hex'),
    };
    const faltam = variaveisDe(id, prefixo).filter((nome) => !env.has(nome));
    const porta = env.get(`${prefixo}_PORT`);
    if (porta !== undefined && !ehPorta(porta)) {
        throw new Error(`O ${prefixo}_PORT do .env precisa ser o número de uma porta.`);
    }
    if (faltam.length === 0) {
        return;
    }
    const novas = [];
    for (const nome of faltam) {
        novas.push({ nome, valor: nome.endsWith('_PORT') ? String(await portaLivre(FERRAMENTAS[id].porta, env)) : padrao[nome.slice(prefixo.length + 1)] });
    }
    ignorarEnv(pasta);
    const caminho = path.join(pasta, '.env');
    const antes = fs.existsSync(caminho) ? fs.readFileSync(caminho, 'utf8') : '';
    const quebra = antes.includes('\r\n') ? '\r\n' : '\n';
    const separador = antes === '' ? '' : antes.endsWith('\n') ? quebra : quebra + quebra;
    fs.writeFileSync(caminho, antes + separador + `${comentario(id)}\n${escreverEnv(novas)}`.replaceAll('\n', quebra));
}

const ehPorta = (texto) => /^\d{2,5}$/.test(texto ?? '') && Number(texto) < 65536;

/** A primeira livre que o .env ainda não usa. */
async function portaLivre(porta, env) {
    const usadas = new Set([...env].filter(([nome]) => nome.endsWith('_PORT')).map(([, valor]) => Number(valor)));
    while (usadas.has(porta) || !await livre(porta)) {
        porta++;
    }
    return porta;
}

/** O Docker de outros projetos escuta em todos os endereços; os dois precisam estar livres. */
const livre = async (porta) => await abre(porta, '127.0.0.1') && abre(porta, '0.0.0.0');
const abre = (porta, endereco) => new Promise((resolve) => {
    const s = net.createServer().once('error', () => resolve(false));
    s.listen({ port: porta, host: endereco, exclusive: true }, () => s.close(() => resolve(true)));
});

// ---------- O programa ----------

function acharDocker() {
    const nome = process.platform === 'win32' ? 'docker.exe' : 'docker';
    return (process.env.PATH ?? '').split(path.delimiter).map((p) => p.replace(/^"|"$/g, ''))
        .filter((p) => path.isAbsolute(p)).map((p) => path.join(p, nome)).find((c) => fs.existsSync(c)) ?? null;
}

/** O Docker Desktop, que liga o Docker. @returns {?string} */
function acharDockerDesktop() {
    const caminho = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe');
    return fs.existsSync(caminho) ? caminho : null;
}

/** @returns {'parado'|'iniciando'|'rodando'|'erro'} */
function estadoDe(container) {
    if (!container) {
        return 'parado';
    }
    const { State, Health, ExitCode } = container;
    if (State === 'running') {
        return Health === 'starting' ? 'iniciando' : Health === 'unhealthy' ? 'erro' : 'rodando';
    }
    // 137 e 143: parou porque alguém mandou; 255: o Docker foi fechado.
    return State === 'restarting' || (State === 'exited' && ![0, 137, 143, 255].includes(ExitCode)) ? 'erro' : 'parado';
}

function explicar(texto) {
    const casos = [
        [DESLIGADO, 'O Docker está desligado. Abra o Docker e tente de novo.'],
        [/port is already allocated|address already in use|ports are not available|access permissions/i, 'Outro programa já usa a porta desta ferramenta. Feche ele ou mude a porta no .env, e inicie de novo.'],
        [/no space left/i, 'O disco do Docker está cheio.'],
        [/no such host|TLS handshake|i\/o timeout|network is unreachable|connection refused/i, 'O Docker não conseguiu baixar a ferramenta. Confira a internet.'],
        [/failed to read .*\.env|unexpected character .* in variable name/i, 'O Docker não entendeu o .env do projeto. Veja a linha em Saída.'],
    ];
    return casos.find(([padrao]) => padrao.test(texto))?.[1] ?? 'O Docker não conseguiu terminar. Veja os detalhes em Saída.';
}

module.exports = { Docker, DESLIGADO, FERRAMENTAS, acharDockerDesktop, textoDoCompose, acharDocker };
