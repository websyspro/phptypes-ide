'use strict';
// A aba Publicar projeto, as chaves, o .env e os passos do GitHub Actions que não precisam de uma hospedagem.
// Uso: npm run test:site

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const pastaDeTeste = require('./preparar');
const { app, clipboard, dialog, net } = require('electron');
const { lerEnv, escreverEnv } = require('../principal/env');
const { escreverActions } = require('../principal/actions');
const { acharGit } = require('../principal/publicar');

/** O git.exe fica em cmd ou em mingw64/bin, dentro da pasta do Git. */
const doGit = (...nomes) => [2, 3].map((n) => path.join(acharGit(), ...Array(n).fill('..'), ...nomes)).find((c) => fs.existsSync(c));

const base = pastaDeTeste('phptypes-site-');
const pasta = path.join(base, 'meu site');
const arquivos = {
    'composer.json': '{ "require-dev": { "websyspro/phptypes": "^1.0" } }\n',
    'public/index.tphp': '<?php\n\necho "oi";\n',
    '.gitignore': '/vendor/\n.env\n',
    '.env': 'APP_NAME="Meu site" # nome\nDB_PASSWORD=segredo\n',
};
for (const [nome, texto] of Object.entries(arquivos)) {
    fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    fs.writeFileSync(path.join(pasta, nome), texto);
}
// Um GitHub de mentira: o envio vai para uma pasta, e o login é falso.
const remoto = path.join(base, 'remoto.git');
fs.writeFileSync(path.join(base, 'gitconfig'), `[user]\n\tname = Teste\n\temail = teste@example.com\n[credential]\n\thelper = "!f() { echo username=x; echo password=login-falso; }; f"\n`
    + `[url "file:///${remoto.replaceAll('\\', '/')}"]\n\tinsteadOf = https://github.com/teste/meu-site.git\n`);
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' });
execFileSync(acharGit(), ['init', '--quiet', '--bare', '--initial-branch=principal', remoto]);
const noRemoto = (...a) => execFileSync(acharGit(), ['-C', remoto, '-c', 'core.quotepath=false', ...a], { encoding: 'utf8' });
const github = { codigo: 200, pedidos: [], secrets: {} };
const buscarDeVerdade = net.fetch;
net.fetch = async (endereco, opcoes) => {
    if (!endereco.startsWith('https://api.github.com/')) {
        return buscarDeVerdade.call(net, endereco, opcoes);
    }
    assert.strictEqual(opcoes.headers.Authorization, 'Bearer login-falso');
    github.pedidos.push(`${opcoes.method} ${endereco.slice(23)}`);
    if (opcoes.method === 'PUT') {
        github.secrets[endereco.split('/').pop()] = JSON.parse(opcoes.body).encrypted_value;
    }
    return new Response(github.codigo === 200 ? JSON.stringify({ key: github.publica, key_id: '1' }) : '{}', { status: github.codigo });
};

const git = (...a) => execFileSync(acharGit(), ['-C', pasta, ...a], { encoding: 'utf8' });
git('init', '--quiet', '--initial-branch=principal');
git('remote', 'add', 'origin', 'https://github.com/teste/meu-site.git');

process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
process.argv.push(pasta);
let resposta = 1; // da caixa de trocar o certificado
let perguntas = 0;
let pergunta;
dialog.showMessageBox = async (_, opcoes) => { perguntas++; pergunta = opcoes; return { response: resposta }; };
// Os testes não mexem na área de transferência da pessoa.
let copiado = '';
clipboard.writeText = (texto) => { copiado = texto; };
clipboard.readText = () => copiado;
clipboard.clear = () => { copiado = ''; };

function conferirEnv() {
    const variaveis = [['A', 'x'], ['B', 'espaço # e "aspas" $HOME \\n'], ['C', ''], ['D', 'l1\nl2'], ['E', "d'água"]].map(([nome, valor]) => ({ nome, valor }));
    assert.deepStrictEqual(lerEnv(escreverEnv(variaveis)), variaveis);
    assert.deepStrictEqual(lerEnv("\ufeff# c\r\nexport X = 1 # oi\r\nY=a#b\r\n\r\nZ=\r\nW='q $1'\r\n").map((v) => [v.nome, v.valor]),
        [['X', '1'], ['Y', 'a#b'], ['Z', ''], ['W', 'q $1']]);
    console.log('ok .env');
}

