'use strict';
// O menu Scripts do composer.json, com o Composer de verdade. Não precisa de internet. Uso: npm run test:scripts

const assert = require('assert');
const fs = require('fs');
const net = require('net');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, BrowserWindow } = require('electron');

const PORTA = 18533;
const base = pastaDeTeste('phptypes-scripts-');
const pasta = path.join(base, 'loja á (1)');
fs.mkdirSync(path.join(pasta, 'sub'), { recursive: true });
fs.mkdirSync(path.join(pasta, 'vendor', 'a'), { recursive: true });
const composerJson = path.join(pasta, 'composer.json');
const dados = {
    scripts: {
        ola: 'php ola.php',
        quebra: '@php -r "echo 5; exit(3);"',
        servidor: `php -S localhost:${PORTA}`,
        varios: ['@ola', '@php -r "echo getenv(\'PATH\') === false ? 0 : PHP_BINARY;"'],
    },
    'scripts-descriptions': { ola: 'Diz olá' },
};
fs.writeFileSync(composerJson, JSON.stringify(dados, null, 4));
fs.writeFileSync(path.join(pasta, 'sub', 'composer.json'), '{ "scripts": { "da-sub": "php -r \\"echo getcwd();\\"" } }');
fs.writeFileSync(path.join(pasta, 'vendor', 'a', 'composer.json'), JSON.stringify(dados));
fs.writeFileSync(path.join(pasta, 'ola.tphp'), "<?php\n$nome: string = 'Ana';\necho \"ola $nome\\n\";\n");
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
const limite = setTimeout(() => terminar(new Error('passou de 90 segundos')), 90_000);
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const responde = () => new Promise((ok) => {
    const c = net.connect({ port: PORTA, host: 'localhost' });
    c.on('connect', () => { c.destroy(); ok(true); }).on('error', () => ok(false));
});

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, condicao) => {
        for (let i = 0; i < 120; i++) {
            if (await (typeof condicao === 'string' ? js(condicao) : condicao()).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(80);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText')}`);
    };
    const foto = async (nome) => process.env.PHPTYPES_FOTOS
        && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    const tecla = (keyCode) => ['keyDown', 'keyUp'].forEach((type) => tela.sendInputEvent({ type, keyCode }));
    const meio = (seletor) => js(`(r => ({ x: Math.round(r.x + 40), y: Math.round(r.y + r.height / 2) }))(${seletor}.getBoundingClientRect())`);
    const direito = async (seletor) => {
        const p = await meio(seletor);
        ['mouseDown', 'mouseUp'].forEach((type) => tela.sendInputEvent({ type, ...p, button: 'right', clickCount: 1 }));
        await espera('menu do botão direito', "!$('menu').hidden");
    };
    const naLista = (fim) => `[...document.querySelectorAll('.item')].find(l => l.dataset.caminho.endsWith(${JSON.stringify(fim)}))`;
    const nomes = (menu) => js(`[...document.querySelectorAll('#${menu} button')].map(b => b.querySelector('span').textContent)`);
    const linha = (menu, nome) => `[...document.querySelectorAll('#${menu} button')].find(b => b.querySelector('span').textContent === ${JSON.stringify(nome)})`;
    const escolher = async (nome) => {
        await direito(naLista('(1)\\composer.json'));
        await js(`${linha('menu', 'Scripts')}.click()`);
        await js(`${linha('submenu', nome)}.click()`);
    };
    const saida = "$('saida').textContent";

    await espera('projeto aberto', `${naLista('(1)\\composer.json')}`);
    await direito(naLista('(1)\\composer.json'));
    assert.deepStrictEqual((await nomes('menu')).slice(0, 3), ['Scripts', 'Composer', 'Pacotes do Composer']);

    // Com o mouse: passar por cima abre, e sair fecha.
    tela.sendInputEvent({ type: 'mouseMove', ...await meio(linha('menu', 'Scripts')) });
    await espera('passar o mouse abre o submenu', "!$('submenu').hidden");
    assert.deepStrictEqual(await nomes('submenu'), ['ola', 'quebra', 'servidor', 'varios']);
    assert.strictEqual(await js(`${linha('submenu', 'ola')}.title`), 'Diz olá');
    assert.strictEqual(await js(`${linha('submenu', 'quebra')}.title`), dados.scripts.quebra);
    assert.ok(await js("(([a, b]) => b.left >= a.right && b.right <= innerWidth && b.bottom <= innerHeight)([$('menu'), $('submenu')].map(e => e.getBoundingClientRect()))"), 'o submenu cobre o menu ou sai da tela');
    await foto('30-scripts');
    tela.sendInputEvent({ type: 'mouseMove', ...await meio(linha('menu', 'Copiar caminho')) });
    await espera('outro item fecha o submenu', "$('submenu').hidden && !$('menu').hidden");

    // Com o teclado
    await js(`${linha('menu', 'Scripts')}.focus()`);
    tecla('Right');
    await espera('seta para a direita entra', "$('submenu').contains(document.activeElement)");
    tecla('Down');
    await espera('seta para baixo anda', "document.activeElement.textContent === 'quebra'");
    tecla('Left');
    await espera('seta para a esquerda volta', "$('submenu').hidden && document.activeElement.textContent === 'Scripts'");
    tecla('Escape');
    await espera('Esc fecha tudo', "$('menu').hidden");

    await escolher('ola');
    await espera('compila e roda', `/ola Ana/.test(${saida}) && /Script ola terminou\\./.test(${saida}) && $('rodando').childElementCount === 0`);
    await js("$('saida').textContent = ''");
    await escolher('varios');
    await espera('lista de comandos, com o PHP do projeto', `ponte.phps().then(({ atual }) => /ola Ana/.test(${saida}) && ${saida}.toLowerCase().includes(atual.caminho.toLowerCase().replaceAll('/', '\\\\')))`);
    await escolher('quebra');
    await espera('avisa quando dá erro', "/script quebra terminou com erro/.test($('recados').textContent)");
    await js("$('recados').replaceChildren()");

    await escolher('servidor');
    await espera('script que não termina fica no rodapé', "$('rodando').textContent === 'servidor'");
    await espera('servidor do script responde', responde);
    await foto('31-script-rodando');
    await direito(naLista('(1)\\composer.json'));
    await js(`${linha('menu', 'Scripts')}.click()`);
    assert.ok((await nomes('submenu')).includes('Parar servidor'));
    tecla('Escape');
    tecla('Escape');
    assert.match(await js("ponte.rodarScript(projeto.pasta + '\\\\composer.json', 'servidor').then(() => '', e => e.message)"), /já está rodando/);
    await js("$('rodando').firstChild.click()");
    await espera('parar encerra também o que o Composer abriu', async () => await js("$('rodando').childElementCount === 0") && !await responde());
    assert.strictEqual(await js("$('recados').textContent"), '', 'parar não é erro');

    // Comandos do Composer, os que não precisam de internet
    const comando = async (nome) => {
        await js("$('saida').textContent = ''; $('recados').replaceChildren()");
        await direito(naLista('(1)\\composer.json'));
        await js(`${linha('menu', 'Composer')}.click()`);
        if (nome === 'install') {
            assert.deepStrictEqual(await nomes('submenu'), ['install', 'update', 'require…', 'dump-autoload', 'show', 'outdated', 'audit', 'validate']);
            assert.ok(await js("[...document.querySelectorAll('#submenu button')].every(b => b.scrollWidth <= b.clientWidth) && $('submenu').getBoundingClientRect().right <= innerWidth"), 'texto cortado');
            await foto('33-comandos');
        }
        await js(`${linha('submenu', nome)}.click()`);
    };
    const parou = "$('rodando').childElementCount === 0 && !trabalhando";
    await comando('install');
    await espera('install mostra no rodapé', "$('rodando').textContent === 'composer install'");
    await espera('install termina', `${parou} && /composer install terminou/.test(${saida})`);
    assert.ok(fs.existsSync(path.join(pasta, 'vendor', 'autoload.php')) && fs.existsSync(path.join(pasta, 'composer.lock')));
    fs.rmSync(path.join(pasta, 'vendor', 'autoload.php'));
    await comando('dump-autoload');
    await espera('dump-autoload', `${parou} && /dump-autoload terminou/.test(${saida})`);
    assert.ok(fs.existsSync(path.join(pasta, 'vendor', 'autoload.php')));
    await comando('validate');
    await espera('validate certo', `${parou} && /is valid/.test(${saida}) && /validate terminou/.test(${saida})`);
    fs.writeFileSync(composerJson, '{ "name": 5 }');
    await comando('validate');
    await espera('validate acusa o erro', `${parou} && /algo para corrigir/.test($('recados').textContent)`);
    fs.writeFileSync(composerJson, JSON.stringify(dados, null, 4));
    await comando('require…');
    await espera('require abre os pacotes', "!$('composer').hidden && document.activeElement.id === 'busca'");
    await js("abrirComposer(false); $('recados').replaceChildren()");
    assert.match(await js("ponte.comandoDoComposer(projeto.pasta + '\\\\composer.json', 'exec').catch(e => e.message)"), /desconhecido/);
    assert.match(await js("ponte.comandoDoComposer(projeto.pasta + '\\\\..\\\\composer.json', 'install').catch(e => e.message)"), /fora do projeto/);

    // Dentro do arquivo, com uma mudança ainda não salva
    await js(`abrirArquivo(projeto.pasta + '\\\\composer.json')`);
    await espera('abre o composer.json', "/composer\\.json$/.test(ativo)");
    await js(`editor.setValue(${JSON.stringify(JSON.stringify({ scripts: { novo: 'php -r "echo 40 + 2;"' } }))})`);
    await js("$('saida').textContent = ''");
    await direito("document.querySelector('.view-line')");
    assert.strictEqual((await nomes('menu'))[0], 'Scripts');
    assert.ok(!(await nomes('menu')).includes('Comentar linha') && !(await js("!!document.querySelector('#menu hr + hr')")));
    await foto('32-scripts-no-arquivo');
    await js(`${linha('menu', 'Scripts')}.click()`);
    assert.deepStrictEqual(await nomes('submenu'), ['novo']);
    await js(`${linha('submenu', 'novo')}.click()`);
    await espera('salva e roda o script novo', `/\\b42/.test(${saida}) && /novo terminou/.test(${saida})`);

    // Erro no projeto não roda, a não ser que a pessoa queira.
    fs.writeFileSync(path.join(pasta, 'ola.tphp'), "<?php\n$nome: int = 'Ana';\n");
    await js("$('saida').textContent = ''; ''");
    await direito("document.querySelector('.aba.ativa')");
    await js(`${linha('menu', 'Scripts')}.click()`);
    await js(`${linha('submenu', 'novo')}.click()`);
    await espera('com erro no projeto, pergunta', "/script novo não rodou/.test($('recados').textContent)");
    assert.ok(!/42/.test(await js(saida)));
    await js("[...document.querySelectorAll('.recado button')].find(b => b.textContent === 'Rodar mesmo assim').click()");
    await espera('roda mesmo assim', `/\\b42/.test(${saida})`);
    fs.writeFileSync(path.join(pasta, 'ola.tphp'), "<?php\necho 1;\n");

    // Sem scripts, com erro e em outras pastas
    const primeiro = async (caminho) => js(`itensDoArquivo(projeto.pasta + ${JSON.stringify(caminho)}).then(l => l[0] && [l[0][0], l[0][3] ? l[0][3]() : true, l[0][4] ?? ''])`);
    await js(`editor.setValue('{')`);
    await espera('o editor acusa o erro no JSON', "monaco.editor.getModelMarkers({ resource: abertos.get(ativo).modelo.uri }).length > 0");
    assert.deepStrictEqual((await primeiro('\\composer.json')).slice(0, 2), ['Scripts', false]);
    assert.match((await primeiro('\\composer.json'))[2], /tem um erro/);
    await js(`editor.setValue('{}'); salvarTudo()`);
    assert.match((await primeiro('\\composer.json'))[2], /ainda não tem/);
    assert.strictEqual((await primeiro('\\ola.tphp'))[0], 'Gerar o .php deste arquivo');
    assert.strictEqual((await primeiro('\\vendor\\a\\composer.json'))[0], 'Renomear arquivo');
    console.log('ok sem scripts, com erro e no vendor');
    await js("$('saida').textContent = ''; rodarScript(projeto.pasta + '\\\\sub\\\\composer.json', 'da-sub')");
    await espera('composer.json de uma subpasta', `/loja á \\(1\\)\\\\\\.phptypes\\\\sub/.test(${saida})`);

    const recusa = (caminho, nome) => js(`ponte.rodarScript(projeto.pasta + ${JSON.stringify(caminho)}, ${JSON.stringify(nome)}).then(() => 'rodou', e => e.message)`);
    assert.match(await recusa('\\composer.json', 'toString'), /não tem o script/);
    assert.match(await recusa('\\..\\composer.json', 'x'), /fora do projeto/);
    assert.match(await recusa('\\ola.tphp', 'x'), /ficam no composer.json/);
    console.log('ok só roda o que está no composer.json do projeto');

    // Fechar a IDE não deixa nada ligado.
    fs.writeFileSync(composerJson, JSON.stringify(dados));
    await js("rodarScript(projeto.pasta + '\\\\composer.json', 'servidor')");
    await espera('servidor de novo', responde);
}

let saindo = false;
async function terminar(erro) {
    if (saindo) {
        return;
    }
    saindo = true;
    clearTimeout(limite);
    app.on('quit', () => {
        // Aqui o before-quit da IDE já passou.
        const { spawnSync } = require('child_process');
        const ainda = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' }).stdout.includes(`:${PORTA} `)
            && /LISTENING/.test(spawnSync('cmd', ['/c', `netstat -ano | findstr :${PORTA}`], { encoding: 'utf8' }).stdout);
        const falhou = erro ?? (ainda ? new Error('o servidor do script continuou ligado') : null);
        console.log(falhou ? `FALHOU: ${falhou.stack}` : 'ok fechar a IDE para os scripts\nTUDO CERTO');
        process.exitCode = falhou ? 1 : 0;
    });
    app.quit();
    setTimeout(() => BrowserWindow.getAllWindows().forEach((j) => j.destroy()), 500);
}

app.on('browser-window-created', (_, janela) => {
    janela.webContents.on('console-message', (e) => e.level === 'error' && !/Canceled/.test(e.message) && console.log('CONSOLE', e.message));
    janela.webContents.once('did-finish-load', () => testar(janela.webContents).then(() => terminar(), terminar));
});
