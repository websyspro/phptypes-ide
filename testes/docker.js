'use strict';
// A ferramenta Docker, com um Docker de mentira. Com DOCKER_DE_VERDADE=1, usa o desta máquina, em um projeto só do teste.
// Uso: npm run test:docker

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const pastaDeTeste = require('./preparar');
const { app, clipboard, dialog, shell } = require('electron');
const { Docker } = require('../principal/docker');

const DE_VERDADE = Boolean(process.env.DOCKER_DE_VERDADE);
const base = pastaDeTeste('phptypes-docker-');
const [loja, alheio] = ['Minha Loja', 'alheio'].map((n) => path.join(base, n));
[loja, alheio].forEach((p) => fs.mkdirSync(p));
fs.writeFileSync(path.join(loja, 'index.php'), '<?php\n');
fs.writeFileSync(path.join(loja, '.env'), 'APP_NOME=loja\n');
fs.writeFileSync(path.join(alheio, 'docker-compose.yml'), 'services: {}\n');
Object.assign(process.env, { PHPTYPES_DADOS: path.join(base, 'dados'), PHPTYPES_SEM_NAVEGADOR: '1' });
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

const perguntas = [];
let resposta = 1;
dialog.showMessageBox = async (_, opcoes) => { perguntas.push(opcoes.message); return { response: resposta }; };
const abertas = [];
shell.openExternal = async (url) => { abertas.push(url); };
let copiado = '';
clipboard.writeText = (texto) => { copiado = texto; };

