'use strict';
/* global item, fecharMenu, ponte, $, criar, tentar, icone, monaco, mostrarFerramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, recado, abrirMenuEm, confirmar */

const PAUSA_DA_ROTA = 500; // salva quando a pessoa para de escrever
const LINGUA_DA_RESPOSTA = [[/json/i, 'json'], [/html/i, 'html'], [/xml/i, 'xml'], [/javascript/i, 'javascript'], [/css/i, 'css']];

let workspaces = null; // [{ id, nome, pastas: [{ id, nome, rotas }] }], como principal/rotas.js os guarda
let escolhida = null; // o id da rota na aba
const fechados = new Set(); // pastas recolhidas
let abaDosWorkspaces = false;
let editando = null; // o workspace que o formulário está mudando; null é um novo
let daPasta = null; // { workspace, dentroDe, pasta } quando o formulário é de uma pasta; pasta null é uma nova
let variaveis = []; // as que estão no formulário
let doAmbiente = null; // { workspace, ambiente } quando o formulário é de um ambiente; ambiente null é um novo
/** id => a última resposta, { erro } ou { enviando: true } */
const respostas = new Map();
let abaDasRotas = false; // a aba continua quando outra fica na frente
let editorDoCorpo = null;
let editorDaResposta = null;
let mostrandoRota = false; // a tela está sendo preenchida: nada disso é mudança da pessoa
let porSalvar = null; // a espera para salvar

/** As pastas de uma lista e as de dentro delas. */
const todasAsPastas = (pastas) => pastas.flatMap((p) => [p, ...todasAsPastas(p.pastas)]);
const contarRotas = (pastas) => todasAsPastas(pastas).reduce((total, p) => total + p.rotas.length, 0);

/** Onde a rota está. "caminho" vai da pasta de fora até a dela. @returns {?{ workspace: object, caminho: object[], pasta: object, rota: object }} */
function achar(id, pastas = null, caminho = []) {
    if (pastas === null) {
        for (const workspace of workspaces ?? []) {
            const achada = achar(id, workspace.pastas);
            if (achada) {
                return { workspace, ...achada };
            }
        }
        return null;
    }
    for (const pasta of pastas) {
        const rota = pasta.rotas.find((r) => r.id === id);
        const achada = rota ? { caminho: [...caminho, pasta], pasta, rota } : achar(id, pasta.pastas, [...caminho, pasta]);
        if (achada) {
            return achada;
        }
    }
    return null;
}

const rotaEscolhida = () => achar(escolhida)?.rota ?? null;
/** Só um workspace aparece por vez. */
const workspaceAtual = () => (workspaces ?? []).find((w) => w.id === localStorage.getItem('workspace')) ?? workspaces?.[0] ?? null;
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
        abaDosWorkspaces && fecharWorkspaces();
        abaDasRotas && fecharRotas();
        return;
    }
    tentar(carregarRotas);
}

// ---------- A aba dos workspaces ----------

function abasDosWorkspaces() {
    const [nome, desenho] = daPasta ? [daPasta.pasta?.nome ?? 'Nova pasta', 'pasta']
        : doAmbiente ? [doAmbiente.ambiente?.nome ?? 'Novo ambiente', 'ajustes'] : ['Workspaces', 'trocar'];
    return abaDosWorkspaces ? [{ id: 'workspaces-pagina', nome, desenho, mostrar: () => mostrarWorkspaces(), fechar: fecharWorkspaces }] : [];
}

function mostrarWorkspaces() {
    deixarSo('workspaces-pagina');
    abaDosWorkspaces = true;
    $('workspaces-pagina').hidden = false;
    desenharAbas();
    desenharWorkspaces();
}

function fecharWorkspaces() {
    abaDosWorkspaces = false;
    $('workspaces-pagina').hidden = true;
    desenharAbas();
    voltarAoArquivo();
}

/** @param {?object} workspace o que vai mudar; sem ele, um novo */
function abrirFormulario(workspace = null) {
    if (workspaces === null) {
        return; // ainda não leu os guardados
    }
    daPasta = doAmbiente = null;
    editando = workspace;
    preencherFormulario(workspace);
}

/** @param {object} dentroDe o workspace ou a pasta onde ela fica */
function abrirFormularioDaPasta(workspace, dentroDe, pasta = null) {
    editando = doAmbiente = null;
    daPasta = { workspace, dentroDe, pasta };
    preencherFormulario(pasta);
}

function abrirFormularioDoAmbiente(workspace, ambiente = null) {
    editando = daPasta = null;
    doAmbiente = { workspace, ambiente };
    preencherFormulario(ambiente);
}

