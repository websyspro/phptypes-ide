'use strict';

const { Readable } = require('stream');
const { DESLIGADO } = require('./docker');
const { pacoteTar } = require('./pacote-tar');
const { conferirReferencia } = require('./imagens');

/** Todos os containers, imagens, volumes e builds desta máquina. Não depende do projeto aberto. */
const CAMPOS = ['{{.ID}}', '{{.Names}}', '{{.Image}}', '{{.State}}', '{{.Label "com.docker.compose.project"}}', '{{.Ports}}'].join('\t');
const CAMPOS_DA_IMAGEM = ['{{.ID}}', '{{.Repository}}', '{{.Tag}}', '{{.Size}}'].join('\t');
const ACOES = { iniciar: 'start', parar: 'stop', pausar: 'pause', retomar: 'unpause', reiniciar: 'restart' };
const LINHAS_DO_LOG = 500;
const PARA_CONSULTAR = 20_000;
const PARA_MUDAR = 120_000;
const PARA_ENVIAR = 30 * 60_000; // um arquivo pode ser grande
// eslint-disable-next-line no-control-regex
const CORES = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

class Containers {
    /** @param {{ executar: Function, programa: () => ?string }} docker quem chama o programa docker */
    constructor(docker) {
        this.docker = docker;
    }

