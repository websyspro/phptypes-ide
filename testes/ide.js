'use strict';
// Abre a IDE de verdade em um projeto temporário e usa teclado e cliques. Uso: npm test

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const pastaDeTeste = require('./preparar');
const path = require('path');
const { app, BrowserWindow, dialog } = require('electron');

const base = pastaDeTeste('phptypes-teste-');
const pasta = path.join(base, 'loja á (1)');
const fotos = process.env.PHPTYPES_FOTOS;
const PORTA = 18471;
fs.mkdirSync(path.join(pasta, 'src'), { recursive: true });
fs.mkdirSync(path.join(pasta, 'node_modules', 'x'), { recursive: true });
fs.writeFileSync(path.join(pasta, 'src', 'Cliente.tphp'), '<?php\n\nclass Cliente\n{\n    public function __construct(public $nome: string, public $idade: int = 0) {}\n}\n');
fs.writeFileSync(path.join(pasta, 'index.tphp'), "<?php\n\nrequire 'src/Cliente.php';\n\n$lista: Cliente[] = [new Cliente('Ana', 30)];\n\n");
fs.mkdirSync(path.join(pasta, 'src', 'Loja'));
fs.writeFileSync(path.join(pasta, 'src', 'Loja', 'Fornecedor.tphp'), '<?php\n\nnamespace Loja;\n\nclass Fornecedor {}\n');
fs.writeFileSync(path.join(pasta, 'velho.php'), Buffer.from("<?php\r\n// a\xe7\xe3o\r\n", 'latin1'));
fs.writeFileSync(path.join(pasta, 'tphp.json'), JSON.stringify({ servidor: { porta: PORTA } }));

process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
const limite = setTimeout(() => terminar(new Error('passou de 70 segundos')), 70_000);
require('../principal/main.js');

// Com outra janela por cima, o Chromium para de desenhar, e o teste falharia sem motivo.
if (!process.env.PHPTYPES_COM_OCLUSAO) {
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}

let tela;
const js = (codigo) => tela.executeJavaScript(codigo);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
async function espera(nome, codigo) {
    for (let i = 0; i < 100; i++) {
        if (await js(codigo).catch(() => false)) {
            console.log('ok', nome);
            return;
        }
        await pausa(80);
    }
    throw new Error(`não aconteceu: ${nome} (janela ${await js('document.visibilityState')})\n${await js("document.body.innerText").catch(() => '')}`);
}
function tecla(keyCode, modifiers = []) {
    tela.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    tela.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
}
async function digitar(texto) {
    for (const c of texto) {
        tela.sendInputEvent({ type: 'char', keyCode: c });
        await pausa(15);
    }
}
const foto = async (nome) => fotos && fs.writeFileSync(path.join(fotos, `${nome}.png`), (await tela.capturePage()).toPNG());
const clicar = (nome) => js(`[...document.querySelectorAll('.item')].find(i => i.querySelector('span')?.textContent === ${JSON.stringify(nome)}).click()`);
const versaoDaPagina = () => new Promise((ok, erro) => http.get({ host: 'localhost', port: PORTA }, (r) => {
    r.resume();
    ok(r.headers['x-powered-by']);
}).on('error', erro));
const pagina = (caminho = '/') => new Promise((ok, erro) => http.get({ host: 'localhost', port: PORTA, path: caminho }, (r) => {
    let t = '';
    r.on('data', (d) => { t += d; }).on('end', () => ok(t));
}).on('error', erro));
const sugestoes = "[...document.querySelectorAll('.suggest-widget.visible .monaco-list-row')].map(l => l.getAttribute('aria-label')).join('|')";

