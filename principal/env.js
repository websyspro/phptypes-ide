'use strict';

const fs = require('fs');
const path = require('path');

const NOME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ESCAPES = { n: '\n', r: '\r', t: '\t' };

/** @returns {{ nome: string, valor: string }[]} as variáveis de um .env, na ordem dele */
function lerEnv(texto) {
    const achadas = texto.replace(/^\ufeff/, '').matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=[ \t]*(?:"((?:[^"\\]|\\[^])*)"|'([^']*)'|([^\r\n]*))/gm);
    return [...achadas].map(([, nome, duplas, simples, solto]) => ({
        nome,
        valor: duplas?.replace(/\\([^])/g, (_, c) => ESCAPES[c] ?? c) ?? simples ?? solto.replace(/(?:^|\s+)#.*$/, '').trim(),
    }));
}

/** @param {{ nome: string, valor: string }[]} variaveis */
const escreverEnv = (variaveis) => variaveis.map(({ nome, valor }) => `${nome}=${comAspas(valor)}\n`).join('');

/** As aspas só entram quando o valor precisa. */
function comAspas(valor) {
    return /^[\w./:@%+,=?&~-]*$/.test(valor)
        ? valor
        : `"${valor.replace(/[\\"$]/g, '\\$&').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`;
}

/** Deixa os .env fora do Git, menos o de exemplo, que só tem os nomes. O resto do .gitignore fica como está. */
function ignorarEnv(pasta) {
    const caminho = path.join(pasta, '.gitignore');
    const antes = fs.existsSync(caminho) ? fs.readFileSync(caminho, 'utf8') : '';
    const linhas = antes.split(/\r?\n/).map((l) => l.trim());
    const faltam = ['.env', '.env.*'].filter((l) => !linhas.includes(l));
    if (faltam.length === 0) {
        return;
    }
    const quebra = antes.includes('\r\n') ? '\r\n' : '\n';
    const separador = antes === '' || antes.endsWith('\n') ? '' : quebra;
    fs.writeFileSync(caminho, antes + separador + [...faltam, '!.env.example', ''].join(quebra)); // a exceção vale só depois da regra
}

module.exports = { NOME, ignorarEnv, lerEnv, escreverEnv };
