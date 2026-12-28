'use strict';

/** Assinatura ao passar o mouse e referências acima dos métodos: npx electron testes/dicas.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app } = require('electron');

const pasta = path.join(pastaDeTeste('phptypes-dicas-'), 'loja á');
const arquivos = {
    'composer.json': '{ "autoload": { "psr-4": { "App\\\\": "src/" } } }\n',
    'src/Conta.php': '<?php\n\nnamespace App;\n\nfinal class Conta\n{\n    public function __construct(\n        private string $dono,\n        private int $limite = 10\n    ) {\n    }\n\n'
        + '    public function somar(int $valor): static\n    {\n        return $this;\n    }\n\n    public function sobra(): void\n    {\n    }\n}\n',
    'src/Cor.php': "<?php\n\nnamespace App;\n\nenum Cor: string\n{\n    case Azul = 'a';\n    case Verde = 'v';\n\n    const PADRAO = self::Azul;\n}\n",
    'src/Caixa.php': '<?php\n\nnamespace App;\n\ninterface Forma\n{\n    const LADOS = 0;\n\n    public function area(): float;\n}\n\nclass Caixa\n{\n    public int $peso = 0;\n\n    public function __construct(public Cor $cor, public string $nome) {}\n}\n',
    'src/Grande.php': `<?php\n\nnamespace App;\n\nclass Grande\n{\n${Array.from({ length: 80 }, (_, i) => `    public function m${i}(int $a): int\n    {\n        return $a + ${i};\n    }\n`).join('\n')}}\n`,
    'uso.php': "<?php\n\nuse App\\Conta;\n\n$conta = new Conta('Ana');\n$conta->somar(1)->somar(2);\n",
    'outro.tphp': "<?php\n\nuse App\\Conta;\n\nfunction usar($c: Conta): void\n{\n    $c->somar(3);\n}\n",
};
for (const [nome, texto] of Object.entries(arquivos)) {
    fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    fs.writeFileSync(path.join(pasta, nome), texto);
}
process.env.PHPTYPES_DADOS = path.join(path.dirname(pasta), 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let tela;
const fotos = process.env.PHPTYPES_FOTOS;
const js = (codigo) => tela.executeJavaScript(codigo);
const foto = async (nome) => fotos && fs.writeFileSync(path.join(fotos, `${nome}.png`), (await tela.capturePage()).toPNG());
async function espera(nome, codigo) {
    for (const fim = Date.now() + 10_000; Date.now() < fim;) {
        if (await js(codigo).catch(() => false)) {
            console.log('ok', nome);
            return;
        }
        await new Promise((r) => setTimeout(r, 60));
    }
    throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText')}`);
}
const abrir = (nome) => js(`abrirArquivo(${JSON.stringify(path.join(pasta, nome))})`);
const lentes = "[...document.querySelectorAll('.codelens-decoration')].map((l) => l.textContent.trim()).join()";
const dica = "([...document.querySelectorAll('.monaco-hover')].find((d) => d.offsetHeight > 0)?.innerText.replace(/\\u00a0/g, ' ').trim() ?? '')";
const itens = "[...$('menu').querySelectorAll('button')].map((b) => b.innerText.replace(/\\s+/g, ' ')).join('|')";
/** Põe o mouse em cima do trecho, como a pessoa faria. */
async function mouseEm(linha, coluna) {
    const [x, y] = await js(`(() => {
        const p = editor.getScrolledVisiblePosition({ lineNumber: ${linha}, column: ${coluna} });
        const c = $('editor').getBoundingClientRect();
        return [Math.round(c.left + p.left + 3), Math.round(c.top + p.top + p.height / 2)];
    })()`);
    tela.sendInputEvent({ type: 'mouseMove', x: x + 40, y: y + 90 });
    tela.sendInputEvent({ type: 'mouseMove', x, y });
}
/** Com a janela recém-aberta, um movimento só pode se perder. */
async function dicaEm(nome, linha, coluna, texto) {
    for (let i = 0; i < 6 && !(await js(`${dica} === ${JSON.stringify(texto)}`)); i++) {
        await mouseEm(linha, coluna);
        await new Promise((r) => setTimeout(r, 900));
    }
    assert.strictEqual(await js(dica), texto, nome);
    console.log('ok', nome);
}
async function clicarNaLente(texto) {
    // Ao voltar para um arquivo, elas aparecem primeiro como texto, e em seguida como links.
    await espera(`dá para clicar em ${texto}`, `[...document.querySelectorAll('.codelens-decoration a')].some((a) => a.textContent === ${JSON.stringify(texto)})`);
    const [x, y] = await js(`(() => {
        const r = [...document.querySelectorAll('.codelens-decoration a')].find((a) => a.textContent === ${JSON.stringify(texto)}).getBoundingClientRect();
        return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
    })()`);
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
        tela.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
    }
}

