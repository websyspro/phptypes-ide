'use strict';
/* global ponte, $, criar, tentar, selo, abertos, estaSujo, editor, projeto, projetos, variosProjetos, abrirArquivo, medidas, esconderLateral, icone,
   recado, salvar, aplicarTrocas, abrirGit, abrirDocker, abrirRotas, abrirBancos */

/** O que aparece ao lado do editor: 'arquivos', 'conteudo', 'git', 'docker', 'rotas' ou 'bancos'. */
let ferramenta = 'arquivos';
let resultado = null; // { arquivos, total, faltaram }, ou null sem busca
/** Arquivos com os resultados recolhidos. */
const recolhidos = new Set();
let esperaDaBusca;
let substituindo = false; // uma troca por vez
let avisoDaTroca = null; // só o último fica na tela

// ---------- Barra de ferramentas ----------

function desenharFerramentas() {
    for (const botao of $('ferramentas').querySelectorAll('[data-ferramenta]')) {
        const { ferramenta: qual } = botao.dataset;
        botao.setAttribute('aria-pressed', qual === ferramenta && !medidas.semLateral);
        $(qual).hidden = qual !== ferramenta;
    }
    // Composer, versão do PHP e ▶ são de quem mexe com o código
    $('barra').classList.toggle('fora-do-codigo', !['arquivos', 'conteudo', 'git'].includes(ferramenta));
    acertarPainelDaFerramenta();
}

// nestas, Problemas e Saída só tomam lugar; aparecem se alguma coisa os pedir
const SEM_PAINEL = ['bancos', 'rotas', 'docker'];
let painelPedido = false;

function acertarPainelDaFerramenta() {
    $('trabalho').classList.toggle('sem-painel', SEM_PAINEL.includes(ferramenta) && !painelPedido);
}

function mostrarFerramenta(qual) {
    ferramenta = qual;
    painelPedido = false;
    esconderLateral(false);
    desenharFerramentas();
}

/** O botão da que já está aberta esconde o painel. */
function apertarFerramenta(qual) {
    if (qual === ferramenta && !medidas.semLateral) {
        esconderLateral(true);
    } else if (qual === 'conteudo') {
        abrirConteudo();
    } else if (qual === 'git') {
        abrirGit();
    } else if (qual === 'docker') {
        abrirDocker();
    } else if (qual === 'rotas') {
        abrirRotas();
    } else if (qual === 'bancos') {
        abrirBancos();
    } else {
        mostrarFerramenta(qual);
    }
}

// ---------- Pesquisar dentro dos arquivos ----------

/** Começa pelo que está selecionado no editor. */
function abrirConteudo(comTroca = false) {
    if (projeto === null) {
        return;
    }
    const selecao = editor.hasTextFocus() ? editor.getModel().getValueInRange(editor.getSelection()) : '';
    mostrarFerramenta('conteudo');
    const campo = $('conteudo-texto');
    if (selecao !== '' && !selecao.includes('\n')) {
        campo.value = selecao;
    }
    campo.focus();
    campo.select();
    comTroca && mostrarTroca(true);
    tentar(procurarNoConteudo);
}

const opcaoLigada = (id) => $(id).getAttribute('aria-pressed') === 'true';

const pedidoDaTela = () => ({
    texto: $('conteudo-texto').value,
    maiusculas: opcaoLigada('conteudo-maiusculas'),
    palavra: opcaoLigada('conteudo-palavra'),
    gerados: Boolean(medidas.gerados),
});

/** O que está no editor vale mais que o disco. */
const buscar = (pedido) => ponte.procurarNoConteudo({
    ...pedido, sujos: Object.fromEntries([...abertos.values()].filter(estaSujo).map((a) => [a.caminho, a.modelo.getValue()])),
});

async function procurarNoConteudo() {
    clearTimeout(esperaDaBusca);
    const { texto } = pedidoDaTela();
    const achou = texto === '' ? null : await buscar(pedidoDaTela());
    if (texto === $('conteudo-texto').value && !(texto !== '' && achou === null)) { // null: já há outra mais nova
        resultado = achou;
        desenharConteudo();
    }
}

/** Os arquivos ou os projetos mudaram: a lista na tela acompanha. */
function refazerBusca(espera = 400) {
    clearTimeout(esperaDaBusca);
    if (ferramenta === 'conteudo') {
        esperaDaBusca = setTimeout(() => tentar(procurarNoConteudo), espera);
    }
}

