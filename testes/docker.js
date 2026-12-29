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
// a instalação e o motor de mentira: nada é baixado nem instalado nesta máquina
require('../principal/motor').Motor.prototype.ligar = async () => {};
require('../principal/instalar').Instalador.prototype.instalar = async function instalar() {
    for (const etapa of ['cliente', 'ubuntu', 'motor']) {
        this.avisar({ etapa, texto: `Fazendo ${etapa}…` });
        await new Promise((resolve) => setTimeout(resolve, 900));
    }
    return 'pronto';
};
const base = pastaDeTeste('phptypes-docker-');
const [loja, alheio] = ['Minha Loja', 'alheio'].map((n) => path.join(base, n));
[loja, alheio].forEach((p) => fs.mkdirSync(p));
if (!DE_VERDADE) { // o teste não depende de haver um Docker na máquina
    const bin = path.join(base, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'docker.exe' : 'docker'), '');
    process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
}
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
let selecoes = 0;
dialog.showOpenDialog = async () => (selecoes++, { canceled: false, filePaths: [path.join(loja, 'index.php')] });
shell.openExternal = async (url) => { abertas.push(url); };
let copiado = '';
clipboard.writeText = (texto) => { copiado = texto; };

/** Como o docker compose responde, com os containers em uma lista. */
const falso = { ligado: true, falhar: '', demorar: 0, containers: new Map(), pedidos: [] };
const imagens = [['b'.repeat(64), 'mysql', '8.4', '780MB'], ['c'.repeat(64), 'redis', '7', '117MB']];
/** Os containers da máquina, de qualquer projeto. */
const daMaquina = new Map([['a'.repeat(64), ['outro-1a2b3c-mysql-1', 'mysql:8.4', 'running', 'outro-1a2b3c', '127.0.0.1:3307->3306/tcp']]]);
const criados = [];
const volumes = [['loja_mysql', 'local', 'loja'], ['d'.repeat(64), 'local', '']];
const builds = [{ ref: 'a/b/build1', name: 'site', status: 'Completed', created_at: '2026-01-02T10:00:00Z', completed_at: '2026-01-02T10:00:03Z' }];
let noCache = true;
let arquivosNovos = ''; // o que apareceu na raiz do container depois de listada
const enviados = [];

