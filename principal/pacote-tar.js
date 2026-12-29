'use strict';

// Um tar feito enquanto é lido, para o `docker cp -`: assim a IDE sabe quanto já foi, o que o docker cp não conta.

const fs = require('fs');
const path = require('path');

const BLOCO = 512;
const MAIOR_NO_CABECALHO = 0o77777777777; // 8 GB; acima disso, o tamanho vai no cabeçalho estendido

/**
 * @param {string[]} arquivos
 * @param {(feito: number, total: number) => void} aoAndar bytes dos arquivos, sem contar o que é do tar
 */
async function* pacoteTar(arquivos, aoAndar) {
    const itens = arquivos.map((caminho) => ({ caminho, nome: path.basename(caminho), info: fs.statSync(caminho) }));
    const total = itens.reduce((soma, { info }) => soma + info.size, 0);
    let feito = 0;
    for (const { caminho, nome, info } of itens) {
        const quando = Math.floor(info.mtimeMs / 1000);
        // o nome sempre vai no cabeçalho estendido, que aceita acentos e nomes compridos
        const extra = Buffer.from(registro('path', nome) + (info.size > MAIOR_NO_CABECALHO ? registro('size', info.size) : ''));
        yield cabecalho('estendido', extra.length, 'x', quando);
        yield extra;
        yield sobra(extra.length);
        yield cabecalho('arquivo', info.size > MAIOR_NO_CABECALHO ? 0 : info.size, '0', quando);
        let lido = 0;
        if (info.size > 0) {
            for await (const pedaco of fs.createReadStream(caminho, { end: info.size - 1 })) {
                lido += pedaco.length;
                feito += pedaco.length;
                yield pedaco;
                aoAndar(feito, total);
            }
        }
        if (lido !== info.size) {
            throw new Error(`O arquivo ${nome} mudou durante o envio. Envie de novo.`);
        }
        yield sobra(info.size);
    }
    yield Buffer.alloc(BLOCO * 2); // o fim do tar
}

/** "tamanho chave=valor\n", em que o tamanho conta os próprios algarismos. */
function registro(chave, valor) {
    const resto = ` ${chave}=${valor}\n`;
    let tamanho = Buffer.byteLength(resto);
    while (String(tamanho).length + Buffer.byteLength(resto) !== tamanho) {
        tamanho = String(tamanho).length + Buffer.byteLength(resto);
    }
    return `${tamanho}${resto}`;
}

const sobra = (tamanho) => Buffer.alloc((BLOCO - (tamanho % BLOCO)) % BLOCO);

function cabecalho(nome, tamanho, tipo, quando) {
    const c = Buffer.alloc(BLOCO);
    const numero = (valor, inicio, largura) => c.write(valor.toString(8).padStart(largura - 1, '0'), inicio);
    c.write(nome, 0);
    numero(0o644, 100, 8);
    numero(0, 108, 8);
    numero(0, 116, 8);
    numero(tamanho, 124, 12);
    numero(quando, 136, 12);
    c.fill(' ', 148, 156); // a soma é feita com o campo dela em branco
    c.write(tipo, 156);
    c.write('ustar\u000000', 257);
    c.write(`${c.reduce((soma, b) => soma + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return c;
}

module.exports = { pacoteTar };
