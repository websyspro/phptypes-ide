'use strict';
// O painel com a página do projeto: F5, endereço, voltar, recarregar, tamanho e fechar.
// Uso: npm run test:navegador

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, shell, webContents } = require('electron');

const base = pastaDeTeste('phptypes-navegador-');
const PORTA = 18490;
const loja = path.join(base, 'loja á');
const outra = path.join(base, 'outra');
const pagina = (titulo) => `<!doctype html><meta name="viewport" content="width=device-width"><title>${titulo}</title><h1>${titulo}</h1><a id="ir" href="/contato.php">Contato</a> <a id="fora" href="https://example.com/x" target="_blank">Fora</a>\n`;
for (const [pasta, porta] of [[loja, PORTA], [outra, PORTA + 1]]) {
    fs.mkdirSync(pasta);
    fs.writeFileSync(path.join(pasta, 'index.php'), pagina(path.basename(pasta)));
    fs.writeFileSync(path.join(pasta, 'contato.php'), pagina('Contato'));
    fs.writeFileSync(path.join(pasta, 'tphp.json'), JSON.stringify({ servidor: { porta } }));
}
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
delete process.env.PHPTYPES_SEM_NAVEGADOR;
process.argv.push(loja);
const fora = [];
shell.openExternal = async (url) => { fora.push(url); };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo) => {
        for (const fim = Date.now() + 15_000; Date.now() < fim;) {
            if (await (typeof codigo === 'function' ? codigo() : js(codigo)).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(80);
        }
        throw new Error(`não aconteceu: ${nome}\n${await noSite('JSON.stringify([window.clicou, innerWidth, innerHeight, navigator.userAgent])').catch(() => '')}\n${await js("$('nav-endereco').value + ' ' + $('nav-falha').textContent + document.body.innerText")}`);
    };
    const site = () => webContents.getAllWebContents().find((w) => w.getType() === 'webview');
    const noSite = (codigo) => site().executeJavaScript(codigo, true); // true: como um clique da pessoa
    const titulo = (texto) => async () => (await noSite('document.readyState + document.title')) === `complete${texto}`;
    const foto = async (nome) => {
        await pausa(400);
        return process.env.PHPTYPES_FOTOS && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const ir = (texto) => js(`$('nav-endereco').value = ${JSON.stringify(texto)}; $('nav-barra').requestSubmit()`);

    await espera('abre', '!!editor && projeto !== null');
    await js("abrirArquivo(projeto.pasta + '\\\\index.php')");
    assert.strictEqual(await js("$('navegador').offsetWidth"), 0);
    await js('rodar()');
    await espera('F5 mostra o painel', "navegador?.pronta && !$('navegador').hidden");
    await espera('com a página', titulo('loja á'));
    assert.deepStrictEqual(fora, [], 'abriu o navegador');
    assert.strictEqual(await js("$('nav-endereco').value"), `http://localhost:${PORTA}/`);
    assert.deepStrictEqual(await js("[$('nav-voltar').disabled, $('nav-avancar').disabled]"), [true, true]);
    assert.ok(await js("Math.abs($('navegador').offsetWidth - innerWidth * .4) <= 1"), 'não tem 40% da janela');
    assert.strictEqual(await noSite('typeof ponte + typeof require + typeof process'), 'undefinedundefinedundefined');
    await foto('60-navegador');

    // Navegar
    await noSite("document.getElementById('ir').click()");
    await espera('segue um link', titulo('Contato'));
    await espera('o endereço acompanha', "/contato\\.php$/.test($('nav-endereco').value) && !$('nav-voltar').disabled");
    await js("$('nav-voltar').click()");
    await espera('volta', titulo('loja á'));
    await espera('pode avançar', "!$('nav-avancar').disabled");
    await js("$('nav-avancar').click()");
    await espera('avança', titulo('Contato'));
    await ir('/index.php');
    await espera('endereço só com o caminho', titulo('loja á'));
    await noSite('window.marca = 1');
    await js("$('nav-recarregar').click()");
    await espera('recarrega', async () => (await noSite('document.readyState === "complete" && window.marca === undefined')));
    await js("$('nav-externo').click()");
    await noSite("document.getElementById('fora').click()");
    await espera('abre no navegador da pessoa', async () => fora.length === 2);
    assert.deepStrictEqual(fora, [`http://localhost:${PORTA}/index.php`, 'https://example.com/x']);

    // Hot reload. Uma gravação logo depois de um acesso seria do próprio site.
    await pausa(500);
    fs.writeFileSync(path.join(loja, 'index.php'), pagina('Mudou'));
    await espera('hot reload', titulo('Mudou'));

    // Endereço que não abre
    await ir('localhost:1/nada');
    await espera('avisa quando não abre', "!$('nav-falha').hidden && /Não consegui abrir/.test($('nav-falha').textContent)");
    await ir('/');
    await espera('e volta a abrir', "$('nav-falha').hidden");
    await espera('com a página de novo', titulo('Mudou'));

    // Tamanho: 1024 em uma janela larga, 40% nas outras, e o que a pessoa escolher
    await js("window.largura = Object.getOwnPropertyDescriptor(window, 'innerWidth'); 0");
    const largura = (janela) => js(`Object.defineProperty(window, 'innerWidth', { value: ${janela}, configurable: true }); medirNavegador(); parseInt($('navegador').style.width)`);
    assert.deepStrictEqual([await largura(1920), await largura(2560), await largura(1366), await largura(1600)], [1024, 1024, 546, 640]);
    await js("Object.defineProperty(window, 'innerWidth', window.largura); medirNavegador(); 0");
    await js("medir('navegador', 400)");
    assert.strictEqual(await js("$('navegador').offsetWidth"), 400);
    await js("$('divisor-navegador').ondblclick()");
    assert.ok(await js("Math.abs($('navegador').offsetWidth - innerWidth * .4) <= 1"));

    // Como celular
    const noAparelho = (codigo) => async () => (await noSite(`document.readyState === 'complete' && ${codigo}`));
    const escolher = (id, valor) => js(`$('${id}').value = '${valor}'; $('${id}').dispatchEvent(new Event('change'))`);
    const larguraDoPainel = await js("$('navegador').offsetWidth");
    await js("$('nav-celular').click()");
    await espera('a página se vê em um iPhone', noAparelho("innerWidth === 393 && innerHeight === 852 && navigator.maxTouchPoints === 5 && matchMedia('(pointer: coarse)').matches && /iPhone/.test(navigator.userAgent)"));
    assert.strictEqual(await js("$('navegador').offsetWidth"), larguraDoPainel, 'o painel mudou de largura');
    assert.ok(await js("(() => { const t = $('nav-tela').getBoundingClientRect(), p = $('nav-pagina').getBoundingClientRect(); return t.bottom <= p.bottom && Math.abs((t.left + t.right) - (p.left + p.right)) <= 2 && Math.abs(t.width / t.height - 393 / 852) < .01; })()"), 'não coube ou não ficou no meio');
    await foto('62-celular');
    // Um clique da pessoa cai no lugar certo, mesmo com a página menor
    const alvo = await noSite("document.addEventListener('click', (e) => { window.clicou = [e.clientX, e.clientY]; }); document.body.style.height = '800px'; 0")
        || await js("(() => { const r = $('nav-tela').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()");
    for (const type of ['mousePressed', 'mouseReleased']) { // o sendInputEvent não passa da IDE para a página
        await tela.debugger.sendCommand('Input.dispatchMouseEvent', { type, ...alvo, button: 'left', clickCount: 1 });
    }
    await espera('o clique cai no lugar certo', noAparelho('window.clicou && Math.abs(clicou[0] - 196) < 4 && Math.abs(clicou[1] - 426) < 4'));
    await js("$('nav-girar').click()");
    await espera('girar', noAparelho('innerWidth === 852 && innerHeight === 393'));
    await foto('63-celular-deitado');
    await escolher('nav-modelo', 'Pixel 8');
    await espera('outro aparelho', noAparelho("innerWidth === 412 && /Android/.test(navigator.userAgent) && navigator.userAgentData?.mobile !== false"));
    await escolher('nav-zoom', '100%');
    assert.strictEqual(await js("$('nav-tela').offsetWidth"), 412);
    await escolher('nav-largura', 500);
    await espera('medida à mão', noAparelho('innerWidth === 500'));
    assert.strictEqual(await js("$('nav-modelo').value"), 'Responsivo');
    await escolher('nav-largura', 5);
    await espera('tem um mínimo', noAparelho('innerWidth === 200'));
    await escolher('nav-zoom', 'Ajustar');
    await js("$('nav-celular').click()");
    await espera('volta ao computador', noAparelho("innerWidth > 400 && navigator.maxTouchPoints === 0 && /Windows/.test(navigator.userAgent)"));
    assert.ok(await js("$('nav-aparelho').hidden && $('nav-tela').offsetWidth === $('nav-pagina').offsetWidth"));
    await foto('64-computador');

    // As teclas da IDE funcionam com a página em foco
    await noSite('window.marca = 1');
    site().focus();
    site().sendInputEvent({ type: 'keyDown', keyCode: 'F5' });
    await espera('F5 na página roda o projeto', async () => (await noSite('document.readyState === "complete" && window.marca === undefined')) && js('!projeto.rodando'));

    // Outro projeto
    await js(`adicionarPasta(${JSON.stringify(outra)})`);
    await espera('dois projetos', 'projetos.size === 2');
    await js("rodar(false, [...projetos.values()][1])");
    await espera('o painel passa para o outro', titulo('outra'));
    assert.strictEqual(await js("document.querySelectorAll('webview').length"), 1);
    await js("$('nav-fechar').click()");
    await espera('fechar para só o servidor dele', "navegador === null && $('navegador').hidden && [...projetos.values()].map((p) => p.servidor !== null).join() === 'true,false'");
    await js("$('nav-celular').click(); ponte.mostrarPagina([...projetos.keys()][0])");
    await espera('o primeiro volta para o painel, já como celular', async () => await titulo('Mudou')() && await noSite("innerWidth === 200 && /Android/.test(navigator.userAgent)"));
    await js('ponte.parar([...projetos.keys()][0])');
    await espera('parar o servidor fecha o painel', "navegador === null && $('navegador').hidden && document.querySelectorAll('webview').length === 0");
}

const limite = setTimeout(() => terminar(new Error('passou de 90 segundos')), 90_000);
function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    app.once('quit', () => process.exit(erro ? 1 : 0));
    require('electron').BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.quit();
}
let primeira = true;
app.on('web-contents-created', (_, tela) => {
    if (primeira) {
        primeira = false;
        tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
        tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
    }
});
require('../principal/main.js');