// O canal do Docker de mentira, para o Exec: repete o que se digita e anota os tamanhos pedidos.
const canal = `//./pipe/phptypes-teste-${process.pid}`;
process.env.DOCKER_HOST = `npipe://${canal}`;
const tamanhos = [];
const digitado = [];
const encerrados = []; // o que foi pedido para matar os processos de uma sessão
let conversas = 0;
const pedidosDeImagem = [];
let segurarDownload = 0;
const servidorDoDocker = require('http').createServer((pedido, resposta) => {
    if (pedido.url.startsWith('/images/search')) {
        pedidosDeImagem.push(pedido.url);
        return setTimeout(() => resposta.end(JSON.stringify([{ name: 'redis', description: 'Banco em memória', star_count: 12000, is_official: true }, { name: 'bitnami/redis', description: '', star_count: 300 }])), 400);
    }
    if (pedido.url.startsWith('/images/create')) {
        pedidosDeImagem.push(pedido.url);
        const passo = (status, atual) => resposta.write(`${JSON.stringify({ status, id: 'a1', progressDetail: { current: atual, total: 100 } })}\n`);
        passo('Pulling fs layer');
        passo('Downloading', 50);
        return setTimeout(() => { passo('Pull complete'); resposta.end(); }, segurarDownload);
    }
    const tamanho = /resize\?h=(\d+)&w=(\d+)/.exec(pedido.url);
    tamanho && tamanhos.push([Number(tamanho[2]), Number(tamanho[1])]);
    resposta.writeHead(tamanho ? 200 : 201, { 'Content-Type': 'application/json' });
    resposta.end(tamanho ? '' : '{"Id":"abc123"}');
});
servidorDoDocker.on('upgrade', (_, socket) => {
    conversas++;
    socket.write('HTTP/1.1 101 UPGRADED\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\nroot@outro:/# ');
    socket.on('error', () => {});
    socket.on('data', (d) => {
        const texto = d.toString();
        digitado.push(texto);
        texto === '\x04' ? socket.end() : socket.write(texto);
    });
});
servidorDoDocker.listen(canal);
let lerDevagar = 0; // ms que ele leva para listar uma pasta
let segurar = 0; // ms que o Docker de mentira leva para terminar um envio
/** Os nomes que o tar leva: cada um vem no registro "path=" do cabeçalho estendido. */
async function lerTar(entrada) {
    const partes = [];
    for await (const parte of entrada) {
        partes.push(parte);
    }
    return [...Buffer.concat(partes).toString('utf8').matchAll(/\d+ path=(.+)\n/g)].map((m) => m[1]);
}
const NOVOS_ESTADOS = { start: 'running', stop: 'exited', pause: 'paused', unpause: 'running', restart: 'running' };
function responderPelaMaquina([acao, ...resto]) {
    const id = resto.at(-1);
    if (acao === 'ps') {
        return [...daMaquina].map(([i, campos]) => [i, ...campos].join('\t')).join('\n');
    }
    if (acao === 'exec') {
        if (resto.includes('-c') && resto.at(-1).includes('PHPTYPES_EXEC')) {
            encerrados.push(resto.at(-1));
            return '';
        }
        return { '/tmp': 'sessoes/\nx.log\n', '/': `${arquivosNovos}tmp/\nvar/\n`, '/var': 'www/\n' }[resto.at(-1)] ?? '';
    }
    if (acao === 'images') {
        return imagens.map((campos) => campos.join('\t')).join('\n');
    }
    if (acao === 'volume' && resto[0] === 'ls') {
        return resto.includes('dangling=true') ? volumes.at(-1)[0] : volumes.map((campos) => campos.join('\t')).join('\n');
    }
    if (acao === 'volume') {
        volumes.splice(volumes.findIndex((v) => v[0] === id), 1);
        return id;
    }
    if (acao === 'buildx' && resto[0] === 'du') {
        return noCache ? 'ID\tRECLAIMABLE\tSIZE\nabc123*   true   1.5GB\ndef456    true   2GB\nReclaimable:\t3.5GB\nTotal:\t\t3.5GB' : 'Total:\t\t0B';
    }
    if (acao === 'builder') {
        noCache = false;
        return '';
    }
    if (acao === 'buildx' && resto[1] === 'ls') {
        return builds.map((b) => JSON.stringify(b)).join('\n');
    }
    if (acao === 'buildx') {
        builds.splice(builds.findIndex((b) => b.ref.endsWith(id)), 1);
        return id;
    }
    if (acao === 'rmi') {
        imagens.splice(imagens.findIndex((i) => `${i[1]}:${i[2]}` === id), 1);
        return id;
    }
    if (acao === 'logs') {
        return 'pronto para conexões\n';
    }
    if (acao === 'stats') {
        return JSON.stringify({ CPUPerc: '1.50%', MemUsage: '300MiB / 8GiB', MemPerc: '3.66%', NetIO: '1kB / 2kB', BlockIO: '0B / 0B', PIDs: '38' });
    }
    if (acao === 'create') {
        criados.push(resto.join(' '));
        const novo = 'c'.repeat(64);
        daMaquina.set(novo, [resto[resto.indexOf('--name') + 1], resto.at(-1), 'exited', '', `${resto[resto.indexOf('--publish') + 1]}->3306/tcp`]);
        return `${novo}\n`;
    }
    acao === 'rm' ? daMaquina.delete(id) : (daMaquina.get(id)[2] = NOVOS_ESTADOS[acao]);
    return id;
}
if (!DE_VERDADE) {
    fs.writeFileSync(path.join(base, 'docker.exe'), '');
    fs.writeFileSync(path.join(base, 'docker'), '');
    process.env.PATH = base + path.delimiter + process.env.PATH;
    Docker.prototype.executar = async (argumentos, pasta, _, aoEscrever = () => {}, entrada, sinal) => {
        const [acao, ...resto] = argumentos[0] === 'compose' ? argumentos.slice(argumentos.indexOf('--file') + 2) : argumentos;
        const ids = resto.filter((a) => !a.startsWith('-') && a !== 'json');
        if (!falso.ligado) {
            return { codigo: 1, saida: '', texto: 'error during connect: this error may indicate that the docker daemon is not running' };
        }
        if (acao === 'exec' && resto.includes('ls')) {
            await pausa(lerDevagar);
        }
        if (acao === 'cp') {
            const nomes = await lerTar(entrada);
            await pausa(segurar);
            if (sinal.aborted) {
                return { codigo: 1, saida: '', texto: 'cancelado' };
            }
            enviados.push(`${nomes.join(' ')} ${resto.at(-1).split(':')[1]}`);
            return { codigo: 0, saida: '', texto: '' };
        }
        if (argumentos[0] !== 'compose' && acao !== 'version') {
            const texto = responderPelaMaquina(argumentos);
            return { codigo: 0, saida: texto, texto };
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
    // as exclusões do Docker perguntam em um diálogo da tela: responde como o "resposta" mandar
    let fotografado = false;
    setInterval(async () => {
        if (!await js("Boolean(document.getElementById('confirmacao')?.open)").catch(() => false)) {
            return;
        }
        if (!fotografado && process.env.PHPTYPES_FOTOS) {
            fotografado = true;
            await pausa(300);
            fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, '61-confirmacao.png'), (await tela.capturePage()).toPNG());
        }
        const titulo = await js(`(() => { const d = $('confirmacao'); if (!d.open) return null; const t = $('confirmacao-titulo').textContent; (${resposta === 0} ? $('confirmacao-ok') : d.querySelector('[value=cancelar]')).click(); return t; })()`);
        titulo !== null && perguntas.push(titulo);
    }, 150);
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
    await ate('mostra o Docker ligado', "$('docker-ligado').innerText.startsWith('Docker ligado')");
    if (!DE_VERDADE) {
        await testarContainers();
    }
    await js("$('docker-adicionar').click()");
    await ate('mostra as favoritas', "$('favoritas-lista').querySelectorAll('.imagem-do-hub').length === 5 && !$('imagens-pronto').hidden");
    await pausa(1500);
    await js("const antes2 = containers; containers = { ...antes2, instalado: false, ligado: false, erro: undefined }; desenharContainers(); containers = antes2;");
    await ate('sem o Docker, o botão também fica na lateral', "!$('containers-instalar').hidden");
    await foto('60-lateral-sem-docker');
    const perguntadas = perguntas.length;
    await js("$('containers-instalar').click()");
    await ate('o clique já começa, na primeira etapa', "$('instalacao').querySelector('[data-etapa=cliente].fazendo .spinner') !== null && $('containers-instalar').hidden");
    await ate('a primeira etapa fica marcada e a segunda gira', "$('instalacao').querySelector('[data-etapa=cliente].feita') !== null && $('instalacao').querySelector('[data-etapa=ubuntu].fazendo') !== null");
    await foto('59-instalando');
    await ate('avisa que instalou e tira as etapas', "$('instalacao').hidden && $('recados').innerText.includes('Docker instalado')");
    assert.strictEqual(perguntas.length, perguntadas, 'não pergunta antes');
    await js('desenharContainers()');
    // sem o Docker, o "+" só avisa
    await js("fecharImagens(); containers = { ...containers, instalado: false }; $('docker-adicionar').click()");
    await ate('sem o Docker, o + só avisa', "$('imagens-pagina').hidden && $('recados').innerText.includes('instale o Docker pelo botão')");
    await js('consultarContainers().then(() => abrirImagens())');
    await ate('com o Docker, a aba volta', "!$('imagens-pagina').hidden && !$('imagens-pronto').hidden");
    await js("abrirGrupo('imagens')");
    await ate('a imagem da lateral oferece criar container', "!!document.querySelector('[data-imagem=\\'mysql:8.4\\'] .novo-container') && !$('favoritas-lista').querySelector('.novo-container')");
    await pausa(600);
    await foto('58-lateral-criar');
    await js("document.querySelector('[data-imagem=\\'mysql:8.4\\'] .novo-container').click()");
    await ate('a aba vem preenchida', "!$('criar-pagina').hidden && $('criar-nome').value === 'mysql-84' && $('criar-porta').value >= '3306' && $('criar-senha').value.length === 16 && $('criar-pasta').value === '/var/lib/mysql'");
    await foto('57-criar-container');
    await js("$('criar-nome').value = 'x y'; $('criar-ok').click()");
    await ate('nome inválido é explicado', "$('criar-aviso').textContent.startsWith('No nome')");
    await js("$('criar-nome').value = 'mysql-84'; $('criar-ok').click()");
    await ate('cria, liga e mostra na lista', "$('criar-pagina').hidden && $('recados').innerText.includes('Container mysql-84 criado') && $('containers-lista').innerText.includes('mysql-84')");
    assert(/--name mysql-84 --restart unless-stopped --publish 127\.0\.0\.1:\d+:3306 --env MYSQL_DATABASE=app --env MYSQL_ROOT_PASSWORD=\w{16} --volume mysql-84-dados:\/var\/lib\/mysql mysql:8\.4$/.test(criados[0]), criados[0]);
    daMaquina.clear(); // o resto do teste espera a imagem sem container
    await js('consultarContainers()');
    await js("desenharImagens()");
    const excluirDoCartao = `$('favoritas-lista').querySelector('[data-ref="mysql:8.4"] .excluir')`;
    await ate('baixada e sem container: oferece Excluir', `${excluirDoCartao}?.disabled === false && ${excluirDoCartao}.textContent === 'Excluir'`);
    await js("$('imagens-termo').value = 'redis:7'; $('imagens-pesquisar').click()");
    await ate('pesquisando mostra o spinner', "!!$('imagens-resultados').querySelector('.spinner')");
    await ate('lista as imagens achadas', "$('imagens-resultados').querySelectorAll('.imagem-do-hub').length === 1 && !!$('imagens-resultados').querySelector('[data-ref=\\'bitnami/redis:7\\']')");
    const doResultado = (ref, o) => `$('imagens-resultados').querySelector('[data-ref="${ref}"] ${o}')`;
    await js(`${doResultado('bitnami/redis:7', '.estrela')}.click()`);
    await ate('a favoritada sai da pesquisa', "$('imagens-resultados').querySelectorAll('.imagem-do-hub').length === 0 && $('imagens-resultados').innerText.includes('já estão nas favoritas')");
    await ate('a estrela guarda nas favoritas', "!!$('favoritas-lista').querySelector('[data-ref=\\'bitnami/redis:7\\']')");
    segurarDownload = 1500;
    await js("$('favoritas-lista').querySelector('[data-ref=\\'redis:7\\'] .baixar').click()");
    await ate('mostra o percentual do download', "/^Baixando redis:7… 35%$/.test($('imagens-aviso').textContent) && !$('imagens-barra').hidden");
    await foto('66-imagens');
    await ate('avisa que baixou', "$('imagens-aviso').textContent === 'Imagem redis:7 baixada com sucesso' && $('imagens-barra').hidden");
    assert(pedidosDeImagem.at(-1).includes('fromImage=redis&tag=7'), pedidosDeImagem.at(-1));
    segurarDownload = 3000;
    await js("$('favoritas-lista').querySelector('[data-ref=\\'bitnami/redis:7\\'] .baixar').click()");
    await ate('começa outro download', "!$('imagens-cancelar').hidden");
    await js("$('imagens-cancelar').click()");
    await ate('cancela o download', "$('imagens-aviso').textContent === 'Download cancelado.'");
    await js("$('docker-adicionar').click()");
    await ate('o + abre a aba de imagens', "!$('imagens-pagina').hidden");
    await js('abrirFerramentasDoProjeto()'); // a tela continua pronta, sem botão que leve a ela por enquanto
    await ate('mostra as ferramentas do projeto', "document.querySelectorAll('.cartao-do-docker').length === 4 && !$('docker-vazio').hidden");
    assert(!fs.existsSync(path.join(loja, 'compose.yaml')), 'olhar não cria nada');
    await ate('o phpMyAdmin espera o MySQL', "document.querySelector('[data-docker=\"mais-phpmyadmin\"]').disabled");

    async function testarContainers() {
        const linha = 'document.querySelector(\'[data-nome="outro-1a2b3c-mysql-1"]\')';
        const abrirMenu = () => js(`${linha}.querySelector('[data-acoes]').click()`);
        const rapido = `${linha}.querySelector('[data-rapido]')`;
        await ate('o atalho da linha para um container ligado', async () => await js(`${rapido}.title`) === 'Stop (Ctrl+S)');
        await js(`${rapido}.click()`);
        await ate('um clique para', `${linha}.classList.contains('exited') && ${rapido}.title === 'Start (Ctrl+S)' && !${rapido}.disabled`);
        assert(await js("$('menu').hidden"), 'sem abrir o menu');
        assert(await js(`document.activeElement === ${linha}`), 'e deixa o container selecionado');
        await foto('70-rapido-parado');
        await js(`${rapido}.click()`);
        await ate('um clique liga de novo', `${linha}.classList.contains('running') && !${rapido}.disabled`);
        await foto('69-rapido-ligado');
        const escolher = async (nome) => {
            await abrirMenu();
            await js(`[...$('menu').querySelectorAll('button')].find((b) => b.querySelector('span').textContent === '${nome}').click()`);
        };
        const liberados = () => js("[...$('menu').querySelectorAll('button')].filter((b) => !b.disabled).map((b) => b.querySelector('span').textContent).join()");
        await ate('lista o container de outro projeto', `${linha}?.innerText.replace(/\\s+/g, ' ').trim() === 'outro mysql:8.4 / 3307'`);
        const imagem = (nome) => `document.querySelector('[data-imagem="${nome}"]')`;
        await ate('imagem em uso não se exclui', `${imagem('mysql:8.4')}?.querySelector('.lixeira').disabled`);
        // atualizar é baixar de novo a mesma versão, mesmo com a imagem em uso
        segurarDownload = 1500;
        await js(`${imagem('mysql:8.4')}.querySelector('.atualizar').click()`);
        await ate('a linha mostra o andamento', `/^atualizando… \\d+%$/.test(${imagem('mysql:8.4')}.querySelector('small').textContent) && !!${imagem('mysql:8.4')}.querySelector('.atualizar.girando')`);
        await foto('64-atualizando');
        await ate('avisa que atualizou', "$('recados').innerText.includes('Imagem mysql:8.4 atualizada com sucesso.')");
        assert(pedidosDeImagem.at(-1).includes('fromImage=mysql&tag=8.4'), pedidosDeImagem.at(-1));
        await ate('a linha volta ao normal', `!${imagem('mysql:8.4')}.querySelector('.atualizar').disabled`);
        await js('abrirImagens()');
        await ate('baixada e em uso: Excluir desativado', `$('favoritas-lista').querySelector('[data-ref="mysql:8.4"] .excluir')?.disabled`);
        await js('fecharImagens()');
        await ate('lista as imagens e marca a que está em uso', `${imagem('mysql:8.4')}?.classList.contains('running') && ${imagem('redis:7')}?.textContent.includes('7 / 117MB') && !${imagem('redis:7')}.classList.contains('running')`);
        await abrirMenu();
        assert.strictEqual(await liberados(), 'Stop,Pause,Restart,Upload,Logs,Files,Exec,Stats');
        await foto('79-menu');
        await escolher('Files');
        const itens = () => js("[...$('files-lista').children].map((e) => e.textContent).join()");
        const trilha = () => js("[...$('files-trilha').children].map((e) => e.textContent).join('')");
        const naTrilha = (nome) => js(`[...$('files-trilha').querySelectorAll('button')].find((b) => (b.textContent || '/') === '${nome}').click()`);
        const naLista = (nome) => js(`[...$('files-lista').querySelectorAll('button')].find((b) => b.textContent === '${nome}').click()`);
        await ate('Files começa na raiz', async () => await itens() === 'tmp,var' && await trilha() === '');
        assert(await js("!$('docker-listas').classList.contains('carregando')"), 'o spinner da lateral sai com a primeira resposta');
        lerDevagar = 1500;
        await js("$('files-atualizar').click()");
        await ate('gira enquanto lê a pasta', "!!$('files-lista').querySelector('.spinner')");
        await foto('68-spinner');
        await ate('e para quando a lista chega', "!$('files-lista').querySelector('.spinner')");
        lerDevagar = 0;
        await js("$('docker-listas').classList.add('carregando')");
        await foto('67-spinner-lateral');
        await js("$('docker-listas').classList.remove('carregando')");
        await naLista('var');
        await ate('entra em var', async () => await itens() === '..,www');
        await naLista('www');
        await ate('o caminho tem cada parte', async () => await trilha() === '/var/www');
        await naTrilha('var');
        await ate('clicar em uma parte lista a pasta dela', async () => await itens() === '..,www' && await trilha() === '/var');
        await naTrilha('/');
        await ate('a casa volta à raiz', async () => await itens() === 'tmp,var');
        await naLista('tmp');
        await ate('Files lista pastas e arquivos', async () => await itens() === '..,sessoes,x.log');
        assert(await js("[...document.querySelectorAll('.aba')].some((a) => a.textContent.includes('Files · outro'))"), 'Files é uma aba');
        await js("$('files-lista').querySelectorAll('button')[0].click()");
        await ate('Files sobe um nível', async () => await itens() === 'tmp,var' && await js("$('files-pasta').value") === '/');
        // o que mudou dentro do container só aparece ao atualizar, sem sair da pasta
        arquivosNovos = 'novo/\n';
        await js("$('files-atualizar').click()");
        await ate('o refresh relê a pasta atual', async () => await itens() === 'novo,tmp,var' && await trilha() === '');
        arquivosNovos = '';
        await js("$('files-atualizar').click()");
        await ate('o refresh tira o que sumiu', async () => await itens() === 'tmp,var');
        await foto('72-files');
        await js("$('files-fechar').click()");
        await ate('Files fecha', "$('files-pagina').hidden && files === null");

        await escolher('Exec');
        const tela_ = () => js("[...execs.values()][0].term.buffer.active.getLine(0).translateToString(true)");
        await ate('Exec abre um terminal', async () => (await tela_()).startsWith('root@outro:/#'));
        assert(await js("[...document.querySelectorAll('.aba')].some((a) => a.textContent.includes('Exec · outro'))"), 'Exec é uma aba');
        assert(await js("!!document.activeElement.closest('.xterm')"), 'o cursor já está no terminal');
        await tela.insertText('ls');
        await ate('o que se digita vai ao container e volta', async () => (await tela_()).endsWith('ls'));
        const medida = () => js("(({ cols, rows }) => [cols, rows])([...execs.values()][0].term)");
        const [colunas, linhas] = await medida();
        assert(colunas > 60 && linhas > 10, `${colunas}x${linhas}`);
        await ate('o container sabe o tamanho', () => tamanhos.some(([c, l]) => c === colunas && l === linhas));
        await js("$('painel').style.height = '40px'");
        await ate('cresce com a altura da aba', async () => (await medida())[1] > linhas + 4 && tamanhos.at(-1)[1] === (await medida())[1]);
        tela.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] });
        await ate('Ctrl+W no terminal vai para o shell', () => digitado.includes('\x17'));
        assert.strictEqual(await js('execs.size'), 1);
        await foto('71-exec');
        await js("$('painel').style.height = '180px'");
        tela.sendInputEvent({ type: 'keyDown', keyCode: 'D', modifiers: ['control'] });
        await ate('o fim da sessão é avisado', () => js("[...execs.values()][0].encerrado"));
        await tela.insertText('');
        await js("[...execs.values()][0].term.input('\\r')");
        await ate('Enter abre outra sessão', () => conversas === 2);
        await js("[...document.querySelectorAll('.aba')].find((a) => a.textContent.includes('Exec · outro')).querySelector('.fechar').click()");
        await ate('fechar a aba encerra os processos da sessão', async () => encerrados.length === 1 && await js("execs.size === 0 && $('exec-pagina').hidden"));

        await escolher('Upload');
        await ate('abre a aba sem pedir arquivo', "!$('envio-pagina').hidden && $('envio-enviar').disabled && $('envio-trilha').offsetParent !== null && $('envio-arquivos').textContent === 'Nenhum arquivo selecionado' && $('envio-pastas').innerText.includes('sessoes')");
        assert.strictEqual(selecoes, 0);
        await foto('76-envio-vazio');
        await js("$('envio-escolher').click()");
        await ate('libera o envio com o arquivo escolhido', "$('envio-trilha').offsetParent !== null && $('envio-pasta').value === '/tmp' && $('envio-arquivos').textContent === 'index.php' && !$('envio-enviar').disabled");
        const pastas = () => js("[...$('envio-pastas').querySelectorAll('button span')].map((s) => s.textContent).join()");
        const entrar = (nome) => js(`[...$('envio-pastas').querySelectorAll('button')].find((b) => b.textContent === '${nome}').click()`);
        await ate('lista só as pastas', async () => await pastas() === '..,sessoes');
        const altura = () => js("$('envio-pastas').offsetHeight");
        const baixa = await altura();
        await js("$('painel').style.height = '40px'");
        await ate('a lista cresce com a aba', async () => await altura() > baixa + 80);
        assert(await js("$('envio-enviar').getBoundingClientRect().bottom <= $('painel').getBoundingClientRect().top"), 'os botões continuam à vista');
        assert(await js("$('envio-arquivos').offsetTop < $('envio-escolher').offsetTop + $('envio-escolher').offsetHeight"), 'nome na linha do botão');
        await foto('75-envio-alto');
        await js("$('painel').style.height = '180px'");
        await foto('77-envio');
        await entrar('..');
        await ate('sobe para a raiz', async () => await pastas() === 'tmp,var');
        await entrar('var');
        await ate('entra na pasta', async () => await pastas() === '..,www' && await js("$('envio-pasta').value === '/var'"));
        assert(await js("[...document.querySelectorAll('.aba')].some((a) => a.textContent.includes('Upload · outro'))"), 'o envio é uma aba');
        await js("$('envio-cancelar').click()");
        await ate('desistir não envia', "$('envio-pagina').hidden && envio === null");
        assert.strictEqual(enviados.length, 0);
        await escolher('Upload');
        await ate('abre de novo, vazia', "!$('envio-pagina').hidden && $('envio-enviar').disabled");
        await js("$('envio-escolher').click()");
        await ate('escolhe de novo', "!$('envio-enviar').disabled");
        segurar = 1500;
        await js("$('envio-enviar').click()");
        await ate('começa a enviar', "!$('envio-barra').hidden");
        await js("$('envio-cancelar').click()");
        await ate('cancelar para o envio e deixa a aba', "$('envio-aviso').textContent.startsWith('Envio cancelado.') && $('envio-barra').hidden && !$('envio-pagina').hidden && !$('envio-enviar').disabled");
        assert.strictEqual(enviados.length, 0);
        await js("$('envio-pasta').value = '/var/www'; $('envio-enviar').click()");
        await ate('mostra o percentual e a barra', "/^Enviando… \\d+%$/.test($('envio-aviso').textContent) && !$('envio-barra').hidden && $('envio-enviar').disabled");
        assert(await js("(() => { const [a, b, c] = ['envio-aviso', 'envio-barra', 'envio-cancelar'].map((i) => $(i).getBoundingClientRect()); return b.left >= a.right && b.right <= c.left && b.width > 300 && Math.abs((b.top + b.bottom) / 2 - (c.top + c.bottom) / 2) < 3; })()"), 'a barra fica entre o texto e o Cancelar');
        await foto('73-enviando');
        await ate('envia', () => enviados.join() === 'index.php /var/www/');
        await ate('avisa que enviou', "$('recados').innerText.includes('index.php enviado para /var/www em outro.')");
        await ate('a aba continua aberta, pronta para outro envio', "!$('envio-pagina').hidden && !$('envio-enviar').disabled && $('envio-aviso').textContent === 'Arquivo index.php enviado com sucesso'");
        await foto('74-enviado');
        await js("$('envio-cancelar').click()");
        await ate('quem fecha é a pessoa', "$('envio-pagina').hidden && envio === null");
        await js("$('recados').replaceChildren()");
        await escolher('Logs');
        await ate('mostra o log', "$('container-log').textContent.includes('pronto para conexões')");
        await escolher('Stats');
        await ate('mostra os números', "$('container-numeros').innerText.includes('300MiB / 8GiB')");
        const apertarTecla = (seletor, key) => js(`${seletor}.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ctrlKey: true, bubbles: true }))`);
        await js(`${linha}.click()`);
        assert(await js(`document.activeElement === ${linha}`), 'o clique seleciona');
        await apertarTecla(linha, 'p');
        await ate('P pausa', `${linha}.classList.contains('paused')`);
        await ate('termina', 'fazendoNoContainer.size === 0');
        assert(await js(`document.activeElement === ${linha}`), 'continua selecionado');
        assert(await js("$('encontrados').hidden"), 'o Ctrl+P do container não abre a pesquisa de arquivos');
        await apertarTecla(linha, 'l');
        await apertarTecla(linha, 'p');
        await ate('P volta', `${linha}.classList.contains('running')`);
        await ate('termina', 'fazendoNoContainer.size === 0');
        // sair da lista não perde a seleção, e voltar devolve o foco para os atalhos
        await js("document.activeElement.blur()");
        assert(await js(`${linha}.classList.contains('selecionado')`), 'continua marcado sem o foco');
        await js(`document.querySelector('[data-ferramenta="arquivos"]').click()`);
        await js(`document.querySelector('[data-ferramenta="docker"]').click()`);
        await ate('voltar à ferramenta devolve o foco ao selecionado', () => js(`document.activeElement === ${linha}`));
        await js("document.activeElement.blur(); $('docker').click()");
        await ate('clicar no vazio também', () => js(`document.activeElement === ${linha}`));
        await apertarTecla(linha, 'f');
        await ate('Ctrl+F abre os Files', "!$('files-pagina').hidden");
        await abrirMenu();
        assert.strictEqual(await js("[...$('menu').querySelectorAll('kbd')].map((k) => k.textContent).join()"), 'Ctrl+S,Ctrl+P,Ctrl+R,Ctrl+Delete,Ctrl+U,Ctrl+L,Ctrl+F,Ctrl+E,Ctrl+T');
        await apertarTecla("$('menu').querySelector('button')", 'l');
        await ate('L abre o log pelo menu', "$('menu').hidden && containerAberto.qual === 'logs'");
        await escolher('Pause');
        await ate('pausa', `${linha}.classList.contains('paused')`);
        await abrirMenu();
        assert.strictEqual(await liberados(), 'Stop,Unpause');
        await escolher('Unpause');
        await ate('volta', `${linha}.classList.contains('running')`);
        await escolher('Stop');
        await ate('para', `${linha}.classList.contains('exited')`);
        await js(`${linha}.focus()`);
        await apertarTecla(linha, 'l');
        await apertarTecla(linha, 'r');
        await ate('avisa que está desligado, uma vez só', "$('recados').innerText.includes('O container outro está desligado. Ligue com Ctrl+S.') && $('recados').children.length === 1");
        assert(await js("$('container-pagina').hidden || containerAberto !== null"));
        await abrirMenu();
        assert.strictEqual(await liberados(), 'Start,Excluir');
        resposta = 1;
        await escolher('Excluir');
        await ate('pergunta antes de excluir', () => perguntas.at(-1) === 'Excluir o container outro-1a2b3c-mysql-1?');
        await ate('cancelar não exclui', 'fazendoNoContainer.size === 0');
        assert.strictEqual(daMaquina.size, 1);
        resposta = 0;
        await escolher('Excluir');
        await ate('exclui e fecha a aba', `!${linha} && containerAberto === null && !$('containers-vazio').hidden`);
        const lixeira = (seletor) => `document.querySelector('${seletor} .lixeira')`;
        const abertos = () => js("[...document.querySelectorAll('.grupo-docker.aberto')].map((g) => g.dataset.grupo).join()");
        const abrirNaBarra = (grupo) => js(`document.querySelector('[data-grupo=${grupo}] h2 button').click()`);
        assert.strictEqual(await abertos(), 'containers', 'a ferramenta abre nos containers');
        await abrirNaBarra('imagens');
        assert.strictEqual(await abertos(), 'imagens', 'abrir um fecha os outros');
        await abrirNaBarra('imagens');
        assert.strictEqual(await abertos(), '', 'o aberto também fecha');
        await abrirNaBarra('volumes');
        await js('abrirDocker()');
        assert.strictEqual(await abertos(), 'containers', 'ao voltar, os containers de novo');
        await ate('a imagem fica livre sem o container', "!document.querySelector('[data-imagem=\"mysql:8.4\"]').classList.contains('running')");
        await ate('lista volumes e builds', "$('volumes-lista').textContent.includes('loja_mysql') && $('builds-lista').textContent.includes('site')");
        assert(await js(`${lixeira('[data-volume="loja_mysql"]')}.disabled`), 'volume em uso fica');
        const doCartao = (o) => `$('favoritas-lista').querySelector('[data-ref="redis:7"] ${o}')`;
        await js('abrirImagens()');
        await ate('o card baixado oferece Excluir', `${doCartao('.excluir')}?.disabled === false`);
        await foto('63-cards');
        resposta = 1;
        await js(`${doCartao('.excluir')}.click()`);
        await ate('o Excluir do card pergunta antes', () => perguntas.at(-1) === 'Excluir a imagem redis:7?');
        await ate('cancelar não exclui', 'fazendoNoContainer.size === 0');
        for (const [seletor, pergunta, restam] of [
            ['[data-imagem="redis:7"]', 'Excluir a imagem redis:7?', () => imagens.length === 1],
            ['[data-volume="dddddddddddd"]', 'Excluir o volume dddddddddddd?', () => volumes.length === 1],
            ['[data-build="site"]', 'Excluir o build site?', () => builds.length === 0],
        ]) {
            resposta = 1;
            await js(`${lixeira(seletor)}.click()`);
            await ate(`pergunta: ${pergunta}`, () => perguntas.at(-1) === pergunta);
            await ate('cancelar não exclui', 'fazendoNoContainer.size === 0');
            assert(!restam());
            resposta = 0;
            await js(`${lixeira(seletor)}.click()`);
            await ate(`exclui ${seletor}`, () => restam());
            await ate('some da lista', `!document.querySelector('${seletor}')`);
        }
        await ate('excluída, o card volta a oferecer Baixar', `!${doCartao('.excluir')} && !!${doCartao('.baixar')}`);
        await js('fecharImagens()');
        await abrirNaBarra('cache');
        await ate('mostra o cache', "$('cache-lista').innerText.replace(/\\s+/g, ' ').trim() === '3.5GB 2 itens'");
        await foto('78-listas');
        resposta = 1;
        await js(`${lixeira('[data-cache]')}.click()`);
        await ate('pergunta antes de limpar o cache', () => perguntas.at(-1) === 'Limpar o cache de build (3.5GB)?');
        await ate('cancelar mantém o cache', 'fazendoNoContainer.size === 0');
        assert(noCache);
        resposta = 0;
        await js(`${lixeira('[data-cache]')}.click()`);
        await ate('limpa o cache', "!$('cache-vazio').hidden");
        resposta = 1;
    }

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
