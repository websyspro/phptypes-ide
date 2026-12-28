'use strict';
/* global ponte, $, criar, tentar, icone, monaco, mostrarFerramenta, projeto, projetos, voltarAoArquivo, deixarSo, desenharAbas, recado */

const PAUSA_DA_ROTA = 500; // salva quando a pessoa para de escrever
const LINGUA_DA_RESPOSTA = [[/json/i, 'json'], [/html/i, 'html'], [/xml/i, 'xml'], [/javascript/i, 'javascript'], [/css/i, 'css']];

/** pasta => as rotas dela, como principal/rotas.js as guarda */
const rotas = new Map();
/** pasta => o id da rota escolhida */
const escolhidas = new Map();
/** id => a última resposta, { erro } ou { enviando: true } */
const respostas = new Map();
let abaDasRotas = false; // a aba continua quando outra fica na frente
let editorDoCorpo = null;
let editorDaResposta = null;
let mostrandoRota = false; // a tela está sendo preenchida: nada disso é mudança da pessoa
const porSalvar = new Map(); // pasta => a espera para salvar

const rotasDaqui = () => rotas.get(projeto?.pasta) ?? [];
const rotaEscolhida = () => rotasDaqui().find((r) => r.id === escolhidas.get(projeto?.pasta)) ?? null;
const nomeDaRota = ({ nome, endereco }) => nome || endereco || 'Rota nova';

function abrirRotas() {
    if (projeto === null) {
        return;
    }
    mostrarFerramenta('rotas');
    return tentar(async () => {
        await carregarRotas();
        rotasDaqui().length > 0 && mostrarRotas(true);
    });
}

async function carregarRotas() {
    const { pasta } = projeto;
    if (!rotas.has(pasta)) {
        const lidas = await ponte.lerRotas(pasta);
        rotas.has(pasta) || rotas.set(pasta, lidas);
    }
    if (rotaEscolhida() === null) {
        escolhidas.set(projeto.pasta, rotasDaqui()[0]?.id);
    }
    desenharRotas();
}

/** Mostra a aba por cima do editor, ou volta para ele. A aba continua. */
function mostrarRotas(mostrar) {
    if (mostrar) {
        deixarSo('rota-pagina');
        abaDasRotas = true;
    }
    $('rota-pagina').hidden = !mostrar;
    desenharAbas();
    mostrar && mostrarRota();
}

function fecharRotas() {
    abaDasRotas = false;
    mostrarRotas(false);
    voltarAoArquivo();
}

/** O projeto da janela mudou. */
function atualizarRotas() {
    if (projeto === null) {
        abaDasRotas && fecharRotas();
        return;
    }
    tentar(async () => {
        await carregarRotas();
        if (rotaEscolhida() === null) {
            abaDasRotas && fecharRotas();
        } else if (!$('rota-pagina').hidden) {
            mostrarRota();
        }
    });
}

// ---------- Lista ----------

function desenharRotas() {
    $('rotas-projeto').textContent = projeto.nome;
    $('rotas-vazio').hidden = rotasDaqui().length > 0;
    $('rotas-cookies').hidden = rotasDaqui().length === 0;
    $('rotas-lista').replaceChildren(...rotasDaqui().map((rota) => {
        const escolher = criar('button', { onclick: () => { escolhidas.set(projeto.pasta, rota.id); desenharRotas(); mostrarRotas(true); }, title: `${rota.metodo} ${rota.endereco}` },
            criar('b', { className: rota.metodo, textContent: rota.metodo }), criar('span', { textContent: nomeDaRota(rota) }));
        const excluir = criar('button', { className: 'icone', title: 'Excluir rota', onclick: () => excluirRota(rota) }, icone('fechar'));
        excluir.setAttribute('aria-label', `Excluir ${nomeDaRota(rota)}`);
        const linha = criar('div', { className: 'rota' }, escolher, excluir);
        linha.classList.toggle('ativo', rota === rotaEscolhida());
        return linha;
    }));
}

function novaRota() {
    if (!rotas.has(projeto?.pasta)) {
        return; // ainda não leu as guardadas
    }
    const rota = { id: crypto.randomUUID(), nome: '', metodo: 'GET', endereco: '/', token: '', cabecalhos: [], tipo: 'nenhum', corpo: '', campos: [] };
    rotasDaqui().push(rota);
    escolhidas.set(projeto.pasta, rota.id);
    guardarRotas();
    mostrarRotas(true);
    $('rota-endereco').focus();
    $('rota-endereco').select();
}

function excluirRota(rota) {
    const { pasta } = projeto;
    const lista = rotasDaqui();
    const lugar = lista.indexOf(rota);
    lista.splice(lugar, 1);
    if (rotaEscolhida() === null) {
        escolhidas.set(pasta, (lista[lugar] ?? lista[lugar - 1])?.id);
    }
    guardarRotas();
    rotaEscolhida() === null ? abaDasRotas && fecharRotas() : mostrarRota();
    recado(`"${nomeDaRota(rota)}" foi excluída.`, [{ nome: 'Desfazer', fazer: () => {
        lista.splice(lugar, 0, rota);
        guardarRotas(pasta);
    } }]);
}