function preencherFormulario(item) {
    $('workspace-nome').value = item?.nome ?? '';
    $('workspace-descricao').value = item?.descricao ?? '';
    variaveis = item?.variaveis ?? [];
    desenharPares('pasta-variaveis', variaveis, (lista) => { variaveis = lista; });
    document.querySelectorAll('#workspace-form [data-com-variaveis]').forEach((e) => { e.hidden = !daPasta && !doAmbiente; });
    document.querySelectorAll('#workspace-form [data-sem-ambiente]').forEach((e) => { e.hidden = doAmbiente !== null; });
    $('variaveis-dica').textContent = doAmbiente
        ? 'Com este ambiente escolhido, use {{nome}} no endereço. Ele vale mais que a variável de mesmo nome da pasta.'
        : 'Use no endereço das rotas desta pasta, como https://localhost/api/{{variableX}}';
    mostrarFormulario(true);
    mostrarWorkspaces();
    $('workspace-nome').focus();
}

/** O formulário fica sozinho na aba: os cards saem enquanto ele está aberto. */
function mostrarFormulario(mostrar) {
    $('workspace-form').hidden = !mostrar;
    $('workspaces-lista-titulo').hidden = mostrar;
    $('workspaces-cards').hidden = mostrar;
    $('workspaces-titulo').textContent = daPasta ? (daPasta.pasta ? 'Editar pasta' : `Nova pasta em ${daPasta.dentroDe.nome}`)
        : doAmbiente ? (doAmbiente.ambiente ? 'Editar ambiente' : `Novo ambiente em ${doAmbiente.workspace.nome}`)
            : editando ? 'Editar workspace' : 'Novo workspace';
}

/** Quem editava um workspace volta para os cards; o resto sai da aba. */
function cancelarFormulario() {
    mostrarFormulario(false);
    editando ? desenharWorkspaces() : fecharWorkspaces();
}

function salvarFormulario() {
    const nome = $('workspace-nome').value.trim();
    if (nome === '') {
        return;
    }
    const dados = { nome, descricao: $('workspace-descricao').value.trim() };
    const limpas = variaveis.filter((v) => v.nome.trim() !== '').map((v) => ({ nome: v.nome.trim(), valor: v.valor.trim() }));
    mostrarFormulario(false);
    if (doAmbiente) {
        const { workspace, ambiente } = doAmbiente;
        const salvo = ambiente ?? { id: crypto.randomUUID() };
        Object.assign(salvo, { nome, variaveis: limpas });
        if (!ambiente) {
            workspace.ambientes.push(salvo);
            usarAmbiente(workspace, salvo);
        }
        guardarRotas();
        fecharWorkspaces();
    } else if (daPasta) {
        const { dentroDe, pasta } = daPasta;
        Object.assign(dados, { variaveis: limpas });
        pasta ? Object.assign(pasta, dados) : dentroDe.pastas.push({ id: crypto.randomUUID(), ...dados, pastas: [], rotas: [] });
        fechados.delete(dentroDe.id);
        guardarRotas();
        fecharWorkspaces();
    } else if (editando) {
        Object.assign(editando, dados);
        guardarRotas();
        desenharWorkspaces();
    } else {
        const novo = { id: crypto.randomUUID(), ...dados, pastas: [], ambientes: [] };
        workspaces.push(novo);
        usarWorkspace(novo);
        guardarRotas();
    }
}

function desenharWorkspaces() {
    const atual = workspaceAtual();
    $('workspaces-cards').replaceChildren(...workspaces.map((workspace) => {
        const rotas = contarRotas(workspace.pastas);
        const usar = criar('button', { className: 'usar', onclick: () => usarWorkspace(workspace) },
            criar('b', { textContent: workspace.nome }), criar('p', { textContent: workspace.descricao || 'Sem descrição' }),
            criar('small', { textContent: `${todasAsPastas(workspace.pastas).length} pasta(s) · ${rotas} rota(s)${workspace === atual ? ' · em uso' : ''}` }));
        const card = criar('div', { className: 'card' }, usar, criar('div', { className: 'acoes' },
            botaoDeIcone('ajustes', `Editar ${workspace.nome}`, () => abrirFormulario(workspace)),
            botaoDeIcone('lixeira', `Excluir ${workspace.nome}`, () => tentar(() => excluirWorkspace(workspace)))));
        card.classList.toggle('ativo', workspace === atual);
        return card;
    }));
}

function usarWorkspace(workspace) {
    localStorage.setItem('workspace', workspace.id);
    abaDosWorkspaces = false;
    $('workspaces-pagina').hidden = true;
    const achada = achar(escolhida);
    if (achada && achada.workspace !== workspace) {
        escolhida = null;
        abaDasRotas = false;
        $('rota-pagina').hidden = true;
    }
    desenharRotas();
    desenharAbas();
    voltarAoArquivo();
}

