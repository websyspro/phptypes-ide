'use strict';
/* global ponte, $, criar, tentar, icone, deixarSo, desenharAbas, voltarAoArquivo, containers, consultarContainers, atualizarContainers, desenharContainers, recado, excluirDoDocker, fazendoNoContainer */
/* exported baixarImagem, abrirImagens, abasDasImagens, desenharImagens, imagensNaFrente, ligarImagens */

// A aba do "+" do Docker: o estado do Docker, as imagens favoritas, a pesquisa e o download.

let abaDasImagens = false;
let favoritas = [];
let achadas = null; // { itens, versao } | { erro } | 'lendo' | null (ainda não pesquisou)
let consultaDeImagens = 0;
let baixandoImagem = null; // a referência que está descendo
let parteDaImagem = 0;

const imagensNaFrente = () => !$('imagens-pagina').hidden;
const comVersao = (ref) => (ref.includes(':') ? ref : `${ref}:latest`);

async function abrirImagens() {
    containers === null && await consultarContainers();
    if (containers?.instalado === false) { // sem o Docker não há imagem para mostrar; o botão de baixar fica na lateral
        return recado('Para ver as imagens, baixe e instale o Docker. Depois, abra a IDE de novo.');
    }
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

/** "nome:versão" => a imagem que está no computador */
const jaBaixadas = () => new Map((containers?.imagens ?? []).map((i) => [`${i.nome}:${i.tag}`, i]));

function desenharImagens() {
    if (!abaDasImagens) {
        return;
    }
    const { instalado, ligado, erro } = containers ?? {};
    const pronto = ligado === true;
    $('imagens-estado').textContent = containers === null ? 'Verificando o Docker…'
        : erro ?? (instalado === false ? 'O Docker não está instalado nesta máquina. Depois de instalar, abra a IDE de novo.'
            : pronto ? '' : 'O Docker está instalado, mas desligado.');
    $('imagens-ligar').hidden = instalado !== true || pronto;
    $('imagens-pronto').hidden = !pronto;
    const tem = jaBaixadas();
    $('favoritas-lista').replaceChildren(...(favoritas.length === 0 ? [criar('p', { textContent: 'Nenhuma favorita. Pesquise e marque a estrela.' })]
        : favoritas.map((ref) => cartaoDeImagem({ ref, tem }))));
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
        // o que já está nas favoritas aparece lá em cima, e não de novo aqui
        const outras = achadas.itens.map((i) => ({ ...i, ref: `${i.nome}${achadas.versao}` })).filter((i) => !favoritas.includes(comVersao(i.ref)));
        lista.replaceChildren(...(outras.length === 0 ? [criar('p', { textContent: 'As imagens com esse nome já estão nas favoritas.' })]
            : outras.map((i) => cartaoDeImagem({ tem, ...i }))));
    }
}

function cartaoDeImagem({ ref, tem, descricao, estrelas, oficial }) {
    const completa = comVersao(ref);
    const favorita = favoritas.includes(completa);
    const baixada = tem.get(completa);
    const estrela = criar('button', { type: 'button', className: 'icone estrela', title: favorita ? 'Tirar das favoritas' : 'Guardar nas favoritas',
        onclick: () => tentar(async () => {
            favoritas = await ponte.favoritarImagem(completa, !favorita);
            desenharImagens();
        }) }, icone('estrela'));
    estrela.setAttribute('aria-pressed', favorita);
    estrela.setAttribute('aria-label', `${favorita ? 'Tirar' : 'Guardar'} ${completa}`);
    let pe;
    if (baixada) { // para buscar a versão nova, o botão de atualizar fica na lista ao lado
        const excluindo = fazendoNoContainer.has(baixada.ref);
        pe = criar('button', { type: 'button', className: 'botao excluir', title: `Excluir ${completa}`, disabled: excluindo || baixada.emUso || baixandoImagem === completa,
            onclick: () => tentar(() => excluirDoDocker('imagem', baixada.ref, completa)) }, icone('lixeira'), excluindo ? 'Excluindo…' : 'Excluir');
    } else {
        pe = criar('button', { type: 'button', className: 'botao baixar', title: `Baixar ${completa}`, disabled: baixandoImagem !== null,
            onclick: () => tentar(() => baixarImagem(completa)) }, icone('baixar'), baixandoImagem === completa ? 'Baixando…' : 'Baixar');
    }
    const numeros = [oficial && 'Oficial', estrelas !== undefined && `★ ${estrelas.toLocaleString('pt-BR')}`].filter(Boolean).join(' · ');
    const [nome, versao] = completa.split(':');
    const cartao = criar('div', { className: 'imagem-do-hub', title: baixada?.emUso ? `${completa}\nUsada por um container. Exclua o container antes.` : completa }, estrela,
        criar('b', { textContent: nome }), criar('small', { textContent: versao }),
        criar('p', { textContent: descricao ?? '', title: descricao ?? '' }), criar('small', { textContent: numeros }), pe);
    cartao.dataset.ref = completa;
    return cartao;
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

async function baixarImagem(ref, daLista = false) {
    if (baixandoImagem) {
        return;
    }
    baixandoImagem = ref;
    parteDaImagem = 0;
    andamentoDaImagem(`Baixando ${ref}… 0%`, 0);
    desenharImagens();
    desenharContainers();
    try {
        const terminou = await ponte.baixarImagem(ref);
        const fim = terminou ? `Imagem ${ref} ${daLista ? 'atualizada' : 'baixada'} com sucesso` : 'Download cancelado.';
        andamentoDaImagem(fim, null, terminou ? 'certo' : '');
        daLista && recado(`${fim}.`);
    } catch (e) {
        andamentoDaImagem(e.message, null, 'erro');
        daLista && recado(e.message);
    } finally {
        baixandoImagem = null;
        await consultarContainers(); // a lista da lateral e o "já baixada"
    }
}

/** O percentual aparece no rodapé da aba e na linha da imagem, ao lado. */
function andarImagem(ref, parte) {
    if (ref !== baixandoImagem) {
        return;
    }
    parteDaImagem = parte;
    andamentoDaImagem(`Baixando ${ref}… ${parte}%`, parte);
    const linha = [...$('imagens-lista').children].find((l) => l.dataset.imagem === ref);
    linha && (linha.querySelector('small').textContent = `atualizando… ${parte}%`);
}

function ligarImagens() {
    $('docker-adicionar').onclick = () => tentar(abrirImagens);
    $('imagens-pagina').querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        tentar(pesquisarImagens);
    };
    $('imagens-ligar').onclick = () => $('docker-abrir').click();
    $('imagens-cancelar').onclick = () => tentar(() => ponte.cancelarImagem());
    ponte.ao('imagem', ({ ref, parte }) => andarImagem(ref, parte));
}
