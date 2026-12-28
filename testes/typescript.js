'use strict';

/** O editor nos projetos TypeScript: npx electron testes/typescript.js. Com NPM_DE_VERDADE=1, baixa um projeto React e confere com o build dele. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const pastaDeTeste = require('./preparar');
const { app, dialog } = require('electron');

const base = pastaDeTeste('phptypes-ts-');
const DE_VERDADE = Boolean(process.env.NPM_DE_VERDADE);
const loja = path.join(base, 'loja');
const escrever = (caminho, texto) => {
    fs.mkdirSync(path.dirname(path.join(base, caminho)), { recursive: true });
    fs.writeFileSync(path.join(base, caminho), typeof texto === 'string' ? texto : JSON.stringify(texto, null, 4));
};
// Como o Vite faz: o tsconfig.json só cita os outros.
escrever('loja/package.json', { name: 'loja', type: 'module', dependencies: { moeda: '1.0.0' } });
escrever('loja/tsconfig.json', { files: [], references: [{ path: './tsconfig.app.json' }] });
escrever('loja/tsconfig.app.json', { compilerOptions: { strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx', composite: true }, include: ['src'] });
escrever('loja/node_modules/moeda/package.json', { name: 'moeda', version: '1.0.0', types: 'index.d.ts' });
escrever('loja/node_modules/moeda/index.d.ts', '/** Escreve o valor em reais. */\nexport declare function emReais(valor: number): string;\n');
escrever('loja/node_modules/@types/node/package.json', { name: '@types/node', version: '1.0.0', types: 'index.d.ts' });
escrever('loja/node_modules/@types/node/index.d.ts', 'declare var process: { pid: number };\n');
escrever('loja/src/produto.ts', `export interface Produto {
    nome: string;
    preco: number;
}

/** Soma os preços. */
export function somar(produtos: Produto[]): number {
    return produtos.reduce((total, p) => total + p.preco, 0);
}
`);
escrever('loja/src/index.ts', `import { emReais } from 'moeda';
import { somar, type Produto } from './produto';

const lista: Produto[] = [{ nome: 'Caneta', preco: 2 }];
console.log(emReais(somar(lista)), process.pid);
`);
escrever('loja/src/outro.ts', "import { somar } from './produto';\n\nexport const vazio = somar([]);\n");
escrever('loja/vite.config.js', 'export default { base: 1 };\n');
escrever('site/index.php', '<?php\n\necho 1;\n');
escrever('site/js/app.js', "const titulo = 'oi';\ntitulo.toUpperCase();\n");

process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
fs.mkdirSync(process.env.PHPTYPES_DADOS);
fs.writeFileSync(path.join(process.env.PHPTYPES_DADOS, 'preferencias.json'), JSON.stringify({ abertas: [loja] }));
dialog.showMessageBox = async () => ({ response: 0 });

