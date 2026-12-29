'use strict';
/* global ponte, $, criar, tentar, recado, icone, abertos, ativo, editor, selecionada:writable, expandidas, errosDoF5:writable, dentroDe, nomeDe, pastaDe, estaSujo, temServidor,
   avisarAbertura, ativar, descartar, resolverSujos, desenharArvore, desenharAbas, mostrarProblemas, mostrarPainel, mostrarPhp, rodar, comandoRodando,
   ficha, fichaNaFrente, podeFecharFicha, tirarFicha, mostrarFicha, site, podeFecharSite, tirarSite, tirarNavegador, pacote, podeFecharPacote, tirarPacote, fecharComposer, nomearPacotes, abaNaFrente, atualizarPainel, refazerBusca, atualizarGit, atualizarDocker, atualizarRotas */

/** pasta => { pasta, nome, node, servidor, ligado, rodando, scripts, saida }, na ordem da lista. node: é TypeScript. servidor: o endereço; um programa sem página fica ligado e não tem */
const projetos = new Map();
let projeto = null; // o do arquivo na tela: é o do F5, do Composer e da versão do PHP
let naSaida = null; // o que a aba Saída mostra

const LINHAS_DA_SAIDA = 2000;
const variosProjetos = () => projetos.size > 1;
const donoDe = (caminho) => [...projetos.values()].find((p) => dentroDe(caminho, p.pasta));

// ---------- Abrir e tirar ----------

/** Fecha os que estão na janela e abre este. */
async function abrirPasta(pasta) {
    if (!await resolverSujos([...abertos.values()]) || !await podeFecharFicha() || !await podeFecharSite() || !podeFecharPacote() || estaLigando([...projetos.values()])) {
        return;
    }
    const novo = await ponte.abrirPasta(pasta);
    if (!novo) {
        return;
    }
    if (projeto === null) {
        ferramenta = 'arquivos'; // veio do início ou das ferramentas: a pasta abre no explorador
        desenharFerramentas();
    }
    soFerramentas = false;
    [...abertos.keys()].forEach(descartar);
    projetos.clear();
    expandidas.clear();
    errosDoF5 = [];
    fecharComposer();
    entrar(novo);
    tirarSite();
    tirarPacote();
    tirarFicha();
    mostrarProblemas();
    await Promise.all([desenharArvore(), mostrarPhp(true)]);
}

/** Junta mais um projeto. O atual continua sendo o do arquivo aberto. */
async function adicionarPasta(pasta) {
    const novo = await ponte.adicionarPasta(pasta);
    if (!novo) {
        return;
    }
    if (!projetos.has(novo.pasta)) {
        entrar(novo);
    }
    mostrarFicha(fichaNaFrente()); // sem nenhum projeto, a tela era outra
    await Promise.all([desenharArvore(), mostrarPhp(true)]);
}

function entrar({ pasta, nome, node }) {
    const novo = { pasta, nome, node, servidor: null, ligado: false, rodando: false, scripts: [], saida: [] };
    projetos.set(pasta, novo);
    expandidas.add(pasta);
    if (projeto === null || projetos.get(projeto.pasta) !== projeto) { // a mesma pasta, reaberta, é outro projeto
        usarProjeto(novo);
    } else {
        mostrarProjeto();
    }
}

/** Só sai da janela; nada é apagado. */
async function tirarProjeto(p) {
    const dele = [...abertos.values()].filter((a) => dentroDe(a.caminho, p.pasta));
    const comFicha = ficha !== null && ficha.pasta === p.pasta;
    const comSite = site !== null && site.pasta === p.pasta;
    const comPacote = pacote !== null && pacote.pasta === p.pasta;
    if (estaLigando([p]) || !await resolverSujos(dele) || (comFicha && !await podeFecharFicha()) || (comSite && !await podeFecharSite()) || (comPacote && !podeFecharPacote())) {
        return;
    }
    await ponte.tirarProjeto(p.pasta);
    projetos.delete(p.pasta);
    dele.forEach((a) => descartar(a.caminho));
    [...expandidas].filter((c) => dentroDe(c, p.pasta)).forEach((c) => expandidas.delete(c));
    guardarErros(p.pasta, []);
    if (ativo !== null && !abertos.has(ativo)) {
        ativar([...abertos.keys()].pop() ?? null);
    }
    if (projeto === p) {
        usarProjeto((ativo && donoDe(ativo)) ?? [...projetos.values()][0] ?? null);
    } else {
        naSaida = naSaida === p ? projeto : naSaida;
        mostrarProjeto();
    }
    if (projeto === null) {
        fecharComposer();
        await desenharRecentes();
    }
    comSite && tirarSite();
    comPacote && tirarPacote();
    comFicha ? tirarFicha() : mostrarFicha(fichaNaFrente());
    mostrarProblemas();
    await desenharArvore();
}

