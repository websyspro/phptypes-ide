'use strict';
/* global document, ResizeObserver, getComputedStyle, navigator, Terminal, FitAddon, $, criar, ponte, tentar, deixarSo, desenharAbas, voltarAoArquivo */
/* exported abrirExec, fecharExec, abasDosExecs, ligarExec */

// A aba Exec: um terminal por container, que continua rodando enquanto se olha outra coisa.

/** id do container => { id, titulo, sessao, term, ajuste, caixa, encerrado } */
const execs = new Map();
let execNaFrente = null; // o id do container que aparece na página

function abrirExec({ id, titulo }) {
    let exec = execs.get(id);
    if (!exec) {
        exec = criarExec(id, titulo);
        execs.set(id, exec);
    }
    mostrarExec(id);
    if (!exec.sessao) {
        tentar(() => ligarAoContainer(exec));
    }
}

function criarExec(id, titulo) {
    const estilo = getComputedStyle(document.documentElement);
    const cor = (nome) => estilo.getPropertyValue(nome).trim();
    const term = new Terminal({
        cursorBlink: true,
        fontFamily: '"Cascadia Code", Consolas, monospace',
        fontSize: 13,
        scrollback: 5000,
        theme: { background: cor('--fundo'), foreground: cor('--texto'), cursor: cor('--verde') },
    });
    const ajuste = new FitAddon.FitAddon();
    term.loadAddon(ajuste);
    const caixa = criar('div', { className: 'terminal-do-container' });
    caixa.dataset.exec = id;
    $('exec-pagina').append(caixa);
    const exec = { id, titulo, sessao: null, term, ajuste, caixa, encerrado: false };
    // Ctrl+V cola, e Ctrl+C copia quando há um trecho marcado (sem marcação, ele interrompe o comando)
    term.attachCustomKeyEventHandler((e) => {
        const copiarOuColar = e.ctrlKey && !e.altKey && (e.code === 'KeyV' || (e.code === 'KeyC' && term.hasSelection()));
        return !copiarOuColar;
    });
    term.onData((texto) => {
        if (exec.sessao) {
            ponte.escreverNoExec(exec.sessao, texto);
        } else if (exec.encerrado && texto === '\r') {
            tentar(() => ligarAoContainer(exec));
        }
    });
    term.onResize(({ cols, rows }) => exec.sessao && ponte.redimensionarExec(exec.sessao, cols, rows));
    return exec;
}

async function ligarAoContainer(exec) {
    const sessao = crypto.randomUUID();
    exec.sessao = sessao;
    exec.encerrado = false;
    try {
        await ponte.abrirExec(sessao, exec.id, exec.term.cols, exec.term.rows, exec.titulo);
        // o tamanho pode ter mudado enquanto ligava; e a aba pode ter sido fechada
        execs.get(exec.id) === exec ? await ponte.redimensionarExec(sessao, exec.term.cols, exec.term.rows) : await ponte.fecharExec(sessao);
    } catch (e) {
        encerrarExec(exec, e.message);
    }
}

function encerrarExec(exec, motivo = 'Sessão encerrada.') {
    exec.sessao = null;
    exec.encerrado = true;
    exec.term.write(`\r\n\x1b[90m${motivo} Enter abre outra.\x1b[0m\r\n`);
}

/** O terminal ocupa o que a aba tiver de largura e altura. */
function ajustarExec() {
    const exec = execs.get(execNaFrente);
    exec && !$('exec-pagina').hidden && exec.ajuste.fit();
}

function mostrarExec(id) {
    execNaFrente = id;
    deixarSo('exec-pagina');
    $('exec-pagina').hidden = false;
    const exec = execs.get(id);
    execs.forEach((x) => { x.caixa.hidden = x !== exec; });
    exec.term.element || exec.term.open(exec.caixa); // só dá para medir depois de estar na tela
    ajustarExec();
    desenharAbas();
    exec.term.focus();
}

function fecharExec(id) {
    const exec = execs.get(id);
    if (!exec) {
        return;
    }
    execs.delete(id);
    exec.sessao && tentar(() => ponte.fecharExec(exec.sessao));
    exec.term.dispose();
    exec.caixa.remove();
    if (execNaFrente === id && !$('exec-pagina').hidden) {
        $('exec-pagina').hidden = true;
        desenharAbas();
        voltarAoArquivo();
    } else {
        desenharAbas();
    }
    execNaFrente === id && (execNaFrente = null);
}

/** Para o abasDaIde(). A que está na página leva o id dela, para ficar marcada. */
const abasDosExecs = () => [...execs.values()].map(({ id, titulo }) => ({
    id: id === execNaFrente ? 'exec-pagina' : `exec:${id}`,
    nome: `Exec · ${titulo}`,
    desenho: 'terminal',
    mostrar: () => mostrarExec(id),
    fechar: () => fecharExec(id),
}));

function ligarExec() {
    ponte.ao('exec', ({ sessao, dados, fim }) => {
        const exec = [...execs.values()].find((x) => x.sessao === sessao);
        if (exec) {
            fim ? encerrarExec(exec) : exec.term.write(dados);
        }
    });
    new ResizeObserver(ajustarExec).observe($('exec-pagina'));
}
