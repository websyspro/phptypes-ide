'use strict';

const path = require('path');
const { fileURLToPath } = require('url');
const { Cliente } = require('tphp/vscode/cliente');

const PASTA_TPHP = path.dirname(require.resolve('tphp/package.json'));

/** Liga a IDE ao php-type-server, o mesmo da extensão do VS Code. */
class Tphp {
    constructor(avisar) {
        this.avisar = avisar;
    }

    iniciar(php, pasta) {
        this.cliente = new Cliente(php, path.join(PASTA_TPHP, 'php-type-server'), {
            cwd: PASTA_TPHP,
            aoNotificar: (metodo, params) => {
                if (metodo === 'textDocument/publishDiagnostics') {
                    this.avisar('diagnosticos', { ...params, uri: semPhp(params.uri) });
                }
            },
            aoRegistrar: (texto) => console.error(texto),
            aoCair: (erro) => this.avisar('tphp-caiu', { semPhp: erro.code === 'ENOENT', mensagem: erro.message }),
        });
        this.cliente.pedir('initialize', {
            processId: process.pid,
            rootUri: null,
            capabilities: {},
            workspaceFolders: [{ uri: uriDe(pasta), name: path.basename(pasta) }],
        }).catch(() => {});
        this.cliente.notificar('initialized', {});
    }

    async parar() {
        await this.cliente?.parar();
        this.cliente = null;
    }

    documento(metodo, params) {
        if (['didOpen', 'didChange', 'didClose'].includes(metodo)) {
            this.cliente?.notificar(`textDocument/${metodo}`, { ...params, textDocument: { ...params.textDocument, uri: comoPhp(params.textDocument.uri) } });
        }
    }

    completar(uri, position, triggerCharacter) {
        return this.cliente?.pedir('textDocument/completion', {
            textDocument: { uri: comoPhp(uri) },
            position,
            context: { triggerKind: triggerCharacter ? 2 : 1, triggerCharacter },
        }).catch(() => []) ?? [];
    }

    /** O que é o nome no cursor, em Markdown, ou null. */
    explicar(uri, position) {
        return this.cliente?.pedir('textDocument/hover', { textDocument: { uri: comoPhp(uri) }, position }).catch(() => null) ?? null;
    }

    /** Onde o nome no cursor é declarado, ou null. */
    async declaracao(pasta, uri, position) {
        const achada = await this.cliente?.pedir('textDocument/definition', { textDocument: { uri: comoPhp(uri) }, position }).catch(() => null);
        return achada ? { caminho: caminhoDe(pasta, achada.uri), range: achada.range } : null;
    }

    /** @returns {Promise<{ itens: { range: object, total: number, possiveis: number }[], completo: boolean }>} */
    contarUsos(uri) {
        const nada = { itens: [], completo: true };
        return this.cliente?.pedir('tphp/usos', { textDocument: { uri: comoPhp(uri) } }).catch(() => nada) ?? nada;
    }

    /** Onde o projeto usa a classe, o método ou a função declarada na posição. */
    async referencias(pasta, uri, position) {
        const usos = await this.pedir('textDocument/references', { textDocument: { uri: comoPhp(uri) }, position });
        return usos.map(({ uri: onde, range, trecho, possivel }) => ({
            caminho: caminhoDe(pasta, onde), linha: range.start.line + 1, coluna: range.start.character + 1, trecho, possivel,
        }));
    }

    /** @returns {Promise<{ intervalo: object, nome: string }>} */
    async classeNoCursor(uri, position) {
        const { range, placeholder } = await this.pedir('textDocument/prepareRename', { textDocument: { uri: comoPhp(uri) }, position });
        return { intervalo: range, nome: placeholder };
    }

    /**
     * O que muda no projeto quando a classe troca de nome.
     * @param {{ de: string, para: string }|{ uri: string, position: object, nome: string }} pedido um arquivo que muda de nome, ou a classe no cursor
     * @returns {Promise<{ textos: { caminho: string, trocas: object[] }[], arquivo: ?{ de: string, para: string } }>}
     */
    async trocasDaClasse(pasta, { de, para, uri, position, nome }) {
        const resposta = de
            ? await this.pedir('workspace/willRenameFiles', { files: [{ oldUri: uriDe(de), newUri: uriDe(para) }] })
            : await this.pedir('textDocument/rename', { textDocument: { uri: comoPhp(uri) }, position, newName: nome });
        const mudancas = resposta?.documentChanges ?? [];
        const arquivo = mudancas.find((m) => m.kind === 'rename');
        return {
            textos: mudancas.filter((m) => !m.kind).map((m) => ({ caminho: caminhoDe(pasta, m.textDocument.uri), trocas: m.edits })),
            arquivo: arquivo ? { de: caminhoDe(pasta, arquivo.oldUri), para: caminhoDe(pasta, arquivo.newUri) } : null,
        };
    }

    pedir(metodo, params) {
        if (!this.cliente) {
            throw new Error('O tphp não está rodando. Escolha um PHP 8.1 ou mais novo ao lado do botão Rodar.');
        }
        return this.cliente.pedir(metodo, params);
    }

    mudouNoDisco(mudancas) {
        const changes = mudancas
            .filter((m) => /(\.t?php|[\\/]phptypes\.json)$/i.test(m.caminho))
            .map((m) => ({ uri: uriDe(m.caminho), type: m.existe ? 2 : 3 }));
        if (changes.length > 0) {
            this.cliente?.notificar('workspace/didChangeWatchedFiles', { changes });
        }
    }
}

/** Para o servidor, um .html com PHP é um .php comum: tem sugestões, erros e, num projeto PHP Types, os tipos. */
const NO_SERVIDOR = '.da-ide.php';
const comoPhp = (uri) => (/\.html?$/i.test(uri) ? uri + NO_SERVIDOR : uri);
const semPhp = (uri) => (uri.endsWith(NO_SERVIDOR) ? uri.slice(0, -NO_SERVIDOR.length) : uri);

/** Do jeito que a IDE escreve os caminhos, com a letra do disco igual. */
const caminhoDe = (pasta, uri) => path.join(pasta, path.relative(pasta, fileURLToPath(semPhp(uri))));

/** Igual ao que o Monaco gera: o servidor compara os endereços como texto. */
function uriDe(caminho) {
    const partes = caminho.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `${d.toLowerCase()}:`).split('/');
    const texto = partes
        .map((p) => encodeURIComponent(p).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()))
        .join('/');
    return 'file://' + (texto.startsWith('/') ? '' : '/') + texto;
}

module.exports = { Tphp, PASTA_TPHP };
