'use strict';

const fs = require('fs');
const path = require('path');
const { createHash, randomUUID } = require('crypto');
const { net, session } = require('electron');

const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const TIPOS = { json: 'application/json', formulario: 'application/x-www-form-urlencoded' };
const NOME_DE_CABECALHO = /^[!#$%&'*+.^_`|~\w-]+$/;
const LIMITE = 5 * 1024 * 1024; // o que a tela mostra de uma resposta
const ESPERA = 60_000;
const WORKSPACES = '*workspaces'; // não é nome de pasta, e não se confunde com as chaves antigas
const FALHAS = {
    ERR_NAME_NOT_RESOLVED: 'Não achei este servidor. Confira o endereço e a internet.',
    ERR_INTERNET_DISCONNECTED: 'O computador está sem internet.',
    ERR_CONNECTION_REFUSED: 'Nada respondeu neste endereço. Confira se o servidor está ligado e se a porta é esta.',
    ERR_EMPTY_RESPONSE: 'O servidor fechou a conexão sem responder.',
    ERR_CONNECTION_RESET: 'O servidor fechou a conexão no meio da resposta.',
    ERR_UNSAFE_PORT: 'Esta porta é reservada para outro uso, e o pedido não foi enviado.',
};

/** Os workspaces, com as pastas e as rotas. Não são de um projeto, e ficam cifrados, porque têm tokens. */
class Rotas {
    /**
     * @param {() => string} caminho
     * @param {{ encryptString: (texto: string) => Buffer, decryptString: (dados: Buffer) => string, isEncryptionAvailable: () => boolean }} cofre o safeStorage
     */
    constructor(caminho, cofre) {
        Object.assign(this, { caminho, cofre });
        this.andamento = new Map(); // workspace => cancela o pedido
    }

    get guardadas() {
        return fs.existsSync(this.caminho()) ? JSON.parse(fs.readFileSync(this.caminho(), 'utf8')) : {};
    }

    decifrar(cifrado) {
        try {
            return JSON.parse(this.cofre.decryptString(Buffer.from(cifrado, 'base64')));
        } catch {
            throw new Error('Não consegui abrir as rotas guardadas. Elas só abrem no usuário do Windows que as salvou.');
        }
    }

    /** @returns {{ id: string, nome: string, pastas: { id: string, nome: string, rotas: object[] }[] }[]} */
    ler() {
        const { [WORKSPACES]: cifrado, ...porProjeto } = this.guardadas;
        if (cifrado !== undefined) {
            return this.decifrar(cifrado).map(conferirWorkspace);
        }
        // As rotas do tempo em que eram de cada projeto viram um workspace com o nome dele. As originais ficam no arquivo.
        return Object.entries(porProjeto).map(([pasta, rotas]) => ({ pasta, rotas: this.decifrar(rotas) })).filter(({ rotas }) => rotas.length > 0)
            .map(({ pasta, rotas }) => conferirWorkspace({ id: randomUUID(), nome: path.basename(pasta), pastas: [{ id: randomUUID(), nome: 'Rotas', rotas }] }));
    }

    guardar(workspaces) {
        if (!this.cofre.isEncryptionAvailable()) {
            throw new Error('O Windows não deixou cifrar as rotas. Nada foi salvo.');
        }
        const limpos = workspaces.map(conferirWorkspace);
        const todas = { ...this.guardadas, [WORKSPACES]: this.cofre.encryptString(JSON.stringify(limpos)).toString('base64') };
        fs.writeFileSync(`${this.caminho()}.novo`, JSON.stringify(todas, null, 2));
        fs.renameSync(`${this.caminho()}.novo`, this.caminho());
    }

    /**
     * Faz o pedido como ele está, sem seguir redirecionamentos.
     * @param {string} workspace cada um tem os seus cookies
     * @param {?string} servidor o endereço do projeto aberto, para as rotas que começam com "/"
     * @returns {Promise<{ cancelado: true }|{ status: number, nome: string, tempo: number, tamanho: number, tipo: string, cabecalhos: string[][], texto: ?string, cortado: boolean, para: ?string, url: string }>}
     */
    async enviar(workspace, pedido, servidor) {
        if (this.andamento.has(workspace)) {
            throw new Error('O pedido anterior ainda não terminou.');
        }
        const rota = conferir(pedido);
        const { url, doProjeto } = enderecoDe(rota.endereco, servidor);
        const { cabecalhos, corpo } = montar(rota);
        const inicio = performance.now();
        let parou = null;
        const pedir = net.request({ method: rota.metodo, url, session: sessaoDe(workspace), useSessionCookies: true, redirect: 'manual', cache: 'no-store' });
        const parar = (motivo) => { parou ??= motivo; pedir.abort(); };
        const relogio = setTimeout(() => parar('demora'), ESPERA);
        this.andamento.set(workspace, () => parar('pessoa'));
        try {
            for (const [nome, valor] of cabecalhos) {
                pedir.setHeader(nome, valor);
            }
            const resposta = await receber(pedir, corpo, () => parou);
            return { ...resposta, tempo: Math.round(performance.now() - inicio), url };
        } catch (e) {
            if (parou === 'pessoa') {
                return { cancelado: true };
            }
            throw new Error(parou === 'demora' ? 'O servidor não respondeu em 1 minuto.' : explicar(e, doProjeto));
        } finally {
            clearTimeout(relogio);
            this.andamento.delete(workspace);
        }
    }

    cancelar(workspace) {
        this.andamento.get(workspace)?.();
    }

    esquecerCookies(workspace) {
        return sessaoDe(workspace).clearStorageData();
    }
}

/** Cada workspace tem os seus cookies, só na memória: fechou a IDE, saiu das contas. */
const sessaoDe = (workspace) => session.fromPartition(`rotas-${createHash('sha256').update(String(workspace)).digest('hex').slice(0, 16)}`, { cache: false });

/** Uma lista de nome e valor, como cabeçalhos, campos e variáveis. */
const pares = (lista) => (Array.isArray(lista) ? lista : []).map((p) => ({ nome: String(p.nome ?? ''), valor: String(p.valor ?? '') }));

/** Uma pasta pode ter rotas e outras pastas. */
const conferirPasta = (p) => ({ id: String(p.id), nome: String(p.nome), descricao: String(p.descricao ?? ''), variaveis: pares(p.variaveis), pastas: (p.pastas ?? []).map(conferirPasta), rotas: p.rotas.map(conferir) });

const conferirWorkspace = (w) => ({ id: String(w.id), nome: String(w.nome), descricao: String(w.descricao ?? ''), pastas: w.pastas.map(conferirPasta),
    ambiente: w.ambiente === undefined ? undefined : String(w.ambiente), // o padrão dele; '' é nenhum
    ambientes: (w.ambientes ?? []).map((a) => ({ id: String(a.id), nome: String(a.nome), variaveis: pares(a.variaveis) })) });

/** Só o que a IDE conhece, no formato certo. */
function conferir({ id, nome, metodo, endereco, token, cabecalhos, tipo, corpo, campos }) {
    if (!METODOS.includes(metodo)) {
        throw new Error('Método desconhecido.');
    }
    return {
        id: String(id), nome: String(nome ?? ''), metodo, endereco: String(endereco ?? '').trim(), token: String(token ?? '').trim(),
        cabecalhos: pares(cabecalhos), tipo: Object.hasOwn(TIPOS, tipo) ? tipo : 'nenhum', corpo: String(corpo ?? ''), campos: pares(campos),
    };
}

/** "/livros" é do projeto; um endereço completo vai para onde ele diz. */
function enderecoDe(texto, servidor) {
    const completo = /^localhost(?=[:/?]|$)/i.test(texto) ? `http://${texto}` : texto;
    const doProjeto = !/^[a-z][a-z\d+.-]*:\/\//i.test(completo);
    if (doProjeto && !servidor) {
        throw new Error('Sem um projeto aberto, escreva o endereço completo, como http://localhost:8000/livros.');
    }
    const inteiro = doProjeto ? servidor + (completo.startsWith('/') ? '' : '/') + completo : completo;
    if (!URL.canParse(inteiro) || !/^https?:$/.test(new URL(inteiro).protocol)) {
        throw new Error('Este endereço não funciona. Use algo como /livros ou https://exemplo.com/livros.');
    }
    return { url: new URL(inteiro).href, doProjeto };
}

/** O que a pessoa escreveu nos cabeçalhos vale mais que o que a IDE poria. */
function montar({ token, cabecalhos, tipo, corpo, campos }) {
    const escritos = cabecalhos.filter(({ nome }) => nome.trim() !== '').map(({ nome, valor }) => [nome.trim(), valor.trim()]);
    const tem = (nome) => escritos.some(([n]) => n.toLowerCase() === nome);
    const daIde = [
        ...(token && !tem('authorization') ? [['Authorization', `Bearer ${token}`]] : []),
        ...(tipo !== 'nenhum' && !tem('content-type') ? [['Content-Type', TIPOS[tipo]]] : []),
        ...(tem('accept') ? [] : [['Accept', '*/*']]),
    ];
    const todos = [...daIde, ...escritos];
    const errado = todos.find(([nome, valor]) => !NOME_DE_CABECALHO.test(nome) || !/^[\t\x20-\x7e\x80-\xff]*$/.test(valor));
    if (errado) {
        throw new Error(`O cabeçalho "${errado[0]}" tem um caractere que não pode ir em um pedido.`);
    }
    const formulario = new URLSearchParams(campos.filter(({ nome }) => nome !== '').map(({ nome, valor }) => [nome, valor])).toString();
    return { cabecalhos: todos, corpo: { json: corpo, formulario }[tipo] ?? '' };
}

function receber(pedir, corpo, parou) {
    return new Promise((resolve, reject) => {
        pedir.on('error', reject);
        pedir.on('abort', () => reject(new Error('cancelado')));
        pedir.on('login', (_, responder) => responder()); // a tela mostra o 401
        pedir.on('redirect', (status, _, para, cabecalhos) => {
            const lista = Object.entries(cabecalhos).flatMap(([nome, valores]) => [valores].flat().map((v) => [nome, v]));
            resolve({ status, nome: '', tamanho: 0, tipo: '', cabecalhos: lista, texto: '', cortado: false, para });
        });
        pedir.on('response', (resposta) => {
            const pedacos = [];
            let tamanho = 0;
            const { statusCode: status, statusMessage: nome, rawHeaders } = resposta;
            const cabecalhos = rawHeaders.flatMap((v, i) => (i % 2 === 0 ? [[v, rawHeaders[i + 1]]] : []));
            const tipo = cabecalhos.find(([n]) => n.toLowerCase() === 'content-type')?.[1] ?? '';
            const terminar = () => resolve({ status, nome, tamanho, tipo, cabecalhos, ...textoDe(Buffer.concat(pedacos), tipo), cortado: tamanho > LIMITE, para: null });
            resposta.on('data', (pedaco) => {
                tamanho < LIMITE && pedacos.push(pedaco.subarray(0, LIMITE - tamanho));
                tamanho += pedaco.length;
                if (tamanho > LIMITE) { // o resto não interessa, e pode nem ter fim
                    terminar();
                    pedir.abort();
                }
            });
            resposta.on('end', terminar);
            resposta.on('error', reject);
            resposta.on('aborted', () => reject(new Error(parou() ?? 'net::ERR_CONNECTION_RESET')));
        });
        corpo === '' ? pedir.end() : pedir.end(corpo, 'utf8');
    });
}

/** @returns {{ texto: ?string }} null para imagens e outros arquivos */
function textoDe(dados, tipo) {
    const ehTexto = /^text\/|json|xml|javascript|x-www-form-urlencoded/i.test(tipo) || (tipo === '' && !dados.includes(0));
    if (!ehTexto) {
        return { texto: dados.length === 0 ? '' : null };
    }
    const letras = /charset="?([\w-]+)/i.exec(tipo)?.[1] ?? 'utf-8';
    try {
        return { texto: new TextDecoder(letras).decode(dados) };
    } catch {
        return { texto: new TextDecoder().decode(dados) };
    }
}

function explicar({ message }, doProjeto) {
    const codigo = /ERR_\w+/.exec(message)?.[0];
    if (doProjeto && codigo === 'ERR_CONNECTION_REFUSED') {
        return 'O projeto está parado. Rode com F5 e envie de novo.';
    }
    return FALHAS[codigo] ?? (codigo?.startsWith('ERR_CERT') ? 'O certificado HTTPS deste servidor não é confiável, e o pedido não foi enviado.' : `O pedido não deu certo: ${message}`);
}

module.exports = { Rotas };