/** Os comandos de um passo do Actions, como o GitHub os entrega ao bash. */
function passo(texto, nome) {
    const linhas = texto.split('\n');
    const inicio = linhas.findIndex((l, i) => l === '        run: |' && linhas.slice(0, i).findLast((a) => a.startsWith('      - ')) === `      - name: ${nome}`);
    assert.ok(inicio > 0, nome);
    const resto = linhas.slice(inicio + 1);
    const fim = resto.findIndex((l) => l !== '' && !l.startsWith('          '));
    return resto.slice(0, fim < 0 ? undefined : fim).map((l) => l.slice(10)).join('\n');
}

/** O ssh daqui roda o comando nesta máquina: a "hospedagem" é uma pasta. */
function conferirPassos() {
    const bash = doGit('bin', 'bash.exe');
    const casa = path.join(base, 'casa');
    const rodar = (comandos, cwd, env) => {
        const r = spawnSync(bash, ['-e', '-c', `ssh() { shift; (cd ~; bash -c "$*"); }\ncurl() { eval "$CURL"; }\n${comandos}`], { cwd, encoding: 'utf8', env: { ...process.env, HOME: casa, ...env } });
        return { codigo: r.status, texto: r.stdout + r.stderr };
    };
    const texto = escreverActions({ ramo: 'main', php: '8.3', site: 'https://meusite.com.br', publica: 'public', comTipos: true });
    const la = path.join(casa, 'domains', 'meu.com', 'public_html');
    fs.mkdirSync(la, { recursive: true });

    const env = 'A=1\nB="x $Y"';
    assert.strictEqual(rodar(passo(texto, 'Preparar o .env e o .htaccess'), la, { ENV_FILE: env }).codigo, 0);
    assert.strictEqual(fs.readFileSync(path.join(la, '.env'), 'utf8'), `${env}\n`);
    assert.match(fs.readFileSync(path.join(la, '.htaccess'), 'utf8'), /^RewriteEngine On\n[^]*\nRewriteRule \^\(\.\*\)\$ public\/\$1 \[L\]\n$/);

    const conferirPasta = (DEPLOY_PATH) => rodar(passo(texto, 'Conferir a pasta do site'), base, { DEPLOY_PATH });
    const ocupada = conferirPasta('domains/meu.com/public_html');
    assert.deepStrictEqual([ocupada.codigo, fs.existsSync(path.join(la, '.phptypes-deploy'))], [1, false], ocupada.texto);
    assert.match(ocupada.texto, /::error::A pasta já tem outros arquivos/);
    ['.env', '.htaccess'].forEach((n) => fs.rmSync(path.join(la, n)));
    fs.writeFileSync(path.join(la, 'default.php'), '');
    assert.strictEqual(conferirPasta('domains/meu.com/public_html').codigo, 0);
    fs.writeFileSync(path.join(la, 'index.php'), '');
    assert.strictEqual(conferirPasta('domains/meu.com/public_html').codigo, 0, 'a segunda publicação não passou');
    assert.match(conferirPasta('nada').texto, /::error::A pasta do DEPLOY_PATH não existe/);
    assert.match(conferirPasta('.').texto, /::error::O DEPLOY_PATH é a pasta da conta/);

    const conferirSite = (CURL) => rodar(passo(texto, 'Conferir o site'), base, { CURL, ENV_FILE: env, DEPLOY_PATH: 'domains/meu.com/public_html', SITE: 'https://meusite.com.br' });
    const certo = conferirSite('case "$*" in *.env) echo nada;; *) printf 200;; esac');
    assert.deepStrictEqual([certo.codigo, /::/.test(certo.texto)], [0, false], certo.texto);
    assert.match(conferirSite('case "$*" in *.env) echo nada;; *) printf 000; return 6;; esac').texto, /::warning::/);
    fs.writeFileSync(path.join(la, '.env'), env);
    const aberto = conferirSite('case "$*" in *.env) echo A=1;; *) printf 200;; esac');
    assert.deepStrictEqual([aberto.codigo, fs.existsSync(path.join(la, '.env'))], [1, false], aberto.texto);
    assert.match(rodar(passo(texto, 'Configurar SSH'), base, { SSH_PRIVATE_KEY: 'x', SSH_HOST: '' }).texto, /Falta o secret SSH_HOST/);
    for (const nome of ['Gerar os .php', 'Enviar arquivos (rsync)']) {
        assert.strictEqual(spawnSync(bash, ['-n', '-c', passo(texto, nome)]).status, 0, nome);
    }
    const simples = escreverActions({ ramo: 'main', php: '8.3', site: '', publica: '', comTipos: false });
    assert.ok(!/Gerar os \.php|Conferir o site|: dist/.test(simples) && /vendor\|storage/.test(simples));
    console.log('ok passos do Actions');
}

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const espera = async (nome, codigo) => {
        for (const fim = Date.now() + 10_000; Date.now() < fim;) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await new Promise((r) => setTimeout(r, 60));
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("$('site-aviso').textContent + document.body.innerText")}`);
    };
    const foto = async (nome) => {
        await new Promise((r) => setTimeout(r, 200));
        return process.env.PHPTYPES_FOTOS && fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG());
    };
    const preencher = (campos) => js(`for (const [nome, v] of Object.entries(${JSON.stringify(campos)})) {
        campoDoSite(nome).value = v;
        campoDoSite(nome).dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    const salvar = () => js("$('site-enviar').click()");
    const avisa = (nome, padrao) => espera(nome, `${padrao}.test($('site-aviso').textContent)`);
    const secrets = "[...$('site-secrets').children].map((b) => b.textContent + (b.disabled ? '-' : '')).join()";

    await espera('abre', '!!editor && projeto !== null');
    await js("[...$('menus').children].find((b) => b.textContent === 'Executar').click()");
    await espera('menu', "[...$('menu').children].some((b) => b.textContent.startsWith('Publicar projeto'))");
    await js("[...$('menu').children].find((b) => b.textContent.startsWith('Publicar projeto')).click()");
    await espera('aba', "siteNaFrente() && document.querySelector('.aba.ativa').textContent === 'Publicar projeto'");
    assert.match(await js("$('site-aviso').textContent"), /vieram do \.env/);
    assert.deepStrictEqual(await js("[$('site-publica').disabled, $('site-privada').disabled, document.querySelectorAll('.variavel.fixa').length, valoresDoSite().variaveis]"),
        [true, true, 0, [{ nome: 'APP_NAME', valor: 'Meu site' }, { nome: 'DB_PASSWORD', valor: 'segredo' }]]);
    assert.strictEqual(await js("document.querySelectorAll('.variavel input')[3].type"), 'password');
    assert.strictEqual(await js(secrets), 'SSH_PRIVATE_KEY-,SSH_HOST-,SSH_PORT-,SSH_USER-,DEPLOY_PATH-,ENV_FILE-');
    await foto('50-site');

    // O certificado
    await js("$('site-gerar').click()");
    await espera('certificado', "!$('site-publica').disabled && $('site-variaveis').firstChild.classList.contains('fixa')");
    await js("$('site-publica').click()");
    await avisa('copia a pública', '/pública copiada/');
    const publica = copiado;
    assert.match(publica, /^ssh-ed25519 AAAA\S+ phptypes-meu-site$/);
    await js("$('site-privada').click()");
    await avisa('copia a privada', '/privada copiada/');
    fs.writeFileSync(path.join(base, 'id'), copiado);
    // O ssh-keygen do Git lê a chave, e a pública confere.
    const keygen = doGit('usr', 'bin', 'ssh-keygen.exe');
    assert.strictEqual(execFileSync(keygen, ['-y', '-P', '', '-f', path.join(base, 'id')], { encoding: 'utf8' }).split(' ')[1].trim(), publica.split(' ')[1]);
    const privada = copiado;
    await js("$('site-gerar').click()");
    await espera('pergunta antes de trocar', 'true');
    await new Promise((r) => setTimeout(r, 200));
    await js("$('site-publica').click()");
    await avisa('mantém a chave', '/pública copiada/');
    assert.deepStrictEqual([perguntas, copiado], [1, publica]);

    // O que não pode
    const certos = { servidor: '203.0.113.7', usuario: 'u123', pasta: '/home/u123/domains/meu.com/public_html/', endereco: 'https://meu.com/' };
    for (const [campo, valor, padrao] of [
        ['servidor', 'ssh://x', '/O servidor é/'], ['usuario', 'a b', '/usuário/'], ['pasta', '/home/u123', '/pasta do site/'], ['pasta', '~', '/pasta do site/'],
        ['pasta', '/home/u123/../x', '/pasta do site/'], ['pasta', '/', '/pasta do site/'], ['endereco', 'meu.com', '/endereço do site/'],
    ]) {
        await preencher({ ...certos, [campo]: valor });
        await salvar();
        await avisa(`recusa ${campo} ${valor}`, padrao);
    }
    const arquivo = path.join(pasta, '.github', 'workflows', 'publicar.yml');
    assert.ok(!fs.existsSync(arquivo));
    await preencher({ ...certos, hospedagem: 'hostgator' });
    assert.deepStrictEqual(await js("[campoDoSite('porta').value, $('site-comando').textContent.includes('~/public_html/*/')]"), ['2222', true]);
    await preencher({ hospedagem: 'hostinger' });
    const nova = (nome) => js(`(() => { $('site-adicionar').click(); const c = document.querySelector('.variavel:last-child input'); c.value = '${nome}'; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await nova('SSH_PRIVATE_KEY');
    await salvar();
    await avisa('a chave não entra no .env', '/só do GitHub/');
    await js("document.querySelector('.variavel:last-child button:last-child').click()");

    // Salvar
    await salvar();
    await avisa('salva', '/^Salvo/');
    const texto = fs.readFileSync(arquivo, 'utf8');
    assert.match(texto, /branches: \['principal'\][^]*php-version: '8\.3'[^]*php-type --build[^]*SITE: 'https:\/\/meu\.com'/);
    assert.ok(!/203\.0\.113\.7|u123|segredo/.test(texto), 'dados da hospedagem no arquivo do Git');
    const guardado = fs.readFileSync(path.join(base, 'dados', 'sites.json'), 'utf8');
    assert.ok(!/segredo|203\.0|OPENSSH/.test(guardado) && !guardado.includes(Buffer.from('segredo').toString('base64').slice(0, 8)));
    assert.strictEqual(await js(secrets), 'SSH_PRIVATE_KEY,SSH_HOST,SSH_PORT,SSH_USER,DEPLOY_PATH,ENV_FILE');
    for (const [i, valor] of [privada, '203.0.113.7', '65002', 'u123', '/home/u123/domains/meu.com/public_html', 'APP_NAME="Meu site"\nDB_PASSWORD=segredo\n'].entries()) {
        await js(`$('site-secrets').children[${i}].click()`);
        await new Promise((r) => setTimeout(r, 60));
        assert.strictEqual(copiado, valor);
    }
    assert.strictEqual(await js('enderecoDosSecrets()'), 'https://github.com/teste/meu-site/settings/secrets/actions');
    await foto('51-site-salvo');
    await js("$('site').scrollTop = 9999");
    await foto('52-site-fim');

    // A aba convive com as outras
    await js("abrirArquivo(projeto.pasta + '\\\\public\\\\index.tphp')");
    await espera('o arquivo fica na frente', "!siteNaFrente() && document.querySelectorAll('.aba').length === 2");
    await js('tentar(abrirConfiguracoes)');
    await espera('configurações na frente', 'fichaNaFrente() && !siteNaFrente()');
    await js('tentar(abrirPublicarSite)');
    await espera('volta para o site', "siteNaFrente() && !fichaNaFrente() && document.querySelectorAll('.aba.ativa').length === 1");
    await js("$('abrir-composer').click()");
    await espera('os pacotes na frente', "!siteNaFrente() && !$('composer').hidden");
    await js('mostrarSite(true)');
    await preencher({ usuario: 'outro' });
    await espera('aba com mudanças', "document.querySelector('.aba.ativa.suja')?.textContent === 'Publicar projeto' && $('site-secrets').children[1].disabled");
    resposta = 2; // cancelar
    await js("ATALHOS['ctrl+w']()");
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(await js('site !== null'));
    resposta = 1; // não salvar
    await js("ATALHOS['ctrl+w']()");
    await espera('fecha', "site === null && $('site').hidden && $('site-variaveis').children.length === 0");
    await js('tentar(abrirPublicarSite)');
    await espera('lembra o que foi salvo', "siteNaFrente() && campoDoSite('usuario').value === 'u123' && $('site-enviar').disabled && site.temChave");
    resposta = 0; // trocar
    await js("$('site-gerar').click()");
    await avisa('troca o certificado', '/Certificado gerado/');
    await js("$('site-publica').click()");
    await avisa('chave nova', '/pública copiada/');
    assert.notStrictEqual(copiado, publica);

    await conferirPublicacao({ js, avisa, foto, preencher });

    fs.writeFileSync(arquivo, 'name: meu\n');
    await preencher({ php: '8.4' });
    await salvar();
    await avisa('não troca um arquivo da pessoa', '/não foi feito pela IDE/');
    assert.strictEqual(fs.readFileSync(arquivo, 'utf8'), 'name: meu\n');
}

/** Salvar e publicar, com o GitHub de mentira. */
async function conferirPublicacao({ js, avisa, foto, preencher }) {
    const publicar = () => js("$('site-publicar').click()");
    const php = await js('ponte.phps().then((r) => r.atual.caminho)');
    const sodium = (codigo, entrada = '') => execFileSync(php, ['-n', '-d', `extension_dir=${path.join(path.dirname(php), 'ext')}`, '-d', 'extension=sodium', '-r', codigo], { encoding: 'utf8', input: entrada });
    const par = sodium('echo base64_encode(sodium_crypto_box_keypair());');
    github.publica = sodium('echo base64_encode(sodium_crypto_box_publickey(base64_decode(stream_get_contents(STDIN))));', par);
    const abrir = (nome) => sodium('[$v, $p] = json_decode(stream_get_contents(STDIN)); echo sodium_crypto_box_seal_open(base64_decode($v), base64_decode($p));', JSON.stringify([github.secrets[nome], par]));
    assert.strictEqual(fs.readFileSync(path.join(pasta, '.gitignore'), 'utf8'), '/vendor/\n.env\n.env.*\n!.env.example\n');

    // Um .env que já está no Git
    git('add', '--force', '.env');
    await publicar();
    await avisa('para se o .env está no Git', '/\\.env já está no Git, e nada foi enviado/');
    git('rm', '--quiet', '--cached', '.env');
    fs.writeFileSync(path.join(pasta, 'servidor.pem'), 'x');
    await publicar();
    await avisa('para em um arquivo com segredo', '/servidor\\.pem pode ter senhas/');
    fs.rmSync(path.join(pasta, 'servidor.pem'));
    fs.writeFileSync(path.join(pasta, '.env.production'), 'X=1\n');
    fs.writeFileSync(path.join(pasta, '.env.example'), 'X=\n');
    fs.writeFileSync(path.join(pasta, 'public', 'index.php'), 'gerado');

    resposta = 1; // cancelar
    await publicar();
    await avisa('cancelar', '/Nada foi enviado/');
    assert.match(pergunta.message, /teste\/meu-site/);
    assert.match(pergunta.detail, /ramo principal:\n[^]*publicar\.yml/);
    assert.ok(!/\.env(\.production)?$|index\.php/m.test(pergunta.detail), pergunta.detail);
    assert.deepStrictEqual([github.pedidos, noRemoto('branch')], [[], '']);

    resposta = 0;
    github.codigo = 403;
    await publicar();
    await avisa('login sem permissão', '/não tem permissão/');
    assert.strictEqual(noRemoto('branch'), '');
    github.codigo = 200;
    await publicar();
    await avisa('publica', '/^Enviado/');
    await foto('53-site-enviado');
    assert.deepStrictEqual(noRemoto('ls-tree', '-r', '--name-only', 'principal').trim().split('\n'),
        ['.env.example', '.github/workflows/publicar.yml', '.gitignore', 'composer.json', 'public/index.tphp']);
    assert.deepStrictEqual(Object.keys(github.secrets).sort(), ['DEPLOY_PATH', 'ENV_FILE', 'SSH_HOST', 'SSH_PORT', 'SSH_PRIVATE_KEY', 'SSH_USER']);
    assert.strictEqual(abrir('ENV_FILE'), 'APP_NAME="Meu site"\nDB_PASSWORD=segredo\n');
    assert.match(abrir('SSH_PRIVATE_KEY'), /^-----BEGIN OPENSSH PRIVATE KEY-----\n[^]+-----END OPENSSH PRIVATE KEY-----\n$/);
    assert.ok(!github.pedidos.some((p) => p.startsWith('POST')));

    // Sem nada novo para enviar, o Actions roda de novo com os secrets de agora.
    await js("document.querySelectorAll('.variavel:not(.fixa) button:last-child').forEach((b) => b.click())");
    await preencher({ usuario: 'u456' });
    await publicar();
    await avisa('publica só os secrets', '/^Enviado/');
    assert.strictEqual(github.pedidos.pop(), 'POST repos/teste/meu-site/actions/workflows/publicar.yml/dispatches');
    assert.deepStrictEqual([abrir('SSH_USER'), abrir('ENV_FILE')], ['u456', '# Sem variáveis\n']);
    assert.ok(!/login-falso|segredo/.test(await js("$('saida').textContent")));
}

const limite = setTimeout(() => terminar(new Error('passou de 60 segundos')), 60_000);
function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    app.exit(erro ? 1 : 0);
}

try {
    conferirEnv();
    conferirPassos();
    app.on('web-contents-created', (_, tela) => {
        tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
        tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
    });
    require('../principal/main.js');
} catch (e) {
    terminar(e);
}
