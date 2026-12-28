'use strict';

const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { spawn } = require('child_process');

const SITE = 'https://getcomposer.org';
const NOME = /^[a-z0-9]+(?:[_.-]+[a-z0-9]+)*\/[a-z0-9]+(?:[_.-]+[a-z0-9]+)*$/;
/** Consultas não executam nada do projeto: ele pode ter vindo de qualquer lugar. */
const SEM_CODIGO = ['--no-plugins', '--no-scripts'];

/** Os comandos do menu. muda: mexe no vendor; achou: o que dizer quando o código de saída é um destes */
const COMANDOS = {
    install: { muda: true, opcoes: ['--no-progress'] },
    update: { muda: true, opcoes: ['--no-progress'] },
    'dump-autoload': { muda: true },
    show: {},
    outdated: {},
    audit: { codigos: [1, 2, 3], achou: 'O Composer achou pacotes com falha de segurança ou abandonados. Veja quais em Saída.' },
    validate: { codigos: [1, 2, 3], achou: 'O composer.json tem algo para corrigir. Veja o que é em Saída.' },
};

/** Os pacotes do projeto. Consulta e muda tudo pelo Composer da máquina. */
class Composer {
    /**
     * @param {string} baixado onde fica o composer.phar que a IDE baixa
     * @param {typeof fetch} buscar
     * @param {(texto: string) => void} escrever recebe a saída das mudanças
     */
    constructor(baixado, buscar, escrever) {
        this.baixado = baixado;
        this.buscar = buscar;
        this.escrever = escrever;
        this.mudanca = null; // processo em andamento
    }

    /** @returns {?string} o composer.phar do PATH, do instalador do Windows ou o baixado pela IDE */
    phar() {
        return [
            ...(process.env.PATH ?? '').split(path.delimiter).map((p) => p.replace(/^"|"$/g, '')),
            path.join(process.env.ProgramData ?? '', 'ComposerSetup', 'bin'),
        ].filter((p) => path.isAbsolute(p)).map((p) => path.join(p, 'composer.phar')).concat(this.baixado)
            .find((c) => fs.existsSync(c)) ?? null;
    }

    async baixar() {
        const versao = JSON.parse(await this.pedir('/versions')).stable[0].version;
        if (!/^\d+\.\d+\.\d+$/.test(versao)) {
            throw new Error('O site do Composer respondeu de um jeito inesperado.');
        }
        const [bytes, soma] = await Promise.all([
            this.pedir(`/download/${versao}/composer.phar`),
            this.pedir(`/download/${versao}/composer.phar.sha256sum`),
        ]);
        if (createHash('sha256').update(bytes).digest('hex') !== soma.toString().trim().split(/\s/)[0]) {
            throw new Error('O Composer baixado não confere com o do site oficial. Tente de novo.');
        }
        fs.mkdirSync(path.dirname(this.baixado), { recursive: true });
        fs.writeFileSync(this.baixado + '.novo', bytes);
        fs.renameSync(this.baixado + '.novo', this.baixado);
    }

    async pedir(caminho) {
        const resposta = await this.buscar(SITE + caminho).catch(() => null);
        if (!resposta?.ok) {
            throw new Error('Não consegui baixar o Composer. Confira a internet.');
        }
        return Buffer.from(await resposta.arrayBuffer());
    }

    /**
     * O que o projeto pede e o que está instalado, lido direto dos arquivos.
     * @returns {{ temComposer: boolean, usa: boolean, pacotes: object[] }}
     */
    pacotes(pasta) {
        const temComposer = this.phar() !== null;
        const projeto = lerJson(path.join(pasta, 'composer.json'));
        if (projeto === null) {
            return { temComposer, usa: false, pacotes: [] };
        }
        const instalados = new Map((lerJson(path.join(pastaVendor(pasta, projeto), 'composer', 'installed.json'))?.packages ?? [])
            .map((p) => [p.name.toLowerCase(), p]));
        const de = (lista, dev) => Object.entries(lista ?? {})
            .filter(([nome]) => nome.includes('/')) // "php" e "ext-..." não são pacotes
            .map(([nome, pedido]) => {
                const p = instalados.get(nome.toLowerCase());
                return { nome, pedido, dev, versao: p ? semV(p.version) : null, descricao: p?.description ?? '' };
            });
        return { temComposer, usa: true, pacotes: [...de(projeto.require, false), ...de(projeto['require-dev'], true)] };
    }

