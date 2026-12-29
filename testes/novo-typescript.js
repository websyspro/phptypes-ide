'use strict';
// Cria um projeto TypeScript de cada modelo pela aba, roda, e compila com o build dele. Precisa de internet.
// Uso: npm run test:novo-typescript

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');
const pastaDeTeste = require('./preparar');
const { app, BrowserWindow } = require('electron');

const base = pastaDeTeste('phptypes-novots-');
const onde = path.join(base, 'projetos á');
const PORTA = 18520;
fs.mkdirSync(onde);
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
const limite = setTimeout(() => terminar(new Error('passou de 170 segundos')), 170_000);
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const MODELOS = {
    site: { porta: PORTA, abre: 'main.ts', serve: ['/', /src\/main\.ts/] },
    react: { porta: PORTA + 1, abre: 'App.tsx', serve: ['/src/App.tsx', /Criar o projeto/] },
    api: { porta: PORTA + 2, abre: 'index.ts', serve: ['/tarefas', /"titulo":"Criar a API","feita":true/] },
};

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo, segundos = 10) => {
        const inicio = Date.now();
        while (Date.now() < inicio + segundos * 1000) {
            if (await (typeof codigo === 'string' ? js(codigo).catch(() => false) : codigo().catch(() => false))) {
                return console.log('ok', nome, `(${Date.now() - inicio} ms)`);
            }
            await pausa(100);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText + $("saida").textContent + JSON.stringify(listaDeProblemas())')}`);
    };
    const foto = async (nome) => {
        await pausa(300);
        process.env.PHPTYPES_FOTOS && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const preencher = (campos) => js(`for (const [nome, v] of Object.entries(${JSON.stringify(campos)})) {
            campoDe(nome).value = v;
            const alvo = campoDe(nome) instanceof RadioNodeList ? [...campoDe(nome)].find((r) => r.checked) : campoDe(nome);
            alvo.dispatchEvent(new Event('input', { bubbles: true }));
        }`);
    const abrir = async (campos) => {
        await js('tentar(abrirNovo)');
        await espera('aba do novo projeto', 'ficha?.novo && fichaNaFrente()');
        await preencher({ tipo: 'typescript', onde, ...campos });
    };
    const enviar = () => js("$('ficha-enviar').click()");
    const visivel = (nome) => js(`[campoDe('${nome}')].flatMap((c) => c instanceof RadioNodeList ? [...c] : [c]).some((c) => c.checkVisibility())`);

    // A ficha muda com o tipo.
    await abrir({ nome: 'site' });
    assert.deepStrictEqual(await Promise.all(['modelo', 'namespace', 'tipoComposer', 'alvo', 'php', 'nome', 'porta'].map(visivel)), [true, false, false, false, false, true, true]);
    await foto('130-novo-typescript');
    await preencher({ tipo: 'php' });
    assert.deepStrictEqual(await Promise.all(['modelo', 'namespace', 'alvo', 'php'].map(visivel)), [false, true, true, true]);
    await preencher({ tipo: 'typescript', nome: 'Minha Loja' });
    await enviar();
    await espera('nome errado', "!criando && /letras minúsculas/.test($('ficha-aviso').textContent)");
    assert.deepStrictEqual(fs.readdirSync(onde), []);
    await preencher({ nome: 'cancelado' });
    await enviar();
    await espera('começou', "/Instalando os pacotes/.test($('ficha-aviso').textContent)");
    await js("$('ficha-cancelar').click()");
    await espera('cancela', "!criando && /Cancelado/.test($('ficha-aviso').textContent)", 20);
    assert.deepStrictEqual(fs.readdirSync(onde), [], 'sobrou a pasta do cancelado');

    for (const [modelo, { porta, abre, serve: [caminho, padrao] }] of Object.entries(MODELOS)) {
        await abrir({ modelo, nome: modelo, porta, descricao: 'Um teste' });
        await enviar();
        await espera(`${modelo}: criado e aberto`, `ficha === null && projeto?.nome === '${modelo}' && projeto.node && ativo?.endsWith('${abre}')`, 60);
        const pacote = JSON.parse(fs.readFileSync(path.join(onde, modelo, 'package.json'), 'utf8'));
        assert.deepStrictEqual([pacote.name, pacote.description, pacote.license], [modelo, 'Um teste', 'UNLICENSED']);
        await js('rodar()');
        await espera(`${modelo}: responde na porta`, async () => padrao.test(await (await fetch(`http://localhost:${porta}${caminho}`)).text()), 20);
        await espera(`${modelo}: a IDE sabe que roda`, 'projeto.servidor !== null');
        await pausa(2500); // o projeto inteiro é conferido depois de abrir
        assert.deepStrictEqual(await js('listaDeProblemas()'), [], `${modelo} nasceu com erros`);
        await foto(`131-${modelo}`);
        await js('ponte.parar()');
        await espera(`${modelo}: para`, 'projeto.servidor === null');
    }
    const { porta } = await js('ponte.opcoesDoNovo()');
    assert.ok(!Object.values(MODELOS).some((m) => m.porta === porta), 'sugeriu uma porta já usada');

    await Promise.all(Object.keys(MODELOS).map((m) => promisify(exec)('npm run build', { cwd: path.join(onde, m) })
        .catch((e) => { throw new Error(`build do ${m}: ${e.stdout}${e.stderr}`); })));
    assert.ok(fs.existsSync(path.join(onde, 'site', 'dist', 'index.html')) && fs.existsSync(path.join(onde, 'react', 'dist', 'index.html')));
    assert.match(fs.readFileSync(path.join(onde, 'api', 'dist', 'index.js'), 'utf8'), /createServer/);
    console.log('ok o build dos três');
}

function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.once('quit', () => process.exit(erro ? 1 : 0));
    app.quit();
}

app.on('browser-window-created', (_, janela) => {
    const tela = janela.webContents;
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
});
