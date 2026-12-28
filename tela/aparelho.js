'use strict';
/* global ponte, $, tentar, medidas, medir, icone, entre, arrastar, navegador */

/** Largura e altura como a página as vê, em pé. */
const APARELHOS = {
    'iPhone SE': [375, 667, 'iphone'],
    'iPhone 15': [393, 852, 'iphone'],
    'iPhone 15 Pro Max': [430, 932, 'iphone'],
    'Galaxy S24': [360, 780, 'android'],
    'Pixel 8': [412, 915, 'android'],
    'iPad Mini': [768, 1024, 'ipad'],
    'iPad Air': [820, 1180, 'ipad'],
};
const RESPONSIVO = 'Responsivo';
const AJUSTAR = 'Ajustar';
const ZOOMS = { [AJUSTAR]: null, '50%': 0.5, '75%': 0.75, '100%': 1 };
/** O espaço em volta da tela, dos dois lados: o mesmo do estilo.css. */
const MARGEM = [40, 36];
const LIMITES = [200, 3000];

/** O que o botão de celular mostra: { modelo, largura, altura, zoom }. */
const aparelhoAtual = () => ({ modelo: 'iPhone 15', largura: 393, altura: 852, zoom: AJUSTAR, ...medidas.aparelho });
const mudarAparelho = (mudancas) => medir('aparelho', { ...aparelhoAtual(), ...mudancas });
/** Uma medida escolhida à mão não é de nenhum aparelho da lista. */
const mudarTamanho = (nome, valor) => mudarAparelho({ modelo: RESPONSIVO, [nome]: entre(LIMITES[0], valor, LIMITES[1]) });

function escalaDo({ largura, altura, zoom }) {
    const { offsetWidth, offsetHeight } = $('nav-pagina');
    return ZOOMS[zoom] ?? Math.max(0.1, Math.min(1, (offsetWidth - MARGEM[0]) / largura, (offsetHeight - MARGEM[1]) / altura));
}

/** Com o botão de celular ligado, a página fica em uma tela no meio do painel. */
function medirAparelho() {
    const ligado = Boolean(medidas.celular);
    const troca = ligado ? 'Ver como computador' : 'Ver como celular';
    if ($('nav-celular').title !== troca) {
        $('nav-celular').title = troca;
        $('nav-celular').setAttribute('aria-label', troca);
        $('nav-celular').replaceChildren(icone(ligado ? 'computador' : 'celular'));
    }
    $('nav-aparelho').hidden = !ligado;
    $('nav-pagina').classList.toggle('aparelho', ligado);
    const atual = aparelhoAtual();
    const escala = escalaDo(atual);
    $('nav-tela').style.width = ligado ? `${Math.round(atual.largura * escala)}px` : '';
    $('nav-tela').style.height = ligado ? `${Math.round(atual.altura * escala)}px` : '';
    $('nav-modelo').value = atual.modelo;
    $('nav-largura').value = atual.largura;
    $('nav-altura').value = atual.altura;
    $('nav-zoom').value = atual.zoom;
    $('nav-zoom').title = `Zoom: ${Math.round(escala * 100)}%`;
    tentar(emular);
}

/** Avisa a página de que ela está em um celular, ou de que não está mais. */
async function emular() {
    const este = navegador;
    if (!este?.pronta) {
        return;
    }
    const { modelo, largura, altura, zoom } = aparelhoAtual();
    const sistema = medidas.celular ? APARELHOS[modelo]?.[2] ?? 'android' : null;
    const pedido = sistema && { largura, altura, escala: escalaDo({ largura, altura, zoom }), sistema };
    const outroSistema = sistema !== (este.sistema ?? null);
    if (!outroSistema && JSON.stringify(pedido) === (este.emulado ?? 'null')) {
        return;
    }
    Object.assign(este, { sistema, emulado: JSON.stringify(pedido) });
    await ponte.emularAparelho(este.pagina.getWebContentsId(), pedido);
    if (outroSistema && navegador === este) {
        este.pagina.reload(); // o site só sabe quem é o navegador ao carregar
    }
}

function ligarAparelho() {
    $('nav-modelo').append(...[RESPONSIVO, ...Object.keys(APARELHOS)].map((nome) => new Option(nome)));
    $('nav-zoom').append(...Object.keys(ZOOMS).map((nome) => new Option(nome)));
    $('nav-celular').onclick = () => medir('celular', !medidas.celular);
    $('nav-modelo').onchange = ({ target: { value: modelo } }) => {
        const [largura, altura] = APARELHOS[modelo] ?? [aparelhoAtual().largura, aparelhoAtual().altura];
        mudarAparelho({ modelo, largura, altura });
    };
    $('nav-zoom').onchange = (e) => mudarAparelho({ zoom: e.target.value });
    $('nav-girar').onclick = () => mudarAparelho({ largura: aparelhoAtual().altura, altura: aparelhoAtual().largura });
    for (const nome of ['largura', 'altura']) {
        $(`nav-${nome}`).onchange = (e) => mudarTamanho(nome, e.target.valueAsNumber || aparelhoAtual()[nome]);
    }
    arrastar($('nav-alca-largura'), (e) => {
        const { left, width } = $('nav-tela').getBoundingClientRect(); // fica no meio: cresce para os dois lados
        mudarTamanho('largura', (e.clientX - left - width / 2) * 2 / escalaDo(aparelhoAtual()));
    });
    arrastar($('nav-alca-altura'), (e) => mudarTamanho('altura', (e.clientY - $('nav-tela').getBoundingClientRect().top) / escalaDo(aparelhoAtual())));
    new ResizeObserver(medirAparelho).observe($('navegador')); // o painel de baixo e a janela também mudam o espaço
}
