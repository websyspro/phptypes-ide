/* global DESENHOS, mostrarAviso, abrirMenuEm, opcao, fecharMenu, ponte, $, criar, tentar, icone, deixarSo, desenharAbas, conexaoDe, nomeDaTabela, abrirTabela, voltarDosBancos */

// O diagrama: as tabelas e, entre elas, as chaves estrangeiras. Clicar numa tabela abre o Grid dela.

const diagramas = new Map(); // chave => { chave, id, base, tabela, dados, posicoes, zoom, rolagem }
let diagramaAberto = null;
let diagramasNovos = 0;

const CAIXA = { largura: 240, titulo: 30, linha: 20, entreColunas: 90, entreLinhas: 28, alto: 1400 };
const alturaDaCaixa = ({ colunas }) => CAIXA.titulo + colunas.length * CAIXA.linha + 6;

/** Sem tabela, o banco inteiro; com ela, ela e as que se ligam direto. */
function abrirDiagrama(id, base, tabela = null) {
    const igual = [...diagramas.values()].find((d) => d.id === id && d.base === base && d.tabela?.nome === tabela?.nome && d.tabela?.esquema === tabela?.esquema);
    const aba = igual ?? { chave: `diagrama-${++diagramasNovos}`, id, base, tabela, dados: null, posicoes: new Map(), zoom: 1, rolagem: [0, 0] };
    diagramas.set(aba.chave, aba);
    mostrarDiagrama(true, aba);
    return igual ? null : lerDiagrama(aba);
}