async function testar() {
    await espera('projeto aberto', "projeto !== null && Boolean(editor) && $('versao').textContent !== ''");
    await js('recolherPainel()'); // o Monaco só atualiza as referências que estão na tela
    await abrir('uso.php');
    await espera('sem declarações, sem referências', `editor.getModel().getLanguageId() === 'php' && ${lentes} === ''`);
    await dicaEm('o mouse no new mostra a classe e o construtor', 5, 15,
        'final class App\\Conta\npublic function Conta::__construct(\n    string $dono,\n    int $limite = 10\n)');
    assert.ok(await js("new Set([...document.querySelectorAll('.monaco-hover [class*=mtk]')].map((s) => s.className)).size > 2"), 'a assinatura está sem cores');
    await foto('60-mouse');
    await dicaEm('e no método, a assinatura', 6, 21, 'public function Conta::somar(int $valor): Conta');

    await abrir('src/Conta.php');
    await espera('referências acima da classe e dos métodos', `${lentes} === '2 referências,1 referência,0 referências,0 referências,3 referências,0 referências'`);
    await foto('61-referencias');
    await clicarNaLente('3 referências');
    await espera('o clique lista os usos', `!$('menu').hidden && ${itens} === 'outro.tphp:7 $c->somar(3);|uso.php:6 $conta->somar(1)->somar(2);|uso.php:6 $conta->somar(1)->somar(2);'`);
    await foto('62-lista');
    await js("$('menu').querySelector('button').click()");
    await espera('e abre no lugar', "ativo.endsWith('outro.tphp') && editor.getPosition().lineNumber === 7 && editor.getPosition().column === 9");
    await abrir('src/Conta.php');
    await espera('volta a mostrar', `${lentes}.includes('1 referência')`);
    await clicarNaLente('1 referência');
    await espera('com uma só, o clique vai direto', "ativo.endsWith('uso.php') && editor.getPosition().lineNumber === 5");

    await js("editor.getModel().setValue(editor.getModel().getValue() + '$conta->sobra();\\n')");
    await abrir('src/Conta.php');
    await espera('conta o que ainda não foi salvo', `${lentes} === '2 referências,1 referência,0 referências,0 referências,3 referências,1 referência'`);
    fs.writeFileSync(path.join(pasta, 'novo.php'), "<?php\n(new \\App\\Conta('x'))->sobra();\n");
    await espera('e o arquivo criado fora da IDE', `${lentes} === '3 referências,2 referências,0 referências,0 referências,3 referências,2 referências'`);
    await js("editor.getModel().setValue(editor.getModel().getValue().replace('function sobra', 'function outra'))");
    await espera('o nome novo não tem usos', `${lentes} === '3 referências,2 referências,0 referências,0 referências,3 referências,0 referências'`);

    await abrir('src/Cor.php');
    const linhas = "[...document.querySelectorAll('.codelens-decoration')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((l) => l.textContent.replace(/\\u00a0/g, ' ').trim())";
    await espera('enum, casos e constantes', `${linhas}.join() === '1 referência,1 referência,0 referências,0 referências'`);
    await foto('63-enum');
    await abrir('src/Caixa.php');
    await espera('interface e propriedades', `${linhas}.join() === ['0 referências', '0 referências', '0 referências', '0 referências', '0 referências', '__construct: 0 referências | $cor: 0 referências | $nome: 0 referências'].join()`);
    await new Promise((r) => setTimeout(r, 300));
    await foto('63-membros');
}