let tela;
const fotos = process.env.PHPTYPES_FOTOS;
const js = (codigo) => tela.executeJavaScript(codigo);
const foto = async (nome) => {
    if (fotos) {
        await new Promise((r) => setTimeout(r, 400));
        fs.writeFileSync(path.join(fotos, `${nome}.png`), (await tela.capturePage()).toPNG());
    }
};
async function espera(nome, codigo, segundos = 15) {
    const inicio = Date.now();
    for (const fim = inicio + segundos * 1000; Date.now() < fim;) {
        if (await (typeof codigo === 'string' ? js(codigo).catch(() => false) : codigo())) {
            console.log('ok', nome, `(${Date.now() - inicio} ms)`);
            return;
        }
        await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText')}`);
}
const caminho = (...partes) => JSON.stringify(path.join(base, ...partes));
const abrir = (...partes) => js(`abrirArquivo(${caminho(...partes)})`);
const disco = (...partes) => fs.readFileSync(path.join(base, ...partes), 'utf8');
const semProblemas = "listaDeProblemas().length === 0";
const problema = (arquivo, texto) => `listaDeProblemas().some((p) => p.arquivo.endsWith(${JSON.stringify(arquivo)}) && JSON.stringify(p).includes(${JSON.stringify(texto)}))`;
/** Põe o cursor no meio de um texto. */
const irPara = (texto) => js(`(() => { const m = editor.getModel(); const a = m.findMatches(${JSON.stringify(texto)}, false, false, true, null, false)[0].range; editor.setPosition({ lineNumber: a.startLineNumber, column: a.startColumn + 1 }); editor.focus(); })()`);
const noCursor = "[editor.getModel().uri.toString(), paraPosicao(editor.getPosition())]";
const trocar = (de, para) => js(`(() => { const m = editor.getModel(); const a = m.findMatches(${JSON.stringify(de)}, false, false, true, null, false)[0].range; editor.executeEdits('teste', [{ range: a, text: ${JSON.stringify(para)} }]); })()`);
const salvar = () => js('salvar(abertos.get(ativo))');
/** O projeto inteiro é conferido um pouco depois de salvar. */
const conferido = () => new Promise((r) => setTimeout(r, 1200));
const recados = "$('recados').textContent";
const apertar = (nome) => js(`[...$('recados').querySelectorAll('button')].findLast((b) => b.textContent === ${JSON.stringify(nome)}).click()`);

async function testar() {
    await espera('abre o projeto', 'projeto?.node === true');
    await abrir('loja', 'src', 'index.ts');
    await espera('conhece os pacotes e os outros arquivos', `(async () => (await ponte.explicar(monaco.Uri.file(ativo).toString(), { line: 4, character: 14 }))?.contents.value.includes('emReais(valor: number): string'))()`);
    assert.strictEqual(await js("$('linguagem').textContent"), 'typescript');
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepStrictEqual(await js('listaDeProblemas()'), [], 'erros em um projeto certo');

    // Dica, em português e com a documentação.
    await irPara('emReais(');
    assert.match(await js(`ponte.explicar(...${noCursor}).then((d) => d.contents.value)`), /Escreve o valor em reais/);

    // Erros: no aberto, enquanto digita; no fechado, depois de salvar.
    await trocar('preco: 2', "preco: 'dois'");
    await espera('erro ao digitar', problema('index.ts', "não pode ser atribuído ao tipo 'number'"));
    await foto('120-erro-ts');
    await trocar("preco: 'dois'", 'preco: 2');
    await espera('e some', semProblemas);
    await abrir('loja', 'src', 'produto.ts');
    await js(`fecharArquivo(${caminho('loja', 'src', 'index.ts')})`);
    await trocar('preco: number', 'preco: string');
    await salvar();
    await espera('erro em um arquivo fechado', problema('index.ts', "tipo 'string'"));
    await foto('121-erro-fechado');
    await js('rodar()'); // sem script nem pacotes: só não pode apagar os erros
    assert.ok(await js(problema('index.ts', "tipo 'string'")));
    await trocar('preco: string', 'preco: number');
    await salvar();
    await espera('acertou, some', semProblemas);
    fs.writeFileSync(path.join(loja, 'src', 'novo.ts'), "import { nada } from './produto';\nnada();\n");
    await espera('arquivo novo, feito fora da IDE', problema('novo.ts', 'nada'));
    fs.rmSync(path.join(loja, 'src', 'novo.ts'));
    await espera('apagado, o erro sai', semProblemas);

    // As referências em cima das declarações.
    await espera('conta as referências', "[...document.querySelectorAll('.codelens-decoration')].map((e) => e.innerText.trim()).join('|').includes('4 referências')");
    await foto('122-referencias');
    await irPara('somar(');
    const usos = await js(`ponte.referencias(...${noCursor})`);
    assert.deepStrictEqual(usos.map((u) => `${path.basename(u.caminho)}:${u.linha}`).sort(), ['index.ts:2', 'index.ts:5', 'outro.ts:1', 'outro.ts:3']);

    // Sugestões: membros, e um nome de outro arquivo com o import que falta.
    await abrir('loja', 'src', 'outro.ts');
    await js("editor.executeEdits('teste', [{ range: editor.getModel().getFullModelRange(), text: \"export const p: import('./produto').Produto = { nome: 'a', preco: 1 };\\np.\" }]); editor.setPosition({ lineNumber: 2, column: 3 })");
    assert.deepStrictEqual((await js(`ponte.completar(...${noCursor}, '.')`)).map((i) => i.label), ['nome', 'preco']);
    await js("editor.executeEdits('teste', [{ range: editor.getModel().getFullModelRange(), text: 'export {};\\nsoma' }]); editor.setPosition({ lineNumber: 2, column: 5 }); editor.focus(); editor.trigger('teste', 'editor.action.triggerSuggest')");
    await espera('sugere o que está em outro arquivo', "/somar/.test(document.querySelector('.suggest-widget.visible .monaco-list-row.focused')?.innerText)");
    await foto('123-sugestoes');
    await espera('com a assinatura', "/Soma os preços|somar\\(produtos/.test(document.querySelector('.suggest-details')?.innerText ?? '') || editor.trigger('t', 'toggleSuggestionDetails')");
    await js("editor.trigger('teste', 'acceptSelectedSuggestion')");
    await espera('e escreve o import', "/import \\{ somar \\} from ['\"]\\.\\/produto['\"]/.test(editor.getModel().getValue())");
    await js("(() => { const l = editor.getModel().getLineCount(); editor.setPosition({ lineNumber: l, column: 99 }); editor.trigger('keyboard', 'type', { text: '(' }); })()");
    await espera('mostra os parâmetros', "/produtos: Produto\\[\\]/.test(document.querySelector('.parameter-hints-widget.visible')?.innerText ?? '')");
    await js('reverter(abertos.get(ativo))');

    // Formatar.
    await trocar('export const vazio = somar([]);', 'export   const vazio=somar( [ ] );');
    await js("editor.getAction('editor.action.formatDocument').run()");
    await espera('formata', "editor.getModel().getValue().includes('export const vazio = somar([]);')");
    await salvar();

    // Ctrl+clique, no projeto e no pacote.
    await irPara('somar([');
    await js("editor.trigger('teste', 'editor.action.revealDefinition')");
    await espera('F12 abre a declaração', "ativo.endsWith('produto.ts') && editor.getPosition().lineNumber === 7");
    await abrir('loja', 'src', 'index.ts');
    await irPara('emReais(');
    await js("editor.trigger('teste', 'editor.action.revealDefinition')");
    await espera('F12 no nome de um pacote', "ativo.endsWith('index.d.ts')");
    await js('fecharArquivo(ativo)');
    await abrir('loja', 'src', 'index.ts');
    await irPara('console');
    assert.strictEqual(await js(`ponte.declaracao(...${noCursor})`), null, 'o que é do JavaScript não tem arquivo no projeto');

    // F2: em todo o projeto, com desfazer.
    await irPara('somar(');
    await js(`renomearNoTs(...${noCursor}, 'totalizar')`);
    assert.ok(['index.ts', 'outro.ts', 'produto.ts'].every((n) => /totalizar/.test(disco('loja', 'src', n)) && !/somar/.test(disco('loja', 'src', n))));
    await conferido();
    await espera('F2 continua sem erros', semProblemas);
    await apertar('Desfazer');
    await espera('desfaz o F2', async () => ['index.ts', 'outro.ts', 'produto.ts'].every((n) => /somar/.test(disco('loja', 'src', n))));
    await irPara('emReais(');
    await js(`renomearNoTs(...${noCursor}, 'escrever')`);
    assert.match(disco('loja', 'src', 'index.ts'), /import \{ emReais as escrever \} from 'moeda'/);
    assert.match(disco('loja', 'node_modules', 'moeda', 'index.d.ts'), /function emReais/, 'mexeu no pacote');
    await apertar('Desfazer');
    await espera('desfaz o apelido', async () => !/escrever/.test(disco('loja', 'src', 'index.ts')));

    // Um arquivo muda de nome, e os imports vão junto.
    await js(`trocarNome(${caminho('loja', 'src', 'produto.ts')}, 'item.ts')`);
    await espera('acerta os imports', `/Os imports de 2 arquivos/.test(${recados})`);
    assert.ok(/'\.\/item'/.test(disco('loja', 'src', 'index.ts')) && /'\.\/item'/.test(disco('loja', 'src', 'outro.ts')));
    await conferido();
    await espera('sem erros depois', semProblemas);
    await apertar('Desfazer');
    await espera('e desfaz', async () => fs.existsSync(path.join(loja, 'src', 'produto.ts')) && /'\.\/produto'/.test(disco('loja', 'src', 'index.ts')));

    // Fora do tsconfig, e JavaScript.
    await abrir('loja', 'vite.config.js');
    await espera('JavaScript também', `$('linguagem').textContent === 'javascript' && (async () => (await ponte.explicar(monaco.Uri.file(ativo).toString(), { line: 0, character: 18 })) !== undefined)()`);
    escreverErro();
    await espera('erro no tsconfig', problema('tsconfig.app.json', ''));
    escrever('loja/tsconfig.app.json', { compilerOptions: { strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler' }, include: ['src'] });
    await espera('tsconfig acertado', semProblemas);

    // O JavaScript de um site em PHP continua com o do Monaco.
    await js(`adicionarPasta(${caminho('site')})`);
    await abrir('site', 'js', 'app.js');
    assert.strictEqual(await js('editor.getModel().getLanguageId()'), 'javascript');
    DE_VERDADE && await comReact();
}

const escreverErro = () => fs.writeFileSync(path.join(loja, 'tsconfig.app.json'), '{ "compilerOptions": { "strict": true, } "include": ["src"] }');

/** Um projeto React como o Vite cria: a IDE tem que concordar com o tsc dele. */
async function comReact() {
    execSync('npm create vite@latest react -- --template react-ts --no-interactive', { cwd: base, stdio: 'ignore' });
    execSync('npm install --no-audit --no-fund', { cwd: path.join(base, 'react'), stdio: 'ignore' });
    await js(`adicionarPasta(${caminho('react')})`);
    await abrir('react', 'src', 'App.tsx');
    await espera('React: conhece o useState', "(async () => { const m = editor.getModel(); const [a] = m.findMatches('useState(', false, false, true, null, false); return /useState/.test((await ponte.explicar(m.uri.toString(), paraPosicao({ lineNumber: a.range.startLineNumber, column: a.range.startColumn + 1 })))?.contents.value); })()", 30);
    await new Promise((r) => setTimeout(r, 4000));
    assert.deepStrictEqual(await js('listaDeProblemas()'), []);
    await foto('124-react');
    await trocar('useState(0)', "useState<number>('zero')");
    await salvar();
    await espera('React: erro de tipo', problema('App.tsx', ''));
    assert.throws(() => execSync('npx tsc -b', { cwd: path.join(base, 'react'), stdio: 'pipe' }), 'o build do projeto não acha o mesmo erro');
}

app.whenReady().then(() => setTimeout(() => { console.log('FALHOU: passou do tempo'); app.exit(1); }, DE_VERDADE ? 200_000 : 100_000));
app.on('browser-window-created', (_, janela) => {
    tela = janela.webContents;
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar().then(() => [0, 'TUDO CERTO'], (e) => [1, `FALHOU: ${e.stack}`]).then(([codigo, texto]) => {
        console.log(texto);
        app.exit(codigo);
    }));
});
require('../principal/main.js');