/** A tabela de um nome que veio numa chave: com ou sem esquema, com ou sem aspas. */
function acharNoDiagrama(tabelas, nome) {
    const limpo = String(nome).replace(/["`[\]]/g, '').toLowerCase();
    return tabelas.find((t) => nomeDaTabela(t).toLowerCase() === limpo) ?? tabelas.find((t) => `${t.esquema}.${t.nome}`.toLowerCase() === limpo);
}

/** Poucas de cada vez: um banco grande não recebe centenas de consultas juntas. */
async function emLotes(itens, fazer) {
    for (let i = 0; i < itens.length; i += 6) {
        await Promise.all(itens.slice(i, i + 6).map(fazer));
    }
}

async function lerDiagrama(aba) {
    const leitura = aba.leitura = Symbol('leitura');
    aba.dados = null;
    aba.lidas = '';
    desenharDiagrama();
    try {
        let tabelas = (await ponte.tabelasDaBase(aba.id, aba.base)).filter((t) => t.tipo !== 'visao');
        if (aba.tabela) {
            const [para, de] = await Promise.all([ponte.estrangeirasDaTabela(aba.id, aba.base, aba.tabela), ponte.referenciasDaTabela(aba.id, aba.base, aba.tabela)]);
            const vizinhas = new Set([...para.map((c) => c.alvo), ...de.map((c) => c.tabela)].map((nome) => acharNoDiagrama(tabelas, nome)));
            tabelas = tabelas.filter((t) => vizinhas.has(t) || (t.nome === aba.tabela.nome && t.esquema === aba.tabela.esquema));
        }
        const lidas = new Map();
        await emLotes(tabelas, async (t) => {
            const [colunas, estrangeiras] = await Promise.all([ponte.colunasDaTabela(aba.id, aba.base, t), ponte.estrangeirasDaTabela(aba.id, aba.base, t).catch(() => [])]);
            lidas.set(t, { colunas, estrangeiras });
            if (aba.leitura === leitura) {
                aba.lidas = `${lidas.size} de ${tabelas.length}`;
                aba === diagramaAberto && desenharDiagrama();
            }
        });
        if (aba.leitura !== leitura) {
            return;
        }
        const caixas = tabelas.map((tabela) => ({ tabela, nome: nomeDaTabela(tabela), ...lidas.get(tabela) }));
        const ligacoes = caixas.flatMap((de) => de.estrangeiras.map((chave) => {
            const para = acharNoDiagrama(tabelas, chave.alvo);
            return para && { de, para: caixas[tabelas.indexOf(para)], chave };
        }).filter(Boolean));
        aba.dados = { caixas, ligacoes };
    } catch (e) {
        aba.dados = { erro: e.message };
    }
    aba.posicoes.clear();
    aba === diagramaAberto && desenharDiagrama();
}

/**
 * Da esquerda para a direita: primeiro as que só são apontadas, depois quem aponta para elas.
 * As sem nenhuma ligação vão juntas, embaixo.
 */
function arrumar({ caixas, ligacoes }) {
    const posicoes = new Map();
    const paisDe = new Map(caixas.map((c) => [c, ligacoes.filter((l) => l.de === c && l.para !== c).map((l) => l.para)]));
    const niveis = new Map();
    const nivel = (c, caminho = new Set()) => {
        if (!niveis.has(c)) {
            caminho.add(c);
            const pais = paisDe.get(c).filter((p) => !caminho.has(p)); // chaves em círculo não voltam
            niveis.set(c, pais.length ? 1 + Math.max(...pais.map((p) => nivel(p, caminho))) : 0);
            caminho.delete(c);
        }
        return niveis.get(c);
    };
    const ligadas = caixas.filter((c) => ligacoes.some((l) => l.de === c || l.para === c));
    ligadas.forEach((c) => nivel(c));
    let x = 24;
    let fundo = 24;
    const porEmColunas = (grupo) => {
        let y = 24;
        for (const caixa of grupo) {
            if (y > 24 && y + alturaDaCaixa(caixa) > CAIXA.alto) { // nível comprido demais: continua ao lado
                x += CAIXA.largura + CAIXA.entreColunas;
                y = 24;
            }
            posicoes.set(caixa.nome, { x, y });
            y += alturaDaCaixa(caixa) + CAIXA.entreLinhas;
            fundo = Math.max(fundo, y);
        }
        x += CAIXA.largura + CAIXA.entreColunas;
    };
    const altura = (c) => { // perto de quem ela aponta, para as linhas se cruzarem menos
        const ys = paisDe.get(c).map((p) => posicoes.get(p.nome)?.y).filter((y) => y !== undefined);
        return ys.length ? ys.reduce((a, b) => a + b) / ys.length : Infinity;
    };
    for (let n = 0; n <= Math.max(-1, ...niveis.values()); n++) {
        porEmColunas(ligadas.filter((c) => niveis.get(c) === n).sort((a, b) => altura(a) - altura(b) || a.nome.localeCompare(b.nome)));
    }
    const soltas = caixas.filter((c) => !ligadas.includes(c));
    const porLinha = Math.max(4, Math.round((x - 24) / (CAIXA.largura + CAIXA.entreLinhas)));
    let y = fundo;
    for (let i = 0; i < soltas.length; i += porLinha) {
        const linha = soltas.slice(i, i + porLinha);
        linha.forEach((caixa, k) => posicoes.set(caixa.nome, { x: 24 + k * (CAIXA.largura + CAIXA.entreLinhas), y }));
        y += Math.max(...linha.map(alturaDaCaixa)) + CAIXA.entreLinhas;
    }
    return posicoes;
}

const noSvg = (tipo, atributos) => {
    const no = document.createElementNS('http://www.w3.org/2000/svg', tipo);
    Object.entries(atributos).forEach(([nome, valor]) => no.setAttribute(nome, valor));
    return no;
};

/** Da linha da chave, em quem aponta, até a coluna apontada. */
function caminhoDaLigacao({ de, para, chave }, posicoes) {
    const linhaDe = (caixa, coluna) => CAIXA.titulo + Math.max(0, caixa.colunas.findIndex((c) => c.nome === coluna)) * CAIXA.linha + CAIXA.linha / 2;
    const [a, b] = [posicoes.get(de.nome), posicoes.get(para.nome)];
    const [ya, yb] = [a.y + linhaDe(de, chave.colunas[0]), b.y + linhaDe(para, chave.colunasDoAlvo[0])];
    const aEsquerda = b.x + CAIXA.largura < a.x; // a apontada está toda à esquerda
    const aDireita = a.x + CAIXA.largura < b.x;
    const xa = aEsquerda ? a.x : a.x + CAIXA.largura;
    const xb = aDireita ? b.x : b.x + CAIXA.largura;
    const curva = Math.max(40, Math.abs(xb - xa) / 2);
    return `M ${xa} ${ya} C ${xa + (aEsquerda ? -curva : curva)} ${ya}, ${xb + (aDireita ? -curva : curva)} ${yb}, ${xb} ${yb}`;
}

function caixaDoDiagrama(aba, caixa) {
    const estrangeiras = new Set(caixa.estrangeiras.flatMap((e) => e.colunas));
    const el = criar('div', { className: 'caixa', tabIndex: 0, title: 'Clique abre os dados; arraste para mover' },
        criar('header', {}, icone('tabela'), criar('b', { textContent: caixa.nome })),
        ...caixa.colunas.map((c) => criar('p', { className: c.chave ? 'primaria' : estrangeiras.has(c.nome) ? 'estrangeira' : '' },
            icone(c.chave ? 'chave' : estrangeiras.has(c.nome) ? 'ligacao' : 'coluna'), criar('span', { textContent: c.nome }),
            criar('small', { textContent: c.tipo.replace(/\s*\([^)]*\)/g, '').toLowerCase() }))));
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `Tabela ${caixa.nome}`);
    el.classList.toggle('escolhida', aba.tabela?.nome === caixa.tabela.nome && aba.tabela?.esquema === caixa.tabela.esquema);
    el.onkeydown = (e) => { e.key === 'Enter' && tentar(() => abrirTabela(aba.id, aba.base, caixa.tabela)); };
    return el;
}

