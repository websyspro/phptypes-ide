'use strict';

/** Projetos TypeScript: npx electron testes/node.js. Com NPM_DE_VERDADE=1, usa a internet para instalar e abrir um Vite. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, dialog } = require('electron');

const base = pastaDeTeste('phptypes-node-');
const DE_VERDADE = Boolean(process.env.NPM_DE_VERDADE);
const PORTA = 18571;
const pastaDe = (nome) => path.join(base, nome);
const escrever = (caminho, texto) => {
    fs.mkdirSync(path.dirname(path.join(base, caminho)), { recursive: true });
    fs.writeFileSync(path.join(base, caminho), typeof texto === 'string' ? texto : JSON.stringify(texto, null, 4));
};
const SERVIDOR = `import { createServer } from 'node:http';
import { nome } from 'saudacao';

const porta: number = ${PORTA};
createServer((_, resposta) => {
    resposta.setHeader('content-type', 'text/html');
    resposta.end('<h1>Ola, ' + nome + '</h1>');
}).listen(porta, () => console.log(\`\\u001b[32mLocal:\\u001b[0m http://127.0.0.1:\${porta}/\`));
`;
escrever('saudacao/package.json', { name: 'saudacao', version: '1.2.3', description: 'Um pacote do teste', type: 'module', main: 'index.js' });
escrever('saudacao/index.js', "export const nome = 'npm';\n");
escrever('site/package.json', { name: 'site', type: 'module', scripts: { dev: 'node servidor.ts', falha: 'node -e "process.exit(3)"', ola: 'node -e "console.log(40 + 2)"' }, dependencies: { saudacao: 'file:../saudacao' } });
escrever('site/tsconfig.json', { compilerOptions: { strict: true } });
escrever('site/servidor.ts', SERVIDOR);
escrever('programa/tsconfig.json', {});
escrever('programa/index.ts', "const total: number = 2 + 3;\nconsole.log('total', total);\n");
escrever('php/index.php', "<?php\n\necho 'php';\n");
escrever('php/package.json', { scripts: { dev: 'echo estilos' } });
escrever('php/tphp.json', { servidor: { porta: PORTA + 1 } });
escrever('pnpm/package.json', { dependencies: { zod: '^3.0.0' } });
escrever('pnpm/pnpm-lock.yaml', '');
escrever('vite/package.json', { name: 'vite-teste', private: true, type: 'module', scripts: { dev: 'vite' }, devDependencies: { vite: '^6.0.0', 'is-odd': '^2.0.0' } });
escrever('vite/index.html', '<!doctype html><title>Vite</title><div id="app"></div><script type="module" src="/main.ts"></script>');
escrever('vite/main.ts', "const texto: string = 'Vite na IDE';\ndocument.querySelector<HTMLDivElement>('#app')!.textContent = texto;\n");

process.env.PHPTYPES_DADOS = path.join(base, 'dados');
fs.mkdirSync(process.env.PHPTYPES_DADOS);
fs.writeFileSync(path.join(process.env.PHPTYPES_DADOS, 'preferencias.json'), JSON.stringify({ abertas: [pastaDe('site')] }));
dialog.showMessageBox = async () => ({ response: 0 });

let tela;
const fotos = process.env.PHPTYPES_FOTOS;
const js = (codigo) => tela.executeJavaScript(codigo);
const foto = async (nome) => fotos && fs.writeFileSync(path.join(fotos, `${nome}.png`), (await tela.capturePage()).toPNG());
async function espera(nome, codigo, segundos = 15) {
    for (const fim = Date.now() + segundos * 1000; Date.now() < fim;) {
        if (await (typeof codigo === 'string' ? js(codigo).catch(() => false) : codigo())) {
            console.log('ok', nome);
            return;
        }
        await new Promise((r) => setTimeout(r, 60));
    }
    throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText')}`);
}
const pagina = (porta) => fetch(`http://localhost:${porta}/`).then((r) => r.text(), () => null);
const caminho = (...partes) => JSON.stringify(path.join(base, ...partes));
const recado = (texto) => `$('recados').textContent.includes(${JSON.stringify(texto)})`;
const nomes = (lista) => `(await ${lista}).filter(Boolean).map((i) => i[0])`;
const noPainel = (texto) => `navegador && !$('navegador').hidden && document.querySelector('webview')?.executeJavaScript('document.body.innerText').then((t) => t.includes(${JSON.stringify(texto)}))`;

async function testar() {
    const { ehNode, rodaTs } = require('../principal/node');
    assert.deepStrictEqual(['site', 'programa', 'php', 'pnpm', 'dados'].map((n) => ehNode(pastaDe(n))), [true, true, false, true, false]);
    assert.deepStrictEqual(['20.19.0', '22.17.1', '22.18.0', '23.5.0', '23.6.0', '24.0.0'].map(rodaTs), [false, false, true, false, true, true]);

    await espera('reconhece o projeto', "projeto?.node === true && /^Node\\.js \\d+/.test($('versao').textContent) && $('abrir-composer').innerText.trim() === 'npm'");
    assert.ok(!await js("$('recados').textContent.includes('PHP')"), 'pediu o PHP');
    const executar = await js(`(async () => ${nomes('MENUS.Executar()')})()`);
    assert.deepStrictEqual(executar, ['Rodar', 'Parar servidor', 'Abrir no navegador', 'Scripts']);
    assert.ok(!(await js(`(async () => ${nomes('MENUS.Arquivo()')})()`)).includes('Configurações do projeto…'));

    // Sem os pacotes, oferece instalar; depois roda.
    await js('rodar()');
    await espera('oferece instalar', recado('ainda não foram instalados'));
    await js("[...$('recados').querySelectorAll('button')].find((b) => b.textContent === 'Instalar e rodar').click()");
    await espera('instala e liga', `projeto.servidor === 'http://localhost:${PORTA}' && projeto.ligado && !projeto.rodando`, 40);
    assert.strictEqual(await pagina(PORTA), '<h1>Ola, npm</h1>');
    await espera('mostra a página ao lado', noPainel('Ola, npm'));
    assert.ok(await js("$('saida').textContent.includes('Local: http') && $('rodar').classList.contains('ligado')"));

    // A aba dos pacotes.
    await js('abrirComposer(true)');
    await espera('mostra os pacotes', "document.querySelector('[data-pacote=saudacao]')?.innerText.includes('1.2.3') && $('abas').innerText.includes('Pacotes do npm') && $('abrir-publicar').hidden");
    await foto('110-npm');
    await js('fecharComposer()');

    // O editor.
    await js(`abrirArquivo(${caminho('site', 'servidor.ts')})`);
    await espera('abre o .ts sem erros falsos', "abertos.get(ativo)?.modelo.getLanguageId() === 'typescript' && $('problemas').innerText.includes('Nenhum problema')");
    await foto('111-typescript');
    await js("abertos.get(ativo).modelo.setValue(abertos.get(ativo).modelo.getValue().replace('Ola', 'Oi'))");
    await js('rodar()');
    await espera('F5 salva e liga de novo', async () => await pagina(PORTA) === '<h1>Oi, npm</h1>');
    await espera('e volta a ficar ligado', 'projeto.ligado && projeto.servidor !== null && !projeto.rodando');

    // Scripts do package.json.
    await js(`rodarScript(${caminho('site', 'package.json')}, 'ola')`);
    await espera('roda um script', "$('saida').textContent.includes('42') && $('saida').textContent.includes('Script ola terminou')");
    await js(`rodarScript(${caminho('site', 'package.json')}, 'falha')`);
    await espera('avisa o que falhou', recado('O script falha terminou com erro'));

    // Outros projetos na mesma janela, cada um do seu jeito.
    await js(`adicionarPasta(${caminho('php')})`);
    await js(`adicionarPasta(${caminho('programa')})`);
    const noProjeto = (nome) => `projetos.get(${caminho(nome)})`;
    await js(`rodar(false, ${noProjeto('php')})`);
    await espera('o PHP continua como antes', async () => await pagina(PORTA + 1) === 'php' && await pagina(PORTA) === '<h1>Oi, npm</h1>');
    await js(`usarProjeto(${noProjeto('php')})`);
    await espera('a barra volta a ser do PHP', "/PHP/.test($('versao').textContent) && $('abrir-composer').innerText.trim() === 'Composer'");
    await js(`usarProjeto(${noProjeto('programa')}); rodar()`);
    await espera('roda um .ts sem servidor', "$('saida').textContent.includes('total 5') && projeto.ligado && projeto.servidor === null");
    await js(`abrirArquivo(${caminho('programa', 'index.ts')})`);
    await js("(async () => { const a = abertos.get(ativo); a.modelo.setValue(a.modelo.getValue().replace('2 + 3', '4 + 5')); await salvar(a); })()");
    await espera('salvar roda de novo', "$('saida').textContent.includes('total 9')");
    await js("$('rodar').click()");
    await espera('Stop para o programa', '!projeto.ligado');

    // A porta de outro programa não é a página deste.
    fs.writeFileSync(path.join(pastaDe('programa'), 'index.ts'), `import { createServer } from 'node:http';\ncreateServer().listen(${PORTA});\n`);
    await js('rodar()');
    await espera('porta ocupada', "$('saida').textContent.includes('EADDRINUSE')");
    await new Promise((r) => setTimeout(r, 700));
    assert.strictEqual(await js('projeto.servidor'), null);
    await js('ponte.parar(projeto.pasta)');

    await js(`usarProjeto(${noProjeto('site')})`);
    await js("$('rodar').click()");
    await espera('Stop libera a porta', async () => await pagina(PORTA) === null && await js('!projeto.ligado'));

    // Outro gerente de pacotes não é misturado.
    await js(`adicionarPasta(${caminho('pnpm')})`);
    await js(`usarProjeto(${noProjeto('pnpm')})`);
    assert.match(await js('ponte.instalarPacotes().catch((e) => e.message)'), /usa o pnpm/);

    if (DE_VERDADE) {
        await js(`adicionarPasta(${caminho('vite')})`);
        await js(`usarProjeto(${noProjeto('vite')})`);
        await js('instalarERodar(projeto)');
        await espera('Vite: página ao lado', noPainel('Vite na IDE'), 60);
        await foto('112-vite');
        await js(`abrirComposer(true)`);
        await espera('Vite: atualizações', "/Atualizar para/.test($('pacotes').innerText)", 40);
        await js("$('busca').value = 'zod'; procurar()");
        await espera('procura no npm', "Boolean(document.querySelector('[data-achado=zod]'))", 30);
        await js("instalar('zod')");
        assert.ok(JSON.parse(fs.readFileSync(path.join(pastaDe('vite'), 'package.json'), 'utf8')).dependencies.zod);
        await js("ponte.atualizarPacote('is-odd', '3.0.1')");
        await js("ponte.removerPacote('zod')");
        const final = JSON.parse(fs.readFileSync(path.join(pastaDe('vite'), 'package.json'), 'utf8'));
        assert.deepStrictEqual([final.devDependencies['is-odd'], final.dependencies?.zod], ['^3.0.1', undefined]);
        assert.match(await js("ponte.adicionarPacote('pacote-que-nao-existe-phptypes-9x', false).catch((e) => e.message)"), /não encontrou/);
        console.log('ok instala, atualiza e remove de verdade');
    }
}

app.whenReady().then(() => setTimeout(() => { console.log('FALHOU: passou do tempo'); app.exit(1); }, DE_VERDADE ? 200_000 : 100_000));
app.on('browser-window-created', (_, janela) => {
    tela = janela.webContents;
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar().then(() => [0, 'TUDO CERTO'], (e) => [1, `FALHOU: ${e.stack}`]).then(async ([codigo, texto]) => {
        await js('Promise.all([...projetos.values()].map((p) => ponte.parar(p.pasta)))').catch(() => {});
        console.log(texto);
        app.exit(codigo);
    }));
});
require('../principal/main.js');