async function testarDeclaracoes() {
    await abrir('uso.php');
    await js("editor.getModel().setValue(\"<?php\\n\\nuse App\\\\Conta;\\nuse App\\\\Cor;\\n\\n$ok = $x instanceof Conta;\\n$cor = Cor::Verde;\\n\"); editor.focus()");
    const link = "document.querySelector('.goto-definition-link')?.textContent";
    const ctrl = async (linha, coluna, clicar) => {
        const [x, y] = await js(`(() => { const p = editor.getScrolledVisiblePosition({ lineNumber: ${linha}, column: ${coluna} }); const c = $('editor').getBoundingClientRect();
            return [Math.round(c.left + p.left + 3), Math.round(c.top + p.top + p.height / 2)]; })()`);
        tela.sendInputEvent({ type: 'mouseMove', x: x + 1, y });
        tela.sendInputEvent({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
        tela.sendInputEvent({ type: 'mouseMove', x, y, modifiers: ['control'] });
        if (clicar) {
            tela.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
            tela.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
        }
    };
    const soltar = () => tela.sendInputEvent({ type: 'keyUp', keyCode: 'Control' });
    await ctrl(6, 22);
    await espera('Ctrl em cima da classe do instanceof vira link', `${link} === 'Conta'`);
    await new Promise((r) => setTimeout(r, 900));
    await foto('66-link');
    await ctrl(6, 22, true);
    await espera('o clique abre a classe', "ativo.endsWith('Conta.php') && editor.getPosition().lineNumber === 5 && editor.getPosition().column === 13");
    soltar();
    assert.ok(await js(`abertos.has(ativo) && ativo === ${JSON.stringify(path.join(pasta, 'src', 'Conta.php'))}`), 'abriu com outro caminho');
    await abrir('uso.php');
    await js('editor.setPosition({ lineNumber: 7, column: 15 })');
    tela.sendInputEvent({ type: 'keyDown', keyCode: 'F12' });
    tela.sendInputEvent({ type: 'keyUp', keyCode: 'F12' });
    await espera('F12 vai até o caso do enum', "ativo.endsWith('Cor.php') && editor.getPosition().lineNumber === 8");
}

async function testarMinimapa() {
    const noMenu = (nome) => js(`(async () => {
        await abrirMenu([...$('menus').children].find((b) => b.textContent === 'Exibir'));
        [...$('menu').querySelectorAll('button')].find((b) => b.innerText.trim() === ${JSON.stringify(nome)}).click();
    })()`);
    const largura = "(document.querySelector('.minimap')?.offsetWidth ?? 0)";
    await abrir('src/Grande.php');
    await espera('minimapa ligado', `${largura} > 40 && editor.getVisibleRanges()[0].startLineNumber === 1`);
    await new Promise((r) => setTimeout(r, 700));
    await foto('65-minimapa');
    const [x, y] = await js("(() => { const c = document.querySelector('.minimap').getBoundingClientRect(); return [Math.round(c.left + 20), Math.round(c.top + c.height * 0.7)]; })()");
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
        tela.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
    }
    await espera('um clique nele leva até lá', 'editor.getVisibleRanges()[0].startLineNumber > 60');
    await noMenu('Esconder minimapa');
    await espera('esconde e lembra', `${largura} === 0 && JSON.parse(localStorage.getItem('medidas')).minimapa === false`);
    await noMenu('Mostrar minimapa');
    await espera('mostra de novo', `${largura} > 40 && JSON.parse(localStorage.getItem('medidas')).minimapa === true`);
}

const limite = setTimeout(() => terminar(new Error('passou de 60 segundos')), 60_000);
function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    app.exit(erro ? 1 : 0);
}
app.on('web-contents-created', (_, conteudo) => {
    tela = conteudo;
    tela.on('console-message', (e) => ['error', 'warning'].includes(e.level) && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar().then(testarDeclaracoes).then(testarMinimapa).then(() => terminar(), terminar));
});
require('../principal/main');