    /**
     * Versões novas e falhas de segurança conhecidas.
     * @returns {Promise<{ novas: object, falhas: object }>} por nome de pacote
     */
    async novidades(php, pasta) {
        const [desatualizados, auditoria] = await Promise.all([
            this.consultar(php, pasta, ['outdated', '--direct', '--format=json']),
            this.consultar(php, pasta, ['audit', '--format=json']),
        ]);
        const novas = {};
        for (const p of desatualizados.installed ?? []) {
            if (/^v?\d+\.\d+/.test(p.latest) && p['latest-status'] !== 'up-to-date') {
                novas[p.name] = { versao: semV(p.latest), maior: p['latest-status'] === 'update-possible' };
            }
        }
        const falhas = {};
        for (const [nome, avisos] of Object.entries(auditoria.advisories ?? {})) {
            falhas[nome] = Object.values(avisos).map((a) => ({ titulo: a.title, gravidade: a.severity, link: a.link }));
        }
        return { novas, falhas };
    }

    async procurar(php, pasta, texto) {
        const achados = await this.consultar(php, pasta, ['search', '--format=json', '--', ...texto.trim().split(/\s+/)]);
        return (Array.isArray(achados) ? achados : [])
            .filter((p) => NOME.test(p.name))
            .map((p) => ({ nome: p.name, descricao: p.description ?? '', downloads: p.downloads ?? 0, abandonado: Boolean(p.abandoned) }));
    }

    instalarTudo(php, pasta) {
        return this.mudar(php, pasta, ['install']);
    }

    adicionar(php, pasta, nome, dev) {
        return this.mudar(php, pasta, ['require', ...(dev ? ['--dev'] : []), '--', conferir(nome)]);
    }

    remover(php, pasta, nome) {
        return this.mudar(php, pasta, ['remove', ...(this.achar(pasta, nome).dev ? ['--dev'] : []), '--', nome]);
    }

    /** Atualiza respeitando o composer.json e, se ele não deixar chegar à versão pedida, muda a regra nele. */
    async atualizar(php, pasta, nome, versao) {
        const antes = this.achar(pasta, nome);
        const [, maior, menor] = /^(\d+)\.(\d+)/.exec(versao) ?? [];
        if (!maior) {
            throw new Error(`Versão inválida: ${versao}`);
        }
        if (antes.versao?.split('.')[0] === maior) {
            const terminou = await this.mudar(php, pasta, ['update', '--with-dependencies', '--', nome]);
            if (!terminou || this.achar(pasta, nome).versao !== antes.versao) {
                return terminou;
            }
        }
        return this.mudar(php, pasta, ['require', ...(antes.dev ? ['--dev'] : []), '--update-with-dependencies', '--', `${nome}:^${maior}.${menor}`]);
    }

    achar(pasta, nome) {
        const pacote = this.pacotes(pasta).pacotes.find((p) => p.nome === nome);
        if (!pacote) {
            throw new Error(`${nome} não está no composer.json.`);
        }
        return pacote;
    }

    /** @returns {Promise<boolean>} false se a pessoa cancelou */
    async mudar(php, pasta, argumentos) {
        if (this.mudanca) {
            throw new Error('O Composer já está trabalhando. Espere terminar.');
        }
        this.escrever(`\n> composer ${argumentos.join(' ')}\n`);
        const { codigo, texto, cancelado } = await this.executar(php, pasta, ['--no-progress', ...argumentos], true);
        if (codigo !== 0 && !cancelado) {
            throw new Error(explicar(texto));
        }
        return !cancelado;
    }

    /**
     * Um comando do menu do composer.json, com a saída no painel.
     * @returns {Promise<{ cancelado?: boolean, achou?: string }>}
     */
    async comando(php, pasta, nome) {
        if (!Object.hasOwn(COMANDOS, nome)) {
            throw new Error(`Comando desconhecido: ${nome}`);
        }
        if (this.mudanca) {
            throw new Error('O Composer já está trabalhando. Espere terminar.');
        }
        const { muda = false, opcoes = [], codigos = [], achou } = COMANDOS[nome];
        this.escrever(`\n> composer ${nome}\n`);
        const { codigo, texto, cancelado } = await this.executar(php, pasta, [...(muda ? [] : SEM_CODIGO), nome, ...opcoes], true);
        this.escrever(`composer ${nome} ${cancelado ? 'cancelado' : 'terminou'}.\n`);
        if (cancelado) {
            return { cancelado: true };
        }
        if (codigos.includes(codigo) && !SEM_INTERNET.test(texto)) {
            return { achou };
        }
        if (codigo !== 0) {
            throw new Error(explicar(texto));
        }
        return {};
    }

    cancelar() {
        if (this.mudanca) {
            this.mudanca.cancelado = true;
            this.mudanca.kill();
        }
    }

