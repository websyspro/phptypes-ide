'use strict';
/* global document */

/** Desenhos de 16x16, todos com o mesmo traço; a cor vem do texto. */
const DESENHOS = {
    pasta: 'M1.75 4.25c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H2.75c-.6 0-1-.4-1-1z',
    pastaAberta: 'M1.75 11.75v-7.5c0-.6.4-1 1-1h3.1l1.4 1.6h5c.6 0 1 .4 1 1v1M1.75 11.85l1.7-4.3c.1-.4.5-.7.9-.7h9.5c.5 0 .8.5.7.9l-1.3 4.3c-.1.5-.5.8-1 .8H2.7c-.5 0-.9-.4-.95-1z',
    novoArquivo: 'M9 1.75H4.25c-.5 0-1 .4-1 1v10.5c0 .5.4 1 1 1h7.5c.5 0 1-.4 1-1V5.5zM9 1.75V5.5h3.75M8 7.5v4M6 9.5h4',
    novaPasta: 'M1.75 4.25c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H2.75c-.6 0-1-.4-1-1zM8 6.75v4M6 8.75h4',
    arquivos: 'M5.5 1.75h4.75L13.25 4.75v6c0 .6-.4 1-1 1H5.5c-.6 0-1-.4-1-1v-8c0-.6.4-1 1-1zM10 1.75V5h3.25M4.5 4.25H3.25c-.6 0-1 .4-1 1v8c0 .6.4 1 1 1h6.5c.6 0 1-.4 1-1v-1.5',
    trocar: 'M3 5.25h9M9.5 2.75L12 5.25L9.5 7.75M13 10.75H4M6.5 8.25L4 10.75l2.5 2.5',
    lupa: 'M7 2.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 0 1 0-9zM10.3 10.3l3.2 3.2',
    mais: 'M8 3v10M3 8h10',
    ajustes: 'M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 3a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM6 10a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3z',
    pacote: 'M8 1.75l5.5 3v6.5L8 14.25l-5.5-3v-6.5zM2.5 4.75L8 7.75l5.5-3M8 7.75v6.5M5.2 3.25l5.5 3',
    rodar: 'M5 3v10l8-5z',
    publicar: 'M8 10.5V2.5M4.8 5.7L8 2.5l3.2 3.2M2.5 10.5v3h11v-3',
    parar: 'M4 4h8v8H4z',
    lado: 'M6 3.5L10.5 8L6 12.5',
    baixo: 'M3.5 6l4.5 4.5L12.5 6',
};

function icone(nome) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('desenho');
    const traco = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    traco.setAttribute('d', DESENHOS[nome]);
    svg.append(traco);
    return svg;
}

/** Letra e cor de cada tipo de arquivo. */
const SELOS = {
    tphp: ['T', 'verde'], php: ['P', 'lilas'], js: ['J', 'amarelo'], mjs: ['J', 'amarelo'], ts: ['T', 'azul'],
    json: ['{}', 'amarelo'], lock: ['{}', 'cinza'], css: ['#', 'azul'], scss: ['#', 'rosa'], html: ['<>', 'laranja'],
    htm: ['<>', 'laranja'], md: ['M', 'azul'], sql: ['S', 'rosa'], xml: ['<>', 'cinza'], yml: ['Y', 'rosa'], yaml: ['Y', 'rosa'],
    env: ['=', 'amarelo'], ini: ['=', 'cinza'],
};

function selo(arquivo) {
    const [letra, cor] = SELOS[arquivo.split('.').pop().toLowerCase()] ?? ['·', 'cinza'];
    const e = document.createElement('i');
    e.className = `selo ${cor}`;
    e.textContent = letra;
    e.setAttribute('aria-hidden', 'true');
    return e;
}

/** <span data-icone="pasta"> no HTML vira o desenho. */
for (const e of document.querySelectorAll('[data-icone]')) {
    e.replaceWith(icone(e.dataset.icone));
}
