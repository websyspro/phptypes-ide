'use strict';
// Baixa um PHP de verdade pela tela da IDE e testa as falhas. Uso: npm run test:baixar

const assert = require('assert');
const fs = require('fs');
const pastaDeTeste = require('./preparar');
const path = require('path');
const { execFileSync } = require('child_process');
const { app, BrowserWindow } = require('electron');
const { Versoes } = require('../principal/versoes');

const base = pastaDeTeste('phptypes-baixar-');
const pasta = path.join(base, 'projeto');
fs.mkdirSync(pasta);
fs.writeFileSync(path.join(pasta, 'index.tphp'), '<?php\n$x: int = 1;\n');
fs.writeFileSync(path.join(pasta, 'tphp.json'), '{"servidor":{"porta":18474}}'); // a 8000 pode estar em uso
process.env.PHPTYPES_DADOS = path.join(base, 'usuário é'); // acento, como em muitos nomes de usuário
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
const limite = setTimeout(() => terminar(new Error('passou de 80 segundos')), 80_000);
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const provisorias = (p) => fs.readdirSync(p).filter((n) => n.startsWith('.'));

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
    const foto = async (nome) => process.env.PHPTYPES_FOTOS
        && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());

    await espera('projeto aberto', "document.querySelector('.item') && $('versao').textContent !== ''");
    await js("$('versao').click(); $('baixar-php').click()");
    await espera('lista do site', "document.querySelectorAll('#disponiveis button').length >= 3", 20);
    const versao = await js("document.querySelector('#disponiveis button').dataset.versao");
    const botao = `document.querySelector('#disponiveis [data-versao="${versao}"]')`;
    const phps = path.join(process.env.PHPTYPES_DADOS, 'php');

    await js(`${botao}.click()`);
    await espera('download começa', `/^\\d+% · Cancelar$/.test(${botao}?.querySelector('small')?.textContent)`);
    await js(`${botao}.click()`);
    await espera('cancelar volta à lista', `baixando === null && /MB$/.test(${botao}?.querySelector('small')?.textContent)`);
    assert.deepStrictEqual(fs.readdirSync(phps), []);

    await js(`${botao}.click()`);
    await espera('andamento', `parseInt(${botao}?.querySelector('small')?.textContent) >= 1`, 20);
    await foto('7-baixando');
    await espera(`PHP ${versao} pronto`, "/está pronto/.test($('recados').textContent)", 60);
    await js("[...document.querySelectorAll('.recado button')].find(b => b.textContent === 'Usar neste projeto').click()");
    await espera('usa no projeto', `$('versao').textContent === 'PHP ${versao}'`);
    const exe = path.join(phps, versao, 'php.exe');
    const saida = execFileSync(exe, ['-r', "echo PHP_VERSION, ' ', implode(',', array_filter(['curl','mbstring','openssl','pdo_mysql','pdo_sqlite','intl','zip'], fn($e) => !extension_loaded($e)));"], { encoding: 'utf8' });
    assert.strictEqual(saida.trim(), versao, 'extensão que não carregou, ou aviso');
    console.log('ok extensões carregam, com acento no caminho');
    await js('rodar()');
    await espera('tphp e página rodam nela', `$('saida').textContent.includes('PHP ${versao} Development Server')`);
    await js('ponte.parar()');
    assert.deepStrictEqual(provisorias(phps), []);

    // Falhas, com o site imitado: nada pode sobrar na pasta.
    const outra = path.join(base, 'falhas');
    const nome = 'php-9.9.9-nts-Win32-vs18-x64.zip';
    const site = (zip, corpo) => async (u) => (u.endsWith('.json')
        ? new Response(JSON.stringify({ 9.9: { version: '9.9.9', 'nts-vs18-x64': { zip } } }))
        : new Response(corpo));
    const adulterado = new Versoes(outra, site({ path: nome, size: '1MB', sha256: 'a'.repeat(64) }, 'outro conteúdo'));
    await adulterado.disponiveis();
    await assert.rejects(adulterado.baixar('9.9.9', () => {}), /não confere/);
    assert.deepStrictEqual(fs.readdirSync(outra), []);
    const malicioso = new Versoes(outra, site({ path: '../../x.zip', size: '1MB', sha256: 'a'.repeat(64) }, ''));
    assert.deepStrictEqual(await malicioso.disponiveis(), []);
    await assert.rejects(malicioso.baixar('../..', () => {}), /não está na lista/);
    await assert.rejects(new Versoes(outra, async () => { throw new Error('x'); }).disponiveis(), /Confira a internet/);
    await assert.rejects(new Versoes(outra, async () => new Response('', { status: 503 })).disponiveis(), /erro 503/);
    console.log('ok arquivo adulterado e site fora do ar');
}

function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.once('quit', () => {
        try {
            fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
        } catch { /* o Windows ainda segura a pasta */ }
        process.exit(erro ? 1 : 0);
    });
    app.quit();
}

app.on('web-contents-created', (_, tela) => {
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
});
