'use strict';

const fs = require('fs');
const path = require('path');
const { execFile, spawnSync } = require('child_process');

const CORES = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Os scripts do composer.json, ou do package.json, em andamento. Só roda o que a pessoa escolheu no menu. */
class Scripts {
    /**
     * @param {import('./gerente').Gerente} gerente o Composer ou o npm
     * @param {string} arquivo onde ficam os scripts
     * @param {(aviso: string, dados: any) => void} avisar recebe 'saida' e 'scripts'
     */
    constructor(gerente, arquivo, avisar) {
        this.gerente = gerente;
        this.arquivo = arquivo;
        this.avisar = avisar;
        this.processos = new Map(); // nome => processo
    }

    /** @param {string} pasta onde está o arquivo dos scripts */
    rodar(executavel, pasta, nome) {
        const { scripts } = JSON.parse(fs.readFileSync(path.join(pasta, this.arquivo), 'utf8').replace(/^\ufeff/, ''));
        if (!Object.hasOwn(scripts ?? {}, nome)) {
            throw new Error(`O ${this.arquivo} não tem o script ${nome}.`);
        }
        if (this.processos.has(nome)) {
            throw new Error(`O script ${nome} já está rodando.`);
        }
        // O "php" escrito em um script é o mesmo do projeto.
        const processo = this.gerente.abrir(executavel, pasta, this.gerente.argumentosDoScript(nome), {
            PATH: path.dirname(executavel) + path.delimiter + (process.env.PATH ?? ''),
        });
        this.processos.set(nome, processo);
        this.avisar('saida', `\n> ${this.gerente.nome.toLowerCase()} ${this.gerente.nome === 'npm' ? 'run ' : ''}${nome}\n`);
        for (const saida of [processo.stdout, processo.stderr]) {
            saida.setEncoding('utf8').on('data', (d) => this.avisar('saida', d.replace(CORES, '')));
        }
        const terminar = (codigo) => {
            if (this.processos.get(nome) === processo) {
                this.processos.delete(nome);
                this.avisar('saida', processo.parado ? `Script ${nome} parado.\n` : `Script ${nome} terminou${codigo === 0 ? '' : ' com erro'}.\n`);
                this.avisar('scripts', { rodando: [...this.processos.keys()], falhou: codigo === 0 || processo.parado ? null : nome });
            }
        };
        processo.on('error', () => terminar(1));
        processo.on('close', terminar);
        this.avisar('scripts', { rodando: [...this.processos.keys()], falhou: null });
    }

    /** O gerente abre outros programas; parar só ele deixaria um servidor ligado. */
    async parar(nome) {
        const processo = this.processos.get(nome);
        if (!processo) {
            return;
        }
        processo.parado = true;
        const saiu = new Promise((resolve) => { processo.once('close', resolve); });
        execFile('taskkill', ['/PID', String(processo.pid), '/T', '/F'], { windowsHide: true }, (erro) => erro && processo.kill());
        await saiu;
    }

    async pararTodos() {
        await Promise.all([...this.processos.keys()].map((nome) => this.parar(nome)));
    }

    /** Ao fechar a IDE não dá para esperar. */
    pararAgora() {
        for (const processo of this.processos.values()) {
            processo.parado = true;
            spawnSync('taskkill', ['/PID', String(processo.pid), '/T', '/F'], { windowsHide: true });
        }
    }
}

module.exports = { Scripts };