/** Guarda já a lista de um projeto. */
function guardarRotas(pasta = projeto.pasta) {
    clearTimeout(porSalvar.get(pasta));
    porSalvar.delete(pasta);
    projeto && desenharRotas();
    return tentar(() => ponte.guardarRotas(pasta, rotas.get(pasta)));
}

/** A pessoa mudou alguma coisa na rota que está na tela. */
function mudouRota(mudancas) {
    if (mostrandoRota || rotaEscolhida() === null) {
        return;
    }
    const { pasta } = projeto;
    Object.assign(rotaEscolhida(), mudancas);
    clearTimeout(porSalvar.get(pasta));
    porSalvar.set(pasta, setTimeout(() => guardarRotas(pasta), PAUSA_DA_ROTA));
}

/** Ao fechar a IDE. */
const salvarRotas = () => Promise.all([...porSalvar.keys()].map((pasta) => guardarRotas(pasta)));

// ---------- A rota ----------

const novoEditorDaRota = (id, opcoes) => monaco.editor.create($(id), {
    theme: 'phptypes', automaticLayout: true, contextmenu: false, scrollBeyondLastLine: false, minimap: { enabled: false }, lineNumbersMinChars: 3, folding: true,
    fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 13, stickyScroll: { enabled: false }, bracketPairColorization: { enabled: false }, wordWrap: 'on', ...opcoes,
});

function mostrarRota() {
    const rota = rotaEscolhida();
    if (rota === null) {
        return;
    }
    if (editorDoCorpo === null) {
        editorDoCorpo = novoEditorDaRota('rota-json', { language: 'json', ariaLabel: 'Corpo em JSON' });
        editorDoCorpo.onDidChangeModelContent(() => mudouRota({ corpo: editorDoCorpo.getValue() }));
        editorDaResposta = novoEditorDaRota('resposta-texto', { readOnly: true, ariaLabel: 'Resposta' });
    }
    mostrandoRota = true;
    $('rota-nome').value = rota.nome;
    $('rota-metodo').value = rota.metodo;
    $('rota-endereco').value = rota.endereco;
    $('rota-token').value = rota.token;
    $('rota-tipo').value = rota.tipo;
    if (editorDoCorpo.getValue() !== rota.corpo) {
        editorDoCorpo.setValue(rota.corpo);
    }
    desenharPares('rota-campos', rota.campos, 'campos');
    desenharPares('rota-cabecalhos', rota.cabecalhos, 'cabecalhos');
    mostrandoRota = false;
    mostrarTipoDoCorpo();
    mostrarResposta();
}

function mostrarTipoDoCorpo() {
    const { tipo } = rotaEscolhida();
    $('rota-json').hidden = tipo !== 'json';
    $('rota-campos').hidden = tipo !== 'formulario';
    $('rota-sem-corpo').hidden = tipo !== 'nenhum';
}

/** Linhas de nome e valor. Sempre sobra uma vazia no fim, para escrever a próxima. */
function desenharPares(id, pares, chave) {
    const linhas = () => [...$(id).children];
    const ler = () => linhas().map((l) => ({ nome: l.children[0].value, valor: l.children[1].value })).filter((p) => p.nome !== '' || p.valor !== '');
    const linhaNova = ({ nome, valor }) => {
        const aoEscrever = () => {
            const ultima = linhas().at(-1);
            [...ultima.querySelectorAll('input')].some((c) => c.value !== '') && $(id).append(linhaNova({ nome: '', valor: '' }));
            mudouRota({ [chave]: ler() });
        };
        const campo = (texto, value) => {
            const c = criar('input', { value, placeholder: texto, spellcheck: false, oninput: aoEscrever });
            c.setAttribute('aria-label', texto);
            return c;
        };
        const tirar = criar('button', { className: 'icone', title: 'Tirar', onclick: () => {
            linha === linhas().at(-1) || linha.remove();
            mudouRota({ [chave]: ler() });
        } }, icone('fechar'));
        tirar.setAttribute('aria-label', 'Tirar');
        const linha = criar('div', { className: 'par' }, campo('Nome', nome), campo('Valor', valor), tirar);
        return linha;
    };
    $(id).replaceChildren(...[...pares, { nome: '', valor: '' }].map(linhaNova));
}

async function enviarRota() {
    const rota = rotaEscolhida();
    if (rota === null || respostas.get(rota.id)?.enviando) {
        return;
    }
    const { pasta } = projeto;
    respostas.set(rota.id, { enviando: true });
    mostrarResposta();
    porSalvar.has(pasta) && guardarRotas(pasta);
    const resposta = await ponte.enviarRota(pasta, rota).catch((e) => ({ erro: e.message }));
    respostas.set(rota.id, resposta);
    rota === rotaEscolhida() && mostrarResposta();
}

// ---------- A resposta ----------

