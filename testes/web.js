'use strict';
// HTML, CSS e JavaScript: nos arquivos deles e dentro das páginas PHP.
// Uso: npm run test:web

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app } = require('electron');

const base = pastaDeTeste('phptypes-web-');
const loja = path.join(base, 'loja');
const PAGINA = `<?php
$titulo = 'Loja ?>';
$cor = 'red';
?>
<!doctype html>
<link rel="stylesheet" href="css/estilo.css">
<style>
.da-pagina { color: <?= $cor ?>; back }
</style>
<div class="cartao "></div>
<p style="col" onclick="somar(1, 2)"><?= $titulo ?></p>
<script>
const dados = <?= json_encode(['a' => 1]) ?>;
function local(nome) { return nome.length; }
document.quer
somar(1, 2);
local('x');
</script>
`;
const ARQUIVOS = {
    'public/index.php': PAGINA,
    'public/pagina.tphp': PAGINA,
    'public/sobre.html': '<!doctype html>\n<div class="car"><p>oi</p></div>\n<style>\n.x { colo }\n</style>\n<script>\njunt\n</script>\n',
    'public/misto.html': '<html>\r\n    <body>\r\n        <h2>Olá</h2>\r\n        <?php \r\n        echo date("Y-m-d");\r\n        ?>\r\n        <p class="car"></p>\r\n    </body>\r\n</html>',
    'public/pasta/index.html': '<b><?= basename(__FILE__) . $_SERVER["SCRIPT_NAME"] . getcwd()[1] ?></b>',
    'public/tphp.txt': 'x',
    'tphp.json': '{ "servidor": { "porta": 18560 } }',
    'public/css/estilo.css': '/* .comentada {} */\n.cartao, .cartao-azul:hover { color: #ff0000; }\n@media print { .so-impresso { margin: .5em } }\n',
    'public/js/loja.js': '/** Soma dois números. */\nfunction somar(a, b) {\n    return a + b;\n}\n',
    'public/js/tela.js': 'console.log(somar(3, 4));\n',
    'public/js/lib.min.js': 'function escondida(){}',
    'public/ruim.css': '.a { color red; }\n.b { }\n',
    'public/ruim.js': 'const a = (1;\n',
    'public/feio.html': '<div><p>a</p><ul><li>1</li></ul></div>',
    'src/Tarefa.php': "<?php\nclass Tarefa { public string $a = '<div class=\"\">'; }\n",
};
for (const [nome, texto] of Object.entries(ARQUIVOS)) {
    fs.mkdirSync(path.dirname(path.join(loja, nome)), { recursive: true });
    fs.writeFileSync(path.join(loja, nome), texto);
}
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo) => {
        for (const fim = Date.now() + 15_000; Date.now() < fim;) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(80);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("[...document.querySelectorAll('.suggest-widget .monaco-list-row')].map((l) => l.innerText).join('|') + '\\n' + $('problemas').innerText + '\\n' + editor.getValue()")}`);
    };
    const foto = async (nome) => {
        await pausa(500);
        return process.env.PHPTYPES_FOTOS && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const abrir = (nome) => js(`abrirArquivo(projeto.pasta + ${JSON.stringify(`\\${nome.replaceAll('/', '\\')}`)})`);
    /** Deixa o cursor logo depois do trecho. */
    const depoisDe = (trecho, extra = 0) => js(`{ const m = editor.getModel(); const i = m.getValue().indexOf(${JSON.stringify(trecho)}); if (i < 0) throw new Error('sem o trecho'); const p = m.getPositionAt(i + ${trecho.length + extra}); editor.setPosition(p); editor.revealLineInCenter(p.lineNumber); editor.focus(); }`);
    const naLista = "[...document.querySelectorAll('.suggest-widget.visible .monaco-list-row')].map((l) => l.querySelector('.label-name').textContent)";
    const sugere = async (nome, trecho, item, extra = 0) => {
        await js("editor.trigger('t', 'hideSuggestWidget')");
        await depoisDe(trecho, extra);
        await js("editor.trigger('t', 'editor.action.triggerSuggest')");
        await espera(`${nome}: sugere ${item}`, `${naLista}.includes(${JSON.stringify(item)})`);
    };
    const dica = async (nome, trecho, texto, extra = -1) => {
        await depoisDe(trecho, extra);
        await js("editor.trigger('t', 'editor.action.showHover')");
        await espera(`${nome}: explica`, `${JSON.stringify(texto)}.split('|').every((t) => (document.querySelector('.monaco-hover:not(.hidden)')?.innerText ?? '').replaceAll('\\u00a0', ' ').includes(t))`);
    };
    const digitar = async (texto) => {
        for (const letra of texto) {
            await js(`editor.trigger('keyboard', 'type', { text: ${JSON.stringify(letra)} })`);
        }
    };
    const problemas = () => js('listaDeProblemas().map((p) => `${nomeDe(p.arquivo)}:${p.linha} ${p.mensagem}${p.aviso ? " (aviso)" : ""}`)');

    await espera('abre', '!!editor && projeto !== null');

    // Dentro do PHP
    for (const arquivo of ['public/index.php', 'public/pagina.tphp']) {
        console.log(`-- ${arquivo}`);
        await abrir(arquivo);
        await sugere('tag', '</div>\n<p', 'progress');
        await sugere('atributo', '<p s', 'spellcheck');
        await sugere('CSS no <style>', '; back', 'background-color');
        await sugere('CSS no style=""', 'style="col', 'color');
        await sugere('JavaScript', 'document.quer', 'querySelector');
        await sugere('função de outro arquivo', '\nsoma', 'somar');
        await sugere('classe do projeto', 'class="cartao ', 'cartao-azul');
        assert.deepStrictEqual((await js(naLista)).sort(), ['a', 'b', 'cartao', 'cartao-azul', 'da-pagina', 'so-impresso']);
        await sugere('arquivo', 'href="', 'css/estilo.css');
        await foto(`61-web-${arquivo.endsWith('.php') ? 'php' : 'tphp'}`);
        await dica('HTML', '\n<div', 'div element');
        await dica('CSS', '.da-pagina { color', 'color');
        await dica('JavaScript', '\nsomar', 'function somar|Soma dois números');
        await depoisDe('\nlocal(');
        await js("editor.trigger('t', 'editor.action.triggerParameterHints')");
        await espera('parâmetros', "document.querySelector('.parameter-hints-widget.visible')?.innerText.includes('local(nome')");
        await js("editor.trigger('t', 'closeParameterHints')");
    }
    await abrir('public/index.php');
    assert.deepStrictEqual((await problemas()).filter((p) => /index\.php/.test(p) && !/:(8|11) /.test(p)), []);

    // No PHP nada disso se mete.
    await depoisDe("$cor = 'red';");
    assert.strictEqual(await js('lugarWeb(editor.getModel(), editor.getPosition(), true)'), null);
    await abrir('src/Tarefa.php');
    assert.strictEqual(await js('Object.keys(escondidos.get(editor.getModel())).filter((k) => ["html", "css", "js"].includes(k)).length'), 0, 'criou modelos sem precisar');

    // Erros, só do que é erro de verdade
    await abrir('public/index.php');
    await js("editor.setValue(editor.getValue().replace('; back', '; colr: red').replace('style=\"col\"', '').replace('document.quer', 'let x = ;'))");
    await espera('erros da página', "listaDeProblemas().some((p) => /O CSS não tem a propriedade colr/.test(p.mensagem) && p.linha === 8 && p.aviso) && listaDeProblemas().some((p) => p.mensagem === 'Falta uma expressão' && p.linha === 15 && !p.aviso)");
    await js("mostrarPainel('problemas')");
    await foto('62-web-erros');
    await js("editor.setValue(editor.getValue().replace('; colr: red', '').replace('let x = ;', ''))");
    await espera('e somem', "!listaDeProblemas().some((p) => /index\\.php$/.test(p.arquivo))");

    // Tags que se fecham
    await depoisDe('</div>');
    await digitar('\n<section class="a">');
    await espera('fecha a tag', "editor.getValue().includes('<section class=\"a\"></section>') && editor.getModel().getValueInRange({ startLineNumber: editor.getPosition().lineNumber, startColumn: 1, endLineNumber: editor.getPosition().lineNumber, endColumn: editor.getPosition().column }).endsWith('a\">')");
    await digitar('<br>');
    assert.ok(!(await js('editor.getValue()')).includes('</br>'));
    await digitar('<butt');
    await espera('sugere enquanto digita', `${naLista}.includes('button')`);
    await js("editor.trigger('t', 'hideSuggestWidget')");
    await depoisDe("$cor = 'red';");
    await digitar('\n$a = 1 <b>');
    assert.ok(!(await js('editor.getValue()')).includes('</b>'), 'fechou uma tag no PHP');
    await js('reverter(abertos.get(ativo))');

    // Renomear: dentro da página, e em vários arquivos
    await depoisDe('\nlocal', -1);
    await js("editor.getContribution('editor.contrib.renameController').run(); 0");
    await espera('F2 no JavaScript', "document.querySelector('.rename-box input')?.value === 'local'");
    await js("{ const c = document.querySelector('.rename-box input'); c.value = 'daqui'; editor.getContribution('editor.contrib.renameController').acceptRenameInput(false); }");
    await espera('troca na página', "editor.getValue().includes('function daqui(nome)') && editor.getValue().includes(\"\\ndaqui('x')\")");
    assert.ok(!(await js("[...abertos.values()].find((a) => a.nome === 'pagina.tphp').modelo.getValue()")).includes('daqui'), 'mudou a função de outra página');
    await js('reverter(abertos.get(ativo))');
    await abrir('public/js/loja.js');
    await depoisDe('function somar', -1);
    await js("editor.getContribution('editor.contrib.renameController').run(); 0");
    await espera('F2 no .js', "document.querySelector('.rename-box input')?.value === 'somar'");
    await js("{ const c = document.querySelector('.rename-box input'); c.value = 'juntar'; editor.getContribution('editor.contrib.renameController').acceptRenameInput(false); }");
    await espera('troca nos abertos', "abertos.get(ativo).modelo.getValue().includes('function juntar(a, b)')");
    for (const fim = Date.now() + 5000; !fs.readFileSync(path.join(loja, 'public/js/tela.js'), 'utf8').includes('juntar(3, 4)');) {
        assert.ok(Date.now() < fim, 'não trocou no arquivo fechado');
        await pausa(50);
    }
    assert.ok(fs.readFileSync(path.join(loja, 'public/index.php'), 'utf8').includes('\njuntar(1, 2);'), 'não trocou na página aberta');
    assert.ok(fs.readFileSync(path.join(loja, 'public/index.php'), 'utf8').includes('onclick="juntar(1, 2)"'));

    // Ctrl+clique
    const declaracao = async (nome, arquivo, trecho, destino, linha, extra = -1) => {
        await abrir(arquivo);
        await depoisDe(trecho, extra);
        await js("editor.trigger('t', 'editor.action.revealDefinition')");
        await espera(`${nome}: vai para ${destino}`, `nomeDe(ativo) === ${JSON.stringify(destino)} && editor.getPosition().lineNumber === ${linha}`);
    };
    await declaracao('função', 'public/index.php', '\njuntar', 'loja.js', 2);
    await declaracao('função na mesma página', 'public/index.php', '\nlocal', 'index.php', 14);
    await declaracao('classe', 'public/index.php', 'class="cartao', 'estilo.css', 2);
    await declaracao('arquivo', 'public/index.php', 'css/estilo', 'estilo.css', 1);

    // Nos arquivos deles
    await abrir('public/sobre.html');
    await sugere('CSS no .html', '{ colo', 'color');
    await sugere('JavaScript no .html', '\njunt', 'juntar');
    await sugere('classe no .html', 'class="car', 'cartao');
    await abrir('public/js/tela.js');
    await dica('.js', 'juntar', 'function juntar|Soma dois números');
    await abrir('public/ruim.css');
    await espera('erro no .css', "listaDeProblemas().some((p) => /ruim\\.css$/.test(p.arquivo) && p.mensagem === 'Falta :' && !p.aviso)");
    assert.ok(!(await problemas()).some((p) => p.startsWith('ruim.css:2')), 'reclamou da regra vazia');
    await abrir('public/ruim.js');
    await espera('erro no .js', "listaDeProblemas().some((p) => /ruim\\.js$/.test(p.arquivo) && p.mensagem === 'Falta )')");
    await abrir('public/feio.html');
    assert.strictEqual(await js("(() => MENUS.Editar().find((i) => i?.[0] === 'Formatar documento')[3]())()"), true);
    await js("editor.trigger('t', 'editor.action.formatDocument')");
    await espera('formata o HTML', "/<div>\\s+<p>a<\\/p>\\s+<ul>\\r?\\n        <li>1/.test(editor.getValue())");

    // Uma classe nova no disco já aparece
    fs.appendFileSync(path.join(loja, 'public/css/estilo.css'), '.novissima { top: 0 }\n');
    await pausa(900);
    await abrir('public/index.php');
    await sugere('classe nova', 'class="cartao ', 'novissima');

    // PHP dentro de um .html
    await abrir('public/misto.html');
    assert.strictEqual(await js("editor.getModel().getLanguageId() + $('linguagem').textContent"), 'phpphp');
    await sugere('PHP no .html', 'echo dat', 'date');
    await dica('PHP no .html', 'echo date', 'function date(');
    await sugere('classe junto do PHP', 'class="car', 'cartao');
    assert.strictEqual(await js("MENUS.Editar().find((i) => i?.[0] === 'Formatar documento')[3]()"), false);
    await js("editor.setValue(editor.getValue().replace('echo date', 'echo echo date'))");
    await espera('erro do PHP no .html', "listaDeProblemas().some((p) => /misto\\.html$/.test(p.arquivo) && p.linha === 5)");
    await js("editor.setValue('<p>só HTML</p>')");
    await espera('sem PHP volta a ser HTML', "editor.getModel().getLanguageId() === 'html' && !listaDeProblemas().some((p) => /misto\\.html$/.test(p.arquivo))");
    await js("editor.setPosition(editor.getModel().getFullModelRange().getEndPosition()); editor.focus()");
    await digitar('<?php echo str_rep');
    await espera('digitar o PHP já basta', `editor.getModel().getLanguageId() === 'php' && ${naLista}.includes('str_repeat')`);
    await js('reverter(abertos.get(ativo))');

    // E o F5 executa
    await js("(async () => { for (const a of abertos.values()) { await reverter(a); } })()");
    fs.rmSync(path.join(loja, 'public/pagina.tphp'));
    fs.rmSync(path.join(loja, 'public/index.php'));
    await js('rodar()');
    await espera('F5', 'projeto.servidor !== null && !projeto.rodando');
    const pedir = async (caminho, opcoes) => { const r = await fetch(`http://localhost:18560${caminho}`, opcoes); return `${r.status} ${r.headers.get('content-type')} ${await r.text()}`; };
    assert.match(await pedir('/misto.html?a=1'), /^200 text\/html.*<h2>Olá<\/h2>\s+\d{4}-\d\d-\d\d\s*<p/s);
    assert.match(await pedir('/pasta/'), /<b>index\.html\/pasta\/index\.html:<\/b>/);
    assert.match(await pedir('/pasta/produto/1'), /<b>index\.html/, 'mostrou o código do PHP');
    assert.match(await pedir('/feio.html'), /^200 .*<div>/s);
    assert.match(await pedir('/css/estilo.css'), /^200 text\/css/);
    assert.match(await pedir('/nada.html'), /^404/);
    assert.match(await pedir('/%2e%2e%5ctphp.json'), /^404/);
    await js('ponte.parar()');

    // Fechar limpa tudo
    await js("(async () => { for (const c of [...abertos.keys()]) { abertos.get(c).salvo = abertos.get(c).modelo.getAlternativeVersionId(); await fecharArquivo(c); } })()");
    assert.deepStrictEqual(await js("[escondidos.size, monaco.editor.getModels().filter((m) => m.uri.scheme === 'escondido').length]"), [0, 0]);
}

const limite = setTimeout(() => terminar(new Error('passou de 100 segundos')), 100_000);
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