async function testar() {
    await espera('projeto aberto', "document.querySelectorAll('.item').length >= 4");
    await clicar('index.tphp');
    await espera('arquivo aberto', "editor.getModel()?.getLanguageId() === 'tphp' && document.querySelector('.view-line')");

    await js('editor.setPosition({lineNumber: 6, column: 1}); editor.focus()');
    // O próprio PHP: palavras, funções, classe com "use" e arquivos do require
    const lerEditor = 'editor.getValue()';
    await digitar('requir');
    await espera('sugere require', `/^require\\b.*require_once/.test(${sugestoes})`);
    await foto('0-require');
    tecla('Escape');
    await js("editor.trigger('t', 'deleteAllLeft')");
    await digitar('$n = str_repl');
    await espera('sugere função com parâmetros', `/str_replace.*search/.test(${sugestoes})`);
    await foto('0-funcao');
    tecla('Return');
    await espera('função entra com parênteses', `${lerEditor}.includes('$n = str_replace()')`);
    await js("editor.trigger('t', 'deleteAllLeft'); editor.trigger('t', 'deleteAllRight')");
    await digitar('$n = new Forne');
    await espera('sugere classe de outro namespace', `/Fornecedor/.test(${sugestoes})`);
    tecla('Return');
    await espera('escreve o use sozinho', `/^<\\?php\\s+use Loja\\\\Fornecedor;/.test(${lerEditor}) && ${lerEditor}.includes('$n = new Fornecedor()')`);
    await foto('0-use');
    fs.rmSync(path.join(pasta, 'src', 'Loja'), { recursive: true }); // os outros casos contam os arquivos
    await js("editor.trigger('t', 'deleteAllLeft'); editor.trigger('t', 'deleteAllRight')");
    await digitar("require __DIR__ . '/");
    await espera('require mostra as pastas', `/src\\//.test(${sugestoes})`);
    await digitar('sr');
    tecla('Return');
    await espera('pasta escolhida mostra os arquivos', `/Cliente\\.php/.test(${sugestoes})`);
    await foto('0-arquivos');
    tecla('Escape');
    await js("editor.trigger('t', 'deleteAllLeft'); editor.trigger('t', 'deleteAllRight')");
    await digitar('else');
    await espera('lista com a palavra inteira', `/else/.test(${sugestoes})`);
    tecla('Return');
    await espera('Enter pula a linha com a palavra já inteira', `/else\\r?\\n/.test(${lerEditor})`);
    await js("editor.setValue(\"<?php\\n\\nrequire 'src/Cliente.php';\\n\\n$lista: Cliente[] = [new Cliente('Ana', 30)];\\n\\n\"); editor.setPosition({lineNumber: 6, column: 1}); editor.focus()");
    await digitar('echo $lista[0]->');
    await espera('autocomplete com classe de outro .tphp', `/nome/.test(${sugestoes}) && /idade/.test(${sugestoes})`);
    await foto('1-autocomplete');
    tecla('Escape');
    await digitar('nomee;');
    await espera('erro em vermelho', "document.querySelector('.squiggly-error') && /Seria 'nome'/.test($('problemas').textContent)");
    await foto('2-erro');

    tecla('F5');
    await espera('F5 com erro não inicia', "/não foi iniciado/.test($('recados').textContent)");
    assert.ok(!fs.existsSync(path.join(pasta, '.phptypes', 'index.php')), 'gerou com erro');
    await js("[...document.querySelectorAll('.recado button')].at(-1).click()");

    tecla('Backspace');
    tecla('Backspace');
    await digitar(';');
    await espera('erro some ao corrigir', "$('total').textContent === '0'");
    await js("$('saida').textContent = ''");
    tecla('F5');
    await espera('F5 inicia o servidor', `$('endereco').textContent === 'localhost:${PORTA}'`);
    assert.strictEqual(await pagina(), 'Ana');
    console.log('ok página rodando');
    const nomesNaArvore = "[...document.querySelectorAll('.item')].map(l => l.dataset.caminho.split(/[\\\\/]/).pop())";
    assert.ok(fs.existsSync(path.join(pasta, '.phptypes', 'index.php')) && !fs.existsSync(path.join(pasta, 'index.php')), 'gerou ao lado do .tphp');
    await pausa(500); // a árvore já soube do arquivo novo
    assert.ok(await js(`!${nomesNaArvore}.includes('index.php') && ${nomesNaArvore}.includes('index.tphp') && ${nomesNaArvore}.includes('velho.php') && !${nomesNaArvore}.includes('.phptypes')`));
    console.log('ok gerado não aparece, e o .php escrito à mão sim');
    await espera('acesso aparece na saída', "/GET \\//.test($('saida').textContent)");
    assert.ok(!/Accepted|Closing/.test(await js("$('saida').textContent")));
    await foto('3-rodando');

    // Troca de versão: a página passa a usar a outra, e a escolha fica nas preferências.
    // .php escrito à mão: sugestões e erros de sintaxe sim, erros de tipo não
    await clicar('velho.php');
    await espera('abre o .php', "/velho\\.php$/.test(ativo)");
    await js("editor.setPosition({lineNumber: 3, column: 1}); editor.focus()");
    await digitar('requir');
    await espera('.php comum também tem sugestões', `/require_once/.test(${sugestoes})`);
    tecla('Escape');
    await espera('.php sem ; fica em vermelho', "document.querySelector('.squiggly-error') && /falta ';'/.test($('problemas').textContent)");
    await foto('4-php-erro');
    await js("editor.trigger('t', 'deleteAllLeft')");
    await espera('.php corrigido perde o vermelho', "$('total').textContent === '0'");
    await espera('.php volta a ficar salvo', "editor.getValue() === abertos.get(ativo).disco");
    await js("editor.trigger('t', 'undo'); editor.getModel().setValue(abertos.get(ativo).disco); abertos.get(ativo).salvo = editor.getModel().getAlternativeVersionId(); abertos.get(ativo).modelo && desenharAbas()");
    await clicar('index.tphp');
    await espera('volta ao index', "/index\\.tphp$/.test(ativo)");

    const { lista, atual } = await js('ponte.phps()');
    assert.strictEqual(await versaoDaPagina(), `PHP/${atual.versao}`);
    const outra = lista.find((p) => p.versao !== atual.versao);
    if (outra) {
        await js("$('versao').click()");
        await espera('lista de versões abre', `!$('versoes').hidden && document.querySelectorAll('#instaladas button').length === ${lista.length}`);
        await pausa(200);
        await foto('6-versoes');
        await js(`[...document.querySelectorAll('#instaladas button')].find(b => b.title === ${JSON.stringify(outra.caminho)}).click()`);
        await espera('troca de versão', `$('versao').textContent === 'PHP ${outra.versao}' && !projeto.rodando && projeto.servidor !== null`);
        assert.strictEqual(await versaoDaPagina(), `PHP/${outra.versao}`);
        const guardado = JSON.parse(fs.readFileSync(path.join(process.env.PHPTYPES_DADOS, 'preferencias.json'), 'utf8'));
        assert.strictEqual(guardado.phpDoProjeto[pasta], outra.caminho);
        await js("window.antes = editor.getValue(); editor.setPosition({lineNumber: 7, column: 1}); editor.focus()");
        await digitar('$lista[0]->');
        await espera('autocomplete na outra versão', `/nome/.test(${sugestoes})`);
        tecla('Escape');
        await js("editor.setValue(antes)");
        tecla('s', ['control']);
        await espera('salvou a troca', "!document.querySelector('.aba.suja')");
    } else {
        console.log('-- só há uma versão do PHP: troca não testada');
    }
    assert.match(await js("ponte.usarPhp('C:\\\\Windows\\\\notepad.exe').catch(e => e.message)"), /não está na lista/);

    await js("editor.setPosition({lineNumber: 6, column: 1}); editor.focus()");
    await digitar('// oi ');
    await espera('aba avisa que não foi salvo', "document.querySelector('.aba.suja')");
    tecla('s', ['control']);
    await espera('Ctrl+S salva', "!document.querySelector('.aba.suja')");
    assert.match(fs.readFileSync(path.join(pasta, 'index.tphp'), 'utf8'), /\/\/ oi echo/);

    fs.appendFileSync(path.join(pasta, 'index.tphp'), '// de fora\n');
    await espera('mudança de fora aparece', "editor.getValue().includes('// de fora') && !document.querySelector('.aba.suja')");
    await digitar('x');
    fs.appendFileSync(path.join(pasta, 'index.tphp'), '// de novo\n');
    await espera('não perde o que foi digitado', "/mudou fora da IDE/.test($('recados').textContent) && !editor.getValue().includes('// de novo')");
    await js("[...document.querySelectorAll('.recado button')].find(b => /disco/.test(b.textContent)).click()");
    await espera('usa a versão do disco', "editor.getValue().includes('// de novo')");

    await clicar('velho.php');
    await espera('abre Latin-1', "editor.getValue().includes('ação')");
    await js("editor.setPosition({lineNumber: 3, column: 1}); editor.focus()");
    await digitar('$é = 1;');
    tecla('s', ['control']);
    await espera('salvou', "!document.querySelector('.aba.suja')");
    assert.ok(fs.readFileSync(path.join(pasta, 'velho.php')).equals(Buffer.from("<?php\r\n// a\xe7\xe3o\r\n$\xe9 = 1;", 'latin1')));
    console.log('ok mantém Latin-1 e CRLF');

    await clicar('src');
    await espera('pasta abre', "[...document.querySelectorAll('.item')].some(i => /Cliente.tphp/.test(i.textContent))");
    tecla('n', ['control']);
    await espera('pede o nome', "document.activeElement.matches('.item input')");
    await digitar('Pedido.tphp');
    tecla('Enter');
    await espera('arquivo novo', "/Pedido\\.tphp$/.test(ativo)");
    assert.ok(fs.existsSync(path.join(pasta, 'src', 'Pedido.tphp')));

    for (const [acao, ruim] of [['ler', '..\\fora.txt'], ['gravar', '..\\fora.txt'], ['criar', '..\\fora.txt'], ['listar', '..']]) {
        const erro = await js(`ponte.${acao}(projeto.pasta + '\\\\' + ${JSON.stringify(ruim)}, 'x').then(() => 'deixou', e => e.message)`);
        assert.strictEqual(erro, 'O caminho está fora do projeto.', acao);
    }
    assert.strictEqual(await js("fetch('/%2e%2e%2fpackage.json').then(r => r.status)"), 404);
    console.log('ok nada fora do projeto');

    // Pesquisa
    tecla('p', ['control']);
    await espera('Ctrl+P abre a pesquisa', "!$('encontrados').hidden && document.activeElement.id === 'pesquisa'");
    await digitar('clt:3');
    await espera('acha com letras separadas, sem o gerado', "[...document.querySelectorAll('.encontrado span')].map(s => s.textContent).join() === 'Cliente.tphp'");
    tecla('Return');
    await espera('abre na linha', "/Cliente\\.tphp$/.test(ativo) && editor.getPosition().lineNumber === 3 && $('encontrados').hidden && editor.hasTextFocus()");
    assert.ok(!(await js('ponte.todosOsArquivos()')).arquivos.some((a) => a.relativo.startsWith('node_modules')));

    // Menus
    const menu = (nome) => js(`[...$('menus').children].find(b => b.textContent === '${nome}').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))`);
    const item = (nome) => js(`[...document.querySelectorAll('#menu button')].find(b => b.querySelector('span').textContent === '${nome}').click()`);
    await menu('Arquivo');
    await espera('menu abre', "/Novo projeto…/.test($('menu').textContent) && !$('menu').hidden");
    await foto('14-menu');
    tecla('Right');
    await espera('seta vai para o próximo menu', "/Desfazer/.test($('menu').textContent)");
    tecla('Escape');
    await espera('Esc fecha e devolve o foco', "$('menu').hidden && editor.hasTextFocus()");
    tela.sendInputEvent({ type: 'keyDown', keyCode: 'Alt' });
    tela.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' });
    await espera('Alt abre o menu', "!$('menu').hidden");
    tecla('Escape');
    const linhas = await js('editor.getValue()');
    await menu('Editar');
    await espera('menu Editar', "/Comentar/.test($('menu').textContent)");
    await item('Comentar linha');
    await espera('comenta a linha', "editor.getModel().getLineContent(3).startsWith('// class')");
    await menu('Editar');
    await espera('menu de novo', "!$('menu').hidden");
    await item('Desfazer');
    await espera('desfaz', `editor.getValue() === ${JSON.stringify(linhas)}`);
    // Sem tocar na área de transferência de quem está usando a máquina.
    let colou = 0;
    const colar = tela.paste;
    tela.paste = () => { colou++; };
    await menu('Editar');
    await espera('menu para colar', "!$('menu').hidden");
    await item('Colar');
    await pausa(200);
    tela.paste = colar;
    assert.strictEqual(colou, 1);
    await foto('23-sem-gerados');
    fs.writeFileSync(path.join(pasta, 'index.php'), '<?php'); // gerado ao lado, como antes da cópia
    await menu('Exibir');
    await espera('menu Exibir', "/Mostrar .php gerados/.test($('menu').textContent)");
    await item('Mostrar .php gerados');
    await espera('mostra os gerados', "document.querySelector('.item.gerado')");
    await menu('Exibir');
    await espera('menu oferece esconder', "/Esconder .php gerados/.test($('menu').textContent)");
    await item('Esconder .php gerados');
    await espera('esconde os gerados', "!document.querySelector('.item.gerado')");
    fs.rmSync(path.join(pasta, 'index.php'));
    const altura = await js("editor.getOption(monaco.editor.EditorOption.fontSize)");
    tecla('=', ['control']);
    await espera('Ctrl+= aumenta a letra', `editor.getOption(monaco.editor.EditorOption.fontSize) === ${altura + 1}`);
    tecla('0', ['control']);
    await espera('Ctrl+0 volta ao normal', `editor.getOption(monaco.editor.EditorOption.fontSize) === ${altura}`);
    tecla('b', ['control']);
    await espera('Ctrl+B esconde os arquivos', "$('lateral').hidden");
    tecla('b', ['control']);
    await espera('Ctrl+B mostra de novo', "!$('lateral').hidden");

    // Na menor janela, com o servidor ligado, tudo na barra continua ao alcance.
    const janela = BrowserWindow.getAllWindows()[0];
    const tamanho = janela.getSize();
    janela.setSize(720, 480);
    await espera('janela estreita', 'innerWidth < 760');
    await js("$('pesquisa').focus()");
    await espera('lista na janela estreita', "!$('encontrados').hidden");
    const barra = await js(`({
        fim: $('rodar').getBoundingClientRect().right, livre: navigator.windowControlsOverlay.getTitlebarAreaRect().right,
        caixa: $('caixa').offsetWidth, servidor: projeto.servidor !== null,
        lista: (({ left, right }) => left >= 0 && right <= innerWidth)($('encontrados').getBoundingClientRect()),
    })`);
    await foto('15-estreita');
    assert.ok(barra.servidor && barra.lista && barra.fim <= barra.livre && barra.caixa >= 90, JSON.stringify(barra));
    console.log('ok barra cabe na menor janela', JSON.stringify(barra));
    await js("$('pesquisa').blur()");
    janela.setSize(...tamanho);

    // Primeiro nível da árvore: o projeto.
    assert.strictEqual(await js("document.querySelector('.item').textContent"), 'loja á (1)');
    await clicar('loja á (1)');
    await espera('projeto fecha', "document.querySelectorAll('.item').length === 1");
    await clicar('loja á (1)');
    await espera('projeto abre', "document.querySelectorAll('.item').length > 5");
    await js("abrirArquivo(projeto.pasta + '\\\\src\\\\Pedido.tphp')");

    // Botão direito na lista
    const { shell } = require('electron');
    const [perguntaReal, lixeiraReal] = [dialog.showMessageBox, shell.trashItem];
    const existe = (nome) => fs.existsSync(path.join(pasta, nome));
    const direito = async (nome) => {
        const { x, y } = await js(`(r => ({ x: Math.round(r.x + 60), y: Math.round(r.y + 10) }))([...document.querySelectorAll('.item')].find(l => l.dataset.caminho.endsWith(${JSON.stringify(nome)})).getBoundingClientRect())`);
        tela.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 });
        tela.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 });
        await espera(`menu de ${nome}`, "!$('menu').hidden && /Renomear/.test($('menu').textContent)");
    };
    fs.writeFileSync(path.join(pasta, 'src', 'ProdutoEntity.tphp'), '<?php\n\nclass ProdutoEntity {}\n');
    fs.writeFileSync(path.join(pasta, 'src', 'ProdutoEntity.php'), '<?php\n\nclass ProdutoEntity {}\n');
    fs.writeFileSync(path.join(pasta, 'src', 'Loja.tphp'), "<?php\r\n// é😀 ProdutoEntity\r\nclass Loja { public $p: ProdutoEntity[] = []; }\r\n$x = new ProdutoEntity; $y = 'ProdutoEntity';\r\n");
    await espera('arquivo novo na lista', `${nomesNaArvore}.includes('ProdutoEntity.tphp')`);
    await js("abrirArquivo(projeto.pasta + '\\\\src\\\\ProdutoEntity.tphp', 3, 1)");
    await digitar('/*x*/');
    await espera('mudança não salva', "document.querySelector('.aba.suja')");
    await direito('ProdutoEntity.tphp');
    await foto('24-botao-direito');
    await js("window.copiado = null; navigator.clipboard.writeText = async (t) => { copiado = t; }; 0");
    await item('Copiar caminho relativo');
    await espera('copia o caminho', "copiado === 'src/ProdutoEntity.tphp'");
    await direito('ProdutoEntity.tphp');
    await item('Renomear arquivo');
    await espera('pede o nome novo', "document.activeElement.value === 'ProdutoEntity.tphp' && document.activeElement.selectionEnd === 13");
    await foto('25-renomear');
    await digitar('Produto'); // o nome sem a extensão está selecionado
    tecla('Return');
    await espera('renomeia, e a aba acompanha', "/src.Produto\\.tphp$/.test(ativo) && !document.querySelector('.aba.suja') && editor.getValue().includes('/*x*/class Produto {}') && !document.querySelector('.item input') && /ProdutoEntity agora é Produto, em 2 arquivos/.test($('recados').textContent)");
    const loja = () => fs.readFileSync(path.join(pasta, 'src', 'Loja.tphp'), 'utf8');
    assert.strictEqual(loja(), "<?php\r\n// é😀 ProdutoEntity\r\nclass Loja { public $p: Produto[] = []; }\r\n$x = new Produto; $y = 'ProdutoEntity';\r\n");
    await foto('26-classe-renomeada');
    await js("[...document.querySelectorAll('.recado button')].find(b => b.textContent === 'Desfazer').click()");
    await espera('desfaz a troca', "/ProdutoEntity\\.tphp$/.test(ativo) && editor.getValue().includes('class ProdutoEntity {}')");
    assert.match(loja(), /public \$p: ProdutoEntity\[\][^]*new ProdutoEntity;/);

    // Botão direito dentro do arquivo e na aba: ações só dele
    const botaoDireito = (x, y) => ['mouseDown', 'mouseUp'].forEach((type) => tela.sendInputEvent({ type, x, y, button: 'right', clickCount: 1 }));
    const noMenu = "[...document.querySelectorAll('#menu button')].map(b => b.querySelector('span').textContent).join('|')";
    const naTela = (l, c) => js(`(p => { const r = $('editor').getBoundingClientRect(); return { x: Math.round(r.x + p.left + 2), y: Math.round(r.y + p.top + 8) }; })(editor.getScrolledVisiblePosition({ lineNumber: ${l}, column: ${c} }))`);
    await js("$('recados').replaceChildren(); editor.setPosition({ lineNumber: 1, column: 1 }); 0");
    let ponto = await naTela(3, 10);
    botaoDireito(ponto.x, ponto.y);
    await espera('botão direito no código', `!$('menu').hidden && /^Recortar.*Renomear classe.*Gerar o .php deste arquivo.*Mostrar no Explorador$/.test(${noMenu})`);
    assert.strictEqual(await js('editor.getPosition().lineNumber'), 3);
    assert.ok(await js("document.querySelector('#menu button').disabled && innerHeight >= $('menu').getBoundingClientRect().bottom"), 'Recortar sem seleção, ou menu fora da tela');
    await foto('28-menu-no-codigo');
    await item('Ver o .php gerado');
    await espera('gera e abre o .php', "/\\.phptypes.src.ProdutoEntity\\.php$/.test(ativo) && /class ProdutoEntity/.test(editor.getValue()) && editor.getOption(monaco.editor.EditorOption.readOnly)");
    botaoDireito(ponto.x, ponto.y);
    await espera('em um .php, sem as ações do tphp', `!$('menu').hidden && /Mostrar no Explorador/.test(${noMenu}) && !/Gerar|classe|Renomear|Excluir/.test(${noMenu})`);
    tecla('Escape');
    await js('fecharArquivo(ativo)');
    await js("abrirArquivo(projeto.pasta + '\\\\src\\\\ProdutoEntity.tphp', 3, 6)");
    tecla('F10', ['shift']);
    await espera('Shift+F10 abre o mesmo menu', `!$('menu').hidden && /Renomear classe/.test(${noMenu})`);
    tecla('Escape');
    await espera('Esc volta ao código', "$('menu').hidden && editor.hasTextFocus()");
    await js("editor.setValue('<?php\\n\\nclass ProdutoEntity {}\\n$z: int = \"a\";\\n')");
    const antesDoErro = fs.readFileSync(path.join(pasta, '.phptypes', 'src', 'ProdutoEntity.php'), 'utf8');
    botaoDireito(ponto.x, ponto.y);
    await espera('menu com erro no arquivo', "!$('menu').hidden");
    await item('Gerar o .php deste arquivo');
    await espera('com erro, não gera', "/tem erro, e o .php não foi gerado/.test($('recados').textContent) && $('total').textContent !== '0'");
    assert.strictEqual(fs.readFileSync(path.join(pasta, '.phptypes', 'src', 'ProdutoEntity.php'), 'utf8'), antesDoErro);
    await js("$('recados').replaceChildren(); editor.setValue('<?php\\n\\nclass ProdutoEntity {}\\n')");
    const aba = await js("(r => ({ x: Math.round(r.x + 40), y: Math.round(r.y + 15) }))(document.querySelector('.aba.ativa').getBoundingClientRect())");
    botaoDireito(aba.x, aba.y);
    await espera('botão direito na aba', `!$('menu').hidden && /^Salvar.Fechar.Fechar os outros.*Gerar o .php/.test(${noMenu})`);
    await foto('29-menu-da-aba');
    await item('Gerar o .php deste arquivo');
    await espera('gera só este', "/ProdutoEntity.php gerado/.test($('recados').textContent) && $('total').textContent === '0' && !document.querySelector('.aba.suja')");
    assert.match(await js("ponte.compilarArquivo(projeto.pasta + '\\\\..\\\\x.tphp').catch(e => e.message)"), /fora do projeto/);

    // F2 no código, a partir de outro arquivo
    await js("$('recados').replaceChildren(); abrirArquivo(projeto.pasta + '\\\\src\\\\Loja.tphp', 3, 30)");
    await espera('abre a loja', "/Loja\\.tphp$/.test(ativo) && editor.hasTextFocus()");
    await pausa(300);
    tecla('F2');
    await espera('F2 pede o nome', "document.querySelector('.rename-box input')?.value === 'ProdutoEntity' && document.activeElement.closest('.rename-box')");
    await foto('27-f2');
    await digitar('Produto');
    tecla('Return');
    await espera('F2 renomeia no projeto', "/agora é Produto, em 2 arquivos/.test($('recados').textContent) && editor.getValue().includes('$p: Produto[]') && [...abertos.keys()].some(c => /src.Produto\\.tphp$/.test(c)) && !document.querySelector('.aba.suja')");
    assert.match(loja(), /new Produto;/);
    await js("editor.setPosition({ lineNumber: 3, column: 23 }); $('recados').replaceChildren(); 0");
    tecla('F2');
    await espera('F2 em variável explica', "/só dá para renomear classes/.test(document.querySelector('.monaco-editor-overlaymessage')?.textContent)");
    await js("abrirArquivo(projeto.pasta + '\\\\src\\\\Produto.tphp', 3, 1)");
    await digitar('/*y*/');
    assert.ok(existe('src/Produto.tphp') && existe('src/Produto.php') && !existe('src/ProdutoEntity.tphp') && !existe('src/ProdutoEntity.php'));
    assert.match(await js("ponte.renomear(ativo, 'Cliente.tphp').catch(e => e.message)"), /Já existe/);
    assert.match(await js("ponte.renomear(ativo, '../fora.tphp').catch(e => e.message)"), /não serve/);
    assert.match(await js("ponte.excluir(projeto.pasta).catch(e => e.message)"), /não pode ser mudada/);
    assert.match(await js("ponte.excluir(projeto.pasta + '\\\\..').catch(e => e.message)"), /fora do projeto/);
    // Renomear a pasta: as abas de dentro acompanham.
    const abas = await js('abertos.size');
    await js("renomear({ caminho: projeto.pasta + '\\\\src', nome: 'src', pasta: true }); document.activeElement.value = 'fonte'; 0");
    tecla('Return');
    await espera('renomeia a pasta', `/fonte.Produto\\.tphp$/.test(ativo) && abertos.size === ${abas} && ${nomesNaArvore}.includes('fonte') && document.querySelector('.aba.suja')`);
    await js("renomear({ caminho: projeto.pasta + '\\\\fonte', nome: 'fonte', pasta: true }); document.activeElement.value = 'src'; 0");
    tecla('Return');
    await espera('volta o nome da pasta', `/src.Produto\\.tphp$/.test(ativo) && ${nomesNaArvore}.includes('src') && ${nomesNaArvore}.includes('Produto.tphp')`);

    let pergunta = null;
    dialog.showMessageBox = async (_, opcoes) => { pergunta = opcoes; return { response: 1 }; };
    await direito('Produto.tphp');
    await item('Excluir arquivo');
    await pausa(300);
    assert.ok(existe('src/Produto.tphp') && existe('src/Produto.php'), 'Cancelar não exclui');
    assert.match(pergunta.detail, /Produto\.php, gerado por ele, vai junto[^]*não salvas/);
    dialog.showMessageBox = async () => ({ response: 0 });
    const naLixeira = [];
    shell.trashItem = async (c) => { naLixeira.push(path.basename(c)); fs.rmSync(c, { recursive: true }); }; // sem encher a Lixeira de quem usa a máquina
    await js("[...document.querySelectorAll('.item')].find(l => /src.Produto\\.tphp$/.test(l.dataset.caminho)).focus()");
    tecla('Delete');
    await espera('exclui e fecha a aba', "![...abertos.keys()].some(c => /Produto\\.tphp$/.test(c)) && ![...document.querySelectorAll('.item')].some(l => /Produto\\./.test(l.dataset.caminho))");
    assert.deepStrictEqual(naLixeira, ['Produto.php', 'Produto.tphp']);
    [dialog.showMessageBox, shell.trashItem] = [perguntaReal, lixeiraReal];
    await js("abrirArquivo(projeto.pasta + '\\\\src\\\\Pedido.tphp')");

    // Painel de baixo: esconde, volta quando há o que mostrar e lembra o tamanho.
    tecla('j', ['control']);
    await espera('Ctrl+J esconde o painel', "$('painel').offsetHeight < 45");
    await js("mostrarPainel('saida')");
    await espera('painel volta', "$('painel').offsetHeight > 100");
    const { y } = await js("(r => ({ y: Math.round(r.y + 2) }))($('divisor-painel').getBoundingClientRect())");
    tela.sendInputEvent({ type: 'mouseDown', x: 600, y, button: 'left', clickCount: 1 });
    tela.sendInputEvent({ type: 'mouseMove', x: 600, y: y - 60, button: 'left', modifiers: ['leftButtonDown'] });
    tela.sendInputEvent({ type: 'mouseUp', x: 600, y: y - 60, button: 'left', clickCount: 1 });
    await espera('arrastar muda o tamanho', "$('painel').offsetHeight > 225 && JSON.parse(localStorage.getItem('medidas')).painel > 225");
    await pausa(100); // o fim do arrasto ainda pode mexer no foco
    await espera('foco volta ao editor', "(editor.focus(), editor.hasTextFocus())");

    // O fechamento pergunta, e Cancelar mantém tudo.
    await digitar('y');
    await espera('por salvar', "document.querySelector('.aba.suja')");
    await pausa(400);
    assert.doesNotMatch(await js("$('recados').textContent"), /mudou fora/);
    let perguntas = 0;
    dialog.showMessageBox = async () => ({ response: perguntas++ === 0 ? 2 : 1 });
    BrowserWindow.getAllWindows()[0].close();
    await pausa(400);
    assert.strictEqual(perguntas, 1);
    assert.strictEqual(BrowserWindow.getAllWindows().length, 1);
    tecla('w', ['control']);
    await espera('Ctrl+W fecha a aba', "!/Pedido/.test($('abas').textContent)");

    tecla('F5', ['shift']);
    await espera('Shift+F5 para o servidor', "projeto.servidor === null && $('endereco').hidden");
    const clicarRodar = () => js("$('rodar').click()");
    await clicarRodar();
    await espera('Play liga e vira Stop', "projeto.servidor !== null && !projeto.rodando && $('rodar').classList.contains('ligado') && /Parar/.test($('rodar').title) && !$('endereco').hidden");
    await pausa(300);
    const opacidades = await js("[...document.querySelectorAll('#rodar .desenho')].map(d => getComputedStyle(d).opacity).join()");
    assert.strictEqual(opacidades, '0,1'); // só o Stop à vista
    await foto('16-ligado');
    await clicarRodar();
    await espera('Stop desliga e volta ao Play', "projeto.servidor === null && $('endereco').hidden && !$('rodar').classList.contains('ligado') && /rodar/.test($('rodar').title)");
    await pausa(250);
    await foto('17-parado');
    const ocupada = net.createServer().listen(PORTA, 'localhost');
    await pausa(100);
    tecla('F5');
    await espera('porta ocupada avisa', "/já está em uso/.test($('recados').textContent)");
    ocupada.close();
}

function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    process.exitCode = erro ? 1 : 0;
    BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.once('quit', () => {
        try {
            fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
        } catch { /* o Windows ainda segura a pasta */ }
        process.exit(erro ? 1 : 0);
    });
    app.quit();
}

app.on('web-contents-created', (_, conteudo) => {
    tela = conteudo;
    conteudo.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    conteudo.once('did-finish-load', () => testar().then(() => terminar(), terminar));
});
