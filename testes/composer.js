'use strict';
// Usa o painel do Composer com pacotes de verdade. Precisa de internet. Uso: npm run test:composer

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, BrowserWindow } = require('electron');
const { Composer } = require('../principal/composer');

const base = pastaDeTeste('phptypes-composer-');
const pasta = path.join(base, 'loja á (1)');
fs.mkdirSync(pasta);
const composerJson = path.join(pasta, 'composer.json');
const ler = () => JSON.parse(fs.readFileSync(composerJson, 'utf8'));
fs.writeFileSync(composerJson, JSON.stringify({
    require: { php: '>=8.1', 'psr/log': '^1.0', 'twig/twig': '3.8.0' },
    // Deixa o teste instalar uma versão com falhas conhecidas.
    config: { audit: { 'block-insecure': false } },
    // Só mudanças podem executar o que o projeto manda.
    scripts: { 'pre-command-run': '@php -r "file_put_contents(\'rodou.txt\', 1);"' },
}));
fs.writeFileSync(path.join(pasta, 'index.tphp'), "<?php\n\nuse Psr\\Clock\\ClockInterface;\n\nfunction f($c: ClockInterface) {\n    \n}\n");
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
const limite = setTimeout(() => terminar(new Error('passou de 100 segundos')), 100_000);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo, segundos = 10) => {
        for (let i = 0; i < segundos * 10; i++) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(100);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText')}`);
    };
    const foto = async (nome) => {
        await pausa(150);
        return process.env.PHPTYPES_FOTOS
            && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const clicar = (onde, texto) => js(`[...document.querySelectorAll(${JSON.stringify(onde + ' button')})].find(b => b.textContent.startsWith(${JSON.stringify(texto)})).click()`);
    const parado = "!trabalhando && $('andamento').hidden";
    const pacote = (nome) => `document.querySelector('[data-pacote="${nome}"]')`;

    await espera('projeto aberto', "document.querySelector('.item') && !$('abrir-composer').hidden");
    await js("$('abrir-composer').click()");
    await espera('mostra o que falta', "/falta instalar 2/.test($('pacotes').textContent)");
    await clicar('#pacotes', 'Instalar tudo');
    await espera('instala', `${parado} && /3.8.0/.test(${pacote('twig/twig')}.textContent)`, 45);
    assert.ok(fs.existsSync(path.join(pasta, 'rodou.txt')), 'o script do projeto deveria rodar na instalação');
    fs.rmSync(path.join(pasta, 'rodou.txt'));
    await espera('acha atualizações e falhas', `/Atualizar para 3/.test(${pacote('twig/twig')}.textContent) && /falhas de segurança/.test(${pacote('twig/twig')}.textContent)`, 25);
    await foto('8-composer');
    assert.ok(!fs.existsSync(path.join(pasta, 'rodou.txt')), 'uma consulta executou código do projeto');
    console.log('ok consultar não executa código do projeto');

    // Os comandos do menu, com pacotes de verdade
    const comando = (nome) => js(`$('saida').textContent = ''; $('recados').replaceChildren(); comandoDoComposer(projeto.pasta + '\\\\composer.json', '${nome}')`);
    const saida = "$('saida').textContent";
    await Promise.all([comando('audit'), espera('audit acha as falhas', `${parado} && /twig/.test(${saida}) && /falha de segurança/.test($('recados').textContent)`, 25)]);
    await Promise.all([comando('outdated'), espera('outdated', `${parado} && /twig\\/twig/.test(${saida}) && /outdated terminou/.test(${saida})`, 25)]);
    await Promise.all([comando('show'), espera('show', `${parado} && /psr\\/log/.test(${saida}) && /show terminou/.test(${saida})`, 25)]);
    assert.ok(!fs.existsSync(path.join(pasta, 'rodou.txt')), 'uma consulta do menu executou código do projeto');
    await Promise.all([comando('update'), (async () => {
        await espera('update no rodapé', "$('rodando').textContent === 'composer update'");
        await js("$('rodando').firstChild.click()");
    })()]);
    await espera('update cancelado', `${parado} && /update cancelado/.test(${saida}) && $('recados').textContent === ''`);
    fs.rmSync(path.join(pasta, 'rodou.txt'), { force: true });
    await js('comandoDoComposer(projeto.pasta + "\\\\composer.json", "install")'); // o cancelado pode ter parado no meio
    await espera('install refaz', `${parado} && novidades && /Atualizar para 3/.test(${pacote('twig/twig')}.textContent)`, 45);
    fs.rmSync(path.join(pasta, 'rodou.txt'), { force: true });

    await clicar('[data-pacote="twig/twig"]', 'Atualizar');
    await espera('atualiza além do que o composer.json deixava', `${parado} && novidades && !/3\\.8\\.0|falha/.test(${pacote('twig/twig')}.textContent)`, 60);
    assert.match(ler().require['twig/twig'], /^\^3\.\d+$/);

    await clicar('[data-pacote="psr/log"]', 'Atualizar');
    await espera('versão maior pede confirmação', "/pode mudar coisas/.test($('recados').textContent)");
    assert.strictEqual(ler().require['psr/log'], '^1.0');
    await clicar('.recado', 'Fechar');

    await js("$('busca').value = 'psr clock'; $('so-dev').checked = true; $('procura').requestSubmit()");
    await espera('busca', `document.querySelector('[data-achado="psr/clock"]')`, 20);
    await foto('9-busca');
    await clicar('[data-achado="psr/clock"]', 'Instalar');
    await espera('instala para desenvolvimento', `${parado} && /desenvolvimento/.test(${pacote('psr/clock')}?.textContent)`, 45);
    assert.ok(ler()['require-dev']['psr/clock']);

    await clicar('[data-pacote="psr/log"]', 'Remover');
    await clicar('.recado', 'Remover');
    await espera('remove', `${parado} && !${pacote('psr/log')}`, 45);
    assert.ok(!('psr/log' in ler().require));

    await js("abrirArquivo(projeto.pasta + '\\\\index.tphp', 6, 5)");
    await espera('abrir um arquivo fecha o painel', "$('composer').hidden && document.querySelector('.view-line')");
    for (const c of '$c->') {
        tela.sendInputEvent({ type: 'char', keyCode: c });
        await pausa(15);
    }
    await espera('tphp conhece o pacote novo', "/now/.test([...document.querySelectorAll('.suggest-widget.visible .monaco-list-row')].map(l => l.getAttribute('aria-label')).join())");

    assert.match(await js("ponte.adicionarPacote('--working-dir=C:/x').catch(e => e.message)"), /inválido/);
    assert.match(await js("ponte.adicionarPacote('nao/existe-mesmo-xyz').catch(e => e.message)"), /nao\/existe-mesmo-xyz não foi encontrado/);
    fs.writeFileSync(composerJson, '{ruim');
    assert.match(await js('ponte.pacotes().catch(e => e.message)'), /composer.json tem um erro/);
    console.log('ok erros explicados');

    // Máquina sem Composer: baixa do site oficial; se a soma não bater, não grava.
    const caminhos = process.env.PATH;
    process.env.PATH = '';
    const alvo = path.join(base, 'phar', 'composer.phar');
    const ruim = new Composer(alvo, async (u) => new Response(u.endsWith('/versions') ? '{"stable":[{"version":"2.0.0"}]}' : 'x'), () => {});
    await assert.rejects(ruim.baixar(), /não confere/);
    assert.ok(!fs.existsSync(alvo));
    const novo = new Composer(alvo, fetch, () => {});
    assert.strictEqual(novo.phar(), null);
    await novo.baixar();
    assert.strictEqual(novo.phar(), alvo);
    process.env.PATH = caminhos;
    console.log('ok baixa o Composer');
}

function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.once('quit', () => process.exit(erro ? 1 : 0));
    app.quit();
}

app.on('web-contents-created', (_, tela) => {
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
});
