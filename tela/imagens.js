'use strict';
/* global ponte, $, criar, tentar, icone, deixarSo, desenharAbas, voltarAoArquivo, projeto, containers, consultarContainers, atualizarContainers, abrirFerramentasDoProjeto */
/* exported abrirImagens, abasDasImagens, desenharImagens, imagensNaFrente, ligarImagens */

// A aba do "+" do Docker: o estado do Docker, as imagens favoritas, a pesquisa e o download.

let abaDasImagens = false;
let favoritas = [];
let achadas = null; // { itens, versao } | { erro } | 'lendo' | null (ainda não pesquisou)
let consultaDeImagens = 0;
let baixandoImagem = null; // a referência que está descendo

const imagensNaFrente = () => !$('imagens-pagina').hidden;
const comVersao = (ref) => (ref.includes(':') ? ref : `${ref}:latest`);

async function abrirImagens() {
    abaDasImagens = true;
    mostrarImagens();
    favoritas = await ponte.imagensFavoritas();
    desenharImagens();
    atualizarContainers(); // é ele que diz se o Docker está instalado e ligado
    await consultarContainers();
}

function mostrarImagens(mostrar = true) {
    mostrar && deixarSo('imagens-pagina');
    $('imagens-pagina').hidden = !mostrar;
    mostrar && desenharImagens();
    desenharAbas();
}

function fecharImagens() {
    abaDasImagens = false; // um download continua, e termina com o aviso dele
    mostrarImagens(false);
    voltarAoArquivo();
}

const abasDasImagens = () => (abaDasImagens
    ? [{ id: 'imagens-pagina', nome: 'Imagens', desenho: 'docker', mostrar: () => mostrarImagens(), fechar: fecharImagens }] : []);

const jaBaixadas = () => new Set((containers?.imagens ?? []).map(({ nome, tag }) => `${nome}:${tag}`));

function desenharImagens() {
    if (!abaDasImagens) {
        return;
    }
    const { instalado, ligado, erro } = containers ?? {};
    const pronto = ligado === true;
    $('imagens-estado').textContent = containers === null ? 'Verificando o Docker…'
        : erro ?? (instalado === false ? 'O Docker não está instalado nesta máquina. Depois de instalar, abra a IDE de novo.'
            : pronto ? '' : 'O Docker está instalado, mas desligado.');
    $('imagens-instalar').hidden = instalado !== false;
    $('imagens-ligar').hidden = instalado !== true || pronto;
    $('imagens-pronto').hidden = !pronto;
    $('imagens-projeto').hidden = projeto === null;
    const tem = jaBaixadas();
    $('favoritas-lista').replaceChildren(...(favoritas.length === 0 ? [criar('p', { textContent: 'Nenhuma favorita. Pesquise e marque a estrela.' })]
        : favoritas.map((ref) => linhaDeImagem({ ref, tem }))));
    desenharAchadas(tem);
}

function desenharAchadas(tem = jaBaixadas()) {
    const lista = $('imagens-resultados');
    $('imagens-pesquisar').disabled = achadas === 'lendo';
    if (achadas === null) {
        lista.replaceChildren();
    } else if (achadas === 'lendo') {
        lista.replaceChildren(criar('p', { className: 'lendo' }, criar('i', { className: 'spinner' }), 'Pesquisando…'));
    } else if (achadas.erro) {
        lista.replaceChildren(criar('p', { className: 'com-erro', textContent: achadas.erro }));
    } else if (achadas.itens.length === 0) {
        lista.replaceChildren(criar('p', { textContent: 'Nenhuma imagem com esse nome.' }));
    } else {
        lista.replaceChildren(...achadas.itens.map((i) => linhaDeImagem({ ref: `${i.nome}${achadas.versao}`, tem, ...i })));
    }
}

function linhaDeImagem({ ref, tem, descricao, estrelas, oficial }) {
    const completa = comVersao(ref);
    const favorita = favoritas.includes(completa);
    const baixada = tem.has(completa);
    const estrela = criar('button', { type: 'button', className: 'icone estrela', title: favorita ? 'Tirar das favoritas' : 'Guardar nas favoritas',
        onclick: () => tentar(async () => {
            favoritas = await ponte.favoritarImagem(completa, !favorita);
            desenharImagens();
        }) }, icone('estrela'));
    estrela.setAttribute('aria-pressed', favorita);
    estrela.setAttribute('aria-label', `${favorita ? 'Tirar' : 'Guardar'} ${completa}`);
    const baixar = criar('button', { type: 'button', className: 'botao baixar', title: baixada ? 'Baixar de novo traz a versão mais nova' : `Baixar ${completa}`,
        disabled: baixandoImagem !== null, onclick: () => tentar(() => baixarImagem(completa)) },
    icone('baixar'), baixandoImagem === completa ? 'Baixando…' : baixada ? 'Atualizar' : 'Baixar');
    const sobre = [oficial && 'Oficial', estrelas !== undefined && `★ ${estrelas.toLocaleString('pt-BR')}`, baixada && 'já baixada', descricao].filter(Boolean).join(' · ');
    const linha = criar('div', { className: 'imagem-do-hub' }, criar('div', {}, criar('b', { textContent: completa }), criar('small', { textContent: sobre, title: descricao ?? '' })), estrela, baixar);
    linha.dataset.ref = completa;
    return linha;
}

/** "redis:7" pesquisa redis, e os botões dos resultados baixam a versão 7. */
async function pesquisarImagens() {
    const [nome, versao] = $('imagens-termo').value.trim().split(':');
    const esta = ++consultaDeImagens;
    achadas = 'lendo';
    desenharAchadas();
    const resposta = await ponte.pesquisarImagens(nome).then((itens) => ({ itens, versao: versao ? `:${versao}` : '' }), (e) => ({ erro: e.message }));
    if (esta === consultaDeImagens) {
        achadas = resposta;
        desenharAchadas();
    }
}

function andamentoDaImagem(texto, parte = null, classe = '') {
    $('imagens-rodape').hidden = false;
    $('imagens-aviso').textContent = texto;
    $('imagens-aviso').className = classe;
    $('imagens-barra').hidden = $('imagens-cancelar').hidden = parte === null;
    $('imagens-barra').value = parte ?? 0;
}

async function baixarImagem(ref) {
    if (baixandoImagem) {
        return;
    }
    baixandoImagem = ref;
    andamentoDaImagem(`Baixando ${ref}… 0%`, 0);
    desenharImagens();
    try {
        const terminou = await ponte.baixarImagem(ref);
        andamentoDaImagem(terminou ? `Imagem ${ref} baixada com sucesso` : 'Download cancelado.', null, terminou ? 'certo' : '');
    } catch (e) {
        andamentoDaImagem(e.message, null, 'erro');
    } finally {
        baixandoImagem = null;
        await consultarContainers(); // a lista da lateral e o "já baixada"
    }
}

function ligarImagens() {
    $('docker-adicionar').onclick = () => tentar(abrirImagens);
    $('imagens-pagina').querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        tentar(pesquisarImagens);
    };
    $('imagens-instalar').onclick = () => tentar(() => ponte.paginaDoDocker());
    $('imagens-ligar').onclick = () => $('docker-abrir').click();
    $('imagens-cancelar').onclick = () => tentar(() => ponte.cancelarImagem());
    $('imagens-ferramentas').onclick = abrirFerramentasDoProjeto;
    ponte.ao('imagem', ({ ref, parte }) => ref === baixandoImagem && andamentoDaImagem(`Baixando ${ref}… ${parte}%`, parte));
}