// ---------- Ambientes ----------

/** O padrão do workspace, guardado com ele: pode não haver nenhum. */
const ambienteAtual = (workspace) => {
    const id = workspace.ambiente ?? localStorage.getItem(`ambiente-${workspace.id}`); // onde a escolha ficava antes
    return workspace.ambientes.find((a) => a.id === id) ?? null;
};

function usarAmbiente(workspace, ambiente) {
    workspace.ambiente = ambiente?.id ?? '';
}

async function excluirAmbiente(workspace, ambiente) {
    if (await confirmar({ titulo: `Excluir o ambiente ${ambiente.nome}?`, texto: 'As variáveis dele são apagadas junto.', botao: 'Excluir' })) {
        workspace.ambientes.splice(workspace.ambientes.indexOf(ambiente), 1);
        doAmbiente?.ambiente === ambiente && abaDosWorkspaces && fecharWorkspaces();
        guardarRotas();
    }
}

function desenharAmbientes(workspace) {
    $('ambientes').hidden = workspace === null;
    const emUso = workspace && ambienteAtual(workspace);
    $('ambientes-lista').replaceChildren(...(workspace?.ambientes ?? []).map((ambiente) => {
        const escolhido = ambiente === emUso;
        const escolher = criar('button', { title: escolhido ? 'Em uso. Clique para não usar ambiente.' : `Usar ${ambiente.nome}`, onclick: () => {
            usarAmbiente(workspace, escolhido ? null : ambiente);
            guardarRotas();
        } }, icone(escolhido ? 'feito' : 'circulo'), criar('span', { textContent: ambiente.nome }));
        escolher.setAttribute('aria-pressed', escolhido);
        const linha = criar('div', { className: 'ambiente' }, escolher, maisOpcoes(workspace, ambiente, ambiente.nome));
        linha.dataset.id = ambiente.id;
        return linha;
    }));
    workspace?.ambientes.length === 0 && $('ambientes-lista').append(criar('p', { className: 'nada', textContent: 'Nenhum ambiente ainda.' }));
}

// ---------- Arrastar ----------

const TIPO_ARRASTADO = 'text/phptypes-rota';

/** Uma pasta não entra nela mesma, e uma rota só mora em pasta. */
function podeMover(item, destino, workspace) {
    if (item.rotas) {
        return !todasAsPastas([item]).includes(destino) && !destino.pastas.includes(item);
    }
    return destino !== workspace && !destino.rotas.includes(item);
}

/** @param {object} item a rota ou a pasta @param {object} destino a pasta, ou o workspace para uma pasta voltar ao começo */
function mover(item, destino, workspace) {
    const chave = item.rotas ? 'pastas' : 'rotas';
    const origem = [workspace, ...todasAsPastas(workspace.pastas)].find((p) => p[chave]?.includes(item));
    origem[chave].splice(origem[chave].indexOf(item), 1);
    destino[chave].push(item);
    fechados.delete(destino.id);
    guardarRotas();
}

let arrastado = null; // o que a pessoa está arrastando

/** @param {HTMLElement} linha @param {object} item o que sai dela @param {?object} destino onde cai o que for solto nela */
function arrastarNasRotas(linha, item, destino, workspace) {
    if (item) {
        linha.draggable = true;
        linha.ondragstart = (e) => {
            arrastado = item;
            e.dataTransfer.setData(TIPO_ARRASTADO, item.id);
        };
    }
    linha.ondragover = (e) => {
        if (e.dataTransfer.types.includes(TIPO_ARRASTADO) && arrastado && podeMover(arrastado, destino, workspace)) {
            e.preventDefault();
            linha.classList.add('recebe');
        }
    };
    linha.ondragleave = (e) => linha.contains(e.relatedTarget) || linha.classList.remove('recebe');
    linha.ondrop = (e) => {
        e.preventDefault();
        linha.classList.remove('recebe');
        arrastado && podeMover(arrastado, destino, workspace) && mover(arrastado, destino, workspace);
        arrastado = null;
    };
}

// ---------- O menu de uma pasta ou de uma rota ----------

let pastaSelecionada = null; // a última em que a pessoa mexeu: continua marcada quando o foco sai

function deslocar(lista, coisa, passo) {
    const lugar = lista.indexOf(coisa);
    lista.splice(lugar, 1);
    lista.splice(lugar + passo, 0, coisa);
    guardarRotas();
}

/** O fim dos dois menus: a posição entre as vizinhas. */
const itensDePosicao = (lista, coisa) => [
    null,
    item('Ir para cima', 'cima', () => deslocar(lista, coisa, -1), 'Ctrl+↑', lista.indexOf(coisa) > 0),
    item('Ir para baixo', 'baixo', () => deslocar(lista, coisa, 1), 'Ctrl+↓', lista.indexOf(coisa) < lista.length - 1),
];