    /** O "audit" sai com erro quando acha falhas; por isso vale o JSON, e não o código de saída. */
    async consultar(php, pasta, argumentos) {
        const { saida, texto } = await this.executar(php, pasta, [...SEM_CODIGO, ...argumentos], false);
        const inicio = saida.search(/^[[{]/m);
        if (inicio < 0) {
            if (/No packages|No dependencies/i.test(texto)) {
                return {};
            }
            throw new Error(explicar(texto));
        }
        return JSON.parse(saida.slice(inicio));
    }

    /** Abre o Composer. @param {object} mais outras variáveis de ambiente */
    abrir(php, pasta, argumentos, mais = {}) {
        const phar = this.phar();
        if (phar === null) {
            throw new Error('O Composer não foi encontrado.');
        }
        const env = { ...process.env, ...mais, GIT_TERMINAL_PROMPT: '0', COMPOSER_NO_INTERACTION: '1' };
        delete env.COMPOSER; // trocaria o composer.json por outro arquivo
        if ('PATH' in mais) { // no Windows a variável pode se chamar "Path"
            Object.keys(env).filter((n) => n !== 'PATH' && n.toUpperCase() === 'PATH').forEach((n) => delete env[n]);
        }
        return spawn(
            php,
            ['-d', 'display_startup_errors=0', '-d', 'memory_limit=-1', phar, '--no-ansi', '--no-interaction', `--working-dir=${pasta}`, ...argumentos],
            { cwd: path.dirname(phar), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        );
    }

    executar(php, pasta, argumentos, ehMudanca) {
        const processo = this.abrir(php, pasta, argumentos);
        if (ehMudanca) {
            this.mudanca = processo;
        }
        return new Promise((resolve, reject) => {
            let saida = '';
            let texto = '';
            const receber = (d) => {
                texto += d;
                if (ehMudanca) {
                    this.escrever(d);
                }
            };
            processo.stdout.setEncoding('utf8').on('data', (d) => { saida += d; receber(d); });
            processo.stderr.setEncoding('utf8').on('data', receber);
            const fim = (funcao) => (valor) => {
                if (ehMudanca) {
                    this.mudanca = null;
                }
                funcao(valor);
            };
            processo.on('error', fim(reject));
            processo.on('close', fim((codigo) => resolve({ codigo, saida, texto, cancelado: Boolean(processo.cancelado) })));
        });
    }
}

function conferir(nome) {
    if (!NOME.test(nome)) {
        throw new Error(`Nome de pacote inválido: ${nome}`);
    }
    return nome;
}

function lerJson(caminho) {
    if (!fs.existsSync(caminho)) {
        return null;
    }
    try {
        return JSON.parse(fs.readFileSync(caminho, 'utf8').replace(/^\ufeff/, ''));
    } catch (e) {
        throw new Error(`O ${path.basename(caminho)} tem um erro: ${e.message}`);
    }
}

function pastaVendor(pasta, projeto) {
    const configurada = projeto.config?.['vendor-dir'];
    return path.resolve(pasta, typeof configurada === 'string' && !/[$~]/.test(configurada) ? configurada : 'vendor');
}

const semV = (versao) => versao.replace(/^v(?=\d)/, '');

const SEM_INTERNET = /Could not resolve host|curl error|failed to open stream|Failed to download/i;

/** Os erros mais comuns do Composer em uma frase; o texto completo fica em Saída. */
function explicar(texto) {
    const casos = [
        [/Could not find (?:a matching version of )?package (\S+?)[.,]?\s/, (m) => `O pacote ${m[1]} não foi encontrado.`],
        [/requires? ext-\S+ .*missing from your system/, () => {
            const nomes = [...new Set([...texto.matchAll(/requires? ext-(\S+) .*missing from your system/g)].map((m) => m[1]))];
            const ini = /^\s*- (.+\.ini)\s*$/m.exec(texto)?.[1];
            return `Falta ligar no PHP: ${nomes.join(', ')}. Tire o ";" de ";extension=${nomes[0]}"${ini ? ` em ${ini}` : ' no php.ini'}`
                + ' ou use um PHP baixado pela IDE, que já vem com as extensões mais comuns.';
        }],
        [/requires? php .*does not satisfy/, () => 'Um pacote precisa de outra versão do PHP. Troque a versão e tente de novo. Veja os detalhes em Saída.'],
        [/affected by security advisories/, () => 'O Composer bloqueou um pacote que tem falha de segurança conhecida. Veja os detalhes em Saída.'],
        [/could not be resolved to an installable set/, () => 'Esse pacote não combina com as versões dos outros. Veja os detalhes em Saída.'],
        [/(\S+) contains a Composer plugin which is blocked/, (m) => `${m[1]} é um plugin e precisa da sua autorização. No terminal: composer config allow-plugins.${m[1]} true`],
        [SEM_INTERNET, () => 'O Composer não conseguiu acessar a internet.'],
    ];
    for (const [padrao, frase] of casos) {
        const m = padrao.exec(texto);
        if (m) {
            return frase(m);
        }
    }
    return 'O Composer não conseguiu terminar. Veja os detalhes em Saída.';
}

module.exports = { Composer, COMANDOS, explicar };
