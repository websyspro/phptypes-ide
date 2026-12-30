'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, safeStorage, shell } = require('electron');
const { ProjetoAberto } = require('./aberto');
const { Composer, COMANDOS } = require('./composer');
const { lerComposer } = require('./composer-json');
const { Npm } = require('./npm');
const { acharNode, nodeOuErro, versaoDoNode } = require('./node');
const { criarProjeto } = require('./novo');
const { criarProjetoTypescript } = require('./novo-typescript');
const planilha = require('./planilha');
const { Php } = require('./php');
const { Preferencias } = require('./preferencias');
const { temTipos, lerProjeto, gravarProjeto, portaDe } = require('./projeto');
const { Publicador, acharGit } = require('./publicar');
const { gerarDist } = require('./dist');
const { Sites } = require('./site');
const { GitHub, repositorioDe } = require('./github');
const { Git } = require('./git');
const { Rotas } = require('./rotas');
const { Bancos, perigoDe } = require('./bancos');
const { Docker, FERRAMENTAS, acharDockerDesktop, acharDocker } = require('./docker');
const { Exec, conferirSessao } = require('./exec');
const { Imagens, conferirReferencia } = require('./imagens');
const { Instalador } = require('./instalar');
const { Motor } = require('./motor');
const { Containers } = require('./containers');
const { ARQUIVO: ARQUIVO_DO_ACTIONS } = require('./actions');
const { espelhoDe, geradoDe, ehCompilado } = require('./espelho');
const { compilar, lerConfiguracao, preparar, responde } = require('./execucao');
const { protegerNavegador, emularAparelho } = require('./navegador');
const { Versoes } = require('./versoes');

const RAIZ = path.join(__dirname, '..');
const ORIGENS = {
    '/monaco/': path.join(RAIZ, 'node_modules', 'monaco-editor', 'min'),
    '/xterm/': path.join(RAIZ, 'node_modules', '@xterm'),
    '/': path.join(RAIZ, 'tela'),
};
const FUNDO = '#1f1f1f';

if (process.env.PHPTYPES_DADOS) {
    app.setPath('userData', process.env.PHPTYPES_DADOS); // os testes não mexem nas preferências reais
}

protocol.registerSchemesAsPrivileged([
    { scheme: 'ide', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let janela;
/** pasta => ProjetoAberto, na ordem da lista */
const projetos = new Map();
let busca = 0; // conta as buscas no conteúdo; só a última responde
let atual = null; // a pasta do projeto em que a pessoa está
let donoDoComposer = null; // a pasta do projeto que mostra o que o Composer escreve
let podeFechar = false;
let publicacao = null; // publicação em andamento
let criacao = null; // projeto novo em andamento

const avisar = (canal, dados) => {
    if (janela && !janela.isDestroyed()) {
        janela.webContents.send(canal, dados);
    }
};
const preferencias = new Preferencias(() => path.join(app.getPath('userData'), 'preferencias.json'));
const sites = new Sites(() => path.join(app.getPath('userData'), 'sites.json'), safeStorage);
const bancos = new Bancos(() => path.join(app.getPath('userData'), 'conexoes'), safeStorage);
const rotas = new Rotas(() => path.join(app.getPath('userData'), 'rotas.json'), safeStorage);
/** Na pasta local do usuário: são arquivos grandes, que não devem ir para outras máquinas da rede. */
const PASTA_LOCAL = process.env.PHPTYPES_DADOS ?? path.join(process.env.LOCALAPPDATA ?? app.getPath('userData'), 'PHPTypes');
const PASTA_PHPS = path.join(PASTA_LOCAL, 'php');
/** O cliente do Docker que a IDE baixa; no fim do PATH, para um Docker instalado valer mais. */
const PASTA_DOCKER = path.join(PASTA_LOCAL, 'docker');
process.env.PATH = `${process.env.PATH ?? ''}${path.delimiter}${PASTA_DOCKER}`;
const phps = new Php(preferencias, PASTA_PHPS);
const versoes = new Versoes(PASTA_PHPS, (...a) => net.fetch(...a));
const composer = new Composer(
    path.join(PASTA_LOCAL, 'composer', 'composer.phar'),
    (...a) => net.fetch(...a),
    (texto) => avisar('saida', { pasta: donoDoComposer, texto }),
);
const npm = new Npm((texto) => avisar('saida', { pasta: donoDoComposer, texto }));
/** O Composer ou o npm está mexendo nos pacotes de algum projeto? */
const mudandoPacotes = () => composer.mudanca ?? npm.mudanca;
const publicador = new Publicador(composer, (...a) => net.fetch(...a), (texto) => avisar('saida', { pasta: donoDoComposer, texto }), (texto) => avisar('etapa', texto));
const docker = new Docker((pasta, texto) => avisar('saida', { pasta, texto }));
const containers = new Containers(docker);
const exec = new Exec(docker, (dados) => avisar('exec', dados));
const motor = new Motor();
const instalador = new Instalador(PASTA_DOCKER, (passo) => avisar('instalacao', passo));
let instalando = null;
/** O cliente que a IDE baixou, ainda sem o motor, conta como não instalado: o botão continua lá. */
const soOCliente = () => process.platform === 'win32' && !preferencias.motorNoWsl && !acharDockerDesktop() && acharDocker() === path.join(PASTA_DOCKER, 'docker.exe');
const imagens = new Imagens(() => exec.canal(), (dados) => avisar('imagem', dados));
let paraContainer = []; // os arquivos escolhidos para o envio
const git = new Git(publicador, (pasta, texto) => avisar('saida', { pasta, texto }));

app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('ide', servirTela);
    if (preferencias.motorNoWsl && !acharDockerDesktop()) {
        motor.ligar().catch(() => {}); // a tela mostra desligado, com o botão de ligar
    }
    criarJanela();
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
    projetos.forEach((p) => p.fecharAgora());
    versoes.cancelar();
    composer.cancelar();
    npm.cancelarAgora();
    docker.cancelar();
    exec.fecharTudo(); // depois do cancelar, para o encerramento dos terminais não ser cancelado junto
    motor.fechar();
    bancos.fechar();
});

/** Entrega os arquivos da tela, do Monaco e do terminal, e nada fora dessas pastas. */
function servirTela(pedido) {
    const caminho = decodeURIComponent(new URL(pedido.url).pathname);
    const prefixo = Object.keys(ORIGENS).find((p) => caminho.startsWith(p)); // '/' é o último, e serve o resto
    const base = ORIGENS[prefixo];
    const arquivo = path.resolve(base, caminho.slice(prefixo.length));
    if (!arquivo.startsWith(base + path.sep)) {
        return new Response('Não encontrado', { status: 404 });
    }
    return net.fetch(pathToFileURL(arquivo).href);
}

function criarJanela() {
    janela = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 720,
        minHeight: 480,
        backgroundColor: FUNDO,
        roundedCorners: false, // cantos retos no Windows 11: maximizada ou não
        title: 'PHPTypes',
        titleBarStyle: 'hidden', // os botões da janela são nossos, na barra da IDE: assim o que abre por cima cobre tudo
        webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, webviewTag: true },
    });
    protegerNavegador(janela, (tecla) => avisar('tecla', tecla));
    janela.loadURL('ide://app/index.html');

    // A janela só mostra a própria IDE; links abrem no navegador.
    janela.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/.test(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });
    janela.webContents.on('will-navigate', (evento) => evento.preventDefault());

    if (!app.isPackaged) {
        janela.webContents.on('before-input-event', (_, tecla) => {
            if (tecla.type === 'keyDown' && tecla.control && tecla.shift && tecla.key.toLowerCase() === 'i') {
                janela.webContents.toggleDevTools();
            }
        });
    }
    janela.on('maximize', () => avisar('maximizada', true));
    janela.on('unmaximize', () => avisar('maximizada', false));
    janela.on('close', (evento) => {
        if (!podeFechar) {
            evento.preventDefault();
            avisar('quer-fechar');
        }
    });
}

