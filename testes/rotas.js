'use strict';
// A ferramenta de Rotas, com um projeto PHP que responde de verdade.
// Uso: npm run test:rotas

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app } = require('electron');

const base = pastaDeTeste('phptypes-rotas-');
const PORTA = 18530;
const [loja, outra] = ['loja', 'outra'].map((n) => path.join(base, n));
const API = `<?php
$rota = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$json = function ($dados, $status = 200) { http_response_code($status); header('Content-Type: application/json'); echo is_string($dados) ? $dados : json_encode($dados); };
match ($rota) {
    '/livros' => $json('{"id":12345678901234567890,"titulo":"Iracema \\\\"a\\\\"","vazio":[],"notas":[1.0,2]}'),
    '/eco' => $json(['metodo' => $_SERVER['REQUEST_METHOD'], 'token' => getallheaders()['Authorization'] ?? null, 'x' => $_SERVER['HTTP_X_LOJA'] ?? null, 'tipo' => $_SERVER['CONTENT_TYPE'] ?? null, 'corpo' => file_get_contents('php://input'), 'post' => $_POST, 'get' => $_GET]),
    '/entrar' => (function () use ($json) { session_start(); $_SESSION['quem'] = 'ana'; $json(['ok' => true]); })(),
    '/quem' => (function () use ($json) { session_start(); $json(['quem' => $_SESSION['quem'] ?? 'ninguem']); })(),
    '/velho' => header('Location: /livros', true, 302),
    '/foto' => (function () { header('Content-Type: image/png'); echo "\\x89PNG\\0\\0"; })(),
    '/vazia' => http_response_code(204),
    '/fechada' => (function () { header('WWW-Authenticate: Basic realm="x"'); http_response_code(401); echo 'precisa entrar'; })(),
    '/quebra' => $json(['erro' => 'quebrou'], 500),
    '/grande' => (function () { header('Content-Type: text/plain'); for ($i = 0; $i < 90; $i++) { echo str_repeat('a', 65536); } })(),
    '/lenta' => sleep(5),
    default => $json(['erro' => 'nao achei'], 404),
};
`;
for (const [pasta, porta] of [[loja, PORTA], [outra, PORTA + 1]]) {
    fs.mkdirSync(pasta);
    fs.writeFileSync(path.join(pasta, 'index.php'), API);
    fs.writeFileSync(path.join(pasta, 'tphp.json'), JSON.stringify({ servidor: { porta } }));
}
Object.assign(process.env, { PHPTYPES_DADOS: path.join(base, 'dados'), PHPTYPES_SEM_NAVEGADOR: '1' });
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const ate = async (nome, codigo) => {
        for (const fim = Date.now() + 15_000; Date.now() < fim;) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(40);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("$('rotas').innerText + '\\n---\\n' + $('rota-pagina').innerText + '\\n---\\n' + JSON.stringify(respostas.get(rotaEscolhida()?.id)) + $('recados').innerText")}`);
    };
    const foto = async (nome) => process.env.PHPTYPES_FOTOS && (await pausa(400), fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG()));
    const por = (id, valor) => js(`{ const c = $(${JSON.stringify(id)}); c.value = ${JSON.stringify(valor)}; c.dispatchEvent(new Event('input')); }`);
    const par = (id, linha, nome, valor) => js(`{ const l = $('${id}').children[${linha}]; [['${nome}', 0], ['${valor}', 1]].forEach(([v, i]) => { l.children[i].value = v; l.children[i].dispatchEvent(new Event('input')); }); }`);
    /** Envia e devolve o que a tela mostra. */
    const enviar = async (endereco, metodo) => {
        metodo && await por('rota-metodo', metodo);
        endereco && await por('rota-endereco', endereco);
        await js("$('rota-enviar').click()");
        for (let i = 0; i < 400 && await js("Boolean(respostas.get(rotaEscolhida().id)?.enviando)"); i++) {
            await pausa(25);
        }
        return js("({ status: $('resposta-status').textContent, texto: editorDaResposta.getModel()?.getValue() ?? '', aviso: $('resposta-aviso').textContent, numeros: $('resposta-numeros').textContent, cabecalhos: $('resposta-cabecalhos').innerText || $('resposta-cabecalhos').textContent })");
    };
    const guardadas = () => js('ponte.lerRotas(projeto.pasta)');

    await ate('abre', '!!editor && projeto !== null');
    await js("document.querySelector('[data-ferramenta=rotas]').click()");
    await ate('começa sem rotas', "!$('rotas-vazio').hidden && $('rota-pagina').hidden");
    await js("$('rotas-primeira').click()");
    await ate('cria a primeira', "!$('rota-pagina').hidden && document.activeElement === $('rota-endereco')");

    let r = await enviar('/livros');
    assert.match(r.aviso, /O projeto está parado/);
    console.log('ok explica o projeto parado');
    await js('rodar()');
    await ate('o projeto roda', 'projeto.servidor !== null');
    await js("document.querySelector('[data-ferramenta=rotas]').getAttribute('aria-pressed') === 'true' && mostrarRotas(true)");

    r = await enviar('/livros');
    assert.strictEqual(r.status, '200 OK');
    assert.strictEqual(r.texto, '{\n  "id": 12345678901234567890,\n  "titulo": "Iracema \\"a\\"",\n  "vazio": [],\n  "notas": [\n    1.0,\n    2\n  ]\n}');
    assert.match(r.numeros, /^\d+ ms · \d+ bytes$/);
    assert.match(r.cabecalhos, /content-type application\/json/i);
    console.log('ok arruma o JSON sem mudar os números');

    // Pedido com tudo
    await js("$('rotas-nova').click()");
    await por('rota-nome', 'Criar livro');
    await por('rota-token', 'segredo-123');
    await par('rota-cabecalhos', 0, 'X-Loja', 'centro');
    await por('rota-tipo', 'json');
    await js("editorDoCorpo.setValue('{\"titulo\": \"Ação\"}')");
    r = JSON.parse((await enviar('/eco?pagina=2', 'POST')).texto);
    assert.deepStrictEqual(r, { metodo: 'POST', token: 'Bearer segredo-123', x: 'centro', tipo: 'application/json', corpo: '{"titulo": "Ação"}', post: [], get: { pagina: '2' } });
    console.log('ok envia token, cabeçalho e JSON');
    await foto('90-rotas');
    await por('rota-tipo', 'formulario');
    await par('rota-campos', 0, 'nome', 'Ana & Zé');
    assert.deepStrictEqual(JSON.parse((await enviar()).texto).post, { nome: 'Ana & Zé' });
    console.log('ok envia formulário');
    await par('rota-cabecalhos', 1, 'Nome errado', 'x');
    assert.match((await enviar()).aviso, /Nome errado/);
    await js("$('rota-cabecalhos').children[1].querySelector('button').click()");
    for (const metodo of ['PUT', 'PATCH', 'DELETE']) {
        assert.strictEqual(JSON.parse((await enviar('/eco', metodo)).texto).metodo, metodo);
    }
    console.log('ok os outros métodos');

    // Respostas de todo tipo
    await js("$('rotas-nova').click()");
    assert.match((await enviar('/quem')).texto, /ninguem/);
    await enviar('/entrar');
    assert.match((await enviar('/quem')).texto, /ana/);
    await js("$('rotas-cookies').click()");
    await ate('esquece os cookies', "$('recados').innerText.includes('cookies')");
    assert.match((await enviar('/quem')).texto, /ninguem/);
    console.log('ok guarda e esquece a sessão');
    r = await enviar('/velho');
    assert(r.status === '302' && r.aviso.endsWith('/livros'), JSON.stringify(r));
    r = await enviar('/foto');
    assert(r.texto === '' && r.aviso.includes('image/png'), JSON.stringify(r));
    r = await enviar('/vazia');
    assert(r.status.startsWith('204') && r.aviso.includes('sem corpo'), JSON.stringify(r));
    r = await enviar('/fechada');
    assert(r.status.startsWith('401') && r.texto === 'precisa entrar', JSON.stringify(r));
    r = await enviar('/quebra');
    assert(r.status.startsWith('500') && r.texto.includes('quebrou'), JSON.stringify(r));
    r = await enviar('/grande');
    assert(r.aviso.includes('muito grande') && r.texto.length === 5 * 1024 * 1024, `${r.aviso} ${r.texto.length}`);
    assert.strictEqual((await enviar(`localhost:${PORTA}/nada`)).status, '404 Not Found');
    assert.match((await enviar('http://localhost:18539/x')).aviso, /Nada respondeu/);
    assert.match((await enviar('ftp://x/y')).aviso, /não funciona/);
    assert.match((await enviar('//example.com')).status, /404/, 'continua no projeto');
    console.log('ok redirecionamento, arquivo, vazia, 401, 500, grande, 404 e endereços errados');

    await por('rota-endereco', '/lenta');
    await js("$('rota-enviar').click()");
    await ate('vira Cancelar', "$('rota-enviar').textContent === 'Cancelar'");
    await js("$('rota-enviar').click()");
    await ate('cancela', "$('resposta-aviso').textContent === 'Pedido cancelado.' && $('rota-enviar').textContent === 'Enviar'");

    // Guarda sozinha, cifrada e fora do projeto
    await js("document.querySelectorAll('.rota > button')[2].click()");
    await ate('troca de rota', "$('rota-nome').value === 'Criar livro' && $('rota-token').value === 'segredo-123'");
    await por('rota-nome', 'Criar um livro');
    await pausa(800);
    const lidas = await guardadas();
    assert.deepStrictEqual(lidas.map((l) => l.nome), ['', 'Criar um livro', '']);
    assert.deepStrictEqual([lidas[1].metodo, lidas[1].token, lidas[1].cabecalhos, lidas[1].campos], ['DELETE', 'segredo-123', [{ nome: 'X-Loja', valor: 'centro' }], [{ nome: 'nome', valor: 'Ana & Zé' }]]);
    assert(!fs.readFileSync(path.join(base, 'dados', 'rotas.json'), 'utf8').includes('segredo'));
    assert.deepStrictEqual(fs.readdirSync(loja).filter((n) => !n.startsWith('.')).sort(), ['index.php', 'tphp.json'], 'nada no projeto');
    console.log('ok guarda cifrado, fora do projeto');

    // Excluir e desfazer
    await js("document.querySelectorAll('.rota .icone')[1].click()");
    await ate('exclui', "document.querySelectorAll('.rota').length === 2");
    await js("[...document.querySelectorAll('.recado button')].find((b) => b.textContent === 'Desfazer').click()");
    await ate('desfaz', "document.querySelectorAll('.rota').length === 3 && document.querySelectorAll('.rota span')[1].textContent === 'Criar um livro'");
    await pausa(200);
    assert.strictEqual((await guardadas()).length, 3);

    // Cada projeto com as suas
    await js(`abrirPasta(${JSON.stringify(outra)})`);
    await ate('o outro projeto não tem rotas', "projeto.nome === 'outra' && !$('rotas-vazio').hidden && $('rota-pagina').hidden");
    await js("$('rotas-primeira').click(); document.querySelector('.aba.ativa .fechar').click()");
    await ate('fecha a aba', "$('rota-pagina').hidden && !abaDasRotas");
}

const limite = setTimeout(() => terminar(new Error('demorou demais')), 80_000);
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