/** @returns {?any[]} o menu da pasta ou da rota com este id */
function menuDe(workspace, id) {
    const ambiente = workspace.ambientes.find((a) => a.id === id);
    if (ambiente) {
        return [
            item('Editar', 'ajustes', () => abrirFormularioDoAmbiente(workspace, ambiente), 'Ctrl+E'),
            item('Excluir', 'lixeira', () => tentar(() => excluirAmbiente(workspace, ambiente)), 'Ctrl+Delete'),
        ];
    }
    const dentroDe = [workspace, ...todasAsPastas(workspace.pastas)].find((p) => p.pastas.some((f) => f.id === id));
    if (dentroDe) {
        const pasta = dentroDe.pastas.find((p) => p.id === id);
        return [
            item('Editar', 'ajustes', () => abrirFormularioDaPasta(workspace, dentroDe, pasta), 'Ctrl+E'),
            item('Excluir', 'lixeira', () => tentar(() => excluirPasta(dentroDe, pasta)), 'Ctrl+Delete'),
            ...itensDePosicao(dentroDe.pastas, pasta),
        ];
    }
    const achada = achar(id);
    return achada && [
        item('Editar', 'ajustes', () => { abrirRota(achada.rota); $('rota-nome').focus(); }, 'Ctrl+E'),
        item('Excluir', 'lixeira', () => excluirRota(achada.rota), 'Ctrl+Delete'),
        ...itensDePosicao(achada.pasta.rotas, achada.rota),
    ];
}

/** O botão dos três pontos de uma linha. Os botões do menu levam o id dela, para os atalhos valerem com ele aberto. */
const maisOpcoes = (workspace, coisa, nome) => botaoDeIcone('pontos', `Mais opções de ${nome}`, (e) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    e.stopPropagation();
    e.currentTarget.parentElement.querySelector('button').focus(); // a linha fica sendo a selecionada
    abrirMenuEm(left, bottom, menuDe(workspace, coisa.id));
    $('menu').querySelectorAll('button').forEach((b) => { b.dataset.daLinha = coisa.id; });
});

/** A pasta ou rota em foco, ou a do menu aberto. */
const linhaEmFoco = () => document.activeElement?.dataset.daLinha ?? document.activeElement?.closest(':is(#rotas-lista, #ambientes-lista) > :is(.pasta, .rota, .ambiente)')?.dataset.id;

/** Com uma pasta ou rota em foco, estas teclas são dela. @returns {boolean} true se a tecla era dela */
function usarAtalhoDasRotas(e) {
    const id = linhaEmFoco();
    const workspace = workspaceAtual();
    if (!id || !workspace || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) {
        return false;
    }
    const tecla = `ctrl+${{ ArrowUp: '↑', ArrowDown: '↓' }[e.key] ?? e.key}`.toLowerCase();
    const escolhido = menuDe(workspace, id)?.find((i) => i && i[2].toLowerCase() === tecla);
    if (!escolhido) {
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) {
        fecharMenu();
        escolhido[3]() && tentar(escolhido[1]);
    }
    return true;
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
    const nome = criar('button', { className: 'ramo', title: item.descricao || item.nome, onclick: () => {
        aberto ? fechados.add(item.id) : fechados.delete(item.id);
        desenharRotas();
    } }, icone('lado'), ...(desenho ? [icone(desenho)] : []), criar('span', { textContent: item.nome }));
    nome.setAttribute('aria-expanded', aberto);
    const linha = criar('div', { className: `no ${classe}` }, nome, ...botoes);
    linha.dataset.id = item.id;
    return linha;
}

function linhaDaRota(workspace, rota, nivel) {
    const escolher = criar('button', { onclick: () => abrirRota(rota), title: `${rota.metodo} ${rota.endereco}` },
        criar('b', { className: rota.metodo, textContent: rota.metodo }), criar('span', { textContent: nomeDaRota(rota) }));
    const linha = criar('div', { className: 'rota' }, escolher, maisOpcoes(workspace, rota, nomeDaRota(rota)));
    linha.dataset.id = rota.id;
    linha.classList.toggle('ativo', rota.id === escolhida);
    linha.style.setProperty('--nivel', nivel);
    return linha;
}