function mostrarResposta() {
    const resposta = respostas.get(rotaEscolhida().id) ?? null;
    const { enviando = false, erro, cancelado, status, nome, tempo, tamanho, tipo, texto, cabecalhos = [], cortado, para } = resposta ?? {};
    $('rota-enviar').textContent = enviando ? 'Cancelar' : 'Enviar';
    $('rota-enviar').classList.toggle('principal', !enviando);
    const temResposta = status !== undefined;
    const aviso = enviando ? 'Esperando a resposta…'
        : erro ?? (cancelado ? 'Pedido cancelado.'
            : !temResposta ? 'A resposta aparece aqui. Envie com o botão ou com Ctrl+Enter.'
                : para ? `O servidor mandou ir para ${para}`
                    : texto === null ? `A resposta é um arquivo (${tipo || 'tipo desconhecido'}), e não um texto.`
                        : tamanho === 0 ? 'A resposta veio sem corpo.' : cortado ? 'A resposta é muito grande. Este é o começo dela.' : '');
    $('resposta-aviso').textContent = aviso;
    $('resposta-aviso').hidden = aviso === '';
    $('resposta-aviso').classList.toggle('com-erro', erro !== undefined);
    $('resposta-resumo').hidden = !temResposta;
    if (temResposta) {
        $('resposta-status').textContent = `${status} ${nome}`.trim();
        $('resposta-status').className = status < 300 ? 'bom' : status < 400 ? 'desvio' : 'ruim';
        $('resposta-numeros').textContent = `${tempo} ms · ${tamanhoEscrito(tamanho)}`;
    }
    $('resposta-cabecalhos').replaceChildren(...cabecalhos.map(([n, v]) => criar('p', {}, criar('b', { textContent: n }), ` ${v}`)));
    const mostrar = Boolean(texto);
    $('resposta-texto').classList.toggle('vazio', !mostrar);
    const antigo = editorDaResposta.getModel();
    const lingua = LINGUA_DA_RESPOSTA.find(([padrao]) => padrao.test(tipo ?? ''))?.[1] ?? 'plaintext';
    editorDaResposta.setModel(mostrar ? monaco.editor.createModel(lingua === 'json' ? arrumarJson(texto) : texto, lingua) : null);
    antigo?.dispose();
}

const tamanhoEscrito = (bytes) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 ** 2
    ? `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB` : `${(bytes / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`);

/** Só muda os espaços: refazer pelo JSON.parse trocaria números grandes e chaves repetidas. */
function arrumarJson(texto) {
    try {
        JSON.parse(texto);
    } catch {
        return texto;
    }
    let nivel = 0;
    const linha = () => `\n${'  '.repeat(nivel)}`;
    return texto.match(/"(?:[^"\\]|\\.)*"|\{\s*\}|\[\s*\]|[{}[\],:]|[^\s"{}[\],:]+/g).map((p) => {
        if (/^(\{\s*\}|\[\s*\])$/.test(p)) {
            return p[0] + p.at(-1);
        }
        if (p === '{' || p === '[') {
            nivel++;
            return p + linha();
        }
        if (p === '}' || p === ']') {
            nivel--;
            return linha() + p;
        }
        return p === ',' ? p + linha() : p === ':' ? ': ' : p;
    }).join('');
}

/** As partes do pedido e as da resposta: um botão mostra a sua e esconde as vizinhas. */
function ligarPartes(grupo) {
    const botoes = [...grupo.querySelectorAll('[data-parte]')];
    for (const botao of botoes) {
        botao.onclick = () => botoes.forEach((b) => {
            b.setAttribute('aria-selected', b === botao);
            $(b.dataset.parte).hidden = b !== botao;
        });
    }
}

function ligarRotas() {
    $('rotas-nova').onclick = novaRota;
    $('rotas-primeira').onclick = novaRota;
    $('rotas-cookies').onclick = () => tentar(async () => {
        await ponte.esquecerCookiesDasRotas(projeto.pasta);
        recado('Os cookies deste projeto foram esquecidos. As rotas saíram das contas.');
    });
    for (const [id, campo] of [['rota-nome', 'nome'], ['rota-metodo', 'metodo'], ['rota-endereco', 'endereco'], ['rota-token', 'token'], ['rota-tipo', 'tipo']]) {
        $(id).oninput = () => {
            mudouRota({ [campo]: $(id).value });
            campo === 'tipo' ? mostrarTipoDoCorpo() : desenharRotas();
        };
    }
    $('rota-ver-token').onclick = () => {
        const mostrar = $('rota-token').type === 'password';
        $('rota-token').type = mostrar ? 'text' : 'password';
        $('rota-ver-token').setAttribute('aria-pressed', mostrar);
    };
    $('rota-enviar').onclick = () => (respostas.get(rotaEscolhida().id)?.enviando ? tentar(() => ponte.cancelarRota(projeto.pasta)) : tentar(enviarRota));
    // Só nesta página: no editor, o Ctrl+Enter abre uma linha.
    $('rota-pagina').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.target === $('rota-endereco'))) {
            e.preventDefault();
            e.stopPropagation();
            tentar(enviarRota);
        }
    }, true);
    document.querySelectorAll('#rota-pagina .partes').forEach(ligarPartes);
}
