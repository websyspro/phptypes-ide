'use strict';

// Pesquisar e baixar imagens do Docker Hub. Fala com o motor do Docker, que conta quanto de cada camada já veio.

const http = require('http');

const SEM_DOCKER = 'O Docker está desligado. Abra o Docker e tente de novo.';
/** "nome", "usuario/nome" ou "servidor.com/nome", com a versão opcional depois dos dois pontos. */
const REFERENCIA = /^[a-z0-9]+(?:[._\/-]+[a-z0-9]+)*(?::[\w][\w.-]{0,127})?$/;

class Imagens {
    /**
     * @param {() => Promise<string>} canal o canal do Docker que a pessoa está usando
     * @param {(dados: {ref: string, parte: number}) => void} avisar
     */
    constructor(canal, avisar) {
        this.canal = canal;
        this.avisar = avisar;
        this.baixando = null; // o pedido em andamento; é um por vez
    }

    /** @returns {Promise<{ nome: string, descricao: string, estrelas: number, oficial: boolean }[]>} */
    async pesquisar(termo) {
        const nome = String(termo).trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9 ._\/-]{1,99}$/.test(nome)) {
            throw new Error('Escreva o nome da imagem, como mysql ou nginx.');
        }
        const resposta = await abrir(await this.canal(), 'GET', `/images/search?limit=25&term=${encodeURIComponent(nome)}`);
        const texto = await lerTudo(resposta);
        if (resposta.statusCode >= 300) {
            throw new Error(explicar(mensagemDe(texto)));
        }
        return JSON.parse(texto).map((i) => ({ nome: i.name, descricao: i.description ?? '', estrelas: i.star_count ?? 0, oficial: Boolean(i.is_official) }))
            .sort((a, b) => b.oficial - a.oficial || b.estrelas - a.estrelas); // o Docker Hub não manda em ordem
    }

    /**
     * Baixa uma versão da imagem. Sem os dois pontos, a última: sem dizer qual, o Docker baixaria todas.
     * @returns {Promise<boolean>} false se a pessoa cancelou
     */
    async baixar(ref) {
        conferirReferencia(ref);
        if (this.baixando) {
            throw new Error('Já há uma imagem sendo baixada.');
        }
        const [nome, versao = 'latest'] = ref.split(':');
        const meu = this.baixando = { cancelado: false, pedido: null };
        try {
            meu.resposta = await abrir(await this.canal(), 'POST', `/images/create?fromImage=${encodeURIComponent(nome)}&tag=${encodeURIComponent(versao)}`, (pedido) => { meu.pedido = pedido; });
            if (meu.resposta.statusCode >= 300) {
                throw new Error(explicar(mensagemDe(await lerTudo(meu.resposta))));
            }
            await this.acompanhar(meu.resposta, ref);
            return !meu.cancelado;
        } catch (e) {
            if (meu.cancelado) {
                return false;
            }
            throw e;
        } finally {
            this.baixando = null;
        }
    }

    cancelar() {
        if (this.baixando) {
            this.baixando.cancelado = true;
            this.baixando.pedido?.destroy(); // o Docker para de baixar quando a conexão cai
        }
    }

    /** A resposta vem em linhas de JSON, uma por mudança de cada camada. */
    acompanhar(resposta, ref) {
        const andamento = criarAndamento();
        let resto = '';
        let antes = -1;
        return new Promise((resolve, reject) => {
            resposta.setEncoding('utf8');
            resposta.on('data', (pedaco) => {
                const linhas = (resto + pedaco).split('\n');
                resto = linhas.pop();
                for (const linha of linhas) {
                    if (!linha.trim()) {
                        continue;
                    }
                    const passo = JSON.parse(linha);
                    if (passo.error) {
                        return reject(new Error(explicar(passo.error)));
                    }
                    const parte = andamento(passo);
                    parte !== antes && this.avisar({ ref, parte: (antes = parte) });
                }
            });
            resposta.on('end', resolve);
            resposta.on('error', reject);
            resposta.on('aborted', () => reject(new Error(SEM_DOCKER)));
        });
    }
}

/** Cada camada vale o mesmo: baixar é a maior parte, e abrir o resto. O número nunca volta, e 100 só no fim. */
function criarAndamento() {
    const camadas = new Map();
    let maior = 0;
    return ({ id, status = '', progressDetail: { current, total } = {} }) => {
        if (id && /^(Pulling fs layer|Waiting|Downloading|Verifying Checksum|Download complete|Extracting|Pull complete|Already exists)/.test(status)) {
            const fracao = total > 0 ? current / total : 0;
            const feito = /^(Pull complete|Already exists)/.test(status) ? 1
                : status.startsWith('Extracting') ? 0.7 + 0.3 * fracao
                    : /^(Download complete|Verifying)/.test(status) ? 0.7
                        : status === 'Downloading' ? 0.7 * fracao : 0;
            camadas.set(id, Math.max(camadas.get(id) ?? 0, Math.min(1, feito)));
        }
        const media = camadas.size === 0 ? 0 : [...camadas.values()].reduce((soma, v) => soma + v, 0) / camadas.size;
        maior = Math.max(maior, Math.min(99, Math.floor(media * 100)));
        return maior;
    };
}

function conferirReferencia(ref) {
    if (typeof ref !== 'string' || ref.length > 200 || !REFERENCIA.test(ref)) {
        throw new Error('Esse não é um nome de imagem, como mysql:8.4.');
    }
    return ref;
}

/** @returns {Promise<import('http').IncomingMessage>} a resposta, assim que ela começa */
function abrir(canal, metodo, caminho, aoPedir = () => {}) {
    return new Promise((resolve, reject) => {
        const pedido = http.request({ socketPath: canal, path: caminho, method: metodo, headers: { Host: 'docker' } }, resolve);
        pedido.on('error', () => reject(new Error(SEM_DOCKER)));
        aoPedir(pedido);
        pedido.end();
    });
}

function lerTudo(resposta) {
    return new Promise((resolve, reject) => {
        let texto = '';
        resposta.setEncoding('utf8').on('data', (t) => { texto += t; }).on('end', () => resolve(texto)).on('error', reject);
    });
}

const mensagemDe = (texto) => {
    try {
        return JSON.parse(texto).message ?? texto;
    } catch {
        return texto;
    }
};

const explicar = (texto) => (/manifest unknown|not found|does not exist|repository name/i.test(texto) ? 'Essa imagem ou versão não existe no Docker Hub.'
    : /toomanyrequests|rate limit/i.test(texto) ? 'O Docker Hub limitou os downloads. Espere um pouco e tente de novo.'
        : /no space left/i.test(texto) ? 'O disco do Docker está cheio.'
            : /timeout|no such host|dial tcp|network/i.test(texto) ? 'O Docker não conseguiu falar com o Docker Hub. Confira a internet.'
                : texto.trim() || 'O Docker não respondeu.');

module.exports = { Imagens, conferirReferencia };