/** Um servidor no meio do caminho ficaria ligado sem dono. */
function estaLigando(lista) {
    const p = lista.find((x) => x.rodando);
    p && recado(`Espere o servidor de ${p.nome} terminar de ligar.`);
    return p !== undefined;
}

async function desenharRecentes() {
    const { recentes, abrir } = await ponte.inicio();
    $('recentes').hidden = recentes.length === 0;
    $('recentes').querySelector('ul').replaceChildren(...recentes.map((pasta) => criar('li', {}, criar('button', {
        onclick: () => tentar(() => abrirPasta(pasta)),
    }, icone('pasta'), criar('b', { textContent: nomeDe(pasta) }), criar('small', { textContent: pasta })))));
    return abrir;
}

/** Fica na tela inicial: só abre o que foi pedido ao iniciar a IDE. */
async function comecar() {
    for (const pasta of await desenharRecentes()) {
        await tentar(() => abrirPasta(pasta));
    }
}

// ---------- O projeto atual ----------

function usarProjeto(p) {
    if (p === undefined || p === projeto) {
        return;
    }
    projeto = naSaida = p;
    if (p !== null && !(selecionada && dentroDe(selecionada, p.pasta))) {
        selecionada = p.pasta;
    }
    tentar(() => ponte.usarProjeto(p?.pasta ?? null));
    mostrarProjeto();
    if (p !== null) {
        tentar(() => mostrarPhp());
        $('composer').hidden || tentar(atualizarPainel);
    }
}

/** Para as ações da lista, que podem ser de outro projeto. */
const noProjeto = (p, fazer) => () => {
    usarProjeto(p);
    return fazer();
};

/** Ao fechar uma aba da IDE, vale de novo o projeto do arquivo que apareceu. */
function voltarAoArquivo() {
    if (ativo !== null && abaNaFrente() === ativo) {
        usarProjeto(donoDe(ativo));
    }
}

function mostrarProjeto() {
    $('caixa').hidden = $('abrir-composer').hidden = projeto === null;
    $('versao').hidden ||= projeto === null;
    nomearPacotes();
    $('pesquisa').placeholder = variosProjetos() ? 'Pesquisar nos projetos' : `Pesquisar em ${projeto?.nome}`;
    document.title = projeto === null ? 'PHPTypes' : `${projeto.nome} - PHPTypes`;
    mostrarServidores();
    desenharSaida();
    refazerBusca();
    atualizarGit(0);
    atualizarDocker();
    atualizarRotas();
}

/** O tphp do projeto é novo, e precisa saber dos arquivos abertos. */
function reabrirNoTphp(p) {
    [...abertos.values()].filter((a) => temServidor(a) && dentroDe(a.caminho, p.pasta)).forEach(avisarAbertura);
}

/** Troca só os erros deste projeto. */
function guardarErros(pasta, erros) {
    errosDoF5 = [...errosDoF5.filter((e) => !dentroDe(e.arquivo, pasta)), ...erros];
}

// ---------- Servidores e scripts ----------

function mostrarServidores() {
    const { servidor = null, ligado = false, rodando = false, nome, node } = projeto ?? {};
    const doNome = variosProjetos() ? ` ${nome}` : '';
    const [acao, atalho] = !ligado ? [`${node ? 'Rodar' : 'Compilar e rodar'}${doNome}`, 'F5'] : [`Parar o servidor${doNome && ` de${doNome}`}`, 'Shift+F5'];
    $('endereco').hidden = servidor === null;
    $('endereco').textContent = servidor?.replace('http://', '') ?? '';
    $('rodar').disabled = projeto === null || rodando;
    $('rodar').classList.toggle('ligado', ligado);
    $('rodar').title = `${acao} (${atalho})`;
    $('rodar').setAttribute('aria-label', acao);
    for (const linha of $('arvore').querySelectorAll('.raiz')) {
        const p = projetos.get(linha.dataset.caminho);
        linha.classList.toggle('atual', p === projeto);
        linha.querySelector('.do-servidor')?.remove();
        if (p && variosProjetos()) {
            linha.append(controlesDoServidor(p));
        }
    }
    desenharRodando();
}

