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
    const guardadas = () => js('ponte.lerRotas().then((w) => w[0].pastas[0].rotas)');
    const criarWorkspace = (nome, descricao) => js(`$('workspace-nome').value = ${JSON.stringify(nome)}; $('workspace-descricao').value = ${JSON.stringify(descricao)}; $('workspace-salvar').click()`);
    const novaRotaNaPasta = () => js("document.querySelector('#rotas .nova-rota').click()");

    await ate('abre', '!!editor && projeto !== null');
    await js("document.querySelector('[data-ferramenta=rotas]').click()");
    await ate('começa sem workspace', "!$('rotas-vazio').hidden && $('rota-pagina').hidden");
    await js("$('rotas-primeira').click()");
    await ate('abre o formulário na aba', "!$('workspaces-pagina').hidden && !$('workspace-form').hidden && $('workspaces-lista-titulo').hidden && $('workspaces-cards').hidden && $('workspace-descricao').tagName === 'TEXTAREA' && $('workspace-descricao').rows === 3");
    await js("$('workspace-cancelar').click()");
    await ate('cancelar a criação fecha a aba', "$('workspaces-pagina').hidden && !abaDosWorkspaces");
    await js("$('rotas-nova').click()");
    await criarWorkspace('Minha API', 'API da livraria');
    await ate('cria o workspace, que pede uma pasta', "document.querySelector('#rotas .workspace span')?.textContent === 'Minha API' && !!document.querySelector('#rotas .nada')");
    await js("document.querySelector('#rotas .workspace .icone').click()");
    await ate('a pasta nova abre em uma aba', "!$('workspaces-pagina').hidden && $('workspaces-titulo').textContent === 'Nova pasta em Minha API' && document.querySelector('.aba.ativa').textContent.includes('Nova pasta')");
    await foto('94-nova-pasta');
    await par('pasta-variaveis', 0, 'variableX', 'eco');
    await criarWorkspace('Livros', 'Rotas dos livros'); // o formulário é o mesmo
    await ate('cria a pasta', "document.querySelector('#rotas .pasta span')?.textContent === 'Livros'");
    await novaRotaNaPasta();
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
    await novaRotaNaPasta();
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
    assert.strictEqual(JSON.parse((await enviar('/{{variableX}}?v={{ variableX }}', 'GET')).texto).get.v, 'eco');
    assert.match((await enviar('/{{sumiu}}')).aviso, /Não achei a variável sumiu/);
    await por('rota-endereco', '/eco');
    await por('rota-metodo', 'DELETE');
    console.log('ok troca as variáveis no endereço');

    // Respostas de todo tipo
    await novaRotaNaPasta();
    assert.match((await enviar('/quem')).texto, /ninguem/);
    await enviar('/entrar');
    assert.match((await enviar('/quem')).texto, /ana/);
    // await js("$('rotas-cookies').click()");
    // await ate('esquece os cookies', "$('recados').innerText.includes('cookies')");
    // assert.match((await enviar('/quem')).texto, /ninguem/);
    // console.log('ok guarda e esquece a sessão');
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
    await js("[...document.querySelectorAll('#menu button')].find((b) => b.textContent.startsWith('Excluir')).click()");
    await ate('exclui', "document.querySelectorAll('.rota').length === 2");
    await js("[...document.querySelectorAll('.recado button')].find((b) => b.textContent === 'Desfazer').click()");
    await ate('desfaz', "document.querySelectorAll('.rota').length === 3 && document.querySelectorAll('.rota span')[1].textContent === 'Criar um livro'");
    await pausa(200);
    assert.strictEqual((await guardadas()).length, 3);

    // As rotas não são do projeto
    await js(`abrirPasta(${JSON.stringify(outra)})`);
    await ate('o outro projeto vê as mesmas', "projeto.nome === 'outra' && document.querySelectorAll('.rota').length === 3");
    await foto('91-rotas-workspaces');

    // Um workspace por vez, trocado pela aba
    await js("$('rotas-nova').click()");
    await ate('criar não lista os outros', "$('workspaces-cards').hidden && $('workspaces-titulo').textContent === 'Novo workspace'");
    await foto('93-novo-workspace');
    await criarWorkspace('Pagamentos', 'Cobranças');
    await ate('o novo passa a ser o da lateral', "document.querySelector('#rotas .workspace span').textContent === 'Pagamentos' && document.querySelectorAll('.rota').length === 0 && $('rota-pagina').hidden && !abaDasRotas");
    await js("$('rotas-trocar').click()");
    await ate('mostra os cards', "document.querySelectorAll('#workspaces-cards .card').length === 2 && $('workspace-form').hidden && $('workspaces-cards').innerText.includes('API da livraria')");
    await foto('92-workspaces');
    assert.deepStrictEqual((await js('ponte.lerRotas()')).map((w) => [w.nome, w.descricao]), [['Minha API', 'API da livraria'], ['Pagamentos', 'Cobranças']]);
    await js('document.querySelector(\'#workspaces-cards [title="Editar Pagamentos"]\').click()');
    await criarWorkspace('Pagamentos', 'Boletos');
    await ate('edita a descrição', "$('workspaces-cards').innerText.includes('Boletos')");
    await js('document.querySelector(\'#workspaces-cards [title="Excluir Pagamentos"]\').click()');
    await ate('pergunta antes de excluir o workspace', "$('confirmacao').open");
    await js("$('confirmacao-ok').click()");
    await ate('exclui o workspace', "document.querySelectorAll('#workspaces-cards .card').length === 1");
    await js("document.querySelector('#workspaces-cards .usar').click()");
    await ate('volta para o primeiro', "$('workspaces-pagina').hidden && document.querySelector('#rotas .workspace span').textContent === 'Minha API' && document.querySelectorAll('.rota').length === 3");

    // Pasta dentro de pasta
    await js("document.querySelector('#rotas .pasta .nova-pasta').click()");
    await ate('pede a subpasta na aba', "$('workspaces-titulo').textContent === 'Nova pasta em Livros'");
    await criarWorkspace('Capas', '');
    await ate('cria a subpasta', "document.querySelectorAll('#rotas .pasta').length === 2 && document.querySelectorAll('#rotas .pasta')[1].style.getPropertyValue('--nivel') === '1'");
    await js("document.querySelectorAll('#rotas .nova-rota')[1].click()");
    await js('rodar()');
    await ate('o outro projeto roda', 'projeto.servidor !== null');
    await js('mostrarRotas(true)');
    assert.strictEqual(JSON.parse((await enviar('/eco?v={{variableX}}')).texto).get.v, 'eco', 'vê a variável da pasta de fora');
    await foto('96-subpasta');
    assert.strictEqual((await js('ponte.lerRotas()'))[0].pastas[0].pastas[0].rotas.length, 1);
    console.log('ok pasta dentro de pasta, com as variáveis de fora');

    // Menu da pasta, com atalhos e posição
    const nomesDasPastas = () => js(`[...document.querySelectorAll('#rotas-lista > .pasta span')].map((s) => s.textContent).join()`);
    const tecla = (key) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, ctrlKey: true, bubbles: true, cancelable: true }))`);
    await js("document.querySelector('#rotas .workspace .icone').click()");
    await criarWorkspace('Autores', '');
    await js("document.querySelectorAll('#rotas .pasta [title^=Mais]')[2].click()");
    await ate('menu com ícones e atalhos', "[...document.querySelectorAll('#menu button')].map((b) => b.querySelector('span').textContent + '|' + b.querySelector('kbd').textContent + '|' + !!b.querySelector('svg')).join() === 'Editar|Ctrl+E|true,Excluir|Ctrl+Delete|true,Ir para cima|Ctrl+↑|true,Ir para baixo|Ctrl+↓|true' && document.querySelectorAll('#menu hr').length === 1 && document.querySelectorAll('#menu button')[3].disabled");
    await foto('97-menu-da-pasta');
    await js("document.querySelectorAll('#menu button')[2].click()");
    await ate('sobe pelo menu', "[...document.querySelectorAll('#rotas-lista > .pasta span')].map((s) => s.textContent).join() === 'Autores,Livros,Capas'");
    await js("document.querySelector('#rotas .pasta .ramo').focus()");
    await tecla('ArrowDown');
    await pausa(200);
    assert.strictEqual(await nomesDasPastas(), 'Livros,Capas,Autores');
    await tecla('ArrowUp');
    await pausa(200);
    assert.strictEqual(await nomesDasPastas(), 'Autores,Livros,Capas', 'o foco fica na pasta depois de mover');
    await tecla('e');
    await ate('Ctrl+E edita', "$('workspaces-titulo').textContent === 'Editar pasta' && $('workspace-nome').value === 'Autores'");
    await js("$('workspace-cancelar').click(); document.querySelector('#rotas .pasta .ramo').focus()");
    await tecla('Delete');
    await ate('Ctrl+Delete pergunta', "$('confirmacao').open && $('confirmacao-titulo').textContent === 'Excluir a pasta Autores?'");
    await js("$('confirmacao-ok').click()");
    await ate('exclui pelo atalho', "document.querySelectorAll('#rotas .pasta').length === 2");

    // O mesmo menu nas rotas
    const nomesDasRotas = () => js(`ponte.lerRotas().then((w) => w[0].pastas[0].rotas.map((r) => r.nome || r.endereco).join())`);
    const focar = (nome) => js(`[...document.querySelectorAll('#rotas .rota > button:first-child')].find((b) => b.querySelector('span').textContent === ${JSON.stringify(nome)}).focus()`);
    await focar('/livros');
    await tecla('ArrowDown');
    await pausa(200);
    assert.strictEqual(await nomesDasRotas(), 'Criar um livro,/livros,/lenta');
    await tecla('ArrowUp');
    await pausa(200);
    assert.strictEqual(await nomesDasRotas(), '/livros,Criar um livro,/lenta', 'o foco fica na rota depois de mover');
    await tecla('e');
    await ate('Ctrl+E abre a rota no nome', "!$('rota-pagina').hidden && $('rota-endereco').value === '/livros' && document.activeElement === $('rota-nome')");
    await focar('/lenta');
    await tecla('Delete');
    await ate('Ctrl+Delete exclui a rota', "![...document.querySelectorAll('#rotas .rota span')].some((s) => s.textContent === '/lenta')");
    await js("[...document.querySelectorAll('.recado button')].find((b) => b.textContent === 'Desfazer').click()");
    await ate('e dá para desfazer', "[...document.querySelectorAll('#rotas .rota span')].some((s) => s.textContent === '/lenta')");

    // Ambientes
    await ate('a caixa dos ambientes', "!$('ambientes').hidden && $('ambientes').offsetHeight === 152 && $('ambientes').innerText.includes('Nenhum ambiente')");
    await js("$('ambientes-novo').click()");
    await ate('o ambiente abre em uma aba', "$('workspaces-titulo').textContent === 'Novo ambiente em Minha API' && !$('workspace-descricao').offsetParent && !!$('pasta-variaveis').offsetParent");
    await par('pasta-variaveis', 0, 'variableX', 'producao');
    await criarWorkspace('Produção', ''); // o formulário é o mesmo
    await ate('cria e já usa', "document.querySelector('.ambiente [aria-pressed=true] span')?.textContent === 'Produção'");
    const respondido = async () => {
        await js("[...document.querySelectorAll('#rotas .rota > button:first-child')].find((b) => b.title.includes('{{variableX}}')).click()");
        return JSON.parse((await enviar('/eco?v={{variableX}}')).texto).get.v;
    };
    assert.strictEqual(await respondido(), 'producao', 'o ambiente vale mais que a pasta');
    await js("document.querySelector('.ambiente > button').click()");
    assert.strictEqual(await respondido(), 'eco', 'sem ambiente, vale a pasta');
    await js("document.querySelector('.ambiente > button').click(); document.querySelector('.ambiente > button').focus()");
    await tecla('e');
    await ate('Ctrl+E edita o ambiente', "$('workspaces-titulo').textContent === 'Editar ambiente' && $('workspace-nome').value === 'Produção' && document.querySelector('.aba.ativa').textContent.includes('Produção')");
    await js("$('workspace-cancelar').click()");
    assert.strictEqual((await js('ponte.lerRotas()'))[0].ambientes[0].variaveis[0].valor, 'producao');
    await foto('98-ambientes');
    const marcas = () => js(`[...document.querySelectorAll('#rota-endereco mark')].map((m) => m.textContent + '|' + m.className + '|' + m.dataset.dica.split('\\n')[0]).join()`);
    // A lista ao escrever {{
    const escrever = (texto) => js(`{ const c = $('rota-endereco'); c.focus(); c.value = ${JSON.stringify(texto)}; c.setSelectionRange(c.value.length, c.value.length); c.dispatchEvent(new Event('input', { bubbles: true })); }`);
    const apertar = (key) => js(`$('rota-endereco').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
    await js("[...document.querySelectorAll('#rotas .rota > button:first-child')].find((b) => b.title.includes('{{variableX}}')).click()");
    await escrever('/eco?v={{');
    await ate('lista as variáveis', "!$('rota-sugestoes').hidden && $('rota-sugestoes').querySelectorAll('button').length === 1 && $('rota-sugestoes').innerText.includes('producao') && $('rota-sugestoes').innerText.includes('ambiente Produção')");
    await foto('100-sugestoes');
    await apertar('Enter');
    await ate('Enter escreve a variável, sem enviar', "$('rota-endereco').value === '/eco?v={{variableX}}' && $('rota-sugestoes').hidden && !respostas.get(rotaEscolhida().id)?.enviando");
    await escrever('/eco?v={{zzz');
    await ate('avisa quando não há', "$('rota-sugestoes').innerText.includes('com esse nome')");
    await apertar('Escape');
    await ate('Esc fecha', "$('rota-sugestoes').hidden");
    await escrever('/eco?v={{vari');
    await js("$('rota-sugestoes').querySelector('button').click()");
    await ate('o clique escreve', "$('rota-endereco').value === '/eco?v={{variableX}}' && rotaEscolhida().endereco === '/eco?v={{variableX}}'");
    assert.strictEqual(await marcas(), '{{variableX}}||producao');
    assert.match(await js("$('rota-caminho').textContent"), /^Minha APILivrosCapas$/);
    await escrever('{{variableX}}/{{sumiu}}/' + 'longo/'.repeat(60) + '{{variableX}}');
    await apertar('Escape');
    await pausa(200);
    assert.match(await marcas(), /^\{\{variableX\}\}\|\|producao,\{\{sumiu\}\}\|falta\|/);
    // Digitando de verdade
    const texto = () => js("$('rota-endereco').value");
    const digitar = async (t) => { for (const letra of t) { await tela.insertText(letra); await pausa(15); } };
    const ctrl = (key, shiftKey = false) => js(`$('rota-endereco').dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ctrlKey: true, shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`);
    await escrever('');
    await js("esquecerPassos('')");
    await digitar('{{host}}/{{variableX}}/fim');
    await apertar('Escape');
    assert.strictEqual(await texto(), '{{host}}/{{variableX}}/fim');
    assert.strictEqual(await js("$('rota-endereco').querySelectorAll('mark').length"), 2);
    const vaos = await js("(() => { const [a, b] = $('rota-endereco').querySelectorAll('mark'); return b.getBoundingClientRect().left - a.getBoundingClientRect().right; })()");
    assert(vaos > 10, `espaço entre as variáveis: ${vaos}`);
    await js("$('rota-endereco').setSelectionRange(8)"); // logo depois de {{host}}
    await digitar(':80');
    assert.strictEqual(await texto(), '{{host}}:80/{{variableX}}/fim', 'escreve no lugar do cursor');
    assert.strictEqual(await js("$('rota-endereco').querySelector('mark').textContent"), '{{host}}', 'o que se escreve depois fica fora da variável');
    await pausa(600);
    await js("$('rota-endereco').setSelectionRange($('rota-endereco').value.length)");
    await digitar('zz');
    await ctrl('z');
    assert.strictEqual(await texto(), '{{host}}:80/{{variableX}}/fim', 'Ctrl+Z desfaz');
    await ctrl('y');
    assert.strictEqual(await texto(), '{{host}}:80/{{variableX}}/fimzz', 'Ctrl+Y refaz');
    await escrever('{{variableX}}/' + 'longo/'.repeat(60));
    await apertar('Escape');
    await js("$('rota-endereco').setSelectionRange($('rota-endereco').value.length)");
    await digitar('final');
    await ate('o endereço comprido rola até o cursor', "$('rota-endereco').scrollLeft > 0 && $('rota-endereco').scrollWidth - $('rota-endereco').scrollLeft - $('rota-endereco').clientWidth < 20");
    console.log('ok digita no endereço com as variáveis afastadas');
    await foto('101-cores-longo');
    await escrever('{{host}}:{{port}}/{{variableX}}/eco');
    await apertar('Escape');
    await js("$('rota-endereco').scrollLeft = 0; $('rota-endereco').blur()");
    await foto('102-cores');
    await js("document.querySelector('.ambiente > button').click()"); // sem ambiente, vale a pasta
    await ate('as cores seguem o ambiente', "$('rota-endereco').querySelectorAll('mark')[2].dataset.dica.startsWith('eco')");
    await js("document.querySelector('.ambiente > button').click()");
    await escrever('/eco?v={{variableX}}');
    await apertar('Escape');
    await js("$('rota-endereco').blur()");
    await pausa(800);
    const doWorkspace = async () => (await js('ponte.lerRotas()'))[0];
    await pausa(200);
    assert.strictEqual((await doWorkspace()).ambiente, (await doWorkspace()).ambientes[0].id, 'o escolhido fica guardado no workspace');
    await js("localStorage.clear(); workspaces = null; carregarRotas()"); // como ao abrir a IDE de novo
    await ate('já vem escolhido', "document.querySelector('.ambiente [aria-pressed=true] span')?.textContent === 'Produção'");
    // Trocar de workspace e voltar, pelos cards
    const usarCard = async (nome) => {
        await js("$('rotas-trocar').click()");
        await js(`[...document.querySelectorAll('#workspaces-cards .usar')].find((b) => b.querySelector('b').textContent === ${JSON.stringify(nome)}).click()`);
    };
    const marcado = () => js("document.querySelector('.ambiente [aria-pressed=true] span')?.textContent ?? 'nenhum'");
    await js("$('rotas-nova').click()");
    await criarWorkspace('Outro', '');
    await js("$('ambientes-novo').click()");
    await criarWorkspace('Local', '');
    await pausa(200);
    await usarCard('Minha API');
    assert.strictEqual(await marcado(), 'Produção', 'ao voltar para o primeiro');
    await usarCard('Outro');
    assert.strictEqual(await marcado(), 'Local', 'ao voltar para o segundo');
    await js("workspaces = null; carregarRotas()");
    await pausa(300);
    assert.strictEqual(await marcado(), 'Local', 'depois de reabrir');
    await usarCard('Minha API');
    assert.strictEqual(await marcado(), 'Produção', 'o primeiro depois de reabrir');
    await js("workspaces.splice(1); guardarRotas()");
    console.log('ok trocar de workspace traz o ambiente de cada um');
    await js("for (let i = 0; i < 25; i++) { workspaceAtual().pastas.push({ id: 'x' + i, nome: 'Extra ' + i, descricao: '', variaveis: [], pastas: [], rotas: [] }); } desenharRotas()");
    await ate('as pastas rolam e os ambientes ficam', "$('rotas-lista').scrollHeight > $('rotas-lista').clientHeight && $('ambientes').offsetHeight === 152 && $('ambientes').getBoundingClientRect().bottom <= innerHeight");
    await foto('99-rolagem');
    await js("workspaceAtual().pastas.splice(-25); desenharRotas(); document.querySelector('.ambiente > button').focus()");
    await tecla('Delete');
    await ate('pergunta antes de excluir o ambiente', "$('confirmacao').open && $('confirmacao-titulo').textContent === 'Excluir o ambiente Produção?'");
    await js("$('confirmacao-ok').click()");
    await ate('exclui o ambiente', "document.querySelectorAll('.ambiente').length === 0");

    // Arrastar para organizar
    const soltar = (de, em) => js(`{ const linhas = () => [...document.querySelectorAll('#rotas-lista > div')];
        const achar = (t) => linhas().find((l) => (l.querySelector('span')?.textContent ?? '') === t);
        const de = achar(${JSON.stringify(de)}), em = achar(${JSON.stringify(em)}), dados = new DataTransfer();
        const disparar = (alvo, tipo) => alvo.dispatchEvent(new DragEvent(tipo, { bubbles: true, cancelable: true, dataTransfer: dados }));
        disparar(de, 'dragstart'); disparar(em, 'dragover'); disparar(em, 'drop'); }`);
    const arvore = () => js(`ponte.lerRotas().then((w) => { const ver = (p) => [p.nome, p.pastas.map(ver), p.rotas.map((r) => r.nome || r.endereco)]; return JSON.stringify(w[0].pastas.map(ver)); })`);
    const antes = await arvore();
    await soltar('Criar um livro', 'Capas');
    await pausa(200);
    assert.match(await arvore(), /"Capas",\[\],\["\/eco\?v=\{\{variableX\}\}","Criar um livro"\]/);
    await soltar('Capas', 'Minha API');
    await pausa(200);
    assert.deepStrictEqual(JSON.parse(await arvore()).map((p) => p[0]), ['Livros', 'Capas'], 'volta para o começo');
    await soltar('Criar um livro', 'Minha API');
    await soltar('Livros', 'Livros');
    await pausa(200);
    assert.deepStrictEqual(JSON.parse(await arvore()).map((p) => p[0]), ['Livros', 'Capas'], 'rota não fica fora de pasta');
    await soltar('Criar um livro', '/livros');
    await soltar('Capas', 'Livros');
    await soltar('Livros', 'Capas'); // uma pasta não entra na que está dentro dela
    await pausa(200);
    assert.strictEqual(JSON.parse(await arvore()).length, 1);
    assert.strictEqual(JSON.parse(await arvore())[0][1][0][0], 'Capas');
    assert.strictEqual(JSON.parse(await arvore())[0][2].length, JSON.parse(antes)[0][2].length);
    console.log('ok arrasta rotas e pastas');

    // Editar a pasta, também em uma aba
    assert.strictEqual((await js('ponte.lerRotas()'))[0].pastas[0].descricao, 'Rotas dos livros');
    await js("document.querySelector('#rotas .pasta [title^=Mais]').click()");
    await js("[...document.querySelectorAll('#menu button')].find((b) => b.textContent.includes('Editar')).click()");
    await ate('edita a pasta na aba', "!$('workspaces-pagina').hidden && $('workspaces-titulo').textContent === 'Editar pasta' && $('workspace-descricao').value === 'Rotas dos livros' && $('pasta-variaveis').children[0].children[0].value === 'variableX'");
    await foto('95-editar-pasta');
    await js("$('workspace-cancelar').click()");
    await ate('cancelar fecha a aba da pasta', "$('workspaces-pagina').hidden && !abaDosWorkspaces");

    // Excluir a pasta pergunta antes
    await js("document.querySelector('#rotas .pasta [title^=Mais]').click()");
    await js("[...document.querySelectorAll('#menu button')].find((b) => b.textContent.includes('Excluir')).click()");
    await ate('pergunta antes de excluir a pasta', "$('confirmacao').open && $('confirmacao-titulo').textContent === 'Excluir a pasta Livros?' && $('confirmacao').textContent.includes('1 pasta(s) e 4 rota(s)')");
    await js("$('confirmacao-ok').click()");
    await ate('exclui a pasta e fecha a aba', "document.querySelectorAll('.rota').length === 0 && $('rota-pagina').hidden && !abaDasRotas");

    // As rotas que eram de um projeto viram um workspace
    const { Rotas } = require('../principal/rotas');
    const arquivo = path.join(base, 'antigas.json');
    const cofre = { encryptString: (t) => Buffer.from(t), decryptString: (d) => d.toString(), isEncryptionAvailable: () => true };
    fs.writeFileSync(arquivo, JSON.stringify({ [loja]: Buffer.from(JSON.stringify([{ id: '1', metodo: 'GET', endereco: '/a' }])).toString('base64') }));
    const [antigo] = new Rotas(() => arquivo, cofre).ler();
    assert.deepStrictEqual([antigo.nome, antigo.pastas[0].nome, antigo.pastas[0].rotas[0].endereco], ['loja', 'Rotas', '/a']);
    console.log('ok as rotas antigas viram um workspace');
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