function resumoDaBusca({ total, arquivos, faltaram }) {
    if (total === 0) {
        return faltaram ? 'Nenhum resultado, mas nem tudo foi pesquisado: há arquivos demais.' : 'Nenhum resultado.';
    }
    const contar = (n, nome) => `${n} ${nome}${n === 1 ? '' : 's'}`;
    return `${contar(total, 'resultado')} em ${contar(arquivos.length, 'arquivo')}${faltaram ? '. Há mais: escreva um texto mais específico.' : ''}`;
}

function desenharConteudo() {
    const lista = $('conteudo-achados');
    const { scrollTop } = lista;
    $('conteudo-resumo').textContent = resultado === null ? '' : resumoDaBusca(resultado);
    lista.replaceChildren(...(resultado?.arquivos ?? []).flatMap(linhasDoArquivo));
    lista.scrollTop = scrollTop;
    $('conteudo-tudo').disabled = !resultado?.total;
}

function linhasDoArquivo({ pasta, caminho, relativo, achados }) {
    const corte = relativo.lastIndexOf('/');
    const aberto = !recolhidos.has(caminho);
    const onde = [...(variosProjetos() ? [projetos.get(pasta)?.nome] : []), ...(corte > 0 ? [relativo.slice(0, corte)] : [])].join('/');
    const titulo = criar('button', {
        className: 'item pasta do-arquivo', title: caminho,
        onclick: () => {
            recolhidos.delete(caminho) || recolhidos.add(caminho);
            desenharConteudo();
            [...$('conteudo-achados').querySelectorAll('.do-arquivo')].find((l) => l.title === caminho)?.focus();
        },
    }, selo(relativo), criar('span', { textContent: relativo.slice(corte + 1) }), criar('em', { textContent: onde }), criar('b', { textContent: achados.length }));
    titulo.setAttribute('aria-expanded', aberto);
    return [comTroca(titulo, 'Substituir neste arquivo', (a) => a.caminho === caminho), ...(aberto ? achados.map((a) => linhaDoAchado(caminho, a)) : [])];
}

function linhaDoAchado(caminho, { linha, coluna, antes, achado, depois, tamanho }) {
    const novo = trocando() ? [criar('ins', { textContent: $('conteudo-novo').value })] : [];
    const botao = criar('button', {
        className: 'achado', title: `Linha ${linha}`,
        onclick: () => tentar(async () => {
            await abrirArquivo(caminho, linha, coluna);
            editor.setSelection({ startLineNumber: linha, startColumn: coluna, endLineNumber: linha, endColumn: coluna + tamanho });
        }),
    }, antes, criar(trocando() ? 'del' : 'mark', { textContent: achado }), ...novo, depois);
    return comTroca(botao, 'Substituir só este', (a) => a.caminho === caminho && a.linha === linha && a.coluna === coluna);
}

// ---------- Substituir ----------

const trocando = () => !$('conteudo-troca').hidden;

function mostrarTroca(mostrar) {
    $('conteudo-troca').hidden = !mostrar;
    $('conteudo-abrir-troca').setAttribute('aria-expanded', mostrar);
    desenharConteudo();
}

/** Ao substituir, cada linha ganha o seu botão. */
function comTroca(linha, titulo, qual) {
    if (!trocando()) {
        return linha;
    }
    const botao = criar('button', { className: 'icone trocar', title: titulo, onclick: () => tentar(() => substituir(qual)) }, icone('trocar'));
    botao.setAttribute('aria-label', titulo);
    return criar('div', { className: 'com-troca' }, linha, botao);
}

function avisarTroca(texto, acoes) {
    avisoDaTroca?.remove();
    recado(texto, acoes);
    avisoDaTroca = $('recados').lastChild;
}

/** Mostra o tamanho da mudança e só troca se a pessoa confirmar. */
async function substituirTudo() {
    const [pedido, novo] = [pedidoDaTela(), $('conteudo-novo').value];
    const antes = pedido.texto === '' ? null : await buscar(pedido);
    if (!antes?.total) {
        return;
    }
    resultado = antes;
    desenharConteudo();
    const { length } = antes.arquivos;
    avisarTroca(`${novo === '' ? `Apagar "${pedido.texto}"` : `Trocar "${pedido.texto}" por "${novo}"`} em ${
        antes.total === 1 ? '1 lugar' : `${antes.total} lugares`}, em ${length === 1 ? '1 arquivo' : `${length} arquivos`}? Os arquivos são salvos.${
        antes.faltaram ? '\n\nHá mais resultados do que os da lista. Depois, repita para trocar o resto.' : ''}`,
    [{ nome: 'Substituir', fazer: () => substituir(() => true, { pedido, novo, total: antes.total }) }]);
}

