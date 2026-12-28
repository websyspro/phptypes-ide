'use strict';

const path = require('path');
const { utilityProcess } = require('electron');

const SERVIDOR = path.join(__dirname, 'typescript-servidor.js');
const MEMORIA = 3072; // MB: projetos grandes passam do limite comum

/** Os tipos, erros e sugestões de um projeto TypeScript, com os mesmos métodos do Tphp. */
class Typescript {
    constructor(avisar) {
        this.avisar = avisar;
        this.processo = null;
        this.pendentes = new Map();
        this.proximo = 1;
    }

    iniciar(pasta) {
        const processo = utilityProcess.fork(SERVIDOR, [], { serviceName: 'TypeScript', execArgv: [`--max-old-space-size=${MEMORIA}`] });
        this.processo = processo;
        processo.on('message', (mensagem) => this.processo === processo && this.receber(mensagem));
        processo.on('exit', (codigo) => {
            if (this.processo === processo) {
                this.largar();
                this.avisar('tphp-caiu', { typescript: true, mensagem: `saiu com código ${codigo}` });
            }
        });
        this.notificar('iniciar', { pasta });
    }

    receber({ id, valor, erro, metodo, params }) {
        if (metodo) {
            this.avisar(metodo === 'erros' ? 'erros-do-projeto' : metodo, params);
            return;
        }
        const pendente = this.pendentes.get(id);
        this.pendentes.delete(id);
        erro === undefined ? pendente?.resolve(valor) : pendente?.reject(new Error(erro));
    }

    /** Quem esperava uma resposta não fica esperando para sempre. */
    largar() {
        this.processo = null;
        this.pendentes.forEach(({ reject }) => reject(new Error('O TypeScript parou.')));
        this.pendentes.clear();
    }

    async parar() {
        const { processo } = this;
        this.largar();
        processo?.kill();
    }

    notificar(metodo, params) {
        this.processo?.postMessage({ metodo, params });
    }

    async pedir(metodo, params) {
        if (!this.processo) {
            throw new Error('O TypeScript não está rodando. Abra a pasta de novo.');
        }
        return new Promise((resolve, reject) => {
            const id = this.proximo++;
            this.pendentes.set(id, { resolve, reject });
            this.processo.postMessage({ id, metodo, params });
        });
    }

    documento(metodo, params) {
        ['didOpen', 'didChange', 'didClose'].includes(metodo) && this.notificar(metodo, params);
    }

    mudouNoDisco(mudancas) {
        this.notificar('mudouNoDisco', { mudancas });
    }

    // Sem resposta, a dica só não aparece.
    completar(uri, position, gatilho) {
        return this.pedir('completar', { uri, position, gatilho }).catch(() => []);
    }

    detalhar(uri, position, data) {
        return this.pedir('detalhar', { uri, position, data }).catch(() => null);
    }

    explicar(uri, position) {
        return this.pedir('explicar', { uri, position }).catch(() => null);
    }

    parametros(uri, position) {
        return this.pedir('parametros', { uri, position }).catch(() => null);
    }

    declaracao(_, uri, position) {
        return this.pedir('declaracao', { uri, position }).catch(() => null);
    }

    contarUsos(uri) {
        return this.pedir('contarUsos', { uri }).catch(() => ({ itens: [], completo: true }));
    }

    referencias(_, uri, position) {
        return this.pedir('referencias', { uri, position });
    }

    classeNoCursor(uri, position) {
        return this.pedir('classeNoCursor', { uri, position });
    }

    trocasDaClasse(_, pedido) {
        return this.pedir('trocas', pedido);
    }

    formatar(uri, espacos, comTab) {
        return this.pedir('formatar', { uri, espacos, comTab });
    }
}

module.exports = { Typescript };
