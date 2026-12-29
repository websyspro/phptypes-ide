'use strict';

// O motor do Docker dentro do WSL, visto do Windows como um canal comum (named pipe). Nada é aberto na rede:
// cada conexão ao canal vira um "docker system dial-stdio" dentro do Ubuntu.

const net = require('net');
const { spawn, execFile } = require('child_process');
const { DISTRO } = require('./instalar');

const NO_UBUNTU = ['-d', DISTRO, '-u', 'root', '--exec'];

class Motor {
    constructor({ abrir = () => spawn('wsl.exe', [...NO_UBUNTU, 'docker', 'system', 'dial-stdio'], { windowsHide: true }), preparar = ligarNoUbuntu, nome = `phptypes-docker-${process.pid}` } = {}) {
        Object.assign(this, { abrir, preparar, nome });
        this.filhos = new Set();
    }

    /** Liga o motor e abre o canal; o cliente do Windows e a IDE passam a usar ele pelo DOCKER_HOST. */
    async ligar() {
        await this.preparar();
        if (!this.servidor) {
            const servidor = net.createServer({ allowHalfOpen: true }, (conexao) => this.atender(conexao));
            await new Promise((resolve, reject) => servidor.once('error', reject).listen(`\\\\.\\pipe\\${this.nome}`, resolve));
            this.servidor = servidor;
        }
        process.env.DOCKER_HOST = `npipe:////./pipe/${this.nome}`;
    }

    atender(conexao) {
        const filho = this.abrir();
        this.filhos.add(filho);
        conexao.pipe(filho.stdin);
        filho.stdout.pipe(conexao);
        filho.stderr.resume();
        const fim = () => {
            conexao.destroy();
            filho.kill();
            this.filhos.delete(filho);
        };
        conexao.on('error', fim).on('close', fim);
        filho.stdin.on('error', () => {});
        filho.on('error', fim).on('exit', () => conexao.end());
    }

    fechar() {
        this.servidor?.close();
        this.filhos.forEach((filho) => filho.kill());
        this.servidor = null; // o Ubuntu fica ligado, e os containers com ele
    }
}

/**
 * Liga o motor e deixa um processo segurando o Ubuntu, mesmo depois que a IDE fecha: sem um, o WSL o desliga
 * em pouco tempo, e os containers param junto. O flock garante um só, por mais que a IDE abra e feche.
 */
async function ligarNoUbuntu() {
    await new Promise((resolve, reject) => execFile('wsl.exe', [...NO_UBUNTU, 'sh', '-c', 'service docker start && timeout 60 sh -c "until docker info >/dev/null 2>&1; do sleep 1; done"'],
        { windowsHide: true, timeout: 120_000 }, (erro) => (erro ? reject(new Error('Não consegui ligar o Docker no Ubuntu do WSL.')) : resolve())));
    // pelo Start-Process: um processo solto do Node abriria uma janela de terminal na frente da pessoa
    const argumentos = [...NO_UBUNTU, 'flock', '-n', '/run/phptypes-acordado', 'sleep', 'infinity'].map((a) => `'${a}'`).join(',');
    execFile('powershell.exe', ['-NoProfile', '-Command', `Start-Process -WindowStyle Hidden wsl.exe -ArgumentList ${argumentos}`], { windowsHide: true }, () => {});
}

module.exports = { Motor };
