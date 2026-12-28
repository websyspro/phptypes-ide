'use strict';
// O hot reload, com um navegador de verdade (outra janela, sem nada da IDE). Uso: npm run test:recarga

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, BrowserWindow } = require('electron');

const PORTA = 18544;
const base = pastaDeTeste('phptypes-recarga-');
const pasta = path.join(base, 'loja á (1)');
const escrever = (nome, texto) => fs.writeFileSync(path.join(pasta, nome), texto);
fs.mkdirSync(path.join(pasta, 'public'), { recursive: true });
escrever('tphp.json', JSON.stringify({ servidor: { porta: PORTA } }));
escrever('Preco.tphp', '<?php\nclass Preco { public $valor: int = 1; }\n');
const INDEX = `<?php
require_once __DIR__ . '/../Preco.php';
file_put_contents(__DIR__ . '/../acesso.json', microtime());
file_put_contents('${pasta.replaceAll('\\', '/')}/noprojeto.json', microtime());
header("Content-Security-Policy: default-src 'self'");
setcookie('a', '1'); setcookie('b', '2');
$preco: Preco = new Preco();
?>
<!doctype html><html><head><title>Loja</title><link rel="stylesheet" href="/estilo.css"></head>
<body><h1>preço <?= $preco->valor ?></h1><div id="alto"></div></body></html>
`;
escrever('public/index.tphp', INDEX);
escrever('public/estilo.css', 'h1 { color: rgb(1, 1, 1) } #alto { height: 4000px }');
escrever('public/dados.php', '<?php header("Content-Type: application/json"); echo json_encode(["porta" => $_SERVER["HTTP_HOST"], "corpo" => file_get_contents("php://input"), "metodo" => $_SERVER["REQUEST_METHOD"]]);');
escrever('public/form.php', '<?php echo "<h1>recebi ", htmlspecialchars($_POST["nome"] ?? "nada"), "</h1><form method=post><input name=nome value=Ana><button>ok</button></form>";');
escrever('public/quebra.php', '<?php ini_set("display_errors", "0"); nao_existe();');
escrever('public/aos-poucos.php', '<?php while (ob_get_level()) ob_end_flush(); echo "um"; flush(); usleep(700000); echo "dois";');
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
const limite = setTimeout(() => terminar(new Error('passou de 75 segundos')), 75_000);
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const pedir = (caminho, opcoes = {}, corpo) => new Promise((ok, erro) => {
    const inicio = Date.now();
    http.request({ host: 'localhost', port: PORTA, path: caminho, agent: false, ...opcoes }, (r) => {
        const partes = [];
        r.on('data', (d) => partes.push([Date.now() - inicio, d]));
        r.on('end', () => ok({ codigo: r.statusCode, cabecalhos: r.headers, texto: Buffer.concat(partes.map((p) => p[1])).toString(), partes }));
    }).on('error', erro).end(corpo);
});

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const janela = new BrowserWindow({ show: true, x: -6000, y: 100, width: 900, height: 600, webPreferences: { partition: 'navegador', sandbox: true } });
    const site = janela.webContents;
    let cargas = 0;
    site.on('did-finish-load', () => cargas++);
    const nele = (codigo) => site.executeJavaScript(codigo);
    const espera = async (nome, condicao) => {
        for (let i = 0; i < 100; i++) {
            if (await condicao().catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(80);
        }
        throw new Error(`não aconteceu: ${nome}\nIDE: ${await js("$('saida').textContent")}\nPágina: ${await nele('document.documentElement.outerHTML')}`);
    };
    const foto = async (nome, onde) => process.env.PHPTYPES_FOTOS
        && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await onde.capturePage()).toPNG());
    const aviso = () => nele("document.getElementById('phptypes-aviso')?.shadowRoot.textContent ?? ''");
    const titulo = () => nele("document.querySelector('h1').textContent");
    const salvarNaIde = async (nome, texto) => {
        await js(`abrirArquivo(projeto.pasta + ${JSON.stringify('\\' + nome.replaceAll('/', '\\'))})`);
        await js(`(async () => { const a = abertos.get(ativo); a.modelo.setValue(${JSON.stringify(texto)}); await salvar(a); })()`);
    };
    const quieta = async (nome, ms = 1200) => {
        const antes = cargas;
        await pausa(ms);
        assert.strictEqual(cargas, antes, nome);
        console.log('ok', nome);
    };

    await espera('projeto aberto', () => js('projeto !== null'));
    await js('rodar()');
    await espera('servidor ligado', () => js(`projeto.servidor === 'http://localhost:${PORTA}'`));
    assert.match(await js("$('saida').textContent"), new RegExp(`localhost:${PORTA}\\) started`));

    // O que não é página aberta no navegador chega como o PHP mandou.
    const simples = await pedir('/');
    assert.ok(!simples.texto.includes('__phptypes'));
    assert.strictEqual(simples.cabecalhos['set-cookie'].length, 2);
    const envio = JSON.parse((await pedir('/dados.php', { method: 'PUT', headers: { 'Sec-Fetch-Dest': 'document' } }, 'é'.repeat(300_000))).texto);
    assert.deepStrictEqual([envio.porta, envio.metodo, envio.corpo.length], [`localhost:${PORTA}`, 'PUT', 300_000]);
    const poucos = await pedir('/aos-poucos.php', { headers: { 'Sec-Fetch-Dest': 'document' } });
    assert.ok(poucos.partes[0][0] + 400 < poucos.partes.at(-1)[0] && /^umdois\n<script/.test(poucos.texto), JSON.stringify(poucos.partes.map((p) => p[0])));
    const cabeca = await pedir('/estilo.css', { method: 'HEAD' });
    assert.deepStrictEqual([cabeca.codigo, cabeca.texto], [200, '']);
    console.log('ok o resto passa sem mudança');

    await site.loadURL(`http://localhost:${PORTA}/`);
    await espera('abre a página', async () => await titulo() === 'preço 1' && js('true'));
    assert.strictEqual(await nele('document.compatMode'), 'CSS1Compat');
    await quieta('gravar um arquivo a cada acesso não vira laço');

    await nele('scrollTo(0, 1500)');
    const inicio = Date.now();
    await salvarNaIde('Preco.tphp', '<?php\nclass Preco { public $valor: int = 25; }\n');
    await espera('salvar o .tphp atualiza', async () => await titulo() === 'preço 25');
    console.log(`   em ${Date.now() - inicio} ms`);
    await espera('na mesma altura', () => nele('scrollY === 1500'));
    await quieta('atualiza uma vez só');

    await nele('window.marca = 1');
    await salvarNaIde('public/estilo.css', 'h1 { color: rgb(9, 9, 9) } #alto { height: 4000px }');
    await espera('CSS troca', () => nele("getComputedStyle(document.querySelector('h1')).color === 'rgb(9, 9, 9)'"));
    assert.ok(await nele("window.marca === 1 && document.querySelectorAll('link').length === 1"), 'recarregou por causa do CSS');
    await salvarNaIde('public/estilo.css', 'h1 { color: rgb(8, 8, 8) } #alto { height: 4000px }');
    await espera('CSS troca de novo, sem recarregar', () => nele("window.marca === 1 && getComputedStyle(document.querySelector('h1')).color === 'rgb(8, 8, 8)'"));

    await salvarNaIde('Preco.tphp', "<?php\nclass Preco { public $valor: int = 'x'; }\n");
    await espera('erro aparece na página', async () => /1 erro.*Preco\.tphp, linha 2/.test(await aviso()));
    assert.ok(await nele('window.marca === 1') && await titulo() === 'preço 25');
    await pausa(200);
    await foto('34-erro-na-pagina', janela);
    await salvarNaIde('public/index.tphp', INDEX.replace('preço', 'valor'));
    await espera('outro arquivo certo não esconde o erro', async () => fs.readFileSync(path.join(pasta, '.phptypes/public/index.php'), 'utf8').includes('valor')
        && /Preco\.tphp, linha 2/.test(await aviso()) && nele('window.marca === 1'));
    await salvarNaIde('Preco.tphp', '<?php\nclass Preco { public $valor: int = 30; }\n');
    await espera('corrigir atualiza e tira o aviso', async () => await titulo() === 'valor 30' && await aviso() === '');

    await pausa(400);
    escrever('Preco.tphp', '<?php\nclass Preco { public $valor: int = 31; }\n');
    await espera('salvar em outro editor também atualiza', async () => await titulo() === 'valor 31');
    await js('rodar()');
    await espera('F5 com o servidor ligado', () => js('!projeto.rodando && projeto.servidor !== null'));
    await quieta('F5 atualiza a página uma vez', 900).catch(() => quieta('F5 atualiza a página uma vez'));

    // Resposta de formulário: recarregar enviaria de novo.
    await site.loadURL(`http://localhost:${PORTA}/form.php`);
    await nele("document.querySelector('button').click()");
    await espera('formulário', async () => await titulo() === 'recebi Ana');
    await pausa(300);
    await salvarNaIde('Preco.tphp', '<?php\nclass Preco { public $valor: int = 32; }\n');
    await espera('resposta de formulário só avisa', async () => /formulário/.test(await aviso()) && await titulo() === 'recebi Ana');

    await site.loadURL(`http://localhost:${PORTA}/quebra.php`).catch(() => {});
    await espera('erro 500 sem texto é explicado', async () => /erro 500/.test(await aviso()));
    await pausa(300);
    await salvarNaIde('public/quebra.php', '<h1>consertado</h1>');
    await espera('consertar atualiza', async () => await titulo() === 'consertado' && await aviso() === '');

    // O item do menu
    const item = async (nome) => {
        await js("[...document.querySelectorAll('button')].find(b => b.textContent === 'Executar').click()");
        await espera(`menu: ${nome}`, () => js(`[...document.querySelectorAll('#menu button')].some(b => b.textContent === '${nome}')`));
        await foto(`35-${nome.split(' ')[0]}`, tela);
        await js(`[...document.querySelectorAll('#menu button')].find(b => b.textContent === '${nome}').click()`);
        await pausa(200);
    };
    await item('Desligar hot reload');
    await salvarNaIde('public/quebra.php', '<h1>desligado</h1>');
    await quieta('desligado não atualiza');
    assert.match((await pedir('/quebra.php')).texto, /desligado/, 'a cópia parou de acompanhar');
    assert.ok(!(await pedir('/', { headers: { 'Sec-Fetch-Dest': 'document' } })).texto.includes('__phptypes'));
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(base, 'dados', 'preferencias.json'), 'utf8')).recarga, false);
    await item('Ligar hot reload');
    await salvarNaIde('public/quebra.php', '<h1>ligado</h1>');
    await espera('ligado volta a atualizar', async () => await titulo() === 'ligado');

    // A cópia acompanha o projeto e guarda o que o site gravou.
    const naCopia = (nome) => fs.existsSync(path.join(pasta, '.phptypes', nome));
    assert.ok(naCopia('acesso.json') && !fs.existsSync(path.join(pasta, 'acesso.json')));
    escrever('Novo.tphp', '<?php\necho "novo";\n');
    escrever('solto.txt', 'x');
    await espera('arquivos novos entram na cópia', async () => naCopia('Novo.php') && naCopia('solto.txt'));
    fs.mkdirSync(path.join(pasta, 'a'));
    escrever('a/Dentro.tphp', '<?php\necho 1;\n');
    await espera('pasta nova entra', async () => naCopia('a/Dentro.php'));
    fs.renameSync(path.join(pasta, 'a'), path.join(pasta, 'b'));
    await espera('pasta renomeada acompanha', async () => naCopia('b/Dentro.php') && !naCopia('a'));
    ['Novo.tphp', 'solto.txt', 'b/Dentro.tphp'].forEach((nome) => fs.rmSync(path.join(pasta, nome)));
    await espera('o que saiu do projeto sai da cópia', async () => !naCopia('Novo.php') && !naCopia('solto.txt') && !naCopia('b/Dentro.php'));
    escrever('public/falha.php', '<?php echo $nada;');
    await espera('página nova', async () => naCopia('public/falha.php'));
    await pedir('/falha.php');
    await js("$('saida').textContent = ''; 0");
    fs.writeFileSync(path.join(pasta, 'Quebra.tphp'), '<?php\nerror_log(__FILE__);\n');
    await espera('compila o novo', async () => naCopia('Quebra.php'));
    escrever('public/falha.php', "<?php require __DIR__ . '/../Quebra.php';");
    await pausa(500);
    await pedir('/falha.php');
    await espera('a saída fala do .tphp', () => js(`${"$('saida').textContent"}.includes(projeto.pasta + '\\\\Quebra.tphp')`));
    ['Quebra.tphp', 'public/falha.php'].forEach((nome) => fs.rmSync(path.join(pasta, nome)));

    // Servidor desligado e ligado de novo
    await js('ponte.parar()');
    await espera('para', () => js('projeto.servidor === null'));
    await new Promise((ok, erro) => { const s = net.createServer().on('error', erro).listen(PORTA, 'localhost', () => s.close(ok)); });
    escrever('public/quebra.php', '<h1>voltou</h1>');
    await js('rodar()');
    await espera('a página volta sozinha com o servidor', async () => await titulo() === 'voltou');
    assert.deepStrictEqual(fs.readdirSync(path.join(pasta, 'public')).sort(), ['aos-poucos.php', 'dados.php', 'estilo.css', 'form.php', 'index.tphp', 'quebra.php']);
    assert.ok(naCopia('acesso.json'), 'o F5 apagou o que o site gravou');
    janela.destroy();
}

function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.once('quit', () => process.exit(erro ? 1 : 0));
    app.quit();
}

let primeira = true;
app.on('web-contents-created', (_, tela) => {
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    if (primeira) {
        primeira = false;
        tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
    }
});