    async listar() {
        if (this.docker.programa() === null) {
            return { instalado: false, ligado: false, containers: [], imagens: [], volumes: [], builds: [], cache: null };
        }
        const { codigo, saida, texto } = await this.executar(['ps', '--all', '--no-trunc', '--format', CAMPOS], PARA_CONSULTAR);
        if (codigo !== 0) {
            if (DESLIGADO.test(texto)) {
                return { instalado: true, ligado: false, containers: [], imagens: [], volumes: [], builds: [], cache: null };
            }
            throw new Error(explicar(texto));
        }
        const containers = saida.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.split('\t').length === 6).map(lerLinha);
        await this.completarPortas(containers.filter((c) => !c.porta));
        containers.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR') || a.imagem.localeCompare(b.imagem, 'pt-BR'));
        const [imagens, volumes, builds, cache] = await Promise.all([this.imagens(containers), this.volumes(), this.builds(), this.cache()]);
        return { instalado: true, ligado: true, containers, imagens, volumes, builds, cache };
    }

    /** As imagens baixadas. "emUso": algum container, rodando ou parado, foi feito dela. */
    async imagens(containers) {
        const texto = await this.conferir(['images', '--no-trunc', '--format', CAMPOS_DA_IMAGEM], PARA_CONSULTAR);
        const usadas = new Set(containers.map((c) => c.imagem));
        return texto.split('\n').map((l) => l.replace(/\r$/, '').split('\t')).filter((campos) => campos.length === 4).map(([id, repositorio, tag, tamanho]) => {
            const curto = id.replace(/^sha256:/, '').slice(0, 12);
            const semNome = repositorio === '<none>';
            const nomes = [`${repositorio}:${tag}`, ...(tag === 'latest' ? [repositorio] : []), curto, id];
            const ref = semNome || tag === '<none>' ? id : `${repositorio}:${tag}`; // excluir pelo nome tira só essa versão
            return { id, ref, nome: semNome ? curto : repositorio, tag: semNome || tag === '<none>' ? 'sem tag' : tag, tamanho, emUso: nomes.some((n) => usadas.has(n)) };
        }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.tag.localeCompare(b.tag, 'pt-BR', { numeric: true }));
    }

    /** O Docker não diz no ps a porta de um container parado, mas ela está na configuração dele. */
    async completarPortas(semPorta) {
        if (semPorta.length === 0) {
            return;
        }
        const formato = '{{.Id}}\t{{json .HostConfig.PortBindings}}';
        const { saida } = await this.executar(['inspect', '--format', formato, ...semPorta.map((c) => c.id)], PARA_CONSULTAR);
        for (const linha of saida.split('\n')) { // um que sumiu no caminho não atrapalha os outros
            const [id, portas] = linha.split('\t');
            const container = semPorta.find((c) => c.id === id);
            if (container) {
                container.porta = Object.values(JSON.parse(portas) ?? {}).flat().find((p) => p?.HostPort)?.HostPort ?? '';
            }
        }
    }

    /** @param {'iniciar'|'parar'|'pausar'|'retomar'|'reiniciar'} acao */
    async mudar(id, acao) {
        if (!Object.hasOwn(ACOES, acao)) {
            throw new Error('Ação desconhecida.');
        }
        await this.conferir([ACOES[acao], conferirId(id)], PARA_MUDAR);
    }

    /** As pastas e os arquivos de uma pasta do container. */
    async conteudo(id, pasta) {
        if (!pasta.startsWith('/')) {
            throw new Error('A pasta no container começa com /, como /tmp.');
        }
        // -L segue os atalhos, para o que aponta a uma pasta aparecer; um atalho quebrado faz o ls reclamar, mas a lista vem
        const { codigo, saida, texto } = await this.executar(['exec', conferirId(id), 'ls', '-1ApL', '--', pasta], PARA_CONSULTAR);
        if (codigo !== 0 && saida === '') {
            throw new Error(/no such file/i.test(texto) ? 'Essa pasta não existe no container.' : explicar(texto));
        }
        const nomes = saida.split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean);
        const emOrdem = (lista) => lista.sort((a, b) => a.localeCompare(b, 'pt-BR'));
        return {
            pastas: emOrdem(nomes.filter((n) => n.endsWith('/')).map((n) => n.slice(0, -1))),
            arquivos: emOrdem(nomes.filter((n) => !n.endsWith('/'))),
        };
    }

    /**
     * Copia os arquivos para uma pasta que já existe no container. Um arquivo de mesmo nome é trocado.
     * @returns {Promise<boolean>} false se a pessoa cancelou
     */
    async enviar(id, arquivos, pasta, aoAndar = () => {}) {
        if (!pasta.startsWith('/')) {
            throw new Error('A pasta no container começa com /, como /tmp.');
        }
        const alvo = `${conferirId(id)}:${pasta.replace(/\/*$/, '/')}`; // a barra no fim exige que seja uma pasta
        let antes = -1;
        const andar = (feito, total) => {
            const parte = Math.min(99, Math.floor((feito * 100) / total)); // 100 só com a resposta do Docker
            parte !== antes && aoAndar((antes = parte));
        };
        const entrada = Readable.from(pacoteTar(arquivos, andar), { objectMode: false });
        const parar = new AbortController();
        this.envio = parar;
        try {
            await this.conferir(['cp', '-', alvo], PARA_ENVIAR, entrada, parar.signal);
        } catch (e) {
            if (parar.signal.aborted) {
                return false;
            }
            throw /must be a directory|could not find the file|no such/i.test(e.message) ? new Error('Essa pasta não existe no container.') : e;
        }
        aoAndar(100);
        return true;
    }

    /** Há um envio por vez. */
    cancelarEnvio() {
        this.envio?.abort();
    }

    /**
     * Cria e liga um container. A porta só atende este computador, e ele volta a rodar sozinho quando o Docker liga.
     * @param {{ imagem: string, nome: string, porta: string, portaInterna: string, variaveis: string[], pasta: string }} pedido
     */
    async criar(pedido) {
        const { imagem, nome, porta, portaInterna, variaveis, pasta } = conferirPedido(pedido);
        const id = (await this.conferir(['create', '--name', nome, '--restart', 'unless-stopped',
            ...(porta ? ['--publish', `127.0.0.1:${porta}:${portaInterna}`] : []),
            ...variaveis.flatMap((v) => ['--env', v]),
            ...(pasta ? ['--volume', `${nome}-dados:${pasta}`] : []),
            imagem], PARA_MUDAR)).trim().split('\n').pop().trim();
        try {
            await this.conferir(['start', id], PARA_MUDAR);
        } catch (e) { // a porta ocupada só aparece ao ligar: não deixa um container pela metade
            await this.executar(['rm', id], PARA_MUDAR);
            throw e;
        }
        return id;
    }

    /** Sem --force e sem --volumes: só sai um container parado, e os dados ficam. */
    async excluir(id) {
        await this.conferir(['rm', conferirId(id)], PARA_MUDAR);
    }

    /** "emUso": algum container, rodando ou parado, usa o volume. */
    async volumes() {
        const formato = '{{.Name}}\t{{.Driver}}\t{{.Label "com.docker.compose.project"}}';
        const [todos, soltos] = await Promise.all([['volume', 'ls', '--format', formato], ['volume', 'ls', '--quiet', '--filter', 'dangling=true']]
            .map((a) => this.conferir(a, PARA_CONSULTAR)));
        const livres = new Set(soltos.split('\n').map((l) => l.trim()));
        return todos.split('\n').map((l) => l.replace(/\r$/, '').split('\t')).filter((campos) => campos.length === 3).map(([nome, driver, projeto]) => ({
            ref: nome, driver, projeto: projeto.replace(/-[0-9a-f]{6}$/, ''),
            nome: /^[0-9a-f]{64}$/.test(nome) ? nome.slice(0, 12) : nome.replace(/-[0-9a-f]{6}_/, '_'),
            emUso: !livres.has(nome),
        })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    }

    /** O histórico de builds. Um Docker sem o buildx não tem, e o resto da lista continua valendo. */
    async builds() {
        const { codigo, saida } = await this.executar(['buildx', 'history', 'ls', '--format', '{{json .}}'], PARA_CONSULTAR);
        return (codigo === 0 ? saida.split('\n') : []).filter((l) => l.startsWith('{')).map((l) => {
            const b = JSON.parse(l);
            const segundos = (Date.parse(b.completed_at) - Date.parse(b.created_at)) / 1000;
            return {
                ref: b.ref.split('/').pop(), nome: b.name || b.ref.split('/').pop(), estado: String(b.status).toLowerCase(),
                criado: Date.parse(b.created_at), segundos: Number.isFinite(segundos) && segundos >= 0 ? segundos : null,
            };
        }).sort((a, b) => b.criado - a.criado);
    }

    /** @returns {Promise<?{ tamanho: string, itens: number }>} null com o cache vazio, ou sem o buildx */
    async cache() {
        const { codigo, saida } = await this.executar(['buildx', 'du'], PARA_CONSULTAR);
        const tamanho = codigo === 0 ? /^Total:\s*(\S+)/m.exec(saida)?.[1] : undefined;
        const itens = saida.split('\n').filter((l) => /^\S+\s+(true|false)\s/.test(l)).length;
        return tamanho && itens > 0 ? { tamanho, itens } : null;
    }

    /** O cache inteiro que nenhum build está usando. */
    async limparCache() {
        await this.conferir(['builder', 'prune', '--all', '--force'], PARA_MUDAR);
    }

    /** Sem --force: o que está em uso fica. @param {'imagem'|'volume'|'build'} tipo */
    async excluirItem(tipo, ref) {
        const comando = { imagem: ['rmi'], volume: ['volume', 'rm'], build: ['buildx', 'history', 'rm'] };
        if (!Object.hasOwn(comando, tipo) || !/^(?!-)[\w./:@-]+$/.test(ref)) {
            throw new Error('Não sei o que excluir.');
        }
        await this.conferir([...comando[tipo], ref], PARA_MUDAR);
    }

    /** @returns {Promise<string>} o fim do log */
    async logs(id) {
        const texto = await this.conferir(['logs', '--tail', String(LINHAS_DO_LOG), conferirId(id)], PARA_CONSULTAR);
        return texto.replace(CORES, '').replace(/\r\n/g, '\n');
    }

    /** @returns {Promise<?{ cpu: string, memoria: string, parteDaMemoria: string, rede: string, disco: string, processos: string }>} */
    async stats(id) {
        const texto = await this.conferir(['stats', '--no-stream', '--format', '{{json .}}', conferirId(id)], PARA_CONSULTAR);
        const linha = texto.split('\n').find((l) => l.startsWith('{'));
        if (!linha) {
            return null;
        }
        const s = JSON.parse(linha);
        return { cpu: s.CPUPerc, memoria: s.MemUsage, parteDaMemoria: s.MemPerc, rede: s.NetIO, disco: s.BlockIO, processos: s.PIDs };
    }

    executar(argumentos, limite, entrada, sinal) {
        return this.docker.executar(argumentos, null, limite, undefined, entrada, sinal);
    }

    /** @returns {Promise<string>} */
    async conferir(argumentos, limite, entrada, sinal) {
        if (this.docker.programa() === null) {
            throw new Error('O Docker não está instalado nesta máquina.');
        }
        const { codigo, texto } = await this.executar(argumentos, limite, entrada, sinal);
        if (codigo !== 0) {
            throw new Error(explicar(texto));
        }
        return texto;
    }
}

