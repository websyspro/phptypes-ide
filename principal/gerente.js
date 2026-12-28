'use strict';

/** O que o Composer e o npm têm em comum: uma mudança por vez, com a saída no painel e cancelável. */
class Gerente {
    /** @param {(texto: string) => void} escrever recebe a saída das mudanças */
    constructor(nome, escrever, explicar) {
        this.nome = nome;
        this.escrever = escrever;
        this.explicar = explicar;
        this.mudanca = null; // processo em andamento
    }

    conferirLivre() {
        if (this.mudanca) {
            throw new Error(`O ${this.nome} já está trabalhando. Espere terminar.`);
        }
    }

    /** @returns {Promise<boolean>} false se a pessoa cancelou */
    async mudar(executavel, pasta, argumentos) {
        this.conferirLivre();
        this.escrever(`\n> ${this.nome.toLowerCase()} ${argumentos.join(' ')}\n`);
        const { codigo, texto, cancelado } = await this.executar(executavel, pasta, ['--no-progress', ...argumentos], true);
        if (codigo !== 0 && !cancelado) {
            throw new Error(this.explicar(texto));
        }
        return !cancelado;
    }

    cancelar() {
        if (this.mudanca) {
            this.mudanca.cancelado = true;
            this.encerrar(this.mudanca);
        }
    }

    encerrar(processo) {
        processo.kill();
    }

    /** O "abrir" é de cada um. */
    executar(executavel, pasta, argumentos, ehMudanca) {
        const processo = this.abrir(executavel, pasta, argumentos);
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

module.exports = { Gerente };