/** Na linha do projeto: a porta, se está ligado, e o botão de ligar ou parar. */
function controlesDoServidor(p) {
    const botao = (classe, titulo, fazer, conteudo) => {
        const b = criar('button', { className: classe, title: titulo, disabled: p.rodando, onclick: (e) => { e.stopPropagation(); tentar(fazer); } }, conteudo);
        b.setAttribute('aria-label', titulo);
        return b;
    };
    return criar('div', { className: 'do-servidor' }, ...(!p.ligado
        ? [botao('ligar', `Rodar ${p.nome}`, () => rodar(false, p), icone('rodar'))]
        : [...(p.servidor ? [botao('porta', `Mostrar ${p.nome}`, () => ponte.mostrarPagina(p.pasta), p.servidor.split(':').pop())] : []),
            botao('desligar', `Parar o servidor de ${p.nome}`, () => ponte.parar(p.pasta), icone('parar'))]));
}

function mudouServidor({ pasta, endereco, ligado = endereco !== null, falhou = false }) {
    const p = projetos.get(pasta);
    if (p) {
        p.servidor = endereco;
        p.ligado = ligado;
        mostrarServidores();
        falhou && mostrarSaida(p);
        falhou && recado(`${p.nome} parou com erro. Veja os detalhes em Saída.`);
    }
    endereco === null && tirarNavegador(pasta); // também o de um projeto que já saiu da janela
}

/** No rodapé, os de todos os projetos: clicar para. */
function desenharRodando() {
    const botao = (nome, titulo, parar) => criar('button', { title: titulo, onclick: () => tentar(parar) }, icone('parar'), nome);
    $('rodando').replaceChildren(
        ...(comandoRodando ? [botao(comandoRodando, `Parar o ${comandoRodando}`, ponte.cancelarPacotes)] : []),
        ...[...projetos.values()].flatMap((p) => p.scripts.map((nome) => botao(
            variosProjetos() ? `${nome} · ${p.nome}` : nome, `Parar o script ${nome}`, () => ponte.pararScript(nome, p.pasta),
        ))),
    );
}

function mostrarScripts({ pasta, rodando, falhou }) {
    const p = projetos.get(pasta);
    if (!p) {
        return; // saiu da janela
    }
    if (rodando.length < p.scripts.length && !$('arvore').querySelector('input')) {
        tentar(desenharArvore); // o script pode ter criado a dist, que o vigia ignora
    }
    p.scripts = rodando;
    desenharRodando();
    if (falhou !== null) {
        mostrarSaida(p);
        recado(`O script ${falhou} terminou com erro. Veja os detalhes em Saída.`);
    }
}

// ---------- Saída ----------

/** Cada projeto tem a sua. Sem o projeto, vale o atual. */
function escrever({ pasta, texto }) {
    const p = projetos.get(pasta) ?? projeto;
    if (p === null) {
        return;
    }
    p.saida.push(texto);
    if (p.saida.length > LINHAS_DA_SAIDA) {
        p.saida.shift();
    }
    if (p !== naSaida) {
        return;
    }
    const saida = $('saida');
    const noFim = saida.scrollHeight - saida.scrollTop - saida.clientHeight < 30;
    saida.append(texto);
    while (saida.childNodes.length > LINHAS_DA_SAIDA) {
        saida.firstChild.remove();
    }
    if (noFim) {
        saida.scrollTop = saida.scrollHeight;
    }
}

function mostrarSaida(p) {
    naSaida = p;
    desenharSaida();
    mostrarPainel('saida');
    $('saida').scrollTop = $('saida').scrollHeight;
}

function desenharSaida() {
    $('saida').replaceChildren(...(naSaida?.saida ?? []));
    $('saida').scrollTop = $('saida').scrollHeight;
    $('saida-de').replaceChildren(...[...projetos.values()].map((p) => new Option(p.nome, p.pasta, false, p === naSaida)));
    mostrarEscolhaDaSaida();
}

const mostrarEscolhaDaSaida = () => { $('saida-de').hidden = !variosProjetos() || $('saida').hidden; };

function ligarProjetos() {
    $('adicionar-pasta').onclick = () => tentar(() => adicionarPasta());
    $('saida-de').onchange = () => mostrarSaida(projetos.get($('saida-de').value));
    $('endereco').onclick = () => tentar(() => ponte.mostrarPagina());
    $('rodar').onclick = () => (!projeto.ligado ? rodar() : tentar(() => ponte.parar(projeto.pasta)));
    ponte.ao('saida', escrever);
    ponte.ao('scripts', mostrarScripts);
    ponte.ao('servidor', mudouServidor);
}
