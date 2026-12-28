'use strict';
/* global ponte, $, criar, tentar, selo, recado, abertos, projeto, projetos, variosProjetos, abrirArquivo, juntar, medidas */

const MAXIMO_NA_LISTA = 60;
let arquivosDoProjeto = [];
let encontrados = [];
let escolhido = 0;

const semAcento = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Quanto menor, melhor; null se não combina. As letras podem estar separadas: "ctrl" acha "ClienteController". */
function pontuar(caminho, busca) {
    const inteiro = semAcento(caminho);
    const nome = inteiro.slice(inteiro.lastIndexOf('/') + 1);
    const espalhado = (texto) => {
        let i = -1;
        return [...busca].every((letra) => (i = texto.indexOf(letra, i + 1)) >= 0);
    };
    const grupo = [
        nome === busca, nome.startsWith(busca), nome.includes(busca), inteiro.includes(busca), espalhado(nome), espalhado(inteiro),
    ].indexOf(true);
    return grupo < 0 ? null : grupo * 1000 + Math.min(inteiro.length, 999);
}

async function abrirPesquisa() {
    if (!projeto) {
        return;
    }
    $('pesquisa').focus();
    $('pesquisa').select();
}

function pesquisar() {
    // "Cliente.tphp:20" vai direto para a linha 20.
    const [, digitado, linha] = /^(.*?)(?::(\d*))?$/.exec($('pesquisa').value.trim());
    const busca = semAcento(digitado).replace(/\\/g, '/').replace(/\s+/g, '');
    const jaAbertos = new Set(abertos.keys());
    encontrados = arquivosDoProjeto.filter((a) => !a.gerado || medidas.gerados)
        .filter((a) => projetos.has(a.pasta)) // pode ter saído da janela
        .map((a) => ({
            ...a, linha: Number(linha) || undefined, caminho: juntar(a.pasta, a.pasta.includes('\\') ? a.relativo.replace(/\//g, '\\') : a.relativo),
        }))
        .map((a) => ({ ...a, pontos: busca === '' ? (jaAbertos.has(a.caminho) ? 0 : 1) : pontuar(a.relativo, busca) }))
        .filter((a) => a.pontos !== null)
        // O .php gerado vem depois do .tphp que o gerou.
        .sort((a, b) => a.pontos + a.gerado * 1500 - b.pontos - b.gerado * 1500 || a.relativo.localeCompare(b.relativo))
        .slice(0, MAXIMO_NA_LISTA);
    escolhido = 0;
    desenharEncontrados();
}

function desenharEncontrados() {
    const lista = $('encontrados');
    lista.replaceChildren(...(encontrados.length === 0
        ? [criar('p', { textContent: 'Nenhum arquivo encontrado.' })]
        : encontrados.map((a, i) => {
            const corte = a.relativo.lastIndexOf('/');
            const linha = criar('div', { className: a.gerado ? 'encontrado gerado' : 'encontrado', id: `encontrado-${i}`, title: a.relativo },
                selo(a.relativo), criar('span', { textContent: a.relativo.slice(corte + 1) }),
                criar('small', { textContent: [...(variosProjetos() ? [projetos.get(a.pasta).nome] : []), ...(corte > 0 ? [a.relativo.slice(0, corte)] : [])].join('/') }));
            linha.setAttribute('role', 'option');
            linha.setAttribute('aria-selected', i === escolhido);
            // pointerdown, e não click: sair do campo fecharia a lista antes.
            linha.onpointerdown = (e) => {
                e.preventDefault();
                tentar(() => abrirEncontrado(i));
            };
            return linha;
        })));
    mostrarEncontrados(true);
    marcarEscolhido();
}

function marcarEscolhido() {
    [...$('encontrados').children].forEach((l, i) => l.setAttribute('aria-selected', i === escolhido));
    $('encontrados').children[escolhido]?.scrollIntoView({ block: 'nearest' });
    $('pesquisa').setAttribute('aria-activedescendant', encontrados.length > 0 ? `encontrado-${escolhido}` : '');
}

function mostrarEncontrados(mostrar) {
    $('encontrados').hidden = !mostrar;
    $('pesquisa').setAttribute('aria-expanded', mostrar);
}

async function abrirEncontrado(i) {
    const arquivo = encontrados[i];
    if (arquivo) {
        $('pesquisa').value = '';
        $('pesquisa').blur();
        await abrirArquivo(arquivo.caminho, arquivo.linha);
    }
}

function ligarPesquisa() {
    const campo = $('pesquisa');
    campo.onfocus = () => tentar(async () => {
        pesquisar();
        const { arquivos, faltaram } = await ponte.todosOsArquivos();
        arquivosDoProjeto = arquivos;
        if (document.activeElement === campo) {
            pesquisar();
        }
        if (faltaram) {
            recado('O projeto tem arquivos demais; a pesquisa mostra só uma parte.');
        }
    });
    campo.oninput = pesquisar;
    campo.onblur = () => mostrarEncontrados(false);
    campo.onkeydown = (e) => {
        const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (passo && encontrados.length > 0) {
            e.preventDefault();
            escolhido = (escolhido + passo + encontrados.length) % encontrados.length;
            marcarEscolhido();
        } else if (e.key === 'Enter') {
            tentar(() => abrirEncontrado(escolhido));
        } else if (e.key === 'Escape') {
            campo.value = '';
            campo.blur();
        }
    };
}
