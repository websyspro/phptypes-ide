'use strict';
// Atalhos do editor, com as teclas do teclado brasileiro (ABNT2) e do americano.
// Uso: npm run test:atalhos

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app } = require('electron');

const base = pastaDeTeste('phptypes-atalhos-');
const loja = path.join(base, 'loja');
fs.mkdirSync(loja);
fs.writeFileSync(path.join(loja, 'a.php'), '<?php\n$um = 1;\n$dois = $um + $um;\n');
fs.writeFileSync(path.join(loja, 'b.html'), '<p>oi</p>\n<?php\n$a = 1;\n?>\n<p>\n    <?= $a ?>\n</p>\n');
fs.writeFileSync(path.join(loja, 'c.css'), 'p { color: red }\n');
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

const ALT = 1, CTRL = 2, SHIFT = 8;
const BARRA_ABNT2 = ['/', 'IntlRo', 193];
const BARRA_AMERICANA = ['/', 'Slash', 191];
const BARRA_NUMERICA = ['/', 'NumpadDivide', 111];
const PONTO_E_VIRGULA_ABNT2 = [';', 'Slash', 191];

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const ate = async (nome, codigo) => {
        for (const fim = Date.now() + 15_000; Date.now() < fim;) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(50);
        }
        throw new Error(`não aconteceu: ${nome}`);
    };
    // O preparar.js já ligou o debugger, que aqui também aperta as teclas
    const apertar = async (modifiers, [key, code, windowsVirtualKeyCode]) => {
        for (const type of ['rawKeyDown', 'keyUp']) {
            await tela.debugger.sendCommand('Input.dispatchKeyEvent', { type, modifiers, key, code, windowsVirtualKeyCode });
        }
        await pausa(80);
    };
    const abrir = async (nome, linha, coluna = 1) => {
        await js(`abrirArquivo(${JSON.stringify(path.join(loja, nome))})`);
        await js(`editor.setPosition({ lineNumber: ${linha}, column: ${coluna} }); editor.focus()`);
    };
    const linha = (n) => js(`editor.getModel().getLineContent(${n})`);
    const conferir = async (nome, n, esperado) => {
        assert.strictEqual(await linha(n), esperado, nome);
        console.log('ok', nome);
    };

    await ate('abre', '!!editor && projeto !== null');

    // Comentar
    await abrir('a.php', 2);
    for (const [nome, tecla] of Object.entries({ BARRA_ABNT2, BARRA_AMERICANA, BARRA_NUMERICA, PONTO_E_VIRGULA_ABNT2 })) {
        await apertar(CTRL, tecla);
        await conferir(`${nome} comenta`, 2, '// $um = 1;');
        await apertar(CTRL, tecla);
        await conferir(`${nome} descomenta`, 2, '$um = 1;');
    }
    await abrir('b.html', 1);
    await apertar(CTRL, BARRA_ABNT2);
    await conferir('comenta o HTML', 1, '<!-- <p>oi</p> -->');
    await apertar(CTRL, BARRA_ABNT2);
    await conferir('descomenta o HTML', 1, '<p>oi</p>');
    await abrir('b.html', 6);
    await apertar(CTRL, BARRA_ABNT2);
    await conferir('comenta a linha que começa com <?=', 6, '    <!-- <?= $a ?> -->');
    await abrir('b.html', 3);
    await apertar(CTRL, BARRA_ABNT2);
    await conferir('comenta o PHP dentro do HTML', 3, '// $a = 1;');
    await abrir('c.css', 1);
    await pausa(700); // a linguagem carrega na primeira vez que abre
    await apertar(CTRL, BARRA_ABNT2);
    await conferir('comenta o CSS', 1, '/* p { color: red } */');

    // Ctrl+D: seleciona os iguais e muda todos juntos
    await abrir('a.php', 2, 2);
    for (let i = 0; i < 3; i++) {
        await apertar(CTRL, ['d', 'KeyD', 68]);
    }
    assert.strictEqual(await js('editor.getSelections().length'), 3, 'Ctrl+D seleciona os três iguais');
    await tela.debugger.sendCommand('Input.insertText', { text: 'x' });
    await conferir('Ctrl+D muda a primeira', 2, '$x = 1;');
    await conferir('Ctrl+D muda as outras', 3, '$dois = $x + $x;');

    // Os que já vêm no Monaco
    await abrir('a.php', 2);
    await apertar(ALT, ['ArrowDown', 'ArrowDown', 40]);
    await conferir('Alt+↓ move a linha', 3, '$x = 1;');
    await apertar(ALT, ['ArrowUp', 'ArrowUp', 38]);
    await conferir('Alt+↑ move a linha', 2, '$x = 1;');
    await apertar(ALT | SHIFT, ['ArrowDown', 'ArrowDown', 40]);
    await conferir('Shift+Alt+↓ duplica a linha', 3, '$x = 1;');
    await apertar(CTRL | SHIFT, ['K', 'KeyK', 75]);
    await conferir('Ctrl+Shift+K apaga a linha', 3, '$dois = $x + $x;');
    for (const [nome, modificador, tecla] of [['Ctrl+G', CTRL, ['g', 'KeyG', 71]], ['F1', 0, ['F1', 'F1', 112]]]) {
        await js('editor.focus()');
        await apertar(modificador, tecla);
        await ate(`${nome} abre a caixa`, "[...document.querySelectorAll('.quick-input-widget')].some((c) => c.offsetHeight > 0)");
        await apertar(0, ['Escape', 'Escape', 27]);
    }
    await js('editor.setPosition({ lineNumber: 2, column: 1 }); editor.focus()');
    const { x, y } = await js(`(() => { const c = $('editor').getBoundingClientRect(), p = editor.getScrolledVisiblePosition({ lineNumber: 3, column: 3 });
        return { x: Math.round(c.x + p.left), y: Math.round(c.y + p.top + 8) }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
        await tela.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers: ALT });
    }
    await ate('Alt+clique põe outro cursor', 'editor.getSelections().length === 2');
}

const limite = setTimeout(() => terminar(new Error('passou de 60 segundos')), 60_000);
function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    app.once('quit', () => process.exit(erro ? 1 : 0));
    require('electron').BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.quit();
}
app.once('web-contents-created', (_, tela) => {
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
});
require('../principal/main.js');