function desenharDiagrama() {
    const aba = diagramaAberto;
    if (!aba || $('diagrama-pagina').hidden) {
        return;
    }
    $('diagrama-titulo').textContent = aba.tabela ? `Diagrama · ${nomeDaTabela(aba.tabela)}` : 'Diagrama';
    $('diagrama-onde').textContent = [conexaoDe(aba.id)?.nome, aba.base].filter(Boolean).join(' · ');
    $('diagrama-zoom').textContent = `${Math.round(aba.zoom * 100)}%`;
    const area = $('diagrama-area');
    const nota = !aba.dados ? `Lendo as tabelas… ${aba.lidas}` : aba.dados.erro ?? (aba.dados.caixas.length === 0 ? 'Nenhuma tabela aqui.' : '');
    if (nota) {
        area.replaceChildren(criar('p', { className: aba.dados?.erro ? 'com-erro' : '', textContent: nota }));
        return;
    }
    const { caixas, ligacoes } = aba.dados;
    aba.posicoes.size || (aba.posicoes = arrumar(aba.dados));
    const tela = criar('div', { id: 'diagrama-desenho' });
    const linhas = noSvg('svg', { 'aria-hidden': 'true' });
    const seta = noSvg('marker', { id: 'ponta-da-chave', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '10', markerHeight: '10', markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
    seta.append(noSvg('path', { d: 'M0 0L10 5L0 10z' }));
    const defs = noSvg('defs', {});
    defs.append(seta);
    linhas.append(defs);
    const caminhos = ligacoes.map((ligacao) => {
        const caminho = noSvg('path', { class: 'ligacao-do-diagrama', 'marker-end': 'url(#ponta-da-chave)' });
        const dica = noSvg('title', {});
        dica.textContent = `${ligacao.de.nome}(${ligacao.chave.colunas.join(', ')}) → ${ligacao.para.nome}(${ligacao.chave.colunasDoAlvo.join(', ')})`;
        caminho.append(dica);
        linhas.append(caminho);
        return { ligacao, caminho };
    });
    const nos = new Map(caixas.map((caixa) => [caixa, caixaDoDiagrama(aba, caixa)]));
    const posicionar = () => {
        let [largura, altura] = [0, 0];
        for (const [caixa, el] of nos) {
            const { x, y } = aba.posicoes.get(caixa.nome);
            Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
            [largura, altura] = [Math.max(largura, x + CAIXA.largura + 60), Math.max(altura, y + alturaDaCaixa(caixa) + 60)];
        }
        caminhos.forEach(({ ligacao, caminho }) => caminho.setAttribute('d', caminhoDaLigacao(ligacao, aba.posicoes)));
        linhas.setAttribute('width', largura);
        linhas.setAttribute('height', altura);
        Object.assign(tela.style, { width: `${largura}px`, height: `${altura}px`, zoom: aba.zoom });
    };
    for (const [caixa, el] of nos) {
        const acender = (sim) => caminhos.forEach(({ ligacao, caminho }) => (ligacao.de === caixa || ligacao.para === caixa) && caminho.classList.toggle('acesa', sim));
        el.onpointerenter = () => acender(true);
        el.onpointerleave = () => acender(false);
        // arrastar move a caixa; soltar sem ter andado é o clique que abre o Grid
        el.onpointerdown = (e) => {
            if (e.button !== 0) {
                return;
            }
            const de = { ...aba.posicoes.get(caixa.nome) };
            let andou = false;
            el.setPointerCapture(e.pointerId);
            el.onpointermove = (m) => {
                const [dx, dy] = [m.clientX - e.clientX, m.clientY - e.clientY];
                andou ||= Math.hypot(dx, dy) > 4;
                if (andou) {
                    aba.posicoes.set(caixa.nome, { x: Math.max(0, Math.round(de.x + dx / aba.zoom)), y: Math.max(0, Math.round(de.y + dy / aba.zoom)) });
                    posicionar();
                }
            };
            el.onpointerup = () => {
                el.onpointermove = el.onpointerup = null;
                andou || tentar(() => abrirTabela(aba.id, aba.base, caixa.tabela));
            };
        };
    }
    tela.append(linhas, ...nos.values());
    posicionar();
    area.replaceChildren(tela);
    area.scrollTo(...aba.rolagem);
}

function ampliar(zoom) {
    const aba = diagramaAberto;
    aba.zoom = Math.min(Math.max(Math.round(zoom * 10) / 10, 0.3), 2);
    $('diagrama-zoom').textContent = `${Math.round(aba.zoom * 100)}%`;
    $('diagrama-desenho') && ($('diagrama-desenho').style.zoom = aba.zoom);
}

function mostrarDiagrama(mostrar = true, aba = diagramaAberto) {
    mostrar && deixarSo('diagrama-pagina');
    $('diagrama-pagina').hidden = !mostrar;
    if (mostrar) {
        diagramaAberto = aba;
        desenharDiagrama();
    }
    desenharAbas();
}

function fecharDiagrama(aba) {
    const naFrente = !$('diagrama-pagina').hidden && aba === diagramaAberto;
    diagramas.delete(aba.chave);
    aba.leitura = null;
    diagramaAberto = aba === diagramaAberto ? [...diagramas.values()].at(-1) ?? null : diagramaAberto;
    if (naFrente && diagramaAberto) {
        mostrarDiagrama();
        return;
    }
    naFrente && mostrarDiagrama(false);
    desenharAbas();
    naFrente && voltarDosBancos();
}

/** Como as de tabela, dividem a mesma página. */
const abasDosDiagramas = () => [...diagramas.values()].map((a) => ({ id: a === diagramaAberto ? 'diagrama-pagina' : a.chave,
    nome: `Diagrama · ${a.tabela ? nomeDaTabela(a.tabela) : a.base || conexaoDe(a.id)?.nome}`, desenho: 'diagrama', mostrar: () => mostrarDiagrama(true, a), fechar: () => fecharDiagrama(a) }));

const fecharDiagramasDe = (id) => [...diagramas.values()].filter((a) => a.id === id).forEach(fecharDiagrama);

// ---------- Exportar ----------

const TECLAS_DO_DIAGRAMA = { png: 'Alt+Shift+P', svg: 'Alt+Shift+V', pdf: 'Alt+Shift+F' };

/** O desenho inteiro como um SVG que se basta: as caixas onde estão, as ligações e as cores da IDE. */
function svgDoDiagrama(aba) {
    const { caixas, ligacoes } = aba.dados;
    const cor = (nome) => getComputedStyle(document.documentElement).getPropertyValue(`--${nome}`).trim();
    const texto = (valor) => String(valor).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const cortar = (valor, letras) => texto(valor.length > letras ? `${valor.slice(0, Math.max(1, letras - 1))}…` : valor);
    const desenho = (nome, x, y, tinta) => `<path transform="translate(${x} ${y}) scale(.8125)" d="${DESENHOS[nome]}" fill="none" stroke="${tinta}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    let [largura, altura] = [0, 0];
    const desenhadas = caixas.map((caixa) => {
        const { x, y } = aba.posicoes.get(caixa.nome);
        const alta = alturaDaCaixa(caixa);
        [largura, altura] = [Math.max(largura, x + CAIXA.largura + 24), Math.max(altura, y + alta + 24)];
        const estrangeiras = new Set(caixa.estrangeiras.flatMap((e) => e.colunas));
        const colunas = caixa.colunas.map((coluna, i) => {
            const meio = y + CAIXA.titulo + i * CAIXA.linha + CAIXA.linha / 2;
            const tipo = coluna.tipo.replace(/\s*\([^)]*\)/g, '').toLowerCase().slice(0, 14);
            const [icone, tinta] = coluna.chave ? ['chave', '#e5c07b'] : estrangeiras.has(coluna.nome) ? ['ligacao', cor('verde')] : ['coluna', cor('fraco')];
            const cabe = Math.floor((CAIXA.largura - 44 - tipo.length * 6.6) / 6.6);
            return `${desenho(icone, x + 8, meio - 6.5, tinta)}<text x="${x + 27}" y="${meio + 4}">${cortar(coluna.nome, cabe)}</text><text x="${x + CAIXA.largura - 8}" y="${meio + 4}" text-anchor="end" fill="${cor('fraco')}">${texto(tipo)}</text>`;
        }).join('');
        const marcada = aba.tabela?.nome === caixa.tabela.nome && aba.tabela?.esquema === caixa.tabela.esquema;
        return `<rect x="${x + 0.5}" y="${y + 0.5}" width="${CAIXA.largura - 1}" height="${alta - 1}" rx="8" fill="${cor('barra')}" stroke="${cor(marcada ? 'verde' : 'contorno')}"/>`
            + `<line x1="${x}" x2="${x + CAIXA.largura}" y1="${y + CAIXA.titulo - 0.5}" y2="${y + CAIXA.titulo - 0.5}" stroke="${cor('linha')}"/>`
            + `${desenho('tabela', x + 8, y + 8, cor('fraco'))}<text x="${x + 27}" y="${y + 19}" font-family="Segoe UI, sans-serif" font-size="13" font-weight="600">${cortar(caixa.nome, 28)}</text>${colunas}`;
    }).join('');
    const linhas = ligacoes.map((ligacao) => `<path d="${caminhoDaLigacao(ligacao, aba.posicoes)}" fill="none" stroke="${cor('contorno')}" stroke-width="1.4" marker-end="url(#ponta)"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}" font-family="Cascadia Code, Consolas, monospace" font-size="12" fill="${cor('texto')}">`
        + `<defs><marker id="ponta" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${cor('contorno')}"/></marker></defs>`
        + `<rect width="100%" height="100%" fill="${cor('fundo')}"/>${linhas}${desenhadas}</svg>`;
}

/** Desenha o SVG em dobro, para a imagem ficar nítida; um diagrama enorme encolhe até caber no canvas. */
async function pngDoSvg(svg) {
    const imagem = new Image();
    imagem.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await imagem.decode();
    const vezes = Math.min(2, 16000 / Math.max(imagem.width, imagem.height), Math.sqrt(120e6 / (imagem.width * imagem.height)));
    const tela = Object.assign(document.createElement('canvas'), { width: Math.round(imagem.width * vezes), height: Math.round(imagem.height * vezes) });
    tela.getContext('2d').drawImage(imagem, 0, 0, tela.width, tela.height);
    const bolha = await new Promise((pronto) => tela.toBlob(pronto, 'image/png'));
    return new Uint8Array(await bolha.arrayBuffer());
}

async function exportarDiagrama(formato, aba = diagramaAberto) {
    if (!aba?.dados?.caixas?.length || aba.exportando) {
        return;
    }
    const avisar = (aviso, lendo) => aba === diagramaAberto && mostrarAviso('diagrama', aviso, lendo);
    aba.exportando = true;
    avisar(null, 'Exportando…');
    try {
        const svg = svgDoDiagrama(aba);
        const nome = `diagrama ${aba.tabela ? nomeDaTabela(aba.tabela) : aba.base || conexaoDe(aba.id)?.nome}`;
        const onde = await ponte.exportarDiagrama(formato, nome, formato === 'png' ? await pngDoSvg(svg) : svg);
        avisar({ texto: `Exportado: ${onde.split(/[\\/]/).pop()}` });
    } catch (e) {
        avisar({ texto: e.message, erro: true });
    } finally {
        aba.exportando = false;
    }
}

function ligarDiagrama() {
    $('diagrama-exportar').onclick = (e) => {
        e.stopPropagation();
        const { left, bottom } = e.currentTarget.getBoundingClientRect();
        abrirMenuEm(left, bottom + 4, [['PNG', 'olho'], ['SVG', 'diagrama'], ['PDF', 'arquivos']]
            .map(([nome, desenhoDoItem]) => opcao(nome, desenhoDoItem, () => exportarDiagrama(nome.toLowerCase()), TECLAS_DO_DIAGRAMA[nome.toLowerCase()])));
    };
    document.addEventListener('keydown', (e) => {
        const tecla = e.altKey && e.shiftKey && !e.ctrlKey && `Alt+Shift+${e.key.toUpperCase()}`;
        const formato = Object.keys(TECLAS_DO_DIAGRAMA).find((f) => TECLAS_DO_DIAGRAMA[f] === tecla);
        if (formato && !$('diagrama-pagina').hidden) {
            e.preventDefault();
            fecharMenu(false);
            e.repeat || tentar(() => exportarDiagrama(formato));
        }
    });
    $('diagrama-menos').onclick = () => ampliar(diagramaAberto.zoom - 0.1);
    $('diagrama-mais').onclick = () => ampliar(diagramaAberto.zoom + 0.1);
    $('diagrama-zoom').onclick = () => ampliar(1);
    $('diagrama-arrumar').onclick = () => { diagramaAberto.posicoes.clear(); desenharDiagrama(); };
    $('diagrama-atualizar').onclick = () => tentar(() => lerDiagrama(diagramaAberto));
    const area = $('diagrama-area');
    area.onscroll = () => { diagramaAberto && (diagramaAberto.rolagem = [area.scrollLeft, area.scrollTop]); };
    area.addEventListener('wheel', (e) => {
        if (e.ctrlKey) {
            e.preventDefault();
            ampliar(diagramaAberto.zoom + (e.deltaY < 0 ? 0.1 : -0.1));
        }
    }, { passive: false });
    // arrastar o fundo anda pelo desenho
    area.onpointerdown = (e) => {
        if (e.button !== 0 || e.target.closest('.caixa')) {
            return;
        }
        const [x, y] = [area.scrollLeft + e.clientX, area.scrollTop + e.clientY];
        area.setPointerCapture(e.pointerId);
        area.onpointermove = (m) => area.scrollTo(x - m.clientX, y - m.clientY);
        area.onlostpointercapture = () => { area.onpointermove = null; };
    };
}