/** Acrescenta um projeto aos que estão na janela. */
async function abrirProjeto(pasta) {
    await phps.procurar();
    const p = new ProjetoAberto(pasta, {
        avisar, composer, npm, phps,
        quemUsa: (porta) => [...projetos.values()].find((o) => o.execucao.endereco?.endsWith(`:${porta}`))?.nome ?? null,
    });
    p.execucao.ligarRecarga(preferencias.recarga);
    if (!projetos.has(atual)) {
        atual = pasta; // mais um projeto na janela não troca o atual, como na tela
    }
    projetos.set(pasta, p);
    p.iniciarTphp();
    preferencias.lembrarPasta(pasta);
    preferencias.abertas = [...projetos.keys()];
    return { pasta, nome: p.nome, node: p.node };
}

async function escolherPasta(title) {
    const { canceled, filePaths } = await dialog.showOpenDialog(janela, { title, properties: ['openDirectory', 'createDirectory'] });
    return canceled ? null : filePaths[0];
}

function conferirPasta(pasta) {
    if (!ehPasta(pasta)) {
        throw new Error(`Pasta não encontrada: ${pasta}`);
    }
    return path.resolve(pasta);
}

function phpDaPagina(pasta) {
    const php = phps.doProjeto(pasta);
    if (!php) {
        throw new Error('Escolha um PHP para o projeto, ao lado do botão Rodar.');
    }
    return php.caminho;
}

/** @returns {Promise<{ caminho: ?string, versao: ?string }>} */
async function nodeDaMaquina() {
    const caminho = acharNode();
    return { caminho, versao: caminho && await versaoDoNode(caminho) };
}

/** O programa que roda o projeto: o PHP escolhido para ele ou o Node.js. */
const executavelDe = (p) => (p.node ? nodeOuErro() : phpDaPagina(p.pasta));

/** Salva, grava os secrets e envia o projeto; o GitHub Actions faz o resto. */
async function publicarSite(pasta, pedido) {
    const { instalado, repositorio, dentroDeOutro, origem } = await publicador.situacaoDoGit(pasta);
    const noGitHub = repositorioDe(origem);
    if (!instalado || !repositorio || dentroDeOutro || !noGitHub) {
        throw new Error(dentroDeOutro
            ? 'Este projeto está dentro de outro repositório do Git. Ele precisa de um só dele.'
            : 'O projeto precisa do Git e de um repositório no GitHub. No terminal: git init e git remote add origin com o endereço dele.');
    }
    const php = phps.doTphp(pasta);
    if (!php) {
        throw new Error('É preciso um PHP 8.1 ou mais novo. Baixe um ao lado do botão Rodar.');
    }
    const ramo = await publicador.ramo(pasta);
    await sites.salvar(pasta, pedido, ramo);
    const secrets = sites.secrets(pasta);
    await publicador.ignorarVendor(pasta);
    await publicador.conferirProjeto(pasta);
    if (!await confirmarPublicacao(noGitHub, ramo, Object.keys(secrets), await publicador.mudancas(pasta))) {
        return { cancelado: true };
    }
    avisar('etapa', 'Gravando os secrets no GitHub…');
    const github = new GitHub((...a) => net.fetch(...a), acharGit(), noGitHub);
    await github.entrar();
    await github.gravarSecrets(php.caminho, secrets);
    secrets.ENV_FILE && sites.lembrarEnvio(pasta);
    if (!await publicador.enviarProjeto(pasta, ramo)) {
        await github.publicarDeNovo(path.basename(ARQUIVO_DO_ACTIONS), ramo);
    }
    return { repositorio: noGitHub };
}

