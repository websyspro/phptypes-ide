'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { shell } = require('electron');
const { responde } = require('./execucao');
const { nodeOuErro, versaoDoNode, rodaTs, lerPacote, ambiente, encerrar, encerrarAgora } = require('./node');

const SCRIPTS = ['dev', 'start', 'serve'];
const ENTRADAS = ['src/index', 'src/main', 'src/server', 'src/app', 'index', 'main', 'server', 'app'].flatMap((n) => ['.ts', '.mts', '.js', '.mjs'].map((f) => n + f));
const RODA_SOZINHO = /(?<!\.d)\.[cm]?[jt]s$/i;
const CORES = /\x1b\[[0-9;?]*[A-Za-z]/g;
const ENDERECO = /\b(https?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})([^\s'"<>]*)/i;
const SO_A_PORTA = /\b(?:port|porta)\b\D{0,3}(\d{2,5})\b/i;
/** A porta destas linhas é de outro programa. */
const EM_USO = /in use|EADDRINUSE|em uso/i;
const ESPERA = 15_000;

/** O F5 de um projeto TypeScript, com os mesmos métodos do de PHP. Quem compila e atualiza a página é o servidor do projeto. */
class ExecucaoNode {
    /** @param {import('./npm').Npm} npm */
    constructor(avisar, npm) {
        this.avisar = avisar;
        this.npm = npm;
        this.processo = null;
        this.endereco = null;
    }

    /** @returns {Promise<{ ok: boolean, semPacotes?: boolean, mensagem?: string }>} */
    async rodar(_, pasta, { ativo } = {}) {
        const node = nodeOuErro();
        if (this.npm.faltaInstalar(pasta)) {
            return { ok: false, semPacotes: true };
        }
        const { script, arquivo } = oQueRodar(pasta, ativo);
        if (!script && !arquivo) {
            return { ok: false, mensagem: 'Não achei o que rodar. Crie o script "dev" ou "start" no package.json, ou um arquivo index.ts.' };
        }
        if (arquivo && /ts$/i.test(arquivo) && !rodaTs(await versaoDoNode(node) ?? '0.0')) {
            return { ok: false, mensagem: 'Este Node.js ainda não roda TypeScript sozinho. Instale o 22.18 ou mais novo, pelo site nodejs.org.' };
        }
        await this.parar();
        this.subir(script
            ? this.npm.abrir(node, pasta, this.npm.argumentosDoScript(script))
            : spawn(node, ['--watch', '--watch-preserve-output', arquivo], { cwd: pasta, env: ambiente(node), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }));
        this.escrever(`\n> ${script ? `npm run ${script}` : `node ${path.relative(pasta, arquivo)}`}\n`);
        return { ok: true };
    }

    subir(processo) {
        this.processo = processo;
        this.pagina = '/';
        this.avisar('servidor', { endereco: null, ligado: true });
        processo.linhas = '';
        for (const saida of [processo.stdout, processo.stderr]) {
            saida.setEncoding('utf8').on('data', (d) => {
                const texto = d.replace(CORES, '');
                this.escrever(texto);
                if (this.endereco === null && !processo.procurando) {
                    processo.linhas = (processo.linhas + texto).slice(-2000);
                    this.procurarEndereco(processo, processo.linhas);
                }
            });
        }
        const terminar = (codigo) => {
            if (this.processo !== processo) {
                return;
            }
            this.processo = this.endereco = null;
            const falhou = codigo !== 0 && !processo.parado;
            this.escrever(processo.parado ? 'Parado.\n' : `Terminou${falhou ? ' com erro' : ''}.\n`);
            this.avisar('servidor', { endereco: null, ligado: false, falhou });
        };
        processo.on('error', () => terminar(1));
        processo.on('close', terminar);
    }

    /** O servidor escreve onde está, como "Local: http://localhost:5173/". Só vale depois que ele responde. */
    async procurarEndereco(processo, linhas) {
        if (/EADDRINUSE/.test(linhas)) {
            return;
        }
        const texto = linhas.split('\n').filter((l) => !EM_USO.test(l)).join('\n');
        const [, protocolo = 'http', porta, caminho = '/'] = ENDERECO.exec(texto) ?? [];
        const achada = Number(porta ?? SO_A_PORTA.exec(texto)?.[1]);
        if (!(achada >= 80 && achada <= 65535)) {
            return;
        }
        processo.procurando = true;
        const fim = Date.now() + ESPERA;
        while (this.processo === processo && Date.now() < fim && !await responde(achada)) {
            await new Promise((r) => setTimeout(r, 200));
        }
        const ehSite = Date.now() < fim && (porta !== undefined || await falaHttp(achada)); // só com a porta, pode ser a de um banco
        processo.procurando = false;
        if (this.processo !== processo || !ehSite) {
            processo.linhas = '';
            return;
        }
        this.endereco = `${protocolo.toLowerCase()}://localhost:${achada}`;
        this.pagina = caminho.replace(/[.,;)]+$/, '') || '/';
        this.avisar('servidor', { endereco: this.endereco, ligado: true });
        if (await temPagina(this.endereco + this.pagina) && this.processo === processo) {
            this.mostrarPagina();
        }
    }

    async parar() {
        const { processo } = this;
        if (processo) {
            processo.parado = true;
            const saiu = new Promise((resolve) => { processo.once('close', resolve); });
            encerrar(processo);
            await saiu;
        }
    }

    pararAgora() {
        if (this.processo) {
            this.processo.parado = true;
            encerrarAgora(this.processo);
        }
    }

    mostrarPagina() {
        if (this.endereco && !process.env.PHPTYPES_SEM_NAVEGADOR) {
            this.endereco.startsWith('https') ? this.abrirNavegador() : this.avisar('pagina', { endereco: this.endereco + this.pagina }); // o painel não aceita o certificado local
        }
    }

    abrirNavegador() {
        if (this.endereco && !process.env.PHPTYPES_SEM_NAVEGADOR) {
            shell.openExternal(this.endereco + this.pagina);
        }
    }

    escrever(texto) {
        this.avisar('saida', texto);
    }

    // O que só o de PHP faz.
    salvou() {}
    mudou() {}
    async mudouVendor() {}
    ligarRecarga() {}
    mostrarGerados() {}
}

/** O script do package.json; sem ele, o arquivo principal ou o que está na tela. */
function oQueRodar(pasta, ativo) {
    const pacote = lerPacote(pasta) ?? {};
    const script = SCRIPTS.find((nome) => Object.hasOwn(pacote.scripts ?? {}, nome));
    if (script) {
        return { script };
    }
    const entrada = [...ENTRADAS, ...(typeof pacote.main === 'string' ? [pacote.main] : [])].map((n) => path.join(pasta, n)).find((c) => RODA_SOZINHO.test(c) && fs.existsSync(c));
    const daTela = ativo && RODA_SOZINHO.test(ativo) && !path.relative(pasta, ativo).startsWith('..') && !path.isAbsolute(path.relative(pasta, ativo)) ? ativo : null;
    return { arquivo: entrada ?? daTela };
}

const falaHttp = (porta) => fetch(`http://localhost:${porta}/`, { signal: AbortSignal.timeout(ESPERA) }).then((r) => r.body?.cancel(), () => false).then((r) => r !== false);

/** Uma API não tem o que mostrar no painel. */
async function temPagina(url) {
    if (url.startsWith('https')) {
        return true;
    }
    try {
        const r = await fetch(url, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(ESPERA) });
        await r.body?.cancel();
        return r.ok && /text\/html/i.test(r.headers.get('content-type') ?? '');
    } catch {
        return false;
    }
}

module.exports = { ExecucaoNode, oQueRodar };
