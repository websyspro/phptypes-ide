'use strict';
/* global document */

/** Desenhos de 16x16, todos com o mesmo traço; a cor vem do texto. */
const DESENHOS = {
    pasta: 'M1.75 4.25c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H2.75c-.6 0-1-.4-1-1z',
    pastaAberta: 'M1.75 11.75v-7.5c0-.6.4-1 1-1h3.1l1.4 1.6h5c.6 0 1 .4 1 1v1M1.75 11.85l1.7-4.3c.1-.4.5-.7.9-.7h9.5c.5 0 .8.5.7.9l-1.3 4.3c-.1.5-.5.8-1 .8H2.7c-.5 0-.9-.4-.95-1z',
    referencia: 'M2 4.5h6M2 8h11.5M2 11.5h6M10.5 5l3 3-3 3',
    indice: 'M2.5 8.5h11v5h-11zM2.5 11h11M8 8.5v5M8 1.75v4.5M6 4.25l2 2 2-2',
    // a barra do Grid
    primeira: 'M4 3.5v9M12 3.5L7.5 8l4.5 4.5',
    anterior: 'M10.5 3.5L6 8l4.5 4.5',
    ultima: 'M12 3.5v9M4 3.5L8.5 8L4 12.5',
    duplicar: 'M5.5 5.5h8v8h-8zM10.5 2.5h-8v8',
    salvar: 'M8 1.75a6.25 6.25 0 1 1 0 12.5a6.25 6.25 0 0 1 0-12.5zM5 8.25l2 2 4-4.25',
    exportar: 'M3 9v4.5h10V9M8 10V2.5M5 5.5l3-3 3 3',
    soma: 'M11.5 3h-7l4 5-4 5h7',
    // pasta com um selo no canto, um para cada grupo de uma tabela
    grupoDeColunas: 'M7 12.25H2.75c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1V7M9 9h2v5.5H9zM12.75 9h2v5.5h-2z',
    grupoDeChaves: 'M7 12.25H2.75c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1V7M10.25 8.75a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 0 1 0-3.5zM11.5 11.75l3 3M13 13.25l1.25-1.25',
    grupoDeEstrangeiras: 'M7 12.25H2.75c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1V7M9 14.5l5.5-5.5M10.5 9h4v4',
    grupoDeReferencias: 'M7 12.25H2.75c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1V7M14.5 9L9 14.5M9 10.5v4h4',
    grupoDeIndices: 'M7 12.25H2.75c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1V7M9 9.5h6M9 12h6M9 14.5h6',
    grupoDeGatilhos: 'M7 12.25H2.75c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1V7M12.75 8.5L9.75 12h4l-3 3.5',
    novoArquivo: 'M9 1.75H4.25c-.5 0-1 .4-1 1v10.5c0 .5.4 1 1 1h7.5c.5 0 1-.4 1-1V5.5zM9 1.75V5.5h3.75M8 7.5v4M6 9.5h4',
    novaPasta: 'M1.75 4.25c0-.6.4-1 1-1h3.1l1.4 1.6h6c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H2.75c-.6 0-1-.4-1-1zM8 6.75v4M6 8.75h4',
    arquivos: 'M5.5 1.75h4.75L13.25 4.75v6c0 .6-.4 1-1 1H5.5c-.6 0-1-.4-1-1v-8c0-.6.4-1 1-1zM10 1.75V5h3.25M4.5 4.25H3.25c-.6 0-1 .4-1 1v8c0 .6.4 1 1 1h6.5c.6 0 1-.4 1-1v-1.5',
    git: 'M4.75 5.5v5M4.75 2.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM4.75 10.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM11.25 3.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM11.25 6.5c0 2.25-1.5 2.75-3.25 2.75S4.75 9.5 4.75 10.5',
    docker: 'M1.75 8.5h12.5c-.4 3-2.6 4.75-6 4.75S2.1 11.75 1.75 8.5zM3.75 8.5V6.25H6V8.5M6 6.25h2.25V8.5M8.25 6.25h2.25V8.5M6 6.25V4h2.25v2.25',
    rotas: 'M2 5.25h10.5M9.75 2.5l2.75 2.75L9.75 8M14 10.75H3.5M6.25 8L3.5 10.75l2.75 2.75',
    banco: 'M8 2.25c2.75 0 5 .8 5 1.9S10.75 6 8 6S3 5.25 3 4.15s2.25-1.9 5-1.9zM3 4.15v7.7c0 1.1 2.25 1.9 5 1.9s5-.8 5-1.9v-7.7M3 8c0 1.1 2.25 1.9 5 1.9S13 9.1 13 8',
    esquema: 'M8 2.25l5.75 3L8 8.25l-5.75-3zM2.25 8L8 11l5.75-3M2.25 10.75l5.75 3l5.75-3',
    tabela: 'M2.75 3h10.5c.55 0 1 .45 1 1v8c0 .55-.45 1-1 1H2.75c-.55 0-1-.45-1-1V4c0-.55.45-1 1-1zM1.75 6.25h12.5M1.75 9.5h12.5M6.25 6.25V13',
    diagrama: 'M2 2.5h5v3.5H2zM9 10h5v3.5H9zM4.5 6v5.75H9',
    ligacao: 'M6.75 9.25a2.5 2.5 0 0 0 3.55 0l2.2-2.2a2.5 2.5 0 0 0-3.55-3.55L8 4.45M9.25 6.75a2.5 2.5 0 0 0-3.55 0l-2.2 2.2a2.5 2.5 0 0 0 3.55 3.55l.95-.95',
    funcao: 'M10.75 3.25c-2-.75-2.75.4-3 2.25l-.9 5.25c-.3 1.75-1.1 2.6-2.85 2M5 6.75h5',
    engrenagem: 'M8 5.75a2.25 2.25 0 1 1 0 4.5a2.25 2.25 0 0 1 0-4.5zM8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6L5 5M11 11l1.4 1.4M12.4 3.6L11 5M5 11l-1.4 1.4',
    lista: 'M2.75 4h1M6 4h7.25M2.75 8h1M6 8h7.25M2.75 12h1M6 12h7.25',
    script: 'M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5',
    coluna: 'M6 3h4v10H6z',
    chave: 'M5.25 7.5a2.75 2.75 0 1 1 0 5.5a2.75 2.75 0 0 1 0-5.5zM7.25 8.35L12.75 2.85M10.5 5.1l2 2',
    raio: 'M9 1.75L3.5 9H8l-1 5.25L12.5 7H8z',
    conta: 'M8 2.5a2.75 2.75 0 1 1 0 5.5a2.75 2.75 0 0 1 0-5.5zM2.75 13.5c.4-2.4 2.5-3.75 5.25-3.75s4.85 1.35 5.25 3.75',
    trocar: 'M3 5.25h9M9.5 2.75L12 5.25L9.5 7.75M13 10.75H4M6.5 8.25L4 10.75l2.5 2.5',
    // as letras S Q L, e o MERGE: dois caminhos que viram um
    sql: 'M4.5 5.75c-.4-.5-.9-.75-1.5-.75c-.8 0-1.4.6-1.4 1.4c0 1.8 3 1.2 3 3c0 .9-.7 1.6-1.6 1.6c-.7 0-1.2-.3-1.6-.8M8.25 5c1.1 0 1.75 1.2 1.75 3s-.65 3-1.75 3S6.5 9.800 6.5 8s.65-3 1.75-3zM8.75 9.5l1.6 2.25M12 5v6h2.75',
    mesclar: 'M3.5 2.5c0 4 4.5 3.500 4.500 7.500v3.500M12.500 2.500c0 4-4.500 3.500-4.500 7.500M5.750 11.250L8 13.500l2.250-2.250',
    lupa: 'M7 2.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 0 1 0-9zM10.3 10.3l3.2 3.2',
    mais: 'M8 3v10M3 8h10',
    pausar: 'M5.75 3.5v9M10.25 3.5v9',
    lapis: 'M11 2.5l2.5 2.5L6 12.5l-3.25.75L3.5 10zM9.5 4l2.5 2.5',
    lixeira: 'M2.75 4.25h10.5M6.25 4.25v-1.5h3.5v1.5M4.25 4.25l.6 9h6.3l.6-9M6.75 6.5v4.5M9.25 6.5v4.5',
    grafico: 'M2.5 13.5h11M4.5 11.25V8M8 11.25V3.5M11.5 11.25V6',
    pontos: 'M8 3.25h.01M8 8h.01M8 12.75h.01',
    ajustes: 'M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 3a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM6 10a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3z',
    pacote: 'M8 1.75l5.5 3v6.5L8 14.25l-5.5-3v-6.5zM2.5 4.75L8 7.75l5.5-3M8 7.75v6.5M5.2 3.25l5.5 3',
    rodar: 'M5 3v10l8-5z',
    inicio: 'M2.25 7.25L8 2.25l5.75 5M3.75 6.5v7h3v-3.75h2.5v3.75h3v-7',
    terminal: 'M2.25 2.75h11.5v10.5H2.25zM4.75 6l2 2l-2 2M8.25 10.25h3',
    circulo: 'M8 14.5a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13z',
    feito: 'M8 14.5a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13zM5.2 8.2l2 2l3.8-4',
    estrela: 'M8 2l1.8 3.8l4.1.5l-3 2.9l.8 4.1L8 11.3l-3.7 2l.8-4.1l-3-2.9l4.1-.5z',
    baixar: 'M8 2.5v8M4.8 7.3L8 10.5l3.2-3.2M2.5 11v2.5h11V11',
    publicar: 'M8 10.5V2.5M4.8 5.7L8 2.5l3.2 3.2M2.5 10.5v3h11v-3',
    parar: 'M4 4h8v8H4z',
    nuvem: 'M4.75 12.25a3 3 0 0 1-.4-5.97a3.9 3.9 0 0 1 7.5.75a2.65 2.65 0 0 1-.35 5.22zM8 10.5V7.25M6.6 8.6L8 7.2l1.4 1.4',
    copiar: 'M6 5.25h6.5c.5 0 .75.25.75.75v6.5c0 .5-.25.75-.75.75H6c-.5 0-.75-.25-.75-.75V6c0-.5.25-.75.75-.75zM10.75 5.25V3.5c0-.5-.25-.75-.75-.75H3.5c-.5 0-.75.25-.75.75V10c0 .5.25.75.75.75h1.75',
    cadeado: 'M4 7.25h8c.4 0 .75.35.75.75v4.5c0 .4-.35.75-.75.75H4c-.4 0-.75-.35-.75-.75V8c0-.4.35-.75.75-.75zM5.25 7.25V5a2.75 2.75 0 0 1 5.5 0v2.25',
    codigo: 'M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5',
    olho: 'M1.75 8S4 3.75 8 3.75S14.25 8 14.25 8S12 12.25 8 12.25S1.75 8 1.75 8zM8 6.25a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 0 1 0-3.5',
    voltar: 'M10 3.5L5.5 8L10 12.5',
    recarregar: 'M13 8a5 5 0 1 1-1.6-3.7M13.25 2.25v2.9h-2.9',
    paraTras: 'M13 8H3.5M7 4.5L3.5 8L7 11.5',
    paraFrente: 'M3 8h9.5M9 4.5L12.5 8L9 11.5',
    externo: 'M9.25 2.75h4v4M13 3L7.75 8.25M11.5 9.5v3c0 .5-.25.75-.75.75h-7c-.5 0-.75-.25-.75-.75v-7c0-.5.25-.75.75-.75h3',
    celular: 'M5.5 1.75h5c.55 0 1 .45 1 1v10.5c0 .55-.45 1-1 1h-5c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1zM7.25 12h1.5',
    computador: 'M2.75 2.75h10.5c.55 0 1 .45 1 1v6c0 .55-.45 1-1 1H2.75c-.55 0-1-.45-1-1v-6c0-.55.45-1 1-1zM8 10.75v2.5M5.25 13.25h5.5',
    girar: 'M5.25 6.25h5.5c.55 0 1 .45 1 1v5.5c0 .55-.45 1-1 1h-5.5c-.55 0-1-.45-1-1v-5.5c0-.55.45-1 1-1zM6.5 3.25h4.25c1.5 0 2.75 1 2.75 2.5M8 1.5L6.25 3.25L8 5',
    fechar: 'M4 4l8 8M12 4l-8 8',
    lado: 'M6 3.5L10.5 8L6 12.5',
    baixo: 'M3.5 6l4.5 4.5L12.5 6',
    cima: 'M3.5 10L8 5.5l4.5 4.5',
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
    tphp: ['T', 'verde'], php: ['P', 'lilas'], js: ['J', 'amarelo'], mjs: ['J', 'amarelo'], ts: ['T', 'azul'], mts: ['T', 'azul'], tsx: ['T', 'azul'], jsx: ['J', 'amarelo'], cjs: ['J', 'amarelo'],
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