/**
 * @param {(achado: { caminho: string, linha: number, coluna: number }) => boolean} qual os que mudam
 * @param {{ pedido: object, novo: string, total?: number }} combinado total: quantos a pessoa confirmou
 */
async function substituir(qual, { pedido, novo, total } = { pedido: pedidoDaTela(), novo: $('conteudo-novo').value }) {
    if (substituindo) {
        return;
    }
    substituindo = true;
    try {
        // A lista na tela pode estar velha: as posições são as de agora.
        const agora = await buscar(pedido);
        const textos = (agora?.arquivos ?? []).map(({ caminho, achados }) => ({
            caminho, trocas: achados.filter((a) => qual({ caminho, ...a })).map((a) => trocaDe(a, novo)),
        })).filter((t) => t.trocas.length > 0);
        if (textos.length === 0 || (total !== undefined && agora.total !== total)) {
            throw new Error('Os arquivos mudaram desde a pesquisa, e nada foi trocado. Confira a lista e tente de novo.');
        }
        await trocarNosArquivos(textos);
    } finally {
        substituindo = false;
        refazerBusca(0);
    }
}

/** Posições a partir de zero, como o tphp manda as dele. */
const trocaDe = ({ linha, coluna, tamanho }, newText) => ({
    range: { start: { line: linha - 1, character: coluna - 1 }, end: { line: linha - 1, character: coluna - 1 + tamanho } }, newText,
});

const textoDe = async (caminho) => abertos.get(caminho)?.modelo.getValue() ?? ponte.ler(caminho);

async function trocarNosArquivos(textos) {
    const mudancas = [];
    for (const { caminho } of textos) {
        mudancas.push({ caminho, antes: await textoDe(caminho) });
    }
    const erro = await aplicarTrocas(textos, null, 'O texto foi trocado').then(() => null, (e) => e);
    for (const m of mudancas) {
        m.depois = await textoDe(m.caminho);
    }
    const total = textos.reduce((soma, t) => soma + t.trocas.length, 0);
    avisarTroca(erro?.message ?? `${total === 1 ? '1 lugar trocado' : `${total} lugares trocados`}, em ${textos.length === 1 ? '1 arquivo' : `${textos.length} arquivos`}.`,
        [{ nome: 'Desfazer', fazer: () => desfazerTroca(mudancas) }]);
}

/** Um arquivo que a pessoa mudou depois da troca fica como está. */
async function desfazerTroca(mudancas) {
    const ficaram = [];
    for (const { caminho, antes, depois } of mudancas.filter((m) => m.antes !== m.depois)) {
        try {
            if (await textoDe(caminho) !== depois) {
                throw new Error('mudou depois');
            }
            const aberto = abertos.get(caminho);
            if (aberto) {
                aberto.modelo.pushEditOperations([], [{ range: aberto.modelo.getFullModelRange(), text: antes }], () => null);
                await salvar(aberto);
            } else {
                await ponte.gravar(caminho, antes);
            }
        } catch {
            ficaram.push(caminho);
        }
    }
    refazerBusca(0);
    recado(ficaram.length === 0 ? 'Troca desfeita.' : `Estes não voltaram, porque mudaram depois da troca ou não deu para gravar:\n${ficaram.join('\n')}`);
}

function ligarConteudo() {
    for (const botao of $('ferramentas').querySelectorAll('[data-ferramenta]')) {
        botao.onclick = () => apertarFerramenta(botao.dataset.ferramenta);
    }
    for (const id of ['conteudo-maiusculas', 'conteudo-palavra']) {
        $(id).onclick = () => {
            $(id).setAttribute('aria-pressed', !opcaoLigada(id));
            tentar(procurarNoConteudo);
        };
    }
    $('conteudo-abrir-troca').onclick = () => mostrarTroca(!trocando());
    $('conteudo-novo').oninput = desenharConteudo;
    $('conteudo-tudo').onclick = () => tentar(substituirTudo);
    $('conteudo-texto').oninput = () => refazerBusca(200);
    $('conteudo').onkeydown = (e) => {
        const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        const paradas = [$('conteudo-texto'), ...$('conteudo-achados').querySelectorAll('.do-arquivo, .achado')];
        const i = paradas.indexOf(e.target);
        if (passo && i >= 0) {
            e.preventDefault();
            paradas[i + passo]?.focus();
        } else if (e.key === 'Enter' && i === 0) {
            tentar(procurarNoConteudo);
        } else if (e.key === 'Enter' && e.target === $('conteudo-novo')) {
            tentar(substituirTudo);
        }
    };
}
