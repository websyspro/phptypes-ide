'use strict';
/* global ponte, $, criar, tentar, icone, monaco, mostrarFerramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, recado, pedirNome, abrirMenuEm, confirmar */

const PAUSA_DA_ROTA = 500; // salva quando a pessoa para de escrever
const LINGUA_DA_RESPOSTA = [[/json/i, 'json'], [/html/i, 'html'], [/xml/i, 'xml'], [/javascript/i, 'javascript'], [/css/i, 'css']];

let workspaces = null; // [{ id, nome, pastas: [{ id, nome, rotas }] }], como principal/rotas.js os guarda
let escolhida = null; // o id da rota na aba
const fechados = new Set(); // workspaces e pastas recolhidos
/** id => a última resposta, { erro } ou { enviando: true } */
const respostas = new Map();
let abaDasRotas = false; // a aba continua quando outra fica na frente
let editorDoCorpo = null;
let editorDaResposta = null;
let mostrandoRota = false; // a tela está sendo preenchida: nada disso é mudança da pessoa
let porSalvar = null; // a espera para salvar

/** Onde a rota está. @returns {?{ workspace: object, pasta: object, rota: object }} */
function achar(id) {
    for (const workspace of workspaces ?? []) {
        for (const pasta of workspace.pastas) {
            const rota = pasta.rotas.find((r) => r.id === id);
            if (rota) {
                return { workspace, pasta, rota };
            }
        }
    }
    return null;
}

const rotaEscolhida = () => achar(escolhida)?.rota ?? null;
const nomeDaRota = ({ nome, endereco }) => nome || endereco || 'Rota nova';

function abrirRotas() {
    if (projeto === null) {
        return;
    }
    mostrarFerramenta('rotas');
    return tentar(async () => {
        await carregarRotas();
        rotaEscolhida() && mostrarRotas(true);
    });
}

