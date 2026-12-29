'use strict';

// O código que faz o mesmo pedido fora da IDE.

const doShell = (texto) => `'${texto.replaceAll("'", "'\\''")}'`;
const doPhp = (texto) => `'${texto.replace(/[\\']/g, '\\$&')}'`;
const doJs = (texto) => `'${JSON.stringify(texto).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;

/**
 * @typedef {{ metodo: string, url: string, cabecalhos: string[][], corpo?: string, arquivo?: string, partes?: { nome: string, tipo: string, valor: string }[] }} Pedido
 */
const ESCRITORES = {
    /** @param {Pedido} p */
    curl({ metodo, url, cabecalhos, corpo, arquivo, partes }) {
        const linhas = [`curl --location ${doShell(url)}`];
        metodo === 'HEAD' ? linhas.push('--head') : metodo !== 'GET' && linhas.push(`--request ${metodo}`);
        linhas.push(...cabecalhos.map(([nome, valor]) => `--header ${doShell(`${nome}: ${valor}`)}`));
        corpo && linhas.push(`--data-raw ${doShell(corpo)}`); // o --data comum leria um arquivo se o corpo começasse com @
        arquivo && linhas.push(`--data-binary ${doShell(`@${arquivo}`)}`);
        linhas.push(...(partes ?? []).map((p) => (p.tipo === 'arquivo' ? `--form ${doShell(`${p.nome}=@"${p.valor}"`)}` : `--form-string ${doShell(`${p.nome}=${p.valor}`)}`)));
        return linhas.join(' \\\n  ');
    },

    /** @param {Pedido} p */
    javascript({ metodo, url, cabecalhos, corpo, arquivo, partes }) {
        const antes = [];
        const opcoes = [`method: ${doJs(metodo)},`];
        cabecalhos.length && opcoes.push('headers: {', ...cabecalhos.map(([nome, valor]) => `  ${doJs(nome)}: ${doJs(valor)},`), '},');
        if (arquivo || partes?.some((p) => p.tipo === 'arquivo')) {
            antes.push("import { openAsBlob } from 'node:fs';", '');
        }
        if (partes) {
            antes.push('const dados = new FormData();', ...partes.map((p) => (p.tipo === 'arquivo'
                ? `dados.append(${doJs(p.nome)}, await openAsBlob(${doJs(p.valor)}), ${doJs(p.valor.split(/[\\/]/).pop())});`
                : `dados.append(${doJs(p.nome)}, ${doJs(p.valor)});`)), '');
            opcoes.push('body: dados,');
        } else if (arquivo) {
            opcoes.push(`body: await openAsBlob(${doJs(arquivo)}),`);
        } else if (corpo) {
            opcoes.push(`body: ${doJs(corpo)},`);
        }
        return [...antes, `const resposta = await fetch(${doJs(url)}, {`, ...opcoes.map((l) => `  ${l}`), '});', '', 'console.log(await resposta.text());'].join('\n');
    },

    /** @param {Pedido} p */
    php({ metodo, url, cabecalhos, corpo, arquivo, partes }) {
        const opcoes = [`CURLOPT_URL => ${doPhp(url)},`, 'CURLOPT_RETURNTRANSFER => true,', 'CURLOPT_FOLLOWLOCATION => true,'];
        metodo === 'HEAD' ? opcoes.push('CURLOPT_NOBODY => true,') : metodo !== 'GET' && opcoes.push(`CURLOPT_CUSTOMREQUEST => ${doPhp(metodo)},`);
        cabecalhos.length && opcoes.push('CURLOPT_HTTPHEADER => [', ...cabecalhos.map(([nome, valor]) => `    ${doPhp(`${nome}: ${valor}`)},`), '],');
        if (partes) {
            opcoes.push('CURLOPT_POSTFIELDS => [', ...partes.map((p) => `    ${doPhp(p.nome)} => ${p.tipo === 'arquivo' ? `new CURLFile(${doPhp(p.valor)})` : doPhp(p.valor)},`), '],');
        } else if (arquivo) {
            opcoes.push(`CURLOPT_POSTFIELDS => file_get_contents(${doPhp(arquivo)}),`);
        } else if (corpo) {
            opcoes.push(`CURLOPT_POSTFIELDS => ${doPhp(corpo)},`);
        }
        return ['<?php', '', '$curl = curl_init();', '', 'curl_setopt_array($curl, [', ...opcoes.map((l) => `    ${l}`), ']);', '', 'echo curl_exec($curl);'].join('\n');
    },
};

module.exports = { ESCRITORES };