function conferirId(id) {
    if (!/^[0-9a-f]{12,64}$/.test(id)) {
        throw new Error('Container desconhecido.');
    }
    return id;
}

function lerLinha(linha) {
    const [id, nome, imagem, estado, projeto, portas] = linha.split('\t');
    return {
        id, nome, imagem, estado,
        // o final que a IDE põe no nome do projeto não diz nada a ninguém
        titulo: projeto.replace(/-[0-9a-f]{6}$/, '') || nome,
        porta: /:(\d+)->/.exec(portas)?.[1] ?? /^(\d+)\//.exec(portas)?.[1] ?? '',
    };
}

const explicar = (texto) => (DESLIGADO.test(texto) ? 'O Docker está desligado. Abra o Docker e tente de novo.'
    : /port is already allocated|address already in use|ports are not available/i.test(texto) ? 'Outro programa já usa essa porta. Escolha outra.'
        : /is already in use by container/i.test(texto) ? 'Já existe um container com esse nome.'
            : texto.trim().split('\n').pop() || 'O Docker não conseguiu terminar.');

/** Tudo vai como argumento separado; isto só recusa o que o Docker leria de outro jeito. */
function conferirPedido({ imagem, nome, porta = '', portaInterna = '', variaveis = [], pasta = '' }) {
    const ePorta = (p) => /^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535;
    const recusar = (motivo) => {
        throw new Error(motivo);
    };
    conferirReferencia(imagem);
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,60}$/.test(nome) || recusar('No nome, use letras, números, ponto, traço ou _ (pelo menos 2).');
    porta === '' || (ePorta(porta) && ePorta(portaInterna)) || recusar('A porta é um número de 1 a 65535, aqui e no container.');
    variaveis.every((v) => /^[A-Za-z_]\w*=[^\0\r\n]*$/.test(v)) || recusar('Cada variável é uma linha NOME=valor.');
    pasta === '' || /^\/[^\0:\r\n]+$/.test(pasta) || recusar('A pasta dos dados começa com /, como /var/lib/mysql.');
    return { imagem, nome, porta, portaInterna, variaveis, pasta };
}

module.exports = { Containers, conferirId };