async function carregarRotas() {
    if (workspaces === null) {
        const lidos = await ponte.lerRotas();
        workspaces ??= lidos;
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

/** O projeto da janela mudou. As rotas são as mesmas em todos. */
function atualizarRotas() {
    if (projeto === null) {
        abaDasRotas && fecharRotas();
        return;
    }
    tentar(carregarRotas);
}

// ---------- Lista ----------

function botaoDeIcone(desenho, titulo, aoClicar, classe = '') {
    const botao = criar('button', { className: `icone ${classe}`, title: titulo, onclick: aoClicar }, icone(desenho));
    botao.setAttribute('aria-label', titulo);
    return botao;
}

/** Uma linha que abre e fecha: um workspace ou uma pasta. */
function ramo(classe, item, desenho, botoes) {
    const aberto = !fechados.has(item.id);
    const nome = criar('button', { className: 'ramo', title: item.nome, onclick: () => {
        aberto ? fechados.add(item.id) : fechados.delete(item.id);
        desenharRotas();
    } }, icone('lado'), ...(desenho ? [icone(desenho)] : []), criar('span', { textContent: item.nome }));
    nome.setAttribute('aria-expanded', aberto);
    const linha = criar('div', { className: `no ${classe}` }, nome, ...botoes);
    linha.dataset.id = item.id;
    return linha;
}

function linhaDaRota(rota) {
    const escolher = criar('button', { onclick: () => abrirRota(rota), title: `${rota.metodo} ${rota.endereco}` },
        criar('b', { className: rota.metodo, textContent: rota.metodo }), criar('span', { textContent: nomeDaRota(rota) }));
    const linha = criar('div', { className: 'rota' }, escolher, botaoDeIcone('fechar', `Excluir ${nomeDaRota(rota)}`, () => excluirRota(rota)));
    linha.classList.toggle('ativo', rota.id === escolhida);
    return linha;
}

/** O menu dos três pontos, embaixo do botão. */
const maisOpcoes = (nome, itens) => botaoDeIcone('pontos', `Mais opções de ${nome}`, (e) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    e.stopPropagation();
    abrirMenuEm(left, bottom, itens);
});

function desenharRotas() {
    if (workspaces === null) {
        return;
    }
    $('rotas-vazio').hidden = workspaces.length > 0;
    $('rotas-cookies').hidden = achar(escolhida) === null;
    $('rotas-lista').replaceChildren(...workspaces.flatMap((workspace) => [
        ramo('workspace', workspace, null, [
            botaoDeIcone('novaPasta', `Nova pasta em ${workspace.nome}`, () => novaPasta(workspace)),
            maisOpcoes(workspace.nome, [['Renomear', () => renomearNasRotas(workspace)], ['Excluir', () => tentar(() => excluirWorkspace(workspace))]]),
        ]),
        ...(fechados.has(workspace.id) ? [] : workspace.pastas.length === 0 ? [criar('p', { className: 'nada', textContent: 'Crie uma pasta para as rotas.' })]
            : workspace.pastas.flatMap((pasta) => [
                ramo('pasta', pasta, 'pasta', [
                    botaoDeIcone('mais', `Nova rota em ${pasta.nome}`, () => novaRota(pasta), 'nova-rota'),
                    maisOpcoes(pasta.nome, [['Renomear', () => renomearNasRotas(pasta)], ['Excluir', () => tentar(() => excluirPasta(workspace, pasta))]]),
                ]),
                ...(fechados.has(pasta.id) ? [] : pasta.rotas.map(linhaDaRota)),
            ])),
    ]));
}

/** Um campo na própria lista pede o nome. Vazio ou Esc: nada acontece. */
function pedirNaLista(depoisDe, classe, valor, responder) {
    const campo = criar('input', { value: valor, spellcheck: false, placeholder: 'Nome' });
    campo.setAttribute('aria-label', 'Nome');
    const linha = criar('div', { className: `no escrevendo ${classe}` }, campo);
    depoisDe ? depoisDe.after(linha) : $('rotas-lista').append(linha);
    $('rotas-vazio').hidden = true;
    pedirNome(campo, async (nome) => {
        nome && responder(nome);
        desenharRotas();
    });
    campo.focus();
    campo.select();
}

const linhaNaLista = (id) => [...$('rotas-lista').children].find((l) => l.dataset.id === id);

function novoWorkspace() {
    if (workspaces === null) {
        return; // ainda não leu os guardados
    }
    pedirNaLista(null, 'workspace', '', (nome) => {
        workspaces.push({ id: crypto.randomUUID(), nome, pastas: [] });
        guardarRotas();
    });
}

function novaPasta(workspace) {
    fechados.delete(workspace.id);
    desenharRotas();
    pedirNaLista(linhaNaLista(workspace.id), 'pasta', '', (nome) => {
        workspace.pastas.push({ id: crypto.randomUUID(), nome, rotas: [] });
        guardarRotas();
    });
}

function renomearNasRotas(item) {
    const linha = linhaNaLista(item.id);
    pedirNaLista(linha, linha.classList.contains('pasta') ? 'pasta' : 'workspace', item.nome, (nome) => {
        item.nome = nome;
        guardarRotas();
    });
    linha.hidden = true;
}

function abrirRota(rota) {
    escolhida = rota.id;
    desenharRotas();
    mostrarRotas(true);
}

function novaRota(pasta) {
    const rota = { id: crypto.randomUUID(), nome: '', metodo: 'GET', endereco: '/', token: '', cabecalhos: [], tipo: 'nenhum', corpo: '', campos: [] };
    pasta.rotas.push(rota);
    fechados.delete(pasta.id);
    abrirRota(rota);
    guardarRotas();
    $('rota-endereco').focus();
    $('rota-endereco').select();
}

/** Depois de tirar algo: se a rota da aba foi junto, a aba fecha. */
function depoisDeTirar() {
    if (achar(escolhida) === null) {
        escolhida = null;
        abaDasRotas && fecharRotas();
    }
    guardarRotas();
}

function excluirRota(rota) {
    const { pasta } = achar(rota.id);
    const lugar = pasta.rotas.indexOf(rota);
    pasta.rotas.splice(lugar, 1);
    depoisDeTirar();
    recado(`"${nomeDaRota(rota)}" foi excluída.`, [{ nome: 'Desfazer', fazer: () => {
        pasta.rotas.splice(lugar, 0, rota);
        guardarRotas();
    } }]);
}

async function excluirPasta(workspace, pasta) {
    if (await confirmar({ titulo: `Excluir a pasta ${pasta.nome}?`, texto: `As rotas dela (${pasta.rotas.length}) são apagadas junto.`, botao: 'Excluir' })) {
        workspace.pastas.splice(workspace.pastas.indexOf(pasta), 1);
        depoisDeTirar();
    }
}

async function excluirWorkspace(workspace) {
    if (await confirmar({ titulo: `Excluir o workspace ${workspace.nome}?`, texto: 'As pastas e as rotas dele são apagadas junto.', botao: 'Excluir' })) {
        workspaces.splice(workspaces.indexOf(workspace), 1);
        depoisDeTirar();
    }
}

/** Guarda já tudo. */
function guardarRotas() {
    clearTimeout(porSalvar);
    porSalvar = null;
    desenharRotas();
    return tentar(() => ponte.guardarRotas(workspaces));
}

/** A pessoa mudou alguma coisa na rota que está na tela. */
function mudouRota(mudancas) {
    if (mostrandoRota || rotaEscolhida() === null) {
        return;
    }
    Object.assign(rotaEscolhida(), mudancas);
    clearTimeout(porSalvar);
    porSalvar = setTimeout(guardarRotas, PAUSA_DA_ROTA);
}

/** Ao fechar a IDE. */
const salvarRotas = async () => porSalvar !== null && guardarRotas();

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
    const achada = achar(escolhida);
    if (achada === null || respostas.get(achada.rota.id)?.enviando) {
        return;
    }
    const { workspace, rota } = achada;
    respostas.set(rota.id, { enviando: true });
    mostrarResposta();
    porSalvar !== null && guardarRotas();
    const resposta = await ponte.enviarRota(workspace.id, rota, projeto?.pasta ?? null).catch((e) => ({ erro: e.message }));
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
    $('rotas-nova').onclick = novoWorkspace;
    $('rotas-primeira').onclick = novoWorkspace;
    $('rotas-cookies').onclick = () => tentar(async () => {
        await ponte.esquecerCookiesDasRotas(achar(escolhida).workspace.id);
        recado('Os cookies deste workspace foram esquecidos. As rotas saíram das contas.');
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
    $('rota-enviar').onclick = () => (respostas.get(rotaEscolhida().id)?.enviando ? tentar(() => ponte.cancelarRota(achar(escolhida).workspace.id)) : tentar(enviarRota));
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
