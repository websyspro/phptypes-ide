'use strict';
// Publica um pacote na pasta e em um repositório Git local, e instala em outro projeto. Uso: npm run test:publicar

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const pastaDeTeste = require('./preparar');
const { app, BrowserWindow } = require('electron');
const { Publicador } = require('../principal/publicar');

const base = pastaDeTeste('phptypes-publicar-');
const pasta = path.join(base, 'biblioteca á (1)');
const zips = path.join(base, 'pacotes');
const remoto = path.join(base, 'remoto.git');
const gravar = (nome, texto) => {
    fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    fs.writeFileSync(path.join(pasta, nome), texto);
};
gravar('composer.json', '{\n  "require": {\n    "php": ">=8.1"\n  },\n  "autoload": {\n    "psr-4": {\n      "Biblioteca\\\\": "src/"\n    }\n  }\n}\n');
const LIVRO = '<?php\n\nnamespace Biblioteca;\n\nclass Livro\n{\n    public function __construct(public $titulo: string) {}\n\n    public function outros(): Livro[] { return [$this]; }\n}\n';
gravar('src/Livro.tphp', LIVRO);
gravar('vendor/x/y.php', '<?php');
gravar('.env', 'SENHA=1');
gravar('public/estilo.css', 'h1 {}');
gravar('tphp.json', '{}');
// Tudo que o Git faz fica nesta pasta: outra configuração, e o "GitHub" é um repositório local.
Object.assign(process.env, {
    PHPTYPES_DADOS: path.join(base, 'dados'), PHPTYPES_SEM_NAVEGADOR: '1',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(base, 'gitconfig'), GIT_CEILING_DIRECTORIES: base,
});
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `[user]\n\tname = Teste\n\temail = teste@example.com\n[url "${remoto.replace(/\\/g, '/')}"]\n\tinsteadOf = https://github.com/teste/biblioteca\n`);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', cwd: pasta, stdio: ['ignore', 'pipe', 'pipe'] });
execFileSync('git', ['init', '--quiet', '--bare', remoto]);
process.argv.push(pasta);
const limite = setTimeout(() => terminar(new Error('passou de 100 segundos')), 100_000);
require('../principal/main.js');

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const ler = () => JSON.parse(fs.readFileSync(path.join(pasta, 'composer.json'), 'utf8'));

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo, segundos = 15) => {
        for (let i = 0; i < segundos * 10; i++) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(100);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("$('pub-aviso').textContent + ' | ' + $('recados').textContent + ' | ' + $('saida').textContent")}`);
    };
    const foto = async (nome) => {
        await pausa(200);
        return process.env.PHPTYPES_FOTOS && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const abrir = async () => {
        await js("$('recados').replaceChildren(); $('abrir-publicar').click()");
        await espera('aba abre', "pacoteNaFrente() && document.querySelector('.aba.ativa').textContent === 'Publicar pacote'");
    };
    const preencher = (campos) => js(`for (const [id, v] of Object.entries(${JSON.stringify(campos)})) { $(id).value = v; $(id).dispatchEvent(new Event('input', { bubbles: true })); } 0`);
    const enviar = () => js("$('pub-enviar').click()");
    const destino = (d) => js(`$('publicar').querySelector('[value=${d}]').click()`);
    const avisa = (nome, padrao) => espera(nome, `!publicando && ${padrao}.test($('pub-aviso').textContent)`);

    await espera('projeto aberto', "document.querySelector('.item') && !$('abrir-composer').hidden");
    await js("$('abrir-composer').click()");
    await pausa(300);
    await foto('18-composer-publicar');

    // Gerar dist
    const noDist = (nome = '') => path.join(pasta, 'dist', nome);
    const tudo = () => fs.readdirSync(noDist(), { recursive: true }).filter((n) => fs.statSync(noDist(n)).isFile()).map((n) => n.replaceAll('\\', '/')).sort();
    const gerar = async (nome, padrao) => {
        await js("$('recados').replaceChildren(); [...document.querySelectorAll('button')].find(b => b.textContent === 'Executar').click()");
        await espera('menu Executar', "[...document.querySelectorAll('#menu button')].some(b => b.textContent === 'Gerar dist')");
        await js("[...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Gerar dist').click()");
        await espera(nome, `${padrao}.test($('recados').textContent)`);
    };
    gravar('dist/meu.js', 'x');
    await gerar('dist de outra ferramenta fica como está', '/não foi feita pelo php-type/');
    assert.deepStrictEqual(tudo(), ['meu.js']);
    fs.rmSync(noDist(), { recursive: true });
    gravar('src/Livro.tphp', LIVRO.replace('[$this]', "['x']"));
    await gerar('com erro, não gera a dist', '/a dist não foi gerada/');
    assert.ok(!fs.existsSync(noDist()));
    gravar('src/Livro.tphp', LIVRO);
    await gerar('gera a dist', '/está pronta/');
    const doPacote = ['.gitignore', '.registro.json', 'composer.json', 'public/estilo.css', 'src/Livro.php'];
    assert.deepStrictEqual(tudo(), doPacote);
    await foto('36-dist');
    // Uma dist de quando o vendor ainda ia junto
    const registro = JSON.parse(fs.readFileSync(noDist('.registro.json'), 'utf8'));
    gravar('dist/.registro.json', JSON.stringify({ ...registro, 'vendor\\x\\y.php': '1 1' }));
    gravar('dist/vendor/x/y.php', '<?php');
    gravar('dist/meu.txt', 'x');
    gravar('dist/src/Livro.php', 'mexido');
    const semTipo = fs.readFileSync(path.join(pasta, 'composer.json'), 'utf8');
    gravar('composer.json', semTipo.replace('{', '{\n  "type": "project",'));
    await gerar('um site também fica sem o vendor', '/está pronta/');
    assert.deepStrictEqual(tudo(), [...doPacote, 'meu.txt'].sort());
    assert.ok(!fs.existsSync(noDist('vendor')));
    assert.match(fs.readFileSync(noDist('src/Livro.php'), 'utf8'), /class Livro/);
    gravar('composer.json', semTipo);
    assert.ok(!(await js('ponte.todosOsArquivos()')).arquivos.some((a) => a.relativo.startsWith('dist/')), 'a pesquisa mostra a dist');

    // Pasta de pacotes
    await abrir();
    assert.strictEqual(await js("destinoEscolhido() + $('pub-versao').value + $('pub-pasta').value"), `zip1.0.0${zips}`);
    await preencher({ 'pub-nome': 'Nome Ruim', 'pub-descricao': 'Livros' });
    await enviar();
    await avisa('nome inválido', '/empresa.pacote/');
    gravar('src/Livro.tphp', LIVRO.replace('[$this]', "['x']"));
    await preencher({ 'pub-nome': 'phptypes-teste/biblioteca' });
    await enviar();
    await espera('com erro de tipo, nada é publicado', "!publicando && pacoteNaFrente() && /Nada foi publicado/.test($('pub-aviso').textContent) && /1/.test($('resumo').textContent)");
    assert.ok(!fs.existsSync(zips) && !('name' in ler()));
    gravar('src/Livro.tphp', LIVRO);
    await abrir();
    await preencher({ 'pub-nome': 'phptypes-teste/biblioteca', 'pub-descricao': 'Livros e estantes' });
    await foto('19-publicar-zip');
    await js("$('abrir-composer').click()");
    await espera('os pacotes ficam na frente', "!pacoteNaFrente() && !$('composer').hidden && document.querySelectorAll('.aba.ativa').length === 1");
    await abrir();
    assert.strictEqual(await js("$('pub-nome').value + $('pub-descricao').value"), 'phptypes-teste/bibliotecaLivros e estantes', 'perdeu o que a pessoa escreveu');
    await enviar();
    await espera('publica o zip', "pacote === null && !pacoteNaFrente() && /1.0.0 está pronto/.test($('recados').textContent)");
    await foto('20-publicado');
    await js("window.copiado = null; navigator.clipboard.writeText = async (t) => { copiado = t; }; 0");
    assert.strictEqual(await js("navigator.permissions.query({ name: 'clipboard-write' }).then(p => p.state)"), 'granted');
    await js("[...document.querySelectorAll('.recado button')].find(b => b.textContent === 'Copiar comandos').click()");
    await espera('copia os comandos', "/^composer config .+\\ncomposer require phptypes-teste.biblioteca$/.test(copiado)");
    assert.ok(!('version' in ler()), 'a versão não fica no projeto');
    assert.match(fs.readFileSync(path.join(pasta, 'composer.json'), 'utf8'), /^\{\n {2}"name": "phptypes-teste\/biblioteca",\n/);
    await abrir();
    assert.strictEqual(await js("$('pub-versao').value + $('pub-ultima').textContent"), '1.0.1A última é a 1.0.0');
    await preencher({ 'pub-versao': '1.0.0' });
    await enviar();
    await avisa('versão repetida', '/já existe/');

    // Os comandos que a tela ensina funcionam em outro projeto.
    const loja = path.join(base, 'loja');
    fs.mkdirSync(loja);
    fs.writeFileSync(path.join(loja, 'composer.json'), '{"repositories": {"packagist.org": false}}');
    const { atual: php } = await js('ponte.phps()');
    const phar = new (require('../principal/composer').Composer)('', fetch, () => {}).phar();
    const composer = (...a) => execFileSync(php.caminho, ['-d', 'display_startup_errors=0', phar, '--no-interaction', ...a], { cwd: loja, stdio: 'pipe' });
    composer('config', 'repositories.meus-pacotes', 'artifact', zips.replace(/\\/g, '/'));
    composer('require', 'phptypes-teste/biblioteca');
    const instalado = path.join(loja, 'vendor', 'phptypes-teste', 'biblioteca');
    assert.deepStrictEqual(fs.readdirSync(instalado).sort(), ['composer.json', 'public', 'src']); // sem .env e vendor
    assert.deepStrictEqual([fs.readdirSync(path.join(instalado, 'src')), fs.readdirSync(path.join(pasta, 'src'))], [['Livro.php'], ['Livro.tphp']]);
    fs.writeFileSync(path.join(loja, 'i.php'), "<?php require 'vendor/autoload.php'; echo (new Biblioteca\\Livro('Iracema'))->outros()[0]->titulo;");
    assert.strictEqual(execFileSync(php.caminho, ['-d', 'display_startup_errors=0', 'i.php'], { cwd: loja, encoding: 'utf8' }).trim().split('\n').pop(), 'Iracema');
    console.log('ok outro projeto instala e usa');

    // Packagist: a pasta ainda não tem Git.
    await destino('packagist');
    assert.strictEqual(await js("$('pub-aviso').textContent"), '');
    await foto('21-publicar-packagist');
    await preencher({ 'pub-versao': '1.0.0', 'pub-repositorio': 'ext::calc.exe' });
    await enviar();
    await avisa('endereço inválido', '/endereço do repositório/');
    assert.ok(!fs.existsSync(path.join(pasta, '.git')));
    await preencher({ 'pub-repositorio': 'https://github.com/teste/biblioteca' });
    await enviar();
    await avisa('.env não sai da máquina', '/\\.env pode ter senhas/');
    assert.strictEqual(execFileSync('git', ['-C', remoto, 'for-each-ref'], { encoding: 'utf8' }), '');
    fs.writeFileSync(path.join(pasta, '.gitignore'), '/vendor/\n.env\n');
    gravar('src/Livro.php', '<?php // gerado ao lado, como antes');
    git('add', 'src/Livro.php'); // de uma versão publicada antes da dist
    git('commit', '-qm', 'antiga');
    await enviar();
    await espera('envia ao repositório', "pacote === null && !pacoteNaFrente() && /Falta cadastrar|Não consegui consultar/.test($('recados').textContent)");
    const noRemoto = (...a) => execFileSync('git', ['-C', remoto, ...a], { encoding: 'utf8' }).trim();
    const enviados = (ref) => noRemoto('ls-tree', '-r', '--name-only', ref).split('\n');
    assert.deepStrictEqual(enviados('main'), ['.gitignore', 'composer.json', 'public/estilo.css', 'src/Livro.tphp', 'tphp.json']);
    assert.deepStrictEqual(enviados('v1.0.0'), ['composer.json', 'public/estilo.css', 'src/Livro.php']);
    assert.match(noRemoto('show', 'v1.0.0:src/Livro.php'), /class Livro/);
    assert.strictEqual(noRemoto('rev-parse', 'v1.0.0^{commit}^'), noRemoto('rev-parse', 'main'));
    assert.match(fs.readFileSync(path.join(pasta, 'src', 'Livro.php'), 'utf8'), /como antes/, 'apagou da pasta');
    console.log('ok só o que deve ir foi enviado');

    // Segunda versão: agora há histórico.
    gravar('src/Livro.tphp', LIVRO + '\n// nova\n');
    await abrir();
    assert.match(await js("[destinoEscolhido(), $('pub-versao').value, $('pub-origem').textContent, $('pub-mudancas').textContent].join(' | ')"),
        /^packagist \| 1\.0\.1 \| https:\/\/github\.com\/teste\/biblioteca \| 1 arquivo mudou.*Livro\.tphp/);
    await foto('22-segunda-versao');

    // Alguém enviou outra coisa antes: nada é sobrescrito, e dá para tentar de novo.
    const outro = path.join(base, 'outro');
    execFileSync('git', ['clone', '--quiet', '-b', 'main', remoto, outro], { stdio: 'pipe' });
    fs.writeFileSync(path.join(outro, 'novo.txt'), 'x');
    for (const a of [['add', '.'], ['commit', '-qm', 'outro'], ['push', '-q']]) {
        execFileSync('git', ['-C', outro, ...a], { stdio: 'pipe' });
    }
    await enviar();
    await avisa('repositório à frente', '/git pull/');
    assert.strictEqual(git('tag').trim(), 'v1.0.0');
    git('pull', '--quiet', '--rebase');
    await enviar();
    await espera('segunda versão', "pacote === null && !pacoteNaFrente() && /1.0.1 foi enviado/.test($('recados').textContent)");
    assert.match(execFileSync('git', ['-C', remoto, 'tag'], { encoding: 'utf8' }), /v1\.0\.1/);
    assert.strictEqual(git('status', '--porcelain').trim(), '?? src/Livro.php');
    assert.ok(!enviados('main').includes('src/Livro.php') && enviados('v1.0.1').includes('src/Livro.php'));

    // O Composer instala da tag, como faria com o Packagist.
    const cliente = path.join(base, 'cliente');
    fs.mkdirSync(cliente);
    fs.writeFileSync(path.join(cliente, 'composer.json'), JSON.stringify({
        repositories: [{ type: 'vcs', url: remoto.replace(/\\/g, '/') }, { 'packagist.org': false }],
    }));
    execFileSync(php.caminho, ['-d', 'display_startup_errors=0', phar, '--no-interaction', 'require', 'phptypes-teste/biblioteca:^1.0'], { cwd: cliente, stdio: 'pipe' });
    fs.copyFileSync(path.join(loja, 'i.php'), path.join(cliente, 'i.php'));
    assert.strictEqual(execFileSync(php.caminho, ['-d', 'display_startup_errors=0', 'i.php'], { cwd: cliente, encoding: 'utf8' }).trim().split('\n').pop(), 'Iracema');
    console.log('ok o Composer instala da tag');

    // Nome que já é de outro repositório no Packagist.
    const respostas = (r) => new Publicador(null, async () => r, () => {}, () => {});
    const doOutro = new Response(JSON.stringify({ packages: { 'a/b': [{ source: { url: 'https://github.com/a/b.git' } }] } }));
    await assert.rejects(respostas(doOutro).conferirGit(pasta, { nome: 'a/b', versao: '9.0.0' }), /Já existe um a\/b/);
    const mesmo = new Response(JSON.stringify({ packages: { 'a/b': [{ source: { url: 'https://github.com/Teste/biblioteca.git' } }] } }));
    assert.strictEqual((await respostas(mesmo).conferirGit(pasta, { nome: 'a/b', versao: '9.0.0' })).tag, 'v9.0.0');
    console.log('ok confere o dono do nome');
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
