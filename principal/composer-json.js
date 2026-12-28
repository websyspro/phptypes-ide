'use strict';

const fs = require('fs');
const path = require('path');

const NOME = /^[a-z0-9]+(?:[_.-]+[a-z0-9]+)*\/[a-z0-9]+(?:[_.-]+[a-z0-9]+)*$/;

function lerComposer(pasta) {
    const caminho = path.join(pasta, 'composer.json');
    if (!fs.existsSync(caminho)) {
        return { texto: '', dados: {} };
    }
    const texto = fs.readFileSync(caminho, 'utf8').replace(/^\ufeff/, '');
    try {
        return { texto, dados: JSON.parse(texto) };
    } catch (e) {
        throw new Error(`O composer.json tem um erro: ${e.message}`);
    }
}

/** Muda só o que é preciso, com o recuo que o arquivo já usa. Um valor undefined tira o campo. */
function mudarComposer(pasta, mudancas) {
    const { texto, dados } = lerComposer(pasta);
    if (Object.entries(mudancas).every(([chave, valor]) => dados[chave] === valor)) {
        return;
    }
    const recuo = /^([ \t]+)"/m.exec(texto)?.[1] ?? '    ';
    const quebra = texto.includes('\r\n') ? '\r\n' : '\n';
    const novo = JSON.stringify({ ...mudancas, ...dados, ...mudancas }, null, recuo) + '\n';
    fs.writeFileSync(path.join(pasta, 'composer.json'), novo.replaceAll('\n', quebra));
}

module.exports = { NOME, lerComposer, mudarComposer };