function desenharRotas() {
    if (workspaces === null) {
        return;
    }
    const workspace = workspaceAtual();
    const emFoco = linhaEmFoco(); // redesenhar não pode tirar o foco dela
    $('rotas-vazio').hidden = workspace !== null;
    // $('rotas-cookies').hidden = !workspace || contarRotas(workspace.pastas) === 0;
    if (workspace === null) {
        desenharAmbientes(null);
        $('rotas-lista').replaceChildren();
        return;
    }
    const cabeca = criar('div', { className: 'no workspace', title: workspace.descricao || workspace.nome },
        criar('span', { textContent: workspace.nome }), botaoDeIcone('novaPasta', `Nova pasta em ${workspace.nome}`, () => abrirFormularioDaPasta(workspace, workspace)));
    cabeca.dataset.id = workspace.id;
    arrastarNasRotas(cabeca, null, workspace, workspace);
    const linhasDaPasta = (pasta, dentroDe, nivel) => {
        const linha = ramo('pasta', pasta, 'pasta', [
            botaoDeIcone('novaPasta', `Nova pasta em ${pasta.nome}`, () => abrirFormularioDaPasta(workspace, pasta), 'nova-pasta'),
            botaoDeIcone('mais', `Nova rota em ${pasta.nome}`, () => novaRota(pasta), 'nova-rota'),
            maisOpcoes(workspace, pasta, pasta.nome),
        ]);
        linha.classList.toggle('selecionada', pasta.id === pastaSelecionada);
        linha.addEventListener('focusin', () => {
            pastaSelecionada = pasta.id;
            [...$('rotas-lista').children].forEach((l) => l.classList.toggle('selecionada', l === linha));
        });
        linha.style.setProperty('--nivel', nivel);
        arrastarNasRotas(linha, pasta, pasta, workspace);
        return [linha, ...(fechados.has(pasta.id) ? [] : [
            ...pasta.pastas.flatMap((p) => linhasDaPasta(p, pasta, nivel + 1)),
            ...pasta.rotas.map((rota) => {
                const daRota = linhaDaRota(workspace, rota, nivel);
                arrastarNasRotas(daRota, rota, pasta, workspace); // soltar sobre uma rota é soltar na pasta dela
                return daRota;
            }),
        ])];
    };
    $('rotas-lista').replaceChildren(cabeca, ...(workspace.pastas.length === 0 ? [criar('p', { className: 'nada', textContent: 'Crie uma pasta para as rotas.' })]
        : workspace.pastas.flatMap((pasta) => linhasDaPasta(pasta, workspace, 0))));
    desenharAmbientes(workspace);
    pintarRota(); // o ambiente, as variáveis ou o lugar da rota podem ter mudado
    emFoco && $('rotas').querySelector(`[data-id="${emFoco}"] > button`)?.focus();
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

/** Se o formulário aberto é de uma pasta que vai sair, a aba fecha. */
function fecharFormularioDe(pastas) {
    daPasta && abaDosWorkspaces && (pastas.includes(daPasta.pasta) || pastas.includes(daPasta.dentroDe)) && fecharWorkspaces();
}

async function excluirPasta(dentroDe, pasta) {
    const dentro = todasAsPastas([pasta]);
    const texto = `Tudo o que está nela é apagado junto: ${dentro.length - 1} pasta(s) e ${contarRotas([pasta])} rota(s).`;
    if (await confirmar({ titulo: `Excluir a pasta ${pasta.nome}?`, texto, botao: 'Excluir' })) {
        dentroDe.pastas.splice(dentroDe.pastas.indexOf(pasta), 1);
        fecharFormularioDe(dentro);
        depoisDeTirar();
    }
}

async function excluirWorkspace(workspace) {
    if (await confirmar({ titulo: `Excluir o workspace ${workspace.nome}?`, texto: 'As pastas e as rotas dele são apagadas junto.', botao: 'Excluir' })) {
        fecharFormularioDe(todasAsPastas(workspace.pastas));
        doAmbiente?.workspace === workspace && abaDosWorkspaces && fecharWorkspaces();
        workspaces.splice(workspaces.indexOf(workspace), 1);
        depoisDeTirar();
        abaDosWorkspaces && desenharWorkspaces();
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
    fecharSugestoes();
    $('rota-nome').value = rota.nome;
    $('rota-metodo').value = rota.metodo;
    if ($('rota-endereco').value !== rota.endereco) {
        $('rota-endereco').value = rota.endereco;
        esquecerPassos(rota.endereco);
    }
    $('rota-token').value = rota.token;
    $('rota-tipo').value = rota.tipo;
    if (editorDoCorpo.getValue() !== rota.corpo) {
        editorDoCorpo.setValue(rota.corpo);
    }
    pintarRota();
    desenharPares('rota-campos', rota.campos, (campos) => mudouRota({ campos }));
    desenharPares('rota-cabecalhos', rota.cabecalhos, (cabecalhos) => mudouRota({ cabecalhos }));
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
function desenharPares(id, pares, aoMudar) {
    const linhas = () => [...$(id).children];
    const ler = () => linhas().map((l) => ({ nome: l.children[0].value, valor: l.children[1].value })).filter((p) => p.nome !== '' || p.valor !== '');
    const linhaNova = ({ nome, valor }) => {
        const aoEscrever = () => {
            const ultima = linhas().at(-1);
            [...ultima.querySelectorAll('input')].some((c) => c.value !== '') && $(id).append(linhaNova({ nome: '', valor: '' }));
            aoMudar(ler());
        };
        const campo = (texto, value) => {
            const c = criar('input', { value, placeholder: texto, spellcheck: false, oninput: aoEscrever });
            c.setAttribute('aria-label', texto);
            return c;
        };
        const tirar = criar('button', { className: 'icone', title: 'Tirar', onclick: () => {
            linha === linhas().at(-1) || linha.remove();
            aoMudar(ler());
        } }, icone('fechar'));
        tirar.setAttribute('aria-label', 'Tirar');
        const linha = criar('div', { className: 'par' }, campo('Nome', nome), campo('Valor', valor), tirar);
        return linha;
    };
    $(id).replaceChildren(...[...pares, { nome: '', valor: '' }].map(linhaNova));
}

/** Troca cada {{nome}} do endereço pelo valor. Vale a do ambiente escolhido e, depois, a da pasta mais de dentro. */
function aplicarVariaveis(endereco, caminho, ambiente) {
    return endereco.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_, nome) => {
        const variavel = [ambiente, ...caminho.toReversed()].flatMap((p) => p?.variaveis ?? []).find((v) => v.nome === nome);
        if (!variavel) {
            throw new Error(`Não achei a variável ${nome}. Crie no ambiente ou em Editar pasta.`);
        }
        return variavel.valor;
    });
}

async function enviarRota() {
    const achada = achar(escolhida);
    if (achada === null || respostas.get(achada.rota.id)?.enviando) {
        return;
    }
    const { workspace, caminho, rota } = achada;
    respostas.set(rota.id, { enviando: true });
    mostrarResposta();
    porSalvar !== null && guardarRotas();
    const resposta = await Promise.resolve()
        .then(() => ponte.enviarRota(workspace.id, { ...rota, endereco: aplicarVariaveis(rota.endereco, caminho, ambienteAtual(workspace)) }, projeto?.pasta ?? null))
        .catch((e) => ({ erro: e.message }));
    respostas.set(rota.id, resposta);
    rota === rotaEscolhida() && mostrarResposta();
}

// ---------- As variáveis do endereço ----------

let sugestaoMarcada = 0;

/** As que a rota enxerga, na ordem em que valem: a primeira de cada nome. */
function variaveisDaRota() {
    const { workspace, caminho } = achar(escolhida);
    const ambiente = ambienteAtual(workspace);
    const vistas = new Map();
    for (const [dono, origem] of [[ambiente, `ambiente ${ambiente?.nome}`], ...caminho.toReversed().map((p) => [p, `pasta ${p.nome}`])]) {
        for (const { nome, valor } of dono?.variaveis ?? []) {
            vistas.has(nome) || vistas.set(nome, { nome, valor, origem });
        }
    }
    return [...vistas.values()];
}

/** O "{{" ainda aberto antes do cursor: onde começa e o que já foi escrito. */
function variavelSendoEscrita() {
    const campo = $('rota-endereco');
    const achado = /\{\{\s*([^{}]*)$/.exec(campo.value.slice(0, campo.selectionStart));
    return achado && { inicio: achado.index, escrito: achado[1].toLowerCase() };
}

function fecharSugestoes() {
    $('rota-sugestoes').hidden = true;
}

function sugerirVariaveis() {
    const aberta = variavelSendoEscrita();
    if (!aberta || achar(escolhida) === null) {
        return fecharSugestoes();
    }
    const todas = variaveisDaRota();
    const achadas = todas.filter((v) => v.nome.toLowerCase().includes(aberta.escrito));
    const lista = $('rota-sugestoes');
    sugestaoMarcada = 0;
    lista.replaceChildren(...achadas.map((v, i) => {
        const opcao = criar('button', { onmousedown: (e) => e.preventDefault(), onclick: () => usarSugestao(v.nome) },
            criar('b', { textContent: v.nome }), criar('span', { textContent: v.valor }), criar('small', { textContent: v.origem }));
        opcao.setAttribute('role', 'option');
        opcao.setAttribute('aria-selected', i === 0);
        opcao.dataset.nome = v.nome;
        return opcao;
    }));
    achadas.length === 0 && lista.append(criar('p', { textContent: todas.length === 0 ? 'Nenhuma variável. Crie no ambiente ou na pasta.' : 'Nenhuma variável com esse nome.' }));
    lista.hidden = false;
    const campo = $('rota-endereco').getBoundingClientRect();
    const pagina = $('rota-pagina').getBoundingClientRect();
    Object.assign(lista.style, { left: `${campo.left - pagina.left}px`, top: `${campo.bottom - pagina.top + 4}px`, width: `${campo.width}px` });
}

function usarSugestao(nome) {
    const campo = $('rota-endereco');
    const { inicio } = variavelSendoEscrita();
    const depois = campo.value.slice(campo.selectionStart).replace(/^\s*\}\}/, '');
    const escrito = `${campo.value.slice(0, inicio)}{{${nome}}}`;
    campo.value = escrito + depois;
    campo.setSelectionRange(escrito.length, escrito.length);
    campo.dispatchEvent(new Event('input')); // guarda a rota e fecha a lista
    campo.focus();
}

/** Com a lista aberta, estas teclas são dela. @returns {boolean} true se a tecla era da lista */
function teclaNasSugestoes(e) {
    if ($('rota-sugestoes').hidden || e.target !== $('rota-endereco') || e.ctrlKey) {
        return false;
    }
    const opcoes = [...$('rota-sugestoes').querySelectorAll('button')];
    if (e.key === 'Escape') {
        fecharSugestoes();
    } else if (opcoes.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        sugestaoMarcada = (sugestaoMarcada + (e.key === 'ArrowDown' ? 1 : -1) + opcoes.length) % opcoes.length;
        opcoes.forEach((o, i) => o.setAttribute('aria-selected', i === sugestaoMarcada));
        opcoes[sugestaoMarcada].scrollIntoView({ block: 'nearest' });
    } else if (opcoes.length > 0 && (e.key === 'Enter' || e.key === 'Tab')) {
        usarSugestao(opcoes[sugestaoMarcada].dataset.nome);
    } else {
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
}

// ---------- O endereço e o caminho ----------

/**
 * Um campo de texto comum não afasta nem colore um pedaço do que se escreve. O endereço é um bloco editável que
 * responde como um campo: "value", "selectionStart", "setSelectionRange" e "select".
 */
function fazerCampoDoEndereco() {
    const campo = $('rota-endereco');
    const posicao = (no, deslocamento) => {
        const antes = document.createRange();
        antes.selectNodeContents(campo);
        antes.setEnd(no, deslocamento);
        return antes.toString().length;
    };
    Object.defineProperties(campo, {
        value: {
            get: () => campo.textContent.replace(/[\r\n]+/g, ''), // colar um texto de várias linhas não quebra o endereço
            set: (texto) => { campo.textContent = texto; },
        },
        selectionStart: {
            get: () => {
                const selecao = getSelection();
                return selecao.rangeCount && campo.contains(selecao.anchorNode) ? posicao(selecao.getRangeAt(0).startContainer, selecao.getRangeAt(0).startOffset) : campo.value.length;
            },
        },
    });
    campo.setSelectionRange = (inicio, fim = inicio) => getSelection().setBaseAndExtent(...pontoNoEndereco(inicio), ...pontoNoEndereco(fim));
    campo.select = () => campo.setSelectionRange(0, campo.value.length);
}

/** O lugar, na tela, da letra de número "lugar". Na borda de uma variável, o cursor fica do lado de fora. */
function pontoNoEndereco(lugar) {
    const campo = $('rota-endereco');
    for (const no of campo.childNodes) {
        const tamanho = no.textContent.length;
        const texto = no.nodeType === Node.TEXT_NODE;
        if (lugar < tamanho || (texto && lugar === tamanho)) {
            return [texto ? no : no.firstChild, lugar];
        }
        lugar -= tamanho;
    }
    return [campo, campo.childNodes.length];
}

let compondo = false; // um acento ainda não fechou: mexer no texto agora o estragaria

/** Refaz o endereço na tela, com cada {{variável}} em um bloco, e devolve o cursor ao lugar. */
function pintarRota() {
    const achada = achar(escolhida);
    if (achada === null || compondo) {
        return;
    }
    const nomes = [achada.workspace.nome, ...achada.caminho.map((p) => p.nome)];
    $('rota-caminho').replaceChildren(...nomes.flatMap((nome, i) => [...(i ? [icone('lado')] : []), criar('span', { textContent: nome })]));
    const campo = $('rota-endereco');
    const variaveis = variaveisDaRota();
    // o split com parênteses guarda as variáveis nas posições ímpares
    const novos = campo.value.split(/(\{\{[^{}]*\}\})/).map((pedaco, i) => {
        if (i % 2 === 0) {
            return document.createTextNode(pedaco);
        }
        const nome = pedaco.slice(2, -2).trim();
        const variavel = variaveis.find((v) => v.nome === nome);
        const marca = criar('mark', { className: variavel ? '' : 'falta', textContent: pedaco });
        marca.title = marca.dataset.dica = variavel ? `${variavel.valor}\n${variavel.origem}` : `A variável ${nome} não existe no ambiente nem na pasta.`;
        return marca;
    }).filter((no) => no.textContent !== '');
    const atuais = [...campo.childNodes].filter((no) => no.nodeName === 'BR' || no.textContent !== '');
    if (atuais.length === novos.length && atuais.every((no, i) => no.isEqualNode(novos[i]))) {
        return; // já está certo, e o cursor não se mexe
    }
    const editando = document.activeElement === campo;
    const cursor = editando ? campo.selectionStart : null;
    campo.replaceChildren(...novos);
    if (editando) {
        campo.setSelectionRange(cursor);
        mostrarCursor();
    }
}

/** Endereço comprido rola para o lado até o cursor aparecer. */
function mostrarCursor() {
    const campo = $('rota-endereco');
    const { left, right, height } = getSelection().getRangeAt(0).getBoundingClientRect();
    const caixa = campo.getBoundingClientRect();
    if (height > 0) {
        campo.scrollLeft += Math.max(0, right - caixa.right + 12) - Math.max(0, caixa.left + 12 - left);
    }
}

// Refazer o texto apaga o desfazer do navegador: o endereço guarda o seu.
let passos = { antes: [], depois: [], agora: '', quando: 0 };

const esquecerPassos = (texto) => { passos = { antes: [], depois: [], agora: texto, quando: 0 }; };

function guardarPasso() {
    const texto = $('rota-endereco').value;
    if (texto === passos.agora) {
        return;
    }
    // letras digitadas em seguida são desfeitas juntas
    if (Date.now() - passos.quando > 500 || Math.abs(texto.length - passos.agora.length) > 1) {
        passos.antes.push(passos.agora);
    }
    Object.assign(passos, { depois: [], agora: texto, quando: Date.now() });
}

/** @param {boolean} refazer */
function voltarPasso(refazer) {
    const [de, para] = refazer ? [passos.depois, passos.antes] : [passos.antes, passos.depois];
    if (de.length === 0) {
        return;
    }
    para.push(passos.agora);
    Object.assign(passos, { agora: de.pop(), quando: 0 });
    const campo = $('rota-endereco');
    campo.value = passos.agora;
    campo.focus();
    campo.setSelectionRange(passos.agora.length);
    campo.dispatchEvent(new Event('input'));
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
    $('rotas-nova').onclick = () => abrirFormulario();
    $('rotas-primeira').onclick = () => abrirFormulario();
    $('ambientes-novo').onclick = () => workspaceAtual() && abrirFormularioDoAmbiente(workspaceAtual());
    $('rotas-trocar').onclick = () => {
        if (workspaces !== null) {
            editando = null;
            daPasta = doAmbiente = null;
            mostrarFormulario(workspaces.length === 0);
            mostrarWorkspaces();
        }
    };
    $('workspace-cancelar').onclick = cancelarFormulario;
    $('workspace-form').onsubmit = (e) => {
        e.preventDefault();
        salvarFormulario();
    };
    // $('rotas-cookies').onclick = () => tentar(async () => {
        // await ponte.esquecerCookiesDasRotas(workspaceAtual().id);
        // recado('Os cookies deste workspace foram esquecidos. As rotas saíram das contas.');
    // });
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
    fazerCampoDoEndereco();
    const endereco = $('rota-endereco');
    endereco.addEventListener('input', () => { guardarPasso(); pintarRota(); sugerirVariaveis(); });
    endereco.addEventListener('compositionstart', () => { compondo = true; });
    endereco.addEventListener('compositionend', () => { compondo = false; pintarRota(); sugerirVariaveis(); });
    endereco.addEventListener('keydown', (e) => {
        const tecla = e.ctrlKey && !e.altKey && e.key.toLowerCase();
        if (tecla === 'z' || tecla === 'y') {
            e.preventDefault();
            e.stopPropagation();
            voltarPasso(tecla === 'y' || e.shiftKey);
        } else if (e.key === 'Enter') {
            e.preventDefault(); // o endereço é uma linha só
        }
    });
    endereco.addEventListener('click', sugerirVariaveis);
    endereco.addEventListener('keyup', (e) => ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && sugerirVariaveis());
    endereco.addEventListener('blur', fecharSugestoes);
    $('rota-pagina').addEventListener('keydown', (e) => {
        if (teclaNasSugestoes(e)) {
            return;
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.target === $('rota-endereco'))) {
            e.preventDefault();
            e.stopPropagation();
            tentar(enviarRota);
        }
    }, true);
    document.querySelectorAll('#rota-pagina .partes').forEach(ligarPartes);
}
