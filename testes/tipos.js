'use strict';
// PHP Types em .php e .html, com o phptypes.json: editor, F5, hot reload, renomear e dist.
// Uso: npm run test:tipos

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app } = require('electron');

const PORTA = 18570;
const base = pastaDeTeste('phptypes-tipos-');
const loja = path.join(base, 'loja');
const ARQUIVOS = {
    'phptypes.json': `{ "tipos": true, "servidor": { "porta": ${PORTA} } }`,
    'public/index.php': "<?php\nrequire __DIR__ . '/../src/Livro.php';\n$livros: Livro[] = [new Livro('Iracema')];\necho implode(array_map($l => $l->titulo, $livros));\n",
    'public/pagina.html': "<h1>Página</h1>\n<?php\n$tipo: string = 'Y';\n$ano = (string $t) => date($t);\n?>\n<p><?= strlen($ano($tipo)) ?></p>\n",
    'public/pura.html': '<p>só HTML</p>',
    'public/estilo.css': 'p { color: red }',
    'src/Livro.php': "<?php\nclass Livro\n{\n    public function __construct(public $titulo: string) {}\n}\n",
    'vendor/pacote/Pronto.php': '<?php class Pronto { public $a = 1; }',
};
for (const [nome, texto] of Object.entries(ARQUIVOS)) {
    fs.mkdirSync(path.dirname(path.join(loja, nome)), { recursive: true });
    fs.writeFileSync(path.join(loja, nome), texto);
}
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const doDisco = (nome) => fs.readFileSync(path.join(loja, nome), 'utf8');
const existe = (nome) => fs.existsSync(path.join(loja, nome));
const pedir = async (caminho) => { const r = await fetch(`http://localhost:${PORTA}${caminho}`); return `${r.status} ${await r.text()}`; };

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const ate = async (nome, conferir) => {
        for (const fim = Date.now() + 15_000; Date.now() < fim;) {
            if (await Promise.resolve().then(conferir).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(80);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("$('problemas').innerText + '\\n' + $('saida').textContent + '\\n' + $('recados').textContent + '\\n' + editor.getValue()")}`);
    };
    const espera = (nome, codigo) => ate(nome, () => js(codigo));
    const abrir = (nome) => js(`abrirArquivo(projeto.pasta + ${JSON.stringify(`\\${nome.replaceAll('/', '\\')}`)})`);
    const trocar = (de, para) => js(`(async () => { editor.setValue(editor.getValue().replace(${JSON.stringify(de)}, ${JSON.stringify(para)})); await salvar(abertos.get(ativo)); })()`);
    const problema = (arquivo, linha) => `listaDeProblemas().some((p) => nomeDe(p.arquivo) === '${arquivo}' && p.linha === ${linha})`;

    // Editor
    await espera('abre', '!!editor && projeto !== null');
    await abrir('src/Livro.php');
    await abrir('public/index.php');
    await abrir('public/pagina.html');
    await pausa(800);
    assert.deepStrictEqual(await js('listaDeProblemas()'), []);
    await js("editor.setValue(editor.getValue().replace(\"= 'Y'\", '= 12'))");
    await espera('erro de tipo no .html', problema('pagina.html', 3));
    await js('reverter(abertos.get(ativo))');
    await abrir('public/index.php');
    await js("editor.setValue(editor.getValue().replace(\"new Livro('Iracema')\", \"'x'\"))");
    await espera('erro de tipo no .php', problema('index.php', 3));
    await js('reverter(abertos.get(ativo))');
    await espera('sem erros', 'listaDeProblemas().length === 0');

    // Cores das variáveis dentro do texto
    const cores = (texto) => js(`(() => { const t = ${JSON.stringify(`<?php ${texto}`)}; const [l] = monaco.editor.tokenize(t, 'php');
        return l.map((x, i) => t.slice(x.offset, l[i + 1]?.offset) + ' ' + x.type.replace('.php', '')).slice(2); })()`);
    assert.deepStrictEqual(await cores('"a {$b->c} $d {e} \\$f"; $g'), ['"a  string', '{ string.marca', '$b variable', '-> delimiter', 'c property', '} string.marca',
        '  string', '$d variable', ' {e}  string', '\\$ string.escape', 'f" string', '; delimiter', '  ', '$g variable']);
    assert.deepStrictEqual(await cores("'{$b}'"), ["'{$b}' string"], 'aspas simples não têm variáveis');
    await abrir('src/Livro.php');
    await js(`editor.setValue(${JSON.stringify('<?php\n$list: string[] = ["Item 1", "Item 2"];\n$item = "x";\necho "<div>{$item}</div>";\necho "<b>$item</b> {$livro->autor("a")[0]} fim";\necho \'{$item}\';\n')})`);
    await pausa(700);
    process.env.PHPTYPES_FOTOS && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, '65-cores.png'), (await tela.capturePage()).toPNG());
    await js('reverter(abertos.get(ativo))');
    await abrir('public/index.php');

    // F5
    await js('rodar()');
    await espera('F5', 'projeto.servidor !== null && !projeto.rodando');
    assert.match(await pedir('/'), /^200 .*Iracema/s);
    assert.match(await pedir('/pagina.html'), /^200 <h1>Página<\/h1>.*<p>4<\/p>/s);
    assert.match(await pedir('/pura.html'), /^200 .*só HTML/s);
    assert.match(doDisco('.phptypes/public/pagina.html'), /@var string \$tipo/);
    assert.strictEqual(doDisco('.phptypes/vendor/pacote/Pronto.php'), ARQUIVOS['vendor/pacote/Pronto.php']);
    for (const nome of Object.keys(ARQUIVOS)) {
        assert.strictEqual(doDisco(nome), ARQUIVOS[nome], `mudou o original: ${nome}`);
    }

    // Hot reload
    await trocar('Iracema', 'Senhora');
    await ate('hot reload do .php', async () => /Senhora/.test(await pedir('/')));
    await abrir('public/pagina.html');
    await trocar('Página', 'Outra');
    await ate('hot reload do .html', async () => /<h1>Outra.*<p>4</s.test(await pedir('/pagina.html')));
    await trocar("= 'Y'", '= 12');
    await espera('erro no hot reload', "/pagina\\.html:3:/.test($('saida').textContent)");
    assert.match(await pedir('/pagina.html'), /<p>4</, 'trocou a página por uma com erro');
    await trocar('= 12', "= 'Y'");
    fs.writeFileSync(path.join(loja, 'public/nova.php'), '<?php $n: int = 7; echo $n;');
    await ate('arquivo novo', async () => /^200 7/.test(await pedir('/nova.php')));
    fs.rmSync(path.join(loja, 'public/nova.php'));
    await ate('arquivo apagado sai da cópia', () => !existe('.phptypes/public/nova.php'));

    // Menu do arquivo
    const nomes = (nome) => js(`itensDoArquivo(projeto.pasta + ${JSON.stringify(nome)}).then((l) => l.filter(Boolean).map((i) => i[0]))`);
    assert.ok((await nomes('\\public\\pagina.html')).includes('Ver o PHP gerado'));
    assert.ok((await nomes('\\src\\Livro.php')).includes('Ver o PHP gerado'));
    assert.ok(!(await nomes('\\vendor\\pacote\\Pronto.php')).includes('Ver o PHP gerado'));
    assert.ok(!(await nomes('\\public\\estilo.css')).includes('Ver o PHP gerado'));
    await js("itensDoArquivo(ativo).then((l) => l.find((i) => i?.[0] === 'Ver o PHP gerado')[1]())");
    await espera('mostra o gerado, só para ler', "/\\.phptypes.public.pagina\\.html$/.test(ativo) && /@var string/.test(editor.getValue()) && editor.getRawOptions().readOnly");
    await js('fecharArquivo(ativo)');

    // F2 em uma classe
    await abrir('src/Livro.php');
    await js("editor.setPosition({ lineNumber: 2, column: 8 }); editor.focus(); editor.getContribution('editor.contrib.renameController').run(); 0");
    await espera('F2 no .php', "document.querySelector('.rename-box input')?.value === 'Livro'");
    await js("{ const c = document.querySelector('.rename-box input'); c.value = 'Obra'; editor.getContribution('editor.contrib.renameController').acceptRenameInput(false); }");
    await ate('troca no projeto e no nome do arquivo', () => existe('src/Obra.php') && !existe('src/Livro.php') && /\$livros: Obra\[\] = \[new Obra/.test(doDisco('public/index.php')));
    await js("abrirArquivo(projeto.pasta + '\\\\public\\\\index.php')");
    await trocar('/Livro.php', '/Obra.php');

    // Dist
    assert.strictEqual(await js('ponte.temTipos()'), true);
    await js('gerarDist()');
    await ate('dist', () => /@var Obra\[\]/.test(doDisco('dist/public/index.php')) && /@var string/.test(doDisco('dist/public/pagina.html')));
    assert.deepStrictEqual([existe('dist/phptypes.json'), existe('dist/public/estilo.css'), existe('dist/vendor')], [false, true, false]);

    // Sem a marca, é PHP Padrão: nada é compilado.
    await js('ponte.parar()');
    fs.writeFileSync(path.join(loja, 'phptypes.json'), `{ "tipos": false, "servidor": { "porta": ${PORTA} } }`);
    await espera('sem os tipos, o editor segue o PHP comum', problema('index.php', 3));
    assert.strictEqual(await js('ponte.temTipos()'), false);
    assert.ok(!(await nomes('\\public\\pagina.html')).includes('Ver o PHP gerado'));
    fs.writeFileSync(path.join(loja, 'phptypes.json'), `{ "tipos": true, "servidor": { "porta": ${PORTA} } }`);
    await espera('com eles de novo, os erros somem', 'listaDeProblemas().length === 0');

    // A ficha mantém o resto do arquivo
    await js("ponte.gravarProjeto({ porta: 18571 })");
    assert.deepStrictEqual(JSON.parse(doDisco('phptypes.json')), { tipos: true, servidor: { porta: 18571 } });
    assert.ok(!existe('tphp.json'));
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
