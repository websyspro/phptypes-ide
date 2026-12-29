'use strict';

// O terminal dentro de um container. Fala direto com o Docker pelo canal dele, que dá um terminal de verdade
// (com cores, mysql, vi e tamanho de tela) sem precisar de um módulo compilado no Windows.

const http = require('http');
const { randomUUID } = require('crypto');
const { conferirId } = require('./containers');
const SEM_DOCKER = 'O Docker está desligado. Abra o Docker e tente de novo.';

/** bash se a imagem tiver, senão o sh, que recebe o início de linha dele por aqui. */
const COMANDO = ['/bin/sh', '-c', 'command -v bash >/dev/null 2>&1 && exec bash; PS1="$PHPTYPES_PS1"; export PS1; exec sh'];

const VERDE = '\x1b[1;32m';
const AZUL = '\x1b[1;34m';
const SEM_COR = '\x1b[0m';

/**
 * "exec@nome:/pasta#" colorido. No bash vai pelo PROMPT_COMMAND, que roda depois dos arquivos da imagem e por isso
 * não é trocado por eles; os \[ \] dizem a ele que as cores não ocupam lugar na linha.
 */
function inicioDaLinha(nome) {
    const quem = `exec@${String(nome).replace(/[^\w.-]/g, '').slice(0, 40) || 'container'}`; // nada que o shell interprete
    const cor = (c) => `\\[${c.replace('\x1b', '\\e')}\\]`;
    return [
        `PROMPT_COMMAND=PS1='${cor(VERDE)}${quem}${cor(SEM_COR)}:${cor(AZUL)}\\w${cor(SEM_COR)}\\$ '`,
        `PHPTYPES_PS1=${VERDE}${quem}${SEM_COR}:${AZUL}$PWD${SEM_COR}# `,
    ];
}
/** Fechar a conexão não encerra o que ficou rodando lá dentro; a marca diz quais processos são desta sessão. */
const MARCA = 'PHPTYPES_EXEC';

class Exec {
    /**
     * @param {import('./docker').Docker} docker
     * @param {(dados: {sessao: string, dados?: Uint8Array, fim?: boolean}) => void} avisar
     */
    constructor(docker, avisar) {
        this.docker = docker;
        this.avisar = avisar;
        /** sessao => { id, exec, canal, socket } */
        this.sessoes = new Map();
    }

    /** O nome da sessão vem da tela, para nada do que o terminal disser chegar antes de ela saber quem é. */
    async abrir(sessao, id, colunas, linhas, nome) {
        conferirId(id);
        const canal = await this.canal();
        const criado = await pedir(canal, `/containers/${id}/exec`, {
            AttachStdin: true, AttachStdout: true, AttachStderr: true, Tty: true,
            Env: ['TERM=xterm-256color', `${MARCA}=${sessao}`, ...inicioDaLinha(nome)], Cmd: COMANDO,
        });
        const socket = await ligar(canal, `/exec/${criado.Id}/start`, { Detach: false, Tty: true });
        this.sessoes.set(sessao, { id, exec: criado.Id, canal, socket });
        socket.on('data', (dados) => this.avisar({ sessao, dados }));
        socket.on('error', () => {});
        socket.on('close', () => this.sessoes.delete(sessao) && this.avisar({ sessao, fim: true }));
        await this.redimensionar(sessao, colunas, linhas);
    }

    escrever(sessao, texto) {
        this.sessoes.get(sessao)?.socket.write(texto);
    }

    async redimensionar(sessao, colunas, linhas) {
        const s = this.sessoes.get(sessao);
        if (s && colunas > 0 && linhas > 0) {
            // falha se o shell acabou de sair, e aí não há o que ajustar
            await pedir(s.canal, `/exec/${s.exec}/resize?h=${Math.floor(linhas)}&w=${Math.floor(colunas)}`).catch(() => {});
        }
    }

    async fechar(sessao) {
        const s = this.sessoes.get(sessao);
        if (!s) {
            return;
        }
        this.sessoes.delete(sessao);
        s.socket.destroy();
        // sessao é um UUID conferido abaixo, para poder ir no script
        const script = `for p in /proc/[0-9]*; do tr '\\0' '\\n' < $p/environ 2>/dev/null | grep -qx '${MARCA}=${conferirSessao(sessao)}' && kill -HUP \${p#/proc/}; done; true`;
        await this.docker.executar(['exec', s.id, 'sh', '-c', script], null, 10_000);
    }

    fecharTudo() {
        [...this.sessoes.keys()].forEach((sessao) => this.fechar(sessao).catch(() => {}));
    }

    /** O canal do Docker que o `docker` da pessoa está usando. */
    async canal() {
        let endereco = process.env.DOCKER_HOST;
        if (!endereco) {
            const { codigo, saida } = await this.docker.executar(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], null, 15_000);
            endereco = codigo === 0 ? saida.trim() : '';
        }
        const [, tipo, caminho] = /^(npipe|unix):\/\/(.+)$/.exec(endereco) ?? [];
        if (!tipo) {
            throw new Error(endereco ? `O Exec só funciona com o Docker deste computador, e não com ${endereco}.` : SEM_DOCKER);
        }
        return caminho;
    }
}

function conferirSessao(sessao) {
    if (!/^[0-9a-f-]{36}$/.test(sessao)) {
        throw new Error('Sessão inválida.');
    }
    return sessao;
}

function opcoes(socketPath, caminho, corpo, extras = {}) {
    return { socketPath, path: caminho, method: 'POST', headers: { Host: 'docker', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(corpo), ...extras } };
}

const erroDoDocker = (status, texto) => {
    try {
        return new Error(JSON.parse(texto).message);
    } catch {
        return new Error(texto.trim() || `O Docker respondeu ${status}.`);
    }
};

function ler(resposta) {
    return new Promise((resolve) => {
        let texto = '';
        resposta.setEncoding('utf8').on('data', (t) => { texto += t; }).on('end', () => resolve(texto));
    });
}

/** Um POST comum. */
function pedir(canal, caminho, dados) {
    const corpo = dados ? JSON.stringify(dados) : '';
    return new Promise((resolve, reject) => {
        http.request(opcoes(canal, caminho, corpo), async (resposta) => {
            const texto = await ler(resposta);
            if (resposta.statusCode >= 300) {
                return reject(erroDoDocker(resposta.statusCode, texto));
            }
            resolve(texto ? JSON.parse(texto) : null);
        }).on('error', () => reject(new Error(SEM_DOCKER))).end(corpo);
    });
}

/** Um POST que vira uma conversa: o Docker troca o HTTP pela entrada e saída do terminal. */
function ligar(canal, caminho, dados) {
    const corpo = JSON.stringify(dados);
    return new Promise((resolve, reject) => {
        const pedido = http.request(opcoes(canal, caminho, corpo, { Connection: 'Upgrade', Upgrade: 'tcp' }));
        pedido.on('upgrade', (_, socket, inicio) => {
            inicio.length > 0 && socket.unshift(inicio);
            resolve(socket);
        });
        pedido.on('response', async (resposta) => reject(erroDoDocker(resposta.statusCode, await ler(resposta))));
        pedido.on('error', () => reject(new Error(SEM_DOCKER)));
        pedido.end(corpo);
    });
}

module.exports = { Exec, conferirSessao };
