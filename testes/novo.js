'use strict';
// Cria projetos pela aba, abre a página e muda as configurações. Precisa de internet.
// Uso: npm run test:novo

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, BrowserWindow } = require('electron');

const base = pastaDeTeste('phptypes-novo-');
const onde = path.join(base, 'projetos á');
const PORTA = 18480;
fs.mkdirSync(onde);
process.env.PHPTYPES_DADOS = path.join(base, 'dados');
delete process.env.PHPTYPES_SEM_NAVEGADOR;
// A biblioteca daqui, e não a publicada, que pode ser mais antiga.
process.env.COMPOSER_HOME = path.join(base, 'composer');
fs.mkdirSync(process.env.COMPOSER_HOME);
fs.writeFileSync(path.join(process.env.COMPOSER_HOME, 'config.json'), JSON.stringify({ repositories: [{
    type: 'path', url: fs.realpathSync(path.join(__dirname, '..', 'node_modules', 'tphp')), options: { symlink: false, versions: { 'websyspro/phptypes': '1.2.0' } },
}] }));
let aberturas = 0;
require('electron').shell.openExternal = async () => { aberturas++; }; // conta em vez de abrir
const limite = setTimeout(() => terminar(new Error('passou de 100 segundos')), 100_000);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const pagina = (caminho = '/', headers = {}) => new Promise((ok, erro) => http.get({ host: 'localhost', port: PORTA, path: caminho, headers }, (r) => {
    let texto = '';
    r.on('data', (d) => { texto += d; }).on('end', () => ok({ codigo: r.statusCode, texto }));
}).on('error', erro));

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo, segundos = 10) => {
        for (const fim = Date.now() + segundos * 1000; Date.now() < fim;) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(100);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText + $("saida").textContent')}`);
    };
    const foto = async (nome) => {
        await pausa(200);
        return process.env.PHPTYPES_FOTOS
            && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const preencher = (campos) => js(`for (const [nome, v] of Object.entries(${JSON.stringify(campos)})) {
            campoDe(nome).value = v;
            const alvo = campoDe(nome) instanceof RadioNodeList ? [...campoDe(nome)].find((r) => r.checked) : campoDe(nome);
            alvo.dispatchEvent(new Event('input', { bubbles: true }));
        }`);
    const abrir = async (campos) => {
        await js('tentar(abrirNovo)');
        await espera('aba do novo projeto', "ficha?.novo && fichaNaFrente() && document.querySelector('.aba.ativa').textContent === 'Novo projeto'");
        await preencher({ onde, porta: PORTA, ...campos });
    };
    const enviar = () => js("$('ficha-enviar').click()");
    const avisa = (nome, padrao, segundos) => espera(nome, `!criando && ${padrao}.test($('ficha-aviso').textContent)`, segundos);
    const doDisco = (pasta, nome) => fs.readFileSync(path.join(onde, pasta, nome), 'utf8');
    const composer = (pasta) => JSON.parse(doDisco(pasta, 'composer.json'));
    const menu = async (nome) => {
        await js(`[...$('menus').children].find(b => b.textContent === '${nome}').click()`);
        await espera(`menu ${nome}`, "!$('menu').hidden && $('menu').children.length > 0");
        const itens = await js("[...document.querySelectorAll('#menu button')].map(b => [b.querySelector('span').textContent, b.disabled])");
        await js('fecharMenu()');
        return Object.fromEntries(itens);
    };
    const rodar = async () => {
        await js('rodar()');
        await espera('F5 roda', 'projeto.servidor !== null', 15);
        await espera('F5 termina', '!projeto.rodando');
        const noPainel = await js("navegador?.pasta === projeto.pasta && !$('navegador').hidden");
        const r = await pagina();
        await js('ponte.parar()');
        return { ...r, noPainel };
    };

    // Sem projeto aberto, a aba aparece sozinha.
    await espera('tela inicial', "!!editor && !$('inicio').hidden");
    await js("$('novo-inicio').click()");
    await abrir({ nome: 'teste/minha-loja' });
    assert.ok(await js("$('inicio').hidden && !$('trabalho').hidden && $('lateral').offsetWidth === 0 && $('painel').offsetHeight === 0"));
    assert.deepStrictEqual(await js("(({ tipo, tipoComposer, namespace, licenca }) => [tipo, tipoComposer, namespace, licenca])(valoresDaFicha())"),
        ['types', 'project', 'Teste\\MinhaLoja', 'proprietary']);
    assert.match(await js("$('ficha-pasta').textContent"), /projetos á\\minha-loja$/);
    await foto('10-novo');
    await preencher({ tipoComposer: 'library' });
    assert.strictEqual(await js("campoDe('licenca').value"), 'MIT');
    await preencher({ namespace: 'Outro', nome: 'teste/2-lojas' });
    assert.strictEqual(await js("campoDe('namespace').value"), 'Outro', 'trocou o que a pessoa escreveu');
    await js('fecharFicha()');
    await espera('fechar volta para o início', "!$('inicio').hidden && $('trabalho').hidden");

    // O que não pode
    for (const [nome, campos, padrao] of [
        ['nome sem empresa', { nome: 'loja' }, '/empresa\\/projeto/'],
        ['nome que sai da pasta', { nome: 'teste/..' }, '/empresa\\/projeto/'],
        ['nome reservado do Windows', { nome: 'teste/con' }, '/Windows não aceita/'],
        ['namespace inválido', { nome: 'teste/loja', namespace: 'A B' }, '/namespace como/'],
        ['autor inválido', { nome: 'teste/loja', namespace: 'A', autor: 'Ana <ana' }, '/autor como/'],
        ['repositório inválido', { autor: '', repositorio: 'https://ana:senha@github.com/teste/loja' }, '/endereço do repositório/'],
    ]) {
        await abrir(campos);
        await enviar();
        await avisa(nome, padrao);
    }
    assert.deepStrictEqual(fs.readdirSync(onde), []);
    fs.mkdirSync(path.join(onde, 'ocupada'));
    fs.writeFileSync(path.join(onde, 'ocupada', 'meu.txt'), 'x');
    await abrir({ nome: 'teste/ocupada', repositorio: '' });
    await enviar();
    await avisa('pasta que já existe', '/Já existe/');
    assert.ok(fs.existsSync(path.join(onde, 'ocupada', 'meu.txt')));

    await abrir({ nome: 'teste/desisti' });
    await enviar();
    await espera('começou', "/Preparando/.test($('ficha-aviso').textContent)");
    await js("$('ficha-cancelar').click()");
    await avisa('cancelar', '/Cancelado/', 20);
    assert.ok(!fs.existsSync(path.join(onde, 'desisti')), 'sobrou a pasta');

    // PHP Types, project
    await js('fecharFicha()');
    await abrir({ nome: 'teste/minha-loja', descricao: 'Uma "loja"', autor: 'Ana Lima <ana@example.com>', repositorio: 'https://github.com/teste/minha-loja.git' });
    await js("$('ficha').scrollTop = 9999");
    await foto('38-novo-git');
    await enviar();
    await espera('PHP Types criado e aberto', "ficha === null && projeto?.nome === 'minha-loja' && /index\\.php$/.test(ativo)", 40);
    assert.deepStrictEqual(composer('minha-loja'), {
        name: 'teste/minha-loja', description: 'Uma "loja"', type: 'project', license: 'proprietary',
        authors: [{ name: 'Ana Lima', email: 'ana@example.com' }],
        require: { php: '>=8.1' }, 'require-dev': { 'websyspro/phptypes': '^1.2' }, scripts: { build: '@php vendor/bin/php-type --build' },
        autoload: { 'psr-4': { 'Teste\\MinhaLoja\\': 'src/' } },
    });
    assert.match(doDisco('minha-loja', 'src/Tarefa.php'), /^namespace Teste\\MinhaLoja;$/m);
    const git = (...a) => execFileSync('git', a, { cwd: path.join(onde, 'minha-loja'), encoding: 'utf8' }).trim();
    assert.deepStrictEqual([git('remote', '-v').split('\n')[0], git('symbolic-ref', '--short', 'HEAD')],
        ['origin\thttps://github.com/teste/minha-loja.git (fetch)', 'main']);
    assert.ok(fs.existsSync(path.join(onde, 'minha-loja', 'vendor', 'bin', 'php-type')));
    const loja = await rodar();
    assert.ok(loja.noPainel, 'o site não abriu no painel');
    assert.strictEqual(loja.codigo, 200);
    assert.match(loja.texto, /Tarefas: 1 por fazer/);
    assert.strictEqual(await js("$('total').textContent"), '0');
    assert.strictEqual((await menu('Executar'))['Gerar dist'], false);
    await js("rodarScript(projeto.pasta + '\\\\composer.json', 'build')");
    await espera('composer build', "/Script build terminou\\./.test($('saida').textContent) && [...document.querySelectorAll('.item')].some(i => i.dataset.caminho.endsWith('\\\\dist'))", 20);
    assert.match(doDisco('minha-loja', 'dist/src/Tarefa.php'), /namespace Teste\\MinhaLoja;/);
    assert.match(doDisco('minha-loja', 'dist/src/Tarefa.php'), /public string \$titulo/, 'a dist foi sem compilar');

    // Configurações
    const semMudar = composer('minha-loja');
    await js('tentar(abrirConfiguracoes)');
    await espera('configurações', "ficha?.novo === false && fichaNaFrente() && $('ficha-enviar').disabled");
    assert.deepStrictEqual(await js("[campoDe('nome').value, campoDe('autor').value, campoDe('namespace').readOnly, $('ficha-tipo').textContent, $('ficha-onde').offsetWidth]"),
        ['teste/minha-loja', 'Ana Lima <ana@example.com>', true, 'PHP Types, com tipos conferidos', 0]);
    await foto('37-configuracoes');
    await preencher({ descricao: 'Mudou', porta: PORTA + 1 });
    await espera('aba com mudanças', "document.querySelector('.aba.ativa.suja')?.textContent === 'Configurações do projeto'");
    await enviar();
    await avisa('salvar', '/Salvo\\. O servidor muda/');
    assert.deepStrictEqual(composer('minha-loja'), { ...semMudar, description: 'Mudou' });
    assert.deepStrictEqual(JSON.parse(doDisco('minha-loja', 'phptypes.json')), { tipos: true, servidor: { porta: PORTA + 1, tipo: 'ui', pasta: 'public' } });
    await preencher({ nome: 'teste/loja-nova' });
    await enviar();
    await avisa('trocar o nome', '/^Salvo\\.$/', 30);
    const lock = JSON.parse(doDisco('minha-loja', 'composer.lock'));
    assert.strictEqual(lock['packages-dev'].length, 1);
    await js("comandoDoComposer(projeto.pasta + '\\\\composer.json', 'validate')");
    await espera('o composer.lock acompanha o nome', "/composer\\.json is valid/.test($('saida').textContent)", 20);
    assert.ok(!/lock file is not up to date/i.test(await js("$('saida').textContent")));
    fs.writeFileSync(path.join(onde, 'minha-loja', 'composer.json'), JSON.stringify({ ...composer('minha-loja'), description: 'De fora' }, null, 4));
    await espera('acompanha o que muda no arquivo', "campoDe('descricao').value === 'De fora' && $('ficha-enviar').disabled");
    await js("abrirArquivo(projeto.pasta + '\\\\public\\\\index.php')");
    await espera('volta para o arquivo', "!fichaNaFrente() && ficha && /index/.test(document.querySelector('.aba.ativa').textContent)");
    await js('trocarAba(1)');
    await espera('Ctrl+Tab chega na aba', 'fichaNaFrente()');
    await js("$('abrir-composer').click()");
    await espera('os pacotes ficam na frente', "!fichaNaFrente() && !$('composer').hidden && document.querySelector('.aba.ativa').textContent === 'Pacotes do Composer'");
    await foto('39-aba-composer');
    await js('trocarAba(1)');
    await espera('a aba dos pacotes continua', "fichaNaFrente() && $('composer').hidden && document.querySelectorAll('.aba').length === 3 && document.querySelectorAll('.aba.ativa').length === 1");
    await js('trocarAba(-1)');
    await js("ATALHOS['ctrl+w']()");
    await espera('Ctrl+W fecha só os pacotes', "$('composer').hidden && document.querySelectorAll('.aba').length === 2 && /index/.test(document.querySelector('.aba.ativa').textContent)");

    // PHP Padrão
    await abrir({ tipo: 'php', nome: 'teste/site' });
    await enviar();
    await espera('PHP Padrão criado e aberto', "ficha === null && projeto?.nome === 'site' && /index\\.php$/.test(ativo)", 30);
    assert.ok(!('require-dev' in composer('site')) && !fs.existsSync(path.join(onde, 'site', '.git')));
    assert.deepStrictEqual(composer('site').authors, [{ name: 'Ana Lima', email: 'ana@example.com' }], 'esqueceu o autor');
    assert.match((await rodar()).texto, /Tarefas: 1 por fazer/);
    assert.ok(!fs.existsSync(path.join(onde, 'site', '.phptypes')));
    assert.strictEqual(JSON.parse(doDisco('site', 'phptypes.json')).tipos, false);
    assert.strictEqual((await menu('Executar'))['Gerar dist'], true);

    // Uma API: nada de navegador, tudo na Saída.
    await abrir({ tipo: 'types', nome: 'teste/api', alvo: 'api' });
    await enviar();
    await espera('API criada e aberta', "ficha === null && projeto?.nome === 'api' && /index\\.php$/.test(ativo)", 40);
    assert.deepStrictEqual(JSON.parse(doDisco('api', 'phptypes.json')), { tipos: true, servidor: { porta: PORTA, tipo: 'api', pasta: 'public' } });
    await js('recolherPainel(true)');
    await js('rodar()');
    await espera('F5 na API', `projeto.servidor !== null && !$('painel').classList.contains('recolhido') && $('saida').textContent.includes('A API está em http://localhost:${PORTA}')`, 15);
    assert.ok(await js("navegador === null && $('navegador').hidden"), 'a API abriu o painel');
    assert.strictEqual(aberturas, 0, 'abriu o navegador');
    assert.deepStrictEqual(JSON.parse((await pagina('/tarefas')).texto)[0], { titulo: 'Criar a API', feita: true });
    assert.strictEqual((await pagina('/nada')).codigo, 404);
    assert.ok(!(await pagina('/', { 'Sec-Fetch-Dest': 'document' })).texto.includes('__phptypes'));
    await espera('os acessos aparecem na Saída', "/\\[200\\]: GET \\/tarefas/.test($('saida').textContent) && /\\[404\\]: GET \\/nada/.test($('saida').textContent)");
    await foto('40-api');
    const mudar = (de, para) => js(`(async () => { const a = abertos.get(ativo); a.modelo.setValue(a.modelo.getValue().replace(${JSON.stringify(de)}, ${JSON.stringify(para)})); await salvar(a); })()`);
    await mudar('está no ar', 'mudou');
    await espera('hot reload na Saída', "/A API já usa as mudanças/.test($('saida').textContent)");
    assert.match((await pagina('/')).texto, /A API mudou/);
    await mudar("'Criar a API'", '12');
    await espera('erro na Saída', "/a API continua com a versão anterior/.test($('saida').textContent) && /index\\.php:\\d+:/.test($('saida').textContent)");
    assert.match((await pagina('/')).texto, /A API mudou/);
    await js('ponte.parar()');
    await espera('para a API', 'projeto.servidor === null');

    // As bibliotecas
    for (const tipo of ['types', 'php']) {
        await abrir({ tipo, tipoComposer: 'library', nome: `teste/lib-${tipo}` });
        await enviar();
        await espera(`library ${tipo}`, `ficha === null && projeto?.nome === 'lib-${tipo}' && /Saudacao\\.php$/.test(ativo)`, 40);
        assert.strictEqual(composer(`lib-${tipo}`).license, 'MIT');
    }
    await js("abrirPasta(" + JSON.stringify(path.join(onde, 'lib-types')) + ")");
    await espera('abre a library', "projeto.nome === 'lib-types'");
    await js('gerarDist()');
    await espera('a library compila', "/está pronta/.test($('recados').textContent)");
    assert.match(doDisco('lib-types', 'dist/src/Saudacao.php'), /namespace Teste\\LibTypes;/);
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