/** Como o docker compose responde, com os containers em uma lista. */
const falso = { ligado: true, falhar: '', demorar: 0, containers: new Map(), pedidos: [] };
if (!DE_VERDADE) {
    fs.writeFileSync(path.join(base, 'docker.exe'), '');
    fs.writeFileSync(path.join(base, 'docker'), '');
    process.env.PATH = base + path.delimiter + process.env.PATH;
    Docker.prototype.executar = async (argumentos, pasta, _, aoEscrever = () => {}) => {
        const [acao, ...resto] = argumentos[0] === 'compose' ? argumentos.slice(argumentos.indexOf('--file') + 2) : argumentos;
        const ids = resto.filter((a) => !a.startsWith('-') && a !== 'json');
        if (!falso.ligado) {
            return { codigo: 1, saida: '', texto: 'error during connect: this error may indicate that the docker daemon is not running' };
        }
        if (acao === 'version') {
            return { codigo: 0, saida: '28', texto: '28' };
        }
        if (acao === 'ps') {
            const saida = [...falso.containers].map(([Service, c]) => JSON.stringify({ Service, ...c })).join('\n');
            return { codigo: 0, saida, texto: saida };
        }
        falso.pedidos.push([acao, ...ids].join(' '));
        await pausa(falso.demorar);
        if (falso.falhar) {
            aoEscrever(falso.falhar);
            return { codigo: 1, saida: '', texto: falso.falhar };
        }
        ids.forEach((id) => (acao === 'rm' ? falso.containers.delete(id) : falso.containers.set(id, acao === 'up' ? { State: 'running', Health: 'starting' } : { State: 'exited', ExitCode: 137 })));
        setTimeout(() => falso.containers.forEach((c) => { c.Health &&= 'healthy'; }), 300);
        aoEscrever('a1b2 Downloading 10MB');
        aoEscrever(`Container ${acao}`);
        return { codigo: 0, saida: '', texto: '' };
    };
}

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const ate = async (nome, conferir, tempo = DE_VERDADE ? 100_000 : 12_000) => {
        for (const fim = Date.now() + tempo; Date.now() < fim;) {
            if (await Promise.resolve().then(() => (typeof conferir === 'string' ? js(conferir) : conferir())).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(50);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("$('docker').innerText + '\\n---\\n' + $('docker-pagina').innerText + '\\n---\\n' + $('recados').innerText")}`);
    };
    const foto = async (nome) => process.env.PHPTYPES_FOTOS && (await pausa(300), fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG()));
    const apertar = (nome) => js(`document.querySelector('[data-docker="${nome}"]').click()`);
    const estado = (id) => `document.querySelector('[data-docker="linha-${id}"]')?.className.split(' ')[1]`;
    const env = (pasta = loja) => fs.readFileSync(path.join(pasta, '.env'), 'utf8');
    const compose = (pasta = loja) => fs.readFileSync(path.join(pasta, 'compose.yaml'), 'utf8');
    const livre = () => ate('termina', 'fazendoNoDocker.size === 0');

    await ate('abre', '!!editor && projeto !== null');
    await js("document.querySelector('[data-ferramenta=docker]').click()");
    await ate('mostra o Docker ligado e as ferramentas', "$('docker-ligado').innerText.startsWith('Docker ligado') && document.querySelectorAll('.cartao-do-docker').length === 4 && !$('docker-vazio').hidden");
    assert(!fs.existsSync(path.join(loja, 'compose.yaml')), 'olhar não cria nada');
    await ate('o phpMyAdmin espera o MySQL', "document.querySelector('[data-docker=\"mais-phpmyadmin\"]').disabled");

    // Adicionar
    await apertar('mais-mysql');
    await ate('diz o que está fazendo', "$('docker-andamento').textContent.startsWith('Baixando e iniciando MySQL')");
    await ate('MySQL rodando', `${estado('mysql')} === 'rodando'`);
    const senha = /^DB_PASSWORD=(\w{24})$/m.exec(env())[1];
    assert(env().startsWith('APP_NOME=loja\n') && env().includes('DB_HOST=127.0.0.1\n') && env().includes('DB_DATABASE=minha_loja\n'), env());
    assert(fs.readFileSync(path.join(loja, '.gitignore'), 'utf8').includes('.env\n'), 'o .env fica fora do Git');
    assert(!compose().includes(senha), 'a senha não vai para o compose.yaml');
    assert(!(await js("document.body.innerText + JSON.stringify(docker)")).includes(senha), 'nem para a tela');
    await apertar('senha');
    await ate('copia a senha', () => copiado === senha);
    await livre();
    await apertar('mais-phpmyadmin');
    await ate('phpMyAdmin rodando', `${estado('phpmyadmin')} === 'rodando'`);
    await livre();
    await foto('80-docker');
    await apertar('linha-mysql');
    await foto('81-mysql');
    await apertar('linha-phpmyadmin');
    await ate('dá para abrir', "!document.querySelector('[data-docker=pagina]').disabled");
    await apertar('pagina');
    await ate('abre a página', () => /^http:\/\/localhost:\d+$/.test(abertas[0]));
    await apertar('mais-redis');
    await ate('Redis rodando', `${estado('redis')} === 'rodando'`);
    await livre();

    if (DE_VERDADE) {
        await ate('o phpMyAdmin responde', async () => (await (await fetch(abertas[0])).text()).includes('phpMyAdmin'));
        const nome = /^name: (.+)$/m.exec(compose())[1];
        const mysql = (sql) => execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${senha}`, `${nome}-mysql-1`, 'mysql', '-h127.0.0.1', '-uapp', 'minha_loja', '-Ne', sql], { encoding: 'utf8' }).trim();
        mysql('CREATE TABLE livro (titulo VARCHAR(20)); INSERT INTO livro VALUES ("Iracema")');
        testar.dados = () => mysql('SELECT titulo FROM livro');
        await apertar('mais-postgres');
        await ate('PostgreSQL rodando', `${estado('postgres')} === 'rodando'`);
        const pg = Object.fromEntries([...env().matchAll(/^POSTGRES_(\w+)=(.*)$/gm)].map(([, n, v]) => [n, v]));
        const saida = execFileSync('docker', ['exec', '-e', `PGPASSWORD=${pg.PASSWORD}`, `${nome}-postgres-1`, 'psql', '-h', '127.0.0.1', '-U', pg.USERNAME, pg.DATABASE, '-Atc', 'SELECT 41 + 1'], { encoding: 'utf8' }).trim();
        assert.strictEqual(saida, '42');
        await livre();
    }

    // Parar e iniciar
    await js("$('docker-todos').click()");
    await ate('para todos', "docker.ferramentas.every((f) => f.estado === 'parado') && $('docker-todos').textContent === 'Iniciar todos'");
    await livre();
    await js("$('docker-todos').click()");
    await ate('inicia todos', "docker.ferramentas.every((f) => f.estado === 'rodando')");
    await livre();

    // Tirar e voltar: os dados e a senha são os mesmos
    resposta = 0;
    await apertar('linha-mysql');
    await apertar('tirar');
    await ate('o phpMyAdmin precisa do MySQL', "$('recados').innerText.includes('O phpMyAdmin usa o MySQL')");
    await livre();
    resposta = 1;
    await apertar('linha-phpmyadmin');
    await apertar('tirar');
    await ate('pergunta antes', () => perguntas.at(-1) === 'Tirar o phpMyAdmin deste projeto?');
    await livre();
    assert(compose().includes('phpmyadmin'), 'cancelar não muda nada');
    resposta = 0;
    await apertar('tirar');
    await ate('tira o phpMyAdmin', () => !compose().includes('phpmyadmin'));
    await livre();
    await apertar('linha-mysql');
    await apertar('tirar');
    await ate('tira o MySQL', () => !compose().includes('mysql'));
    await livre();
    await ate('volta para as ferramentas', "document.querySelector('[data-docker=\"mais-mysql\"]')?.disabled === false");
    await apertar('mais-mysql');
    await ate('o MySQL volta', `${estado('mysql')} === 'rodando'`);
    await livre();
    assert.strictEqual(/^DB_PASSWORD=(\w+)$/m.exec(env())[1], senha, 'com a mesma senha');
    assert.strictEqual(env().match(/_PASSWORD=/g).length, DE_VERDADE ? 2 : 1);
    if (DE_VERDADE) {
        assert.strictEqual(testar.dados(), 'Iracema', 'com os mesmos dados');
        console.log('ok os dados voltaram');
        return;
    }

    // Problemas
    assert(!(await js("projeto.saida.join('')")).includes('Downloading'), 'a Saída só mostra o que interessa');
    falso.falhar = 'Bind for 127.0.0.1:3306 failed: port is already allocated';
    await js("$('docker-todos').click()");
    await ate('explica a porta ocupada', "$('recados').innerText.includes('Outro programa já usa a porta')");
    await livre();
    falso.falhar = '';
    falso.ligado = false;
    await js("$('docker-atualizar').click()");
    await ate('mostra o Docker desligado', "$('docker-ligado').innerText.startsWith('Docker desligado') && !$('docker-abrir').hidden && document.querySelector('[data-docker=ligar]').disabled");
    falso.ligado = true;
    await ate('percebe sozinho que ligou', "$('docker-abrir').hidden");
    fs.appendFileSync(path.join(loja, 'compose.yaml'), '# meu\n');
    const pedidos = falso.pedidos.length;
    await js("$('docker-atualizar').click()");
    await ate('não mexe no que foi mudado à mão', "$('docker-recado').textContent.includes('mudado à mão') && $('docker-catalogo').hidden");
    await assert.rejects(js("ponte.iniciarNoDocker(projeto.pasta, ['mysql'])"), /mudado à mão/);
    await assert.rejects(js("ponte.pararNoDocker(projeto.pasta, ['mysql'])"), /mudado à mão/);
    await assert.rejects(js("ponte.pararNoDocker(projeto.pasta, ['--volumes'])"), /desconhecida/);
    assert.strictEqual(falso.pedidos.length, pedidos);
    await js(`abrirPasta(${JSON.stringify(alheio)})`);
    await ate('nem no compose de outra origem', "$('docker-recado').textContent.includes('não foi feito pela IDE')");
    await js("document.querySelector('.aba.ativa .fechar').click()");
    await ate('fecha a aba', "$('docker-pagina').hidden && !abaDoDocker");
}

const limite = setTimeout(() => terminar(new Error('demorou demais')), DE_VERDADE ? 280_000 : 100_000);
function terminar(erro) {
    clearTimeout(limite);
    if (DE_VERDADE && fs.existsSync(path.join(loja, 'compose.yaml'))) { // só o projeto do teste, pelo nome dele
        const nome = /^name: (.+)$/m.exec(fs.readFileSync(path.join(loja, 'compose.yaml'), 'utf8'))[1];
        execFileSync('docker', ['compose', '--project-name', nome, 'down', '--volumes', '--remove-orphans'], { cwd: base, stdio: 'ignore' });
        const sobraram = execFileSync('docker', ['volume', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${nome}`], { encoding: 'utf8' }).split('\n').filter(Boolean);
        sobraram.length > 0 && execFileSync('docker', ['volume', 'rm', ...sobraram], { stdio: 'ignore' });
    }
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