async function confirmarPublicacao(repositorio, ramo, secrets, mudancas) {
    const LISTADOS = 12;
    const arquivos = [...mudancas.slice(0, LISTADOS), ...(mudancas.length > LISTADOS ? [`e mais ${mudancas.length - LISTADOS}`] : [])];
    const { response } = await dialog.showMessageBox(janela, {
        type: 'question',
        message: `Publicar em ${repositorio}?`,
        detail: `A IDE usa o login do GitHub que já está no seu Git.\n\nSecrets: ${secrets.join(', ')}\n\n${
            arquivos.length > 0 ? `Arquivos que mudaram e vão para o ramo ${ramo}:\n${arquivos.join('\n')}` : `Nenhum arquivo mudou no ramo ${ramo}.`}`,
        buttons: ['Publicar', 'Cancelar'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
    });
    return response === 0;
}

const SEGREDO_NA_COPIA = 60_000;

/** Um segredo não fica esperando na área de transferência. */
function copiar(texto, segredo) {
    clipboard.writeText(texto);
    segredo && setTimeout(() => clipboard.readText() === texto && clipboard.clear(), SEGREDO_NA_COPIA);
}

/** Muda os pacotes com o PHP do projeto, e o tphp relê as classes do vendor. */
async function mudarPacotes(mudar, p = doProjeto()) {
    if (mudandoPacotes()) {
        throw new Error('Espere terminar a mudança de pacotes que está em andamento.');
    }
    donoDoComposer = p.pasta;
    try {
        return await mudar(executavelDe(p), p.pasta, p.gerente);
    } finally {
        if (projetos.has(p.pasta)) {
            await Promise.all([p.reiniciarTphp(), p.execucao.mudouVendor()]);
        }
    }
}

function ferramentaDoDocker(id) {
    if (!Object.hasOwn(FERRAMENTAS, id)) {
        throw new Error('Ferramenta desconhecida.');
    }
    return id;
}

/** Um commit ou envio por vez, e nunca no meio de uma publicação. */
async function usarGit(qual, fazer) {
    const { pasta } = doProjeto(qual);
    if (publicacao || mudandoPacotes()) {
        throw new Error('Espere terminar o que está em andamento.');
    }
    donoDoComposer = pasta;
    publicacao = fazer(pasta);
    try {
        return await publicacao;
    } finally {
        publicacao = null;
    }
}

async function confirmarDesfazer(nome, tipo) {
    const { response } = await dialog.showMessageBox(janela, {
        type: 'warning',
        message: tipo === 'novo' ? `Excluir ${path.posix.basename(nome)}?` : `Desfazer as mudanças em ${path.posix.basename(nome)}?`,
        detail: tipo === 'novo' ? 'O arquivo é novo e ainda não está em nenhum commit. Dá para recuperar pela Lixeira.'
            : 'O arquivo volta a ser como no último commit. As mudanças feitas depois dele não dão para recuperar.',
        buttons: [tipo === 'novo' ? 'Excluir' : 'Desfazer', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
    });
    return response === 0;
}

/** @param {string} pasta sem ela, vale o projeto em que a pessoa está */
function doProjeto(pasta = atual) {
    const p = projetos.get(pasta);
    if (!p) {
        throw new Error('Nenhuma pasta aberta.');
    }
    return p;
}

/** O projeto deste arquivo. Fora de todos, o atual, que recusa o caminho. */
const donoDe = (caminho) => [...projetos.values()].find((p) => p.tem(caminho)) ?? doProjeto();
const donoDoEndereco = (uri) => donoDe(fileURLToPath(uri));

/** Grava na pasta temporária do sistema, uma por exportação, e abre no programa da pessoa. @returns {Promise<string>} onde ficou */
async function salvarPlanilha(resultado, formato, nome, opcoes) {
    const excel = formato === 'xlsx';
    return salvarEAbrir(nome, excel ? 'xlsx' : 'csv', excel ? planilha.xlsx(resultado) : planilha.csv(resultado, opcoes));
}

async function salvarEAbrir(nome, extensao, dados) {
    const limpo = String(nome).replace(/[\\/:*?"<>|\x00-\x1F]+/g, ' ').trim().slice(0, 80) || 'resultado';
    // pasta nova a cada vez: o arquivo anterior pode estar aberto no Excel, que o trava
    const pasta = await fs.promises.mkdtemp(path.join(app.getPath('temp'), 'phptypes-exportar-'));
    const onde = path.join(pasta, `${limpo}.${extensao}`);
    await fs.promises.writeFile(onde, dados);
    // 1 segundo antes de abrir: dá para ver o "Exportando…", que passava rápido demais
    await new Promise((seguir) => setTimeout(seguir, 1000));
    const falha = await shell.openPath(onde);
    if (falha) {
        throw new Error(`O arquivo está em ${onde}, mas não abriu: ${falha}`);
    }
    return onde;
}

/** O SVG do diagrama numa página só, do tamanho dele. A janela fica escondida e não roda script. */
async function diagramaEmPdf(svg) {
    const [, largura, altura] = /^<svg[^>]*? width="(\d+)" height="(\d+)"/.exec(svg) ?? [];
    const pasta = await fs.promises.mkdtemp(path.join(app.getPath('temp'), 'phptypes-diagrama-'));
    const pagina = path.join(pasta, 'diagrama.html');
    await fs.promises.writeFile(pagina, `<!doctype html><meta charset="utf-8"><style>@page { size: ${largura}px ${altura}px; margin: 0 } body { margin: 0 } svg { display: block }</style>${svg}`);
    const escondida = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
    try {
        await escondida.loadFile(pagina);
        return await escondida.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    } finally {
        escondida.destroy();
        await fs.promises.rm(pasta, { recursive: true, force: true });
    }
}

const acoes = {
    minimizarJanela: () => janela.minimize(),
    maximizarJanela: () => (janela.isMaximized() ? janela.unmaximize() : janela.maximize()),
    fecharJanela: () => janela.close(), // como o X do sistema: pergunta antes, se houver o que salvar
    janelaMaximizada: () => janela.isMaximized(),
    inicio: () => {
        // O próprio Electron recebe a pasta da IDE como argumento; ela não é o projeto.
        const abrir = process.argv.slice(1).findLast((a) => path.isAbsolute(a) && path.resolve(a) !== RAIZ && ehPasta(a));
        // Só abre sozinho o que foi pedido ao iniciar; sem isso, a pessoa escolhe na tela inicial.
        return { recentes: preferencias.recentes.filter(ehPasta), abrir: abrir ? [abrir] : [] };
    },
    /** Fecha os que estão na janela e abre este. @returns {Promise<?{ pasta: string, nome: string }>} null se a pessoa desistiu */
    abrirPasta: async (pasta) => {
        const escolhida = pasta ?? await escolherPasta('Abrir pasta do projeto');
        if (escolhida === null) {
            return null;
        }
        const nova = conferirPasta(escolhida);
        if (mudandoPacotes()) {
            throw new Error('Os pacotes deste projeto estão mudando. Espere terminar.');
        }
        const antigos = [...projetos.values()];
        projetos.clear();
        await Promise.all(antigos.map((p) => p.fechar()));
        return abrirProjeto(nova);
    },
    /** Junta mais um projeto aos que estão na janela. */
    adicionarPasta: async (pasta) => {
        const escolhida = pasta ?? await escolherPasta('Adicionar pasta à janela');
        if (escolhida === null) {
            return null;
        }
        const nova = conferirPasta(escolhida);
        const igual = [...projetos.values()].find((p) => path.relative(p.pasta, nova) === '');
        if (igual) {
            return { pasta: igual.pasta, nome: igual.nome, node: igual.node };
        }
        const volta = [...projetos.values()].find((p) => p.tem(nova) || !path.relative(nova, p.pasta).startsWith('..') && !path.isAbsolute(path.relative(nova, p.pasta)));
        if (volta) {
            throw new Error(`Uma dessas pastas está dentro da outra: ${path.basename(nova)} e ${volta.nome}. Abra só uma delas.`);
        }
        return abrirProjeto(nova);
    },
    /** Só sai da janela; nada é apagado. */
    tirarProjeto: async (pasta) => {
        const p = doProjeto(pasta);
        if ((mudandoPacotes() || publicacao) && donoDoComposer === pasta) {
            throw new Error('Os pacotes deste projeto estão mudando. Espere terminar.');
        }
        projetos.delete(pasta);
        preferencias.abertas = [...projetos.keys()];
        if (atual === pasta) {
            atual = null;
        }
        await p.fechar();
    },
    /** @param {?string} pasta o projeto em que a pessoa está agora */
    usarProjeto: (pasta) => { atual = pasta; },
    /** Os de todos os projetos da janela. */
    todosOsArquivos: async () => {
        const listas = await Promise.all([...projetos.values()].map(async (p) => {
            const { arquivos, faltaram } = await p.arquivos.todos();
            return { arquivos: arquivos.map((a) => ({ ...a, pasta: p.pasta })), faltaram };
        }));
        return { arquivos: listas.flatMap((l) => l.arquivos), faltaram: listas.some((l) => l.faltaram) };
    },
    /** Dentro dos arquivos de todos os projetos. @returns {Promise<?object>} null se já há uma busca mais nova */
    procurarNoConteudo: async (pedido) => {
        const vez = ++busca;
        const desistiu = () => vez !== busca;
        const listas = await Promise.all([...projetos.values()].map(async (p) => {
            const { arquivos, ...resto } = await p.arquivos.procurar(pedido, desistiu);
            return { ...resto, arquivos: arquivos.map((a) => ({ ...a, pasta: p.pasta })) };
        }));
        return desistiu() ? null : {
            arquivos: listas.flatMap((l) => l.arquivos),
            total: listas.reduce((soma, l) => soma + l.total, 0),
            faltaram: listas.some((l) => l.faltaram),
        };
    },
    editar: (acao) => ['cut', 'copy', 'paste'].includes(acao) && janela.webContents[acao](),
    sobre: () => ({
        ide: require('../package.json').version, tphp: require('tphp/package.json').version, electron: process.versions.electron,
    }),
    listar: (pasta) => donoDe(pasta).arquivos.listar(pasta),
    ler: (arquivo) => donoDe(arquivo).arquivos.ler(arquivo),
    gravar: (arquivo, texto) => {
        const { execucao, arquivos } = donoDe(arquivo);
        execucao.salvou(arquivo);
        return arquivos.gravar(arquivo, texto);
    },
    criar: (caminho, ehPastaNova) => donoDe(caminho).arquivos.criar(caminho, ehPastaNova),
    /**
     * Manda para a Lixeira, depois de perguntar.
     * @param {boolean} temSujos há mudanças não salvas no que será excluído
     * @returns {Promise<?string[]>} o que saiu, ou null se a pessoa desistiu
     */
    excluir: async (caminho, temSujos) => {
        const p = donoDe(caminho);
        if (!fs.existsSync(caminho)) {
            throw new Error(`Não existe mais: ${path.basename(caminho)}`);
        }
        const lista = p.arquivos.comOGerado(caminho);
        const pasta = ehPasta(caminho);
        const detalhes = [
            pasta && 'Tudo que está na pasta vai junto.',
            lista.length > 1 && `O ${path.basename(lista[0])}, gerado por ele, vai junto.`,
            temSujos && 'As mudanças não salvas serão perdidas.',
            'Dá para recuperar pela Lixeira.',
        ];
        const { response } = await dialog.showMessageBox(janela, {
            type: 'warning',
            message: `Excluir ${path.basename(caminho)}?`,
            detail: detalhes.filter(Boolean).join('\n'),
            buttons: ['Excluir', 'Cancelar'],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        });
        if (response !== 0) {
            return null;
        }
        for (const c of lista) {
            await shell.trashItem(c).catch(() => {
                throw new Error(`O Windows não deixou excluir ${path.basename(c)}. Veja se outro programa está usando.`);
            });
        }
        if (pasta) {
            await p.reiniciarTphp();
        }
        return lista;
    },
    renomear: async (caminho, nome) => {
        const pasta = ehPasta(caminho);
        const p = donoDe(caminho);
        const trocas = p.arquivos.renomear(caminho, nome);
        if (pasta) {
            await p.reiniciarTphp();
        }
        return trocas;
    },
    classeNoCursor: (uri, posicao) => donoDoEndereco(uri).tphp.classeNoCursor(uri, posicao),
    trocasDaClasse: (pedido) => {
        const p = pedido.de ? donoDe(pedido.de) : donoDoEndereco(pedido.uri);
        return p.tphp.trocasDaClasse(p.pasta, pedido);
    },
    mostrarNoExplorador: (caminho) => shell.showItemInFolder(donoDe(caminho).arquivos.dentro(caminho)),
    explicar: (uri, posicao) => donoDoEndereco(uri).tphp.explicar(uri, posicao),
    declaracao: (uri, posicao) => {
        const p = donoDoEndereco(uri);
        return p.tphp.declaracao(p.pasta, uri, posicao);
    },
    contarUsos: (uri) => donoDoEndereco(uri).tphp.contarUsos(uri),
    referencias: (uri, posicao) => {
        const p = donoDoEndereco(uri);
        return p.tphp.referencias(p.pasta, uri, posicao);
    },
    completar: (uri, ...a) => donoDoEndereco(uri).tphp.completar(uri, ...a),
    // Só dos projetos TypeScript: a tela pede para os arquivos deles.
    detalharSugestao: (uri, ...a) => donoDoEndereco(uri).tphp.detalhar(uri, ...a),
    parametrosNoCursor: (uri, posicao) => donoDoEndereco(uri).tphp.parametros(uri, posicao),
    formatarNoServidor: (uri, espacos, comTab) => donoDoEndereco(uri).tphp.formatar(uri, espacos, comTab),
    /** O arquivo tem tipos e gera um PHP comum? */
    ehCompilado: (caminho) => ehCompilado(donoDe(caminho).pasta, caminho),
    /** @returns {Promise<{ gerado?: string, erros?: object[], semPhp?: boolean, mensagem?: string }>} */
    compilarArquivo: async (caminho) => {
        const { pasta, arquivos, execucao } = donoDe(caminho);
        arquivos.dentro(caminho);
        if (!ehCompilado(pasta, caminho)) {
            throw new Error('Só arquivos com tipos são compilados.');
        }
        const php = phps.doTphp(pasta);
        const r = php ? await compilar(php.caminho, pasta, false, { arquivo: caminho, saida: espelhoDe(pasta) }) : { semPhp: true };
        if (r.semPhp) {
            return { semPhp: true };
        }
        execucao.mostrarGerados(pasta, r.gerados);
        return r.codigo === 0 ? { gerado: geradoDe(pasta, caminho) } : { erros: r.erros, mensagem: r.texto.trim() };
    },
    /**
     * Compila o projeto, se ele tem tipos, e roda um script do composer.json.
     * @returns {Promise<{ erros?: object[], semPhp?: boolean, mensagem?: string }>}
     */
    rodarScript: async (caminho, nome, ignorarTipos = false) => {
        const { pasta, arquivos, scripts, node } = donoDe(caminho);
        arquivos.dentro(caminho);
        if (node && path.basename(caminho).toLowerCase() === 'package.json') {
            scripts.rodar(nodeOuErro(), path.dirname(caminho), nome);
            return {};
        }
        if (path.basename(caminho).toLowerCase() !== 'composer.json') {
            throw new Error('Os scripts ficam no composer.json.');
        }
        if (/\bphp-type\b/.test([lerComposer(path.dirname(caminho)).dados.scripts?.[nome]].flat().join('\n'))) {
            scripts.rodar(phpDaPagina(pasta), path.dirname(caminho), nome); // ele precisa dos originais, que a cópia não tem
            return {};
        }
        const r = await preparar(phps.doTphp(pasta)?.caminho, pasta, ignorarTipos);
        if (r.semPhp) {
            return { semPhp: true };
        }
        if (r.codigo !== 0) {
            return { erros: r.erros, mensagem: r.texto.trim() };
        }
        scripts.rodar(phpDaPagina(pasta), path.join(r.onde, path.relative(pasta, path.dirname(caminho))), nome);
        return {};
    },
    /** @returns {Promise<{ semPhp?: boolean, erros?: object[], mensagem?: string, pasta?: string }>} */
    gerarDist: (qual) => {
        const { pasta } = doProjeto(qual);
        if (publicacao || mudandoPacotes()) {
            throw new Error('Espere terminar o que está em andamento.');
        }
        return gerarDist(phps.doTphp(pasta)?.caminho, pasta);
    },
    pararScript: (nome, pasta) => doProjeto(pasta).scripts.parar(nome),
    rodar: (opcoes = {}) => {
        const { pasta, execucao, node } = doProjeto(opcoes.pasta);
        if (node) {
            return execucao.rodar(null, pasta, opcoes);
        }
        const [doTphp, daPagina] = [phps.doTphp(pasta), phps.doProjeto(pasta)];
        return doTphp ? execucao.rodar({ doTphp, daPagina }, pasta, opcoes) : { ok: false, semPhp: true };
    },
    parar: (pasta) => doProjeto(pasta).execucao.parar(),
    recargaLigada: () => preferencias.recarga,
    ligarRecarga: (ligada) => {
        preferencias.recarga = ligada === true;
        projetos.forEach((p) => p.execucao.ligarRecarga(preferencias.recarga));
    },
    abrirNoNavegador: (pasta) => doProjeto(pasta).execucao.abrirNavegador(),
    /** A página do projeto, no painel ao lado do editor. */
    emularAparelho: (id, aparelho) => emularAparelho(janela, id, aparelho),
    mostrarPagina: (pasta) => doProjeto(pasta).execucao.mostrarPagina(),
    /** @returns {Promise<{ versao: ?string, caminho: ?string }>} o Node.js desta máquina */
    versaoDoNode: () => nodeDaMaquina(),
    phps: () => {
        const { pasta } = doProjeto();
        return { lista: preferencias.phps, atual: phps.doProjeto(pasta), temTphp: phps.doTphp(pasta) !== null };
    },
    /** Usa este PHP da lista no projeto aberto. */
    usarPhp: async (caminho, qual) => {
        const p = doProjeto(qual);
        if (!preferencias.phps.some((p) => p.caminho === caminho)) {
            throw new Error('Esta versão do PHP não está na lista.');
        }
        await Promise.all([p.execucao.parar(), p.tphp.parar()]);
        preferencias.escolherPhp(p.pasta, caminho);
        p.iniciarTphp();
    },
    /** O que a aba de Novo projeto oferece. */
    opcoesDoNovo: async () => {
        await phps.procurar();
        const onde = [preferencias.pastaDosProjetos, preferencias.recentes[0] && path.dirname(preferencias.recentes[0])]
            .find((p) => p && ehPasta(p)) ?? app.getPath('documents');
        return {
            onde,
            phps: preferencias.phps,
            php: phps.doProjeto('')?.caminho,
            autor: preferencias.autor,
            empresa: preferencias.empresa,
            temGit: acharGit() !== null,
            node: (await nodeDaMaquina()).versao,
            porta: await portaParaNovo(),
        };
    },
    escolherOnde: async (atual, titulo = 'Onde criar o projeto?') => {
        const { canceled, filePaths } = await dialog.showOpenDialog(janela, {
            title: titulo, defaultPath: atual, properties: ['openDirectory', 'createDirectory'],
        });
        return canceled ? null : filePaths[0];
    },
    /** @returns {Promise<?{ pasta: string, abrir: ?string }>} null se foi cancelado */
    criarProjeto: async (pedido) => {
        if (criacao) {
            throw new Error('Já há um projeto sendo criado.');
        }
        const emTs = pedido.tipo === 'typescript';
        const php = preferencias.phps.find((p) => p.caminho === pedido.php);
        if (!php && !emTs) {
            throw new Error('Escolha uma versão do PHP.');
        }
        if (!mudandoPacotes()) {
            donoDoComposer = null;
        }
        const meios = { git: acharGit(), etapa: (texto) => avisar('etapa', texto) };
        criacao = emTs ? nodeDaMaquina().then((node) => criarProjetoTypescript(pedido, { ...meios, npm, node })) : criarProjeto(pedido, { ...meios, composer, php });
        try {
            const criado = await criacao;
            if (criado) {
                preferencias.pastaDosProjetos = pedido.onde;
                emTs || preferencias.escolherPhp(criado.pasta, php.caminho);
                preferencias.lembrarAutoria(pedido.autor, emTs ? preferencias.empresa : pedido.nome.split('/')[0]);
            }
            return criado;
        } finally {
            criacao = null;
        }
    },
    temTipos: () => temTipos(doProjeto().pasta),
    /** O que a aba de configurações mostra. */
    lerProjeto: async (qual) => {
        const { pasta } = doProjeto(qual);
        return { ...await lerProjeto(pasta), phps: preferencias.phps, php: phps.doProjeto(pasta)?.caminho };
    },
    /** @returns {Promise<{ lockAntigo: boolean }>} */
    gravarProjeto: async (mudancas, qual) => {
        const { pasta } = doProjeto(qual);
        if (publicacao || mudandoPacotes()) {
            throw new Error('Espere terminar o que está em andamento.');
        }
        gravarProjeto(pasta, mudancas);
        if (mudancas.nome === undefined || !fs.existsSync(path.join(pasta, 'composer.lock'))) {
            return { lockAntigo: false };
        }
        donoDoComposer = pasta;
        // O nome entra na conta que o Composer faz para saber se o composer.lock está em dia.
        const emDia = await composer.mudar(phpDaPagina(pasta), pasta, ['update', '--lock', '--no-install']).catch(() => false);
        return { lockAntigo: !emDia };
    },
    situacaoDoPacote: (qual) => {
        const { pasta } = doProjeto(qual);
        return publicador.situacao(pasta, preferencias.pastaDeZips ?? path.join(path.dirname(pasta), 'pacotes'));
    },
    publicarPacote: async (pedido, qual) => {
        const { pasta } = doProjeto(qual);
        const php = phps.doTphp(pasta);
        if (!php) {
            throw new Error('Para compilar, é preciso um PHP 8.1 ou mais novo. Baixe um ao lado do botão Rodar.');
        }
        if (publicacao || mudandoPacotes()) {
            throw new Error('Espere terminar o que está em andamento.');
        }
        donoDoComposer = pasta;
        publicacao = (async () => {
            if (pedido.destino === 'zip' && composer.phar() === null) {
                avisar('etapa', 'Baixando o Composer…');
                await composer.baixar();
            }
            return publicador.publicar(php.caminho, phpDaPagina(pasta), pasta, pedido);
        })();
        try {
            const resultado = await publicacao;
            if (resultado.destino === 'zip') {
                preferencias.pastaDeZips = pedido.pastaDeZips;
            }
            return resultado;
        } finally {
            publicacao = null;
        }
    },
    /** O que a aba Publicar projeto mostra. */
    lerSite: async (qual) => {
        const { pasta } = doProjeto(qual);
        const { origem, repositorio, dentroDeOutro = false } = await publicador.situacaoDoGit(pasta);
        return { ...sites.ler(pasta), git: { origem, repositorio, dentroDeOutro } };
    },
    /** @returns {Promise<boolean>} false se a pessoa quis manter o par que já existe */
    gerarChaves: async (qual) => {
        const { pasta } = doProjeto(qual);
        if (sites.ler(pasta).temChave) {
            const { response } = await dialog.showMessageBox(janela, {
                type: 'warning',
                message: 'Trocar o certificado deste site?',
                detail: 'A publicação para de funcionar até você pôr a chave pública nova na hospedagem e a privada nova no GitHub.',
                buttons: ['Trocar', 'Cancelar'],
                defaultId: 1,
                cancelId: 1,
                noLink: true,
            });
            if (response !== 0) {
                return false;
            }
        }
        sites.gerarChaves(pasta);
        return true;
    },
    salvarSite: async (pedido, qual) => {
        const { pasta } = doProjeto(qual);
        return sites.salvar(pasta, pedido, await publicador.ramo(pasta));
    },
    /** @returns {Promise<{ cancelado?: boolean, repositorio?: string }>} */
    publicarSite: async (pedido, qual) => {
        const { pasta } = doProjeto(qual);
        if (publicacao || mudandoPacotes()) {
            throw new Error('Espere terminar o que está em andamento.');
        }
        donoDoComposer = pasta;
        publicacao = publicarSite(pasta, pedido);
        try {
            return await publicacao;
        } finally {
            publicacao = null;
        }
    },
    copiarDoSite: (nome, qual) => copiar(sites.valorDe(doProjeto(qual).pasta, nome), ['SSH_PRIVATE_KEY', 'ENV_FILE'].includes(nome)),
    lerConexoes: () => bancos.ler(),
    guardarPastaDeConexoes: (pasta) => bancos.guardarPasta(pasta),
    guardarConexao: (dados) => bancos.guardarConexao(dados),
    moverConexao: (id, dentro) => bancos.mover(id, dentro),
    /** @returns {Promise<boolean>} false se a pessoa desistiu */
    excluirConexao: async (id) => {
        const { nome, tipo } = bancos.ler().find((i) => i.id === id) ?? {};
        const { response } = await dialog.showMessageBox(janela, {
            type: 'question',
            message: `Excluir "${nome}"?`,
            detail: tipo === 'pasta' ? 'As conexões e pastas de dentro dela continuam na lista.' : 'O banco de dados continua como está. A IDE esquece a senha, o SQL e os SQLs salvos desta conexão.',
            buttons: ['Excluir', 'Cancelar'],
            defaultId: 1,
            cancelId: 1,
            noLink: true,
        });
        response === 0 && bancos.excluir(id);
        return response === 0;
    },
    testarConexao: (dados) => bancos.testar(dados),
    escolherSqlite: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(janela, {
            title: 'Qual é o banco SQLite?', defaultPath: atual ?? undefined, properties: ['openFile'],
            filters: [{ name: 'SQLite', extensions: ['sqlite', 'sqlite3', 'db', 'db3'] }, { name: 'Todos os arquivos', extensions: ['*'] }],
        });
        return canceled ? null : filePaths[0];
    },
    /** @returns {number} quantos entraram; os que já estão na lista ficam como estão */
    conexoesDoDocker: (qual) => {
        const { pasta } = doProjeto(qual);
        const guardadas = bancos.ler();
        const novos = docker.bancos(pasta).filter((b) => !guardadas.some((g) => g.servidor === b.servidor && g.porta === Number(b.porta) && g.banco === b.banco && g.base === b.base));
        novos.forEach((b) => bancos.guardarConexao({ ...b, nome: `${path.basename(pasta)} (Docker)` }));
        return novos.length;
    },
    desconectarBanco: (id) => bancos.desconectar(id),
    basesDaConexao: (id) => bancos.bases(id),
    tabelasDaBase: (id, base) => bancos.tabelas(id, base),
    colunasDaTabela: (id, base, tabela) => bancos.colunas(id, base, tabela),
    indicesDaTabela: (id, base, tabela) => bancos.indices(id, base, tabela),
    estrangeirasDaTabela: (id, base, tabela) => bancos.estrangeiras(id, base, tabela),
    referenciasDaTabela: (id, base, tabela) => bancos.referencias(id, base, tabela),
    gatilhosDaTabela: (id, base, tabela) => bancos.gatilhos(id, base, tabela),
    scriptDaTabela: (id, base, tabela, qual) => {
        if (!['select', 'insert', 'update', 'delete', 'merge', 'create'].includes(qual)) {
            throw new Error('Script desconhecido.');
        }
        return bancos.script(id, base, tabela, qual);
    },
    rotinasDaBase: (id, base, tipo) => bancos.rotinas(id, base, tipo === 'funcao' ? 'funcao' : 'procedimento'),
    parametrosDaRotina: (id, base, rotina) => bancos.parametros(id, base, rotina),
    scriptDaRotina: (id, base, rotina, qual) => bancos.scriptDaRotina(id, base, rotina, qual),
    linhasDaTabela: (id, base, tabela, pagina, quantas, por, filtro) => bancos.linhas(id, base, tabela, pagina, Math.min(Math.max(Math.trunc(Number(quantas)) || 200, 1), 1000), por, filtro),
    contarLinhas: (id, base, tabela, filtro) => bancos.contar(id, base, tabela, filtro),
    opcoesDaChave: (id, base, tabela, coluna, busca) => bancos.opcoes(id, base, tabela, coluna, busca),
    filtroDaChave: (id, pares) => bancos.filtroDaChave(id, pares),
    sqlDaTabela: (id, base, tabela, por, filtro) => bancos.sqlDaTabela(id, base, tabela, por, filtro),
    lerSql: (id, base) => bancos.lerSql(id, base),
    guardarSql: (id, base, texto) => bancos.guardarSql(id, base, texto),
    lerSalvos: (id, base, tabela) => bancos.lerSalvos(id, base, tabela),
    guardarSalvo: (id, base, salvo) => bancos.guardarSalvo(id, base, salvo),
    excluirSalvo: (id, qual) => bancos.excluirSalvo(id, qual),
    /** @returns {Promise<?object>} null se a pessoa desistiu */
    rodarSql: async (id, base, sql, aba, quantas) => {
        const perigo = perigoDe(sql);
        const { response } = perigo === null ? { response: 0 } : await dialog.showMessageBox(janela, {
            type: 'warning',
            message: `Executar em "${bancos.conexao(id).nome}"?`,
            detail: `${perigo} Isso não pode ser desfeito.`,
            buttons: ['Executar', 'Cancelar'],
            defaultId: 1,
            cancelId: 1,
            noLink: true,
        });
        return response === 0 ? bancos.rodarSql(id, base, sql, aba, quantas) : null;
    },
    cancelarSql: (id, base) => bancos.cancelarSql(id, base),
    maisDoResultado: (aba, qual, de, quantas) => bancos.maisDoResultado(aba, qual, de, quantas),
    ordenarResultado: (aba, qual, coluna, desc, quantas) => bancos.ordenarResultado(aba, qual, coluna, desc, quantas),
    /** @returns {Promise<?string>} onde ficou, ou null se a pessoa desistiu */
    comandosDaEdicao: (id, base, tabela, mudancas) => bancos.comandosDaEdicao(id, base, tabela, mudancas),
    salvarEdicao: (id, base, tabela, mudancas) => bancos.salvarEdicao(id, base, tabela, mudancas),
    // conteúdo: o texto do SVG, ou a imagem PNG já desenhada pela tela
    exportarDiagrama: async (formato, nome, conteudo) => {
        if (!['png', 'svg', 'pdf'].includes(formato)) {
            throw new Error('Formato desconhecido.');
        }
        const dados = formato === 'pdf' ? await diagramaEmPdf(String(conteudo))
            : formato === 'png' ? Buffer.from(conteudo) : String(conteudo);
        return salvarEAbrir(nome, formato, dados);
    },
    exportarResultado: (aba, qual, formato, nome, opcoes) => salvarPlanilha(bancos.resultado(aba, qual), formato, nome, opcoes),
    exportarTabela: async (id, base, tabela, formato, por, filtro, opcoes) => salvarPlanilha(await bancos.tudoDaTabela(id, base, tabela, por, filtro), formato, tabela.nome, opcoes),
    lerRotas: () => rotas.ler(),
    guardarRotas: (workspaces) => rotas.guardar(workspaces),
    /** @param {?string} qual o projeto aberto, para os endereços que começam com "/" */
    escolherArquivoDoCorpo: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(janela, { title: 'Arquivo para o corpo do pedido', buttonLabel: 'Escolher', properties: ['openFile'] });
        return canceled ? null : filePaths[0];
    },
    codigoDaRota: (rota, qual, linguagem) => {
        const aberto = qual ? doProjeto(qual) : null;
        return rotas.codigo(rota, aberto && (aberto.execucao.endereco ?? `http://localhost:${lerConfiguracao(aberto.pasta).porta}`), linguagem);
    },
    enviarRota: (workspace, rota, qual) => {
        const aberto = qual ? doProjeto(qual) : null;
        const servidor = aberto && (aberto.execucao.endereco ?? `http://localhost:${lerConfiguracao(aberto.pasta).porta}`);
        return rotas.enviar(workspace, rota, servidor);
    },
    cancelarRota: (workspace) => rotas.cancelar(workspace),
    esquecerCookiesDasRotas: (workspace) => rotas.esquecerCookies(workspace),
    estadoDoDocker: (pasta) => docker.estado(doProjeto(pasta).pasta),
    adicionarAoDocker: (pasta, id) => docker.adicionar(doProjeto(pasta).pasta, ferramentaDoDocker(id)),
    iniciarNoDocker: (pasta, ids) => docker.iniciar(doProjeto(pasta).pasta, ids.map(ferramentaDoDocker)),
    pararNoDocker: (pasta, ids) => docker.parar(doProjeto(pasta).pasta, ids.map(ferramentaDoDocker)),
    /** @returns {Promise<boolean>} false se a pessoa desistiu */
    tirarDoDocker: async (pasta, id) => {
        const { nome } = FERRAMENTAS[ferramentaDoDocker(id)];
        const { response } = await dialog.showMessageBox(janela, {
            type: 'question',
            message: `Tirar o ${nome} deste projeto?`,
            detail: 'Os dados ficam guardados no Docker, e a conexão continua no .env. Se você adicionar de novo, tudo volta.',
            buttons: ['Tirar', 'Cancelar'],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        });
        if (response !== 0) {
            return false;
        }
        await docker.tirar(doProjeto(pasta).pasta, id);
        return true;
    },
    copiarSenhaDoDocker: (pasta, id) => copiar(docker.senha(doProjeto(pasta).pasta, ferramentaDoDocker(id)), true),
    abrirPaginaDoDocker: (pasta, id) => shell.openExternal(docker.endereco(doProjeto(pasta).pasta, ferramentaDoDocker(id))),
    listarContainers: async () => {
        const estado = await containers.listar();
        return !estado.ligado && soOCliente() ? { ...estado, instalado: false } : estado;
    },
    /** @returns {Promise<'pronto'|'reiniciar'|'sair'>} */
    instalarDocker: () => {
        instalando ??= instalador.instalar(acharDocker() !== null && !soOCliente()).then(async (fim) => {
            if (fim === 'pronto' && process.platform === 'win32') {
                avisar('instalacao', { etapa: 'motor', texto: 'Ligando o Docker…' });
                preferencias.motorNoWsl = true;
                await motor.ligar();
            }
            return fim;
        }).finally(() => { instalando = null; });
        return instalando;
    },
    mudarContainer: (id, acao) => containers.mudar(id, acao),
    excluirContainer: (id) => containers.excluir(id), // a tela pergunta antes
    excluirDoDocker: (tipo, ref) => {
        if (tipo === 'cache') {
            return containers.limparCache();
        }
        if (!['imagem', 'volume', 'build'].includes(tipo)) {
            throw new Error('Não sei o que excluir.');
        }
        return containers.excluirItem(tipo, ref);
    },
    /** @returns {Promise<string[]>} os nomes, para a tela; os caminhos ficam aqui */
    escolherParaContainer: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(janela, { title: 'Enviar para o container', buttonLabel: 'Escolher', properties: ['openFile', 'multiSelections'] });
        if (canceled) {
            return []; // o que já estava na aba de envio continua valendo
        }
        paraContainer = filePaths;
        return filePaths.map((caminho) => path.basename(caminho));
    },
    conteudoDoContainer: (id, pasta) => containers.conteudo(id, pasta),
    /** Só envia o que a pessoa escolheu na janela do sistema. */
    enviarAoContainer: (id, pasta) => containers.enviar(id, paraContainer, pasta, (parte) => avisar('envio', { id, parte })),
    cancelarEnvio: () => containers.cancelarEnvio(),
    abrirExec: (sessao, id, colunas, linhas, nome) => exec.abrir(conferirSessao(sessao), id, colunas, linhas, nome),
    escreverNoExec: (sessao, texto) => exec.escrever(sessao, String(texto)),
    redimensionarExec: (sessao, colunas, linhas) => exec.redimensionar(sessao, colunas, linhas),
    fecharExec: (sessao) => exec.fechar(sessao),
    paginaDoDocker: () => shell.openExternal('https://www.docker.com/products/docker-desktop/'),
    pesquisarImagens: (termo) => imagens.pesquisar(termo),
    baixarImagem: (ref) => imagens.baixar(ref),
    cancelarImagem: () => imagens.cancelar(),
    imagensFavoritas: () => preferencias.imagensFavoritas,
    /** @returns {string[]} a lista depois da mudança */
    favoritarImagem: (ref, favorita) => {
        const outras = preferencias.imagensFavoritas.filter((r) => r !== conferirReferencia(ref));
        preferencias.imagensFavoritas = favorita ? [...outras, ref] : outras;
        return preferencias.imagensFavoritas;
    },
    criarContainer: (pedido) => containers.criar(pedido),
    /** A primeira porta, a partir desta, que nenhum programa e nenhum container usa. */
    portaLivre: async (preferida, usadas) => {
        const livre = (porta) => new Promise((resolve) => {
            const teste = require('net').createServer().once('error', () => resolve(false));
            teste.listen(porta, '127.0.0.1', () => teste.close(() => resolve(true)));
        });
        let porta = Number(preferida);
        while (porta < 65535 && (usadas.includes(String(porta)) || !await livre(porta))) {
            porta++;
        }
        return String(porta);
    },
    logsDoContainer: (id) => containers.logs(id),
    statsDoContainer: (id) => containers.stats(id),
    abrirDockerDesktop: async () => {
        if (preferencias.motorNoWsl && !acharDockerDesktop()) {
            return motor.ligar();
        }
        const programa = acharDockerDesktop();
        const erro = programa ? await shell.openPath(programa) : 'não achei';
        if (erro) {
            throw new Error('Não consegui abrir o Docker Desktop. Abra pelo menu Iniciar.');
        }
    },
    estadoDoGit: (pasta) => git.estado(doProjeto(pasta).pasta),
    compararNoGit: (pasta, nome) => {
        const { arquivos } = doProjeto(pasta);
        return git.comparar(pasta, nome, (caminho) => arquivos.ler(caminho));
    },
    fazerCommit: (pasta, mensagem, nomes) => usarGit(pasta, () => git.commit(pasta, mensagem, nomes)),
    enviarAoGit: (pasta) => usarGit(pasta, () => git.enviar(pasta)),
    /** @returns {Promise<boolean>} false se a pessoa desistiu */
    desfazerNoGit: (pasta, nome) => usarGit(pasta, async () => {
        const { tipo } = await git.conferido(pasta, nome);
        if (!await confirmarDesfazer(nome, tipo)) {
            return false;
        }
        await git.desfazer(pasta, nome);
        tipo === 'novo' && await shell.trashItem(path.join(pasta, nome));
        return true;
    }),
    contaDoGit: (pasta) => git.conta(doProjeto(pasta).pasta),
    contasDoGit: (pasta) => git.contas(doProjeto(pasta).pasta),
    usarContaDoGit: (pasta, conta) => usarGit(pasta, () => git.usarConta(pasta, conta)),
    entrarNoGitHub: () => git.entrar(),
    pacotes: () => doProjeto().gerente.pacotes(doProjeto().pasta),
    novidadesDosPacotes: () => doProjeto().gerente.novidades(executavelDe(doProjeto()), doProjeto().pasta),
    procurarPacotes: (texto) => doProjeto().gerente.procurar(executavelDe(doProjeto()), doProjeto().pasta, texto),
    instalarPacotes: (qual) => mudarPacotes((executavel, pasta, gerente) => gerente.instalarTudo(executavel, pasta), doProjeto(qual)),
    adicionarPacote: (nome, dev) => mudarPacotes((executavel, pasta, gerente) => gerente.adicionar(executavel, pasta, nome, dev)),
    atualizarPacote: (nome, versao) => mudarPacotes((executavel, pasta, gerente) => gerente.atualizar(executavel, pasta, nome, versao)),
    removerPacote: (nome) => mudarPacotes((executavel, pasta, gerente) => gerente.remover(executavel, pasta, nome)),
    cancelarPacotes: () => [composer, npm].forEach((g) => g.cancelar()),
    /** @returns {Promise<{ semComposer?: boolean, cancelado?: boolean, achou?: string }>} */
    comandoDoComposer: (caminho, nome) => {
        const p = donoDe(caminho);
        p.arquivos.dentro(caminho);
        if (path.basename(caminho).toLowerCase() !== 'composer.json') {
            throw new Error('Este comando precisa de um composer.json.');
        }
        if (composer.phar() === null) {
            return { semComposer: true };
        }
        const rodar = (php) => composer.comando(php, path.dirname(caminho), nome);
        if (COMANDOS[nome]?.muda) {
            return mudarPacotes(rodar, p);
        }
        if (!mudandoPacotes()) {
            donoDoComposer = p.pasta;
        }
        return rodar(phpDaPagina(p.pasta));
    },
    baixarComposer: () => composer.baixar(),
    /** Versões do site oficial que ainda não estão nesta máquina. */
    phpsParaBaixar: async () => {
        const instaladas = new Set(preferencias.phps.map((p) => p.versao));
        return (await versoes.disponiveis()).filter((v) => !instaladas.has(v.versao));
    },
    /** @returns {Promise<?string>} o PHP instalado, ou null se foi cancelado */
    baixarPhp: async (versao) => {
        const caminho = await versoes.baixar(versao, (porcentagem) => avisar('baixando', { versao, porcentagem }));
        if (caminho) {
            await phps.adicionar(caminho);
        }
        return caminho;
    },
    cancelarPhp: () => versoes.cancelar(),
    /** @returns {Promise<?string>} o PHP acrescentado à lista */
    adicionarPhp: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(janela, {
            title: 'Onde está o PHP?',
            filters: process.platform === 'win32' ? [{ name: 'php.exe', extensions: ['exe'] }] : [],
            properties: ['openFile'],
        });
        if (canceled) {
            return null;
        }
        await phps.adicionar(filePaths[0]);
        return filePaths[0];
    },
    /** @returns {Promise<'salvar'|'descartar'|'cancelar'>} */
    perguntarSalvar: async (nomes) => {
        const { response } = await dialog.showMessageBox(janela, {
            type: 'warning',
            message: nomes.length === 1 ? `Salvar as mudanças em ${nomes[0]}?` : `Salvar as mudanças em ${nomes.length} arquivos?`,
            detail: nomes.length === 1 ? 'Sem salvar, elas serão perdidas.' : nomes.join('\n'),
            buttons: ['Salvar', 'Não salvar', 'Cancelar'],
            defaultId: 0,
            cancelId: 2,
            noLink: true,
        });
        return ['salvar', 'descartar', 'cancelar'][response];
    },
    fechar: async () => {
        composer.cancelar();
        npm.cancelarAgora();
        await criacao?.catch(() => {}); // apaga o que ficou pela metade
        await publicacao?.catch(() => {});
        podeFechar = true;
        janela.close();
    },
};
for (const [nome, acao] of Object.entries(acoes)) {
    ipcMain.handle(nome, async (_, ...argumentos) => {
        // O Electron acrescenta texto técnico aos erros; assim a tela recebe só a mensagem.
        try {
            return { valor: await acao(...argumentos) };
        } catch (e) {
            return { erro: e.message };
        }
    });
}
ipcMain.on('documento', (_, metodo, params) => {
    const caminho = fileURLToPath(params.textDocument.uri);
    [...projetos.values()].find((p) => p.tem(caminho))?.tphp.documento(metodo, params); // o projeto pode ter saído da janela
});

/** A primeira porta livre que nenhum projeto conhecido usa. */
async function portaParaNovo() {
    const usadas = new Set([...projetos.keys(), ...preferencias.recentes].map(portaDe));
    let porta = 8000;
    while (usadas.has(porta) || await responde(porta)) {
        porta++;
    }
    return porta;
}

function ehPasta(caminho) {
    return fs.statSync(caminho, { throwIfNoEntry: false })?.isDirectory() ?? false;
}
