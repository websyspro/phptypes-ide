'use strict';
/* global confirmar, ponte, $, criar, tentar, icone, ferramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, abrirMenuEm, fecharMenu, recado, abrirExec, fecharExec, imagensNaFrente, desenharImagens, baixarImagem, baixandoImagem, parteDaImagem, abrirCriar */

const ESPERA_DOS_CONTAINERS = 4000; // a lista
const ESPERA_DO_CONTAINER = 2000; // o log e os números da aba
const PARADOS = ['exited', 'created', 'dead'];
/** O que o menu pede => o que a linha diz enquanto isso. */
const FAZENDO = { iniciar: 'iniciando…', parar: 'parando…', pausar: 'pausando…', retomar: 'voltando…', reiniciar: 'reiniciando…', excluir: 'excluindo…', enviar: 'enviando…' };
const NUMEROS = [['cpu', 'CPU'], ['memoria', 'Memória'], ['parteDaMemoria', 'Parte da memória'], ['rede', 'Rede (entrou / saiu)'], ['disco', 'Disco (leu / gravou)'], ['processos', 'Processos']];

let containers = null; // o que ponte.listarContainers() respondeu
let consultaDosContainers = 0; // só a mais nova pode mudar a tela
let esperaDosContainers;
/** id => a ação em andamento */
const fazendoNoContainer = new Map();
let containerAberto = null; // { id, titulo, imagem, qual: 'logs' | 'stats' }
let esperaDoContainer;

const containerNaFrente = () => !$('container-pagina').hidden;

/** Consulta agora e, com a lista ou a aba à vista, de tempos em tempos. */
function atualizarContainers() {
    clearTimeout(esperaDosContainers);
    if (ferramenta === 'docker' || containerAberto || imagensNaFrente()) {
        tentar(consultarContainers);
    }
}

async function consultarContainers() {
    const esta = ++consultaDosContainers;
    const resposta = await ponte.listarContainers().catch((e) => ({ erro: e.message, containers: [], imagens: [], volumes: [], builds: [], cache: null }));
    if (esta !== consultaDosContainers) {
        return;
    }
    containers = resposta;
    desenharContainers();
    clearTimeout(esperaDosContainers);
    esperaDosContainers = setTimeout(atualizarContainers, ESPERA_DOS_CONTAINERS);
}

// ---------- Os grupos ----------

/** Um aberto por vez: abrir um fecha os outros. @param {?string} qual null fecha todos */
function abrirGrupo(qual) {
    for (const grupo of $('docker-listas').children) {
        const aberto = grupo.dataset.grupo === qual;
        grupo.classList.toggle('aberto', aberto);
        grupo.querySelector('h2 button').setAttribute('aria-expanded', aberto);
    }
    qual === 'containers' && voltarAoSelecionado();
}

// ---------- O selecionado ----------

let containerSelecionado = null; // o último em que a pessoa mexeu; continua marcado quando o foco sai

const linhaSelecionada = () => [...$('containers-lista').children].find((l) => l.dataset.container === containerSelecionado);

function selecionarContainer(id) {
    containerSelecionado = id;
    for (const linha of $('containers-lista').children) {
        marcarSelecao(linha);
    }
}

function marcarSelecao(linha) {
    const marcado = linha.dataset.container === containerSelecionado;
    linha.classList.toggle('selecionado', marcado);
    marcado ? linha.setAttribute('aria-current', 'true') : linha.removeAttribute('aria-current');
}

/** Devolve o foco a ele, para os atalhos valerem sem precisar clicar de novo. */
function voltarAoSelecionado() {
    setTimeout(() => linhaSelecionada()?.focus(), 30); // o grupo que está abrindo ainda não aceita foco
}

// ---------- Instalação ----------

let instalacao = null; // { etapa, texto } enquanto instala
const AO_INSTALAR = {
    pronto: 'Docker instalado',
    reiniciar: 'Reinicie o Windows, abra a IDE e clique em Instalar Docker de novo para terminar.',
    sair: 'Docker instalado. Saia da sua sessão do Linux e entre de novo para usar.',
};
const ETAPAS = navigator.platform.startsWith('Win')
    ? [['cliente', 'Cliente do Docker'], ['ubuntu', 'Ubuntu no WSL'], ['motor', 'Motor do Docker']]
    : [['motor', 'Motor do Docker']];

function desenharInstalacao() {
    $('instalacao').hidden = instalacao === null;
    if (instalacao === null) {
        return;
    }
    const atual = instalacao.etapa === 'fim' ? ETAPAS.length : Math.max(0, ETAPAS.findIndex(([id]) => id === instalacao.etapa));
    const linhas = ETAPAS.map(([id, nome], i) => {
        const situacao = i < atual ? 'feita' : i === atual ? 'fazendo' : 'esperando';
        const marca = situacao === 'fazendo' ? criar('i', { className: 'spinner' }) : icone(situacao === 'feita' ? 'feito' : 'circulo');
        const linha = criar('li', { className: situacao }, marca, criar('span', { textContent: situacao === 'fazendo' ? instalacao.texto : nome }));
        linha.dataset.etapa = id;
        return linha;
    });
    $('instalacao').replaceChildren(...linhas);
}

async function instalarDocker() {
    if (instalacao !== null) {
        return;
    }
    instalacao = { etapa: ETAPAS[0][0], texto: 'Começando…' };
    desenharContainers();
    try {
        const fim = await ponte.instalarDocker();
        if (fim === 'pronto') { // as três marcadas por um instante, antes de a lista tomar o lugar
            instalacao = { etapa: 'fim' };
            desenharContainers();
            await new Promise((resolve) => setTimeout(resolve, 1200));
        }
        recado(AO_INSTALAR[fim]);
    } finally {
        instalacao = null;
        await consultarContainers();
        desenharContainers();
    }
}

// ---------- A lista ----------

function desenharContainers() {
    const { erro, instalado, ligado, containers: lista, imagens, volumes, builds, cache } = containers;
    $('docker-listas').classList.remove('carregando'); // o spinner é só até a primeira resposta
    $('containers-recado').textContent = erro ?? (instalado === false ? 'O Docker não está instalado nesta máquina.' : '');
    $('containers-instalar').hidden = instalado !== false;
    if (instalacao !== null) { // as etapas tomam o lugar do aviso e do botão
        $('containers-recado').textContent = '';
        $('containers-instalar').hidden = true;
    }
    desenharInstalacao();
    $('containers-vazio').hidden = !ligado || lista.length > 0;
    $('docker-ligado').hidden = !instalado || instalacao !== null;
    $('docker-ligado').querySelector('span').textContent = ligado ? 'Docker ligado' : 'Docker desligado';
    $('docker-ligado').classList.toggle('ligado', Boolean(ligado));
    $('docker-abrir').hidden = Boolean(ligado);
    const { container: foco, acoes: focoNoBotao } = document.activeElement?.dataset ?? {};
    const rolagem = $('docker-listas').scrollTop;
    $('containers-lista').replaceChildren(...lista.map(linhaDoContainer));
    $('imagens-vazio').hidden = !ligado || imagens.length > 0;
    $('imagens-lista').replaceChildren(...imagens.map(linhaDaImagem));
    $('volumes-vazio').hidden = !ligado || volumes.length > 0;
    $('volumes-lista').replaceChildren(...volumes.map(linhaDoVolume));
    $('builds-vazio').hidden = !ligado || builds.length > 0;
    $('builds-lista').replaceChildren(...builds.map(linhaDoBuild));
    $('cache-vazio').hidden = !ligado || Boolean(cache);
    $('cache-lista').replaceChildren(...(cache ? [linhaDoCache(cache)] : []));
    $('docker-listas').scrollTop = rolagem;
    desenharImagens();
    foco && document.querySelector(`[data-container="${foco}"]`)?.focus();
    focoNoBotao && document.querySelector(`[data-acoes="${focoNoBotao}"]`)?.focus();
}

function linhaDoContainer(c) {
    const fazendo = fazendoNoContainer.get(c.id);
    const detalhe = fazendo ? FAZENDO[fazendo] : `${c.imagem}${c.porta ? ` / ${c.porta}` : ''}`;
    const botao = criar('button', { className: 'icone', title: `Ações de ${c.titulo}` }, icone('pontos'));
    botao.setAttribute('aria-label', `Ações de ${c.titulo}`);
    botao.dataset.acoes = c.id;
    botao.disabled = fazendo !== undefined;
    // o atalho de um clique para o que mais se faz; é o mesmo Start ou Stop que abre o menu
    const [nomeDaAcao, fazer, atalho, , , desenho] = menuDoContainer(c)[0];
    const rapido = criar('button', { className: `icone rapido ${desenho}`, title: `${nomeDaAcao} (${atalho})` }, icone(desenho));
    rapido.setAttribute('aria-label', `${nomeDaAcao} ${c.titulo}`);
    rapido.dataset.rapido = c.id;
    rapido.disabled = fazendo !== undefined;
    const linha = criar('div', { className: `container ${c.estado}`, title: `${c.nome}\n${c.imagem}\n${c.estado}` },
        criar('i'), criar('div', {}, criar('b', { textContent: c.titulo }), criar('small', { textContent: detalhe })), rapido, criar('span', { className: 'separador' }), botao);
    linha.dataset.nome = c.nome;
    linha.dataset.container = c.id; // é o foco que diz qual está selecionado
    linha.tabIndex = 0;
    marcarSelecao(linha);
    linha.addEventListener('focusin', () => selecionarContainer(c.id));
    botao.onclick = () => {
        linha.focus();
        const { left, bottom } = botao.getBoundingClientRect();
        abrirMenuDoContainer(c, left, bottom + 2);
    };
    rapido.onclick = () => {
        linha.focus();
        tentar(fazer);
    };
    linha.onclick = (e) => e.target.closest('button') || linha.focus();
    linha.oncontextmenu = (e) => {
        e.preventDefault();
        linha.focus();
        fazendo || abrirMenuDoContainer(c, e.clientX, e.clientY);
    };
    linha.onkeydown = (e) => {
        const passo = { ArrowDown: linha.nextElementSibling, ArrowUp: linha.previousElementSibling }[e.key];
        if (passo) {
            e.preventDefault();
            passo.focus();
        }
    };
    return linha;
}

/** Os botões do menu levam o container, para os atalhos valerem com ele aberto. */
function abrirMenuDoContainer(c, x, y) {
    abrirMenuEm(x, y, menuDoContainer(c));
    $('menu').querySelectorAll('button').forEach((b) => { b.dataset.doContainer = c.id; });
}

/**
 * Com um container selecionado, ou o menu dele aberto, estas teclas são dele, e não da IDE: assim o Ctrl+S não salva
 * o arquivo quando a pessoa quer parar o container, mesmo com a ação apagada no momento.
 * @returns {boolean} true se a tecla era do container
 */
function usarAtalhoDoContainer(e) {
    const { doContainer, container } = document.activeElement?.dataset ?? {};
    const id = doContainer ?? (document.activeElement?.parentElement === $('containers-lista') ? container : undefined);
    const c = containers?.containers.find((x) => x.id === id);
    if (!c || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) {
        return false;
    }
    const tecla = `ctrl+${e.key}`.toLowerCase();
    const escolhido = menuDoContainer(c).find((i) => i && i[2].toLowerCase() === tecla);
    if (!escolhido) {
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat && !fazendoNoContainer.has(id)) {
        fecharMenu();
        escolhido[3]() ? tentar(escolhido[1]) : avisarDoContainer(c);
    }
    return true;
}

let avisoDoContainer = null; // só o último fica na tela

/** Por que o atalho não fez nada. */
function avisarDoContainer({ titulo, estado }) {
    const porque = PARADOS.includes(estado) ? 'está desligado. Ligue com Ctrl+S.'
        : estado === 'paused' ? 'está em pausa. Volte com Ctrl+P.'
            : estado === 'running' ? 'está ligado. Pare com Ctrl+S antes de excluir.' : 'está reiniciando. Espere um pouco.';
    avisoDoContainer?.remove();
    recado(`O container ${titulo} ${porque}`);
    avisoDoContainer = $('recados').lastChild;
}

/** Um item do menu, com o desenho dele. */
const item = (nome, desenho, fazer, atalho, pode = true) => [nome, fazer, atalho, () => pode, '', desenho];

function menuDoContainer(c) {
    const rodando = c.estado === 'running';
    const pausado = c.estado === 'paused';
    const parado = PARADOS.includes(c.estado);
    const fazer = (acao) => () => mudarContainer(c, acao);
    return [
        parado ? item('Start', 'rodar', fazer('iniciar'), 'Ctrl+S') : item('Stop', 'parar', fazer('parar'), 'Ctrl+S'),
        pausado ? item('Unpause', 'rodar', fazer('retomar'), 'Ctrl+P') : item('Pause', 'pausar', fazer('pausar'), 'Ctrl+P', rodando),
        item('Restart', 'recarregar', fazer('reiniciar'), 'Ctrl+R', rodando),
        item('Excluir', 'lixeira', fazer('excluir'), 'Ctrl+Delete', parado),
        null,
        item('Upload', 'publicar', () => enviarArquivos(c), 'Ctrl+U', rodando),
        null,
        item('Logs', 'lista', () => abrirNoContainer(c, 'logs'), 'Ctrl+L', rodando),
        item('Files', 'arquivos', () => abrirFiles(c), 'Ctrl+F', rodando),
        item('Exec', 'terminal', () => abrirExec(c), 'Ctrl+E', rodando),
        item('Stats', 'grafico', () => abrirNoContainer(c, 'stats'), 'Ctrl+T', rodando),
    ];
}

async function mudarContainer(c, acao) {
    if (fazendoNoContainer.has(c.id)) {
        return;
    }
    if (acao === 'excluir' && !await confirmar({ titulo: `Excluir o container ${c.nome}?`, texto: 'O container sai do Docker. Os volumes, com os dados, continuam guardados.', botao: 'Excluir' })) {
        return;
    }
    fazendoNoContainer.set(c.id, acao);
    desenharContainers();
    try {
        if (acao !== 'excluir') {
            await ponte.mudarContainer(c.id, acao);
        } else {
            await ponte.excluirContainer(c.id);
            containerAberto?.id === c.id && fecharContainer();
            envio?.id === c.id && fecharEnvio();
            files?.id === c.id && fecharFiles();
            fecharExec(c.id);
        }
    } finally {
        fazendoNoContainer.delete(c.id);
        desenharContainers();
        atualizarContainers();
    }
}

/** Uma linha de imagem, volume ou build: a lixeira fica apagada enquanto há um motivo para não excluir. */
function linhaComLixeira({ tipo, ref, nome, rotulo = nome, detalhe, cor, dica, presa = '' }) {
    const excluindo = fazendoNoContainer.has(ref);
    const botao = criar('button', { className: 'icone lixeira', title: presa || (tipo === 'cache' ? 'Limpar o cache' : `Excluir ${rotulo}`), onclick: () => tentar(() => excluirDoDocker(tipo, ref, rotulo)) }, icone('lixeira'));
    botao.setAttribute('aria-label', tipo === 'cache' ? 'Limpar o cache' : `Excluir ${rotulo}`);
    botao.dataset.container = ref; // o mesmo jeito de devolver o foco
    botao.disabled = excluindo || presa !== '';
    const linha = criar('div', { className: `container ${cor}`, title: dica },
        criar('i'), criar('div', {}, criar('b', { textContent: nome }), criar('small', { textContent: excluindo ? FAZENDO.excluir : detalhe })), botao);
    linha.dataset[tipo] = nome;
    return linha;
}

const linhaDaImagem = ({ ref, nome, tag, tamanho, emUso }) => {
    const completa = `${nome}:${tag}`;
    const baixando = baixandoImagem === completa;
    const linha = linhaComLixeira({ tipo: 'imagem', ref, nome, rotulo: completa, detalhe: baixando ? `atualizando… ${parteDaImagem}%` : `${tag} / ${tamanho}`, cor: emUso ? 'running' : '',
        dica: `${completa}\n${tamanho}\n${emUso ? 'usada por um container' : 'sem container'}`, presa: emUso ? 'Usada por um container. Exclua o container antes.' : '' });
    linha.dataset.imagem = completa;
    // atualizar é baixar de novo a mesma versão; uma imagem sem nome não tem de onde
    const semNome = completa.includes('<none>');
    const atualizar = criar('button', { className: `icone atualizar${baixando ? ' girando' : ''}`, title: semNome ? 'Sem nome, não há de onde atualizar' : `Atualizar ${completa}`,
        disabled: semNome || baixandoImagem !== null, onclick: () => tentar(() => baixarImagem(completa, true)) }, icone('recarregar'));
    atualizar.setAttribute('aria-label', `Atualizar ${completa}`);
    const novo = criar('button', { className: 'icone novo-container', title: semNome ? 'Sem nome, não há como criar daqui' : `Criar container de ${completa}`,
        disabled: semNome || baixando, onclick: () => tentar(() => abrirCriar(completa)) }, icone('mais'));
    novo.setAttribute('aria-label', `Criar container de ${completa}`);
    linha.lastChild.before(novo, criar('span', { className: 'separador' }), atualizar, criar('span', { className: 'separador' }));
    return linha;
};

const linhaDoVolume = ({ ref, nome, projeto, driver, emUso }) => linhaComLixeira({ tipo: 'volume', ref, nome, detalhe: `${projeto || 'sem projeto'} / ${driver}`, cor: emUso ? 'running' : '',
    dica: `${ref}\n${emUso ? 'usado por um container' : 'sem container'}`, presa: emUso ? 'Usado por um container. Exclua o container antes.' : '' });

const COR_DO_BUILD = { completed: 'running', running: 'restarting', error: 'dead', failed: 'dead' };

function linhaDoBuild({ ref, nome, estado, criado, segundos }) {
    const quando = new Date(criado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const duracao = segundos === null ? '' : ` / ${segundos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
    return linhaComLixeira({ tipo: 'build', ref, nome, detalhe: `${quando}${duracao}`, cor: COR_DO_BUILD[estado] ?? '',
        dica: `${nome}\n${estado}\n${ref}`, presa: estado === 'running' ? 'O build ainda está rodando.' : '' });
}

const linhaDoCache = ({ tamanho, itens }) => linhaComLixeira({ tipo: 'cache', ref: 'cache', nome: tamanho, detalhe: itens === 1 ? '1 item' : `${itens} itens`, cor: '',
    dica: 'O que o Docker guarda para os próximos builds irem mais rápido' });

/** tipo => [o que é, o que acontece] */
const AO_EXCLUIR = {
    imagem: ['a imagem', 'Ela sai do Docker. Para usar de novo, é preciso baixar outra vez.'],
    volume: ['o volume', 'Os dados guardados nele são apagados, e não dá para recuperar.'],
    build: ['o build', 'O registro dele sai do histórico.'],
    cache: ['o cache de build', 'O próximo build refaz o que estava guardado, e pode demorar mais.'],
};

async function excluirDoDocker(tipo, ref, nome) {
    const [oQue, texto] = AO_EXCLUIR[tipo];
    const pergunta = tipo === 'cache' ? { titulo: `Limpar ${oQue} (${nome})?`, botao: 'Limpar' } : { titulo: `Excluir ${oQue} ${nome}?`, botao: 'Excluir' };
    if (fazendoNoContainer.has(ref) || !await confirmar({ ...pergunta, texto })) {
        return;
    }
    fazendoNoContainer.set(ref, 'excluir');
    desenharContainers();
    try {
        await ponte.excluirDoDocker(tipo, ref);
    } finally {
        fazendoNoContainer.delete(ref);
        desenharContainers();
        atualizarContainers();
    }
}

// ---------- Envio de arquivos ----------

let envio = null; // a aba: { id, titulo, nomes, enviando }
/** id => a última pasta usada nele */
const pastasDeEnvio = new Map();

/** Abre a aba do envio. Os arquivos são escolhidos nela. */
function enviarArquivos({ id, titulo }) {
    if (envio && (envio.enviando || envio.id === id)) { // um envio por vez; a mesma aba continua como estava
        return mostrarEnvio();
    }
    envio = { id, titulo, nomes: [], enviando: false };
    $('envio-barra').hidden = true;
    $('envio-titulo').textContent = `Enviar para ${titulo}`;
    $('envio-pasta').value = pastasDeEnvio.get(id) ?? '/tmp';
    dizerNoEnvio('');
    desenharEnvio();
    mostrarEnvio();
    $('envio-escolher').focus();
    listarPastas(id);
}

/** Sem arquivos não há o que enviar. */
function desenharEnvio() {
    const { nomes, enviando } = envio;
    $('envio-arquivos').textContent = $('envio-arquivos').title = nomes.length === 0 ? 'Nenhum arquivo selecionado' : nomes.join(', ');
    $('envio-escolher').disabled = enviando;
    $('envio-enviar').disabled = enviando || nomes.length === 0;
}

function dizerNoEnvio(texto, classe = '') {
    $('envio-aviso').textContent = texto;
    $('envio-aviso').className = classe;
}

/** Em verde, com os nomes em branco, ao lado dos botões. */
function confirmarEnvio(nomes) {
    dizerNoEnvio('', 'certo');
    $('envio-aviso').append(nomes.length === 1 ? 'Arquivo ' : 'Arquivos ', criar('b', { textContent: nomes.join(', ') }),
        nomes.length === 1 ? ' enviado com sucesso' : ' enviados com sucesso');
}

function mostrarAndamentoDoEnvio(parte) {
    $('envio-barra').hidden = false;
    $('envio-barra').value = parte;
    dizerNoEnvio(`Enviando… ${parte}%`);
}

async function escolherArquivos() {
    const este = envio;
    const nomes = await ponte.escolherParaContainer();
    if (nomes.length === 0 || envio !== este) {
        return;
    }
    este.nomes = nomes;
    dizerNoEnvio(''); // a confirmação era dos arquivos de antes
    desenharEnvio();
}

function mostrarEnvio(mostrar = true) {
    mostrar && deixarSo('envio-pagina');
    $('envio-pagina').hidden = !mostrar;
    desenharAbas();
}

/** Fechar a aba no meio de um envio também o interrompe. */
function fecharEnvio() {
    envio.enviando && tentar(() => ponte.cancelarEnvio());
    envio = null;
    mostrarEnvio(false);
    voltarAoArquivo();
}

async function mandarArquivos() {
    const este = envio;
    if (este.enviando) {
        return;
    }
    const { id, titulo, nomes } = este;
    if (nomes.length === 0) {
        return;
    }
    const pasta = $('envio-pasta').value.trim();
    este.enviando = true;
    desenharEnvio();
    mostrarAndamentoDoEnvio(0);
    fazendoNoContainer.set(id, 'enviar');
    desenharContainers();
    try {
        if (await ponte.enviarAoContainer(id, pasta)) {
            pastasDeEnvio.set(id, pasta);
            recado(`${nomes.length === 1 ? `${nomes[0]} enviado` : `${nomes.length} arquivos enviados`} para ${pasta} em ${titulo}.`);
            envio === este && confirmarEnvio(nomes); // a aba fica: quem fecha é a pessoa
        } else {
            envio === este && dizerNoEnvio('Envio cancelado. Um arquivo pode ter ficado incompleto na pasta.');
        }
    } catch (e) {
        envio === este && dizerNoEnvio(e.message, 'erro');
    } finally {
        este.enviando = false;
        $('envio-barra').hidden = true;
        envio === este && desenharEnvio();
        fazendoNoContainer.delete(id);
        desenharContainers();
    }
}

/** No envio só as pastas, que são os destinos possíveis. */
const listarPastas = (id) => navegar($('envio-pasta'), $('envio-trilha'), $('envio-pastas'), id);

/**
 * O que há na pasta escrita no campo; um clique em uma pasta entra nela.
 * Só a consulta mais nova de cada lista pode mudá-la.
 */
async function navegar(campo, trilha, lista, id, comArquivos = false) {
    const esta = lista.consulta = (lista.consulta ?? 0) + 1;
    const pasta = campo.value.trim();
    const aviso = (texto) => criar('p', { textContent: texto });
    const ir = (destino) => {
        campo.value = destino;
        navegar(campo, trilha, lista, id, comArquivos);
    };
    desenharTrilha(trilha, pasta, ir);
    lista.replaceChildren(criar('p', { className: 'lendo' }, criar('i', { className: 'spinner' }), 'Lendo…'));
    const { conteudo, erro } = await ponte.conteudoDoContainer(id, pasta).then((c) => ({ conteudo: c }), (e) => ({ erro: e.message }));
    if (esta !== lista.consulta) {
        return;
    }
    if (erro !== undefined) {
        return lista.replaceChildren(aviso(erro));
    }
    const base = pasta.replace(/\/*$/, '/');
    const linha = (texto, destino) => criar('button', { type: 'button', onclick: () => ir(destino) }, // type: o Enter não pode escolher uma pasta
        icone(texto === '..' ? 'voltar' : 'pasta'), criar('span', { textContent: texto }));
    const acima = base === '/' ? [] : [linha('..', base.slice(0, base.lastIndexOf('/', base.length - 2)) || '/')];
    const { pastas } = conteudo;
    const arquivos = comArquivos ? conteudo.arquivos : [];
    lista.replaceChildren(...acima, ...pastas.map((n) => linha(n, base + n)),
        ...arquivos.map((n) => criar('div', {}, icone('arquivos'), criar('span', { textContent: n }))),
        ...(pastas.length + arquivos.length === 0 ? [aviso(comArquivos ? 'Pasta vazia.' : 'Nenhuma pasta aqui dentro.')] : []));
    lista.scrollTop = 0;
}

/** Uma casa para a raiz e "/etc/pastaX" depois dela: cada parte leva para a listagem da sua pasta. */
function desenharTrilha(trilha, pasta, ir) {
    const partes = pasta.split('/').filter(Boolean);
    const parte = (destino, ...dentro) => criar('button', { type: 'button', title: destino, onclick: () => ir(destino) }, ...dentro);
    const casa = parte('/', icone('inicio'));
    casa.setAttribute('aria-label', 'Raiz');
    const nomes = partes.map((n, i) => parte(`/${partes.slice(0, i + 1).join('/')}`, n));
    (nomes.at(-1) ?? casa).setAttribute('aria-current', 'location');
    trilha.replaceChildren(casa, ...nomes.flatMap((b) => [criar('span', { textContent: '/' }), b]));
    trilha.scrollLeft = trilha.scrollWidth; // num caminho comprido, o fim é o que interessa
}

// ---------- A aba Files ----------

let files = null; // a aba: { id, titulo }
/** id => a última pasta vista nele */
const pastasDeFiles = new Map();

function abrirFiles({ id, titulo }) {
    if (files?.id !== id) {
        files = { id, titulo };
        $('files-titulo').textContent = `Arquivos de ${titulo}`;
        $('files-pasta').value = pastasDeFiles.get(id) ?? '/';
    }
    mostrarFiles();
    listarFiles();
}

function listarFiles() {
    pastasDeFiles.set(files.id, $('files-pasta').value.trim());
    return navegar($('files-pasta'), $('files-trilha'), $('files-lista'), files.id, true);
}

function mostrarFiles(mostrar = true) {
    mostrar && deixarSo('files-pagina');
    $('files-pagina').hidden = !mostrar;
    desenharAbas();
}

function fecharFiles() {
    pastasDeFiles.set(files.id, $('files-pasta').value.trim());
    files = null;
    mostrarFiles(false);
    voltarAoArquivo();
}

// ---------- A aba de Logs ou Stats ----------

const nomeDaAbaDoContainer = () => `${containerAberto.qual === 'logs' ? 'Logs' : 'Stats'} · ${containerAberto.titulo}`;

function abrirNoContainer({ id, titulo, imagem }, qual) {
    containerAberto = { id, titulo, imagem, qual };
    $('container-log').textContent = '';
    $('container-numeros').replaceChildren();
    $('container-log').hidden = $('container-numeros').hidden = true;
    $('container-aviso').textContent = 'Lendo…';
    $('container-nome').textContent = nomeDaAbaDoContainer();
    $('container-onde').textContent = imagem;
    mostrarContainer();
}

/** Mostra a aba por cima do editor, ou volta para ele. A aba continua. */
function mostrarContainer(mostrar = true) {
    mostrar && deixarSo('container-pagina');
    $('container-pagina').hidden = !mostrar;
    desenharAbas();
    mostrar && lerContainer();
}

function fecharContainer() {
    clearTimeout(esperaDoContainer);
    containerAberto = null;
    mostrarContainer(false);
    voltarAoArquivo();
}

/** Uma leitura de cada vez; para quando outra aba fica na frente. */
async function lerContainer() {
    clearTimeout(esperaDoContainer);
    const este = containerAberto;
    if (!este || !containerNaFrente()) {
        return;
    }
    const pedido = {};
    este.pedido = pedido;
    const { resposta, erro } = await (este.qual === 'logs' ? ponte.logsDoContainer(este.id) : ponte.statsDoContainer(este.id))
        .then((r) => ({ resposta: r }), (e) => ({ erro: e.message }));
    if (este !== containerAberto || este.pedido !== pedido) {
        return;
    }
    if (erro !== undefined) {
        $('container-aviso').textContent = erro;
    } else if (este.qual === 'logs') {
        desenharLog(resposta);
    } else {
        desenharNumeros(resposta);
    }
    esperaDoContainer = setTimeout(lerContainer, ESPERA_DO_CONTAINER);
}

function desenharLog(texto) {
    const log = $('container-log');
    $('container-aviso').textContent = texto === '' ? 'O container ainda não escreveu nada.' : '';
    log.hidden = texto === '';
    if (log.textContent === texto) {
        return;
    }
    const noFim = log.textContent === '' || log.scrollHeight - log.scrollTop - log.clientHeight < 30;
    log.textContent = texto;
    noFim && (log.scrollTop = log.scrollHeight); // quem subiu para ler fica onde está
}

function desenharNumeros(numeros) {
    $('container-aviso').textContent = numeros ? '' : 'O Docker não mandou os números deste container.';
    $('container-numeros').hidden = !numeros;
    numeros && $('container-numeros').replaceChildren(...NUMEROS.flatMap(([chave, nome]) => [criar('dt', { textContent: nome }), criar('dd', { textContent: numeros[chave] })]));
}

/** As abas da ferramenta, para o abasDaIde(). */
const abasDosContainers = () => [
    ...(containerAberto ? [{ id: 'container-pagina', nome: nomeDaAbaDoContainer(), desenho: 'docker', mostrar: () => mostrarContainer(), fechar: fecharContainer }] : []),
    ...(envio ? [{ id: 'envio-pagina', nome: `Upload · ${envio.titulo}`, desenho: 'publicar', mostrar: () => mostrarEnvio(), fechar: fecharEnvio }] : []),
    ...(files ? [{ id: 'files-pagina', nome: `Files · ${files.titulo}`, desenho: 'arquivos', mostrar: () => mostrarFiles(), fechar: fecharFiles }] : []),
];

function ligarContainers() {
    // um clique em um canto vazio da ferramenta não perde a seleção
    $('docker').addEventListener('click', (e) => e.target.closest('button, input, .container') || voltarAoSelecionado());
    $('containers-instalar').onclick = () => tentar(instalarDocker);
    ponte.ao('instalacao', (passo) => {
        if (instalacao !== null) {
            instalacao = passo;
            desenharContainers();
        }
    });
    $('files-fechar').onclick = fecharFiles;
    $('files-atualizar').onclick = () => tentar(listarFiles);
    ponte.ao('envio', ({ id, parte }) => envio?.enviando && envio.id === id && mostrarAndamentoDoEnvio(parte));
    $('envio-pagina').querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        tentar(mandarArquivos);
    };
    // no meio de um envio, para o envio; sem envio, fecha a aba
    $('envio-cancelar').onclick = () => (envio.enviando ? tentar(() => ponte.cancelarEnvio()) : fecharEnvio());
    $('envio-escolher').onclick = () => tentar(escolherArquivos);
    for (const grupo of $('docker-listas').children) {
        grupo.querySelector('h2 button').onclick = () => abrirGrupo(grupo.classList.contains('aberto') ? null : grupo.dataset.grupo);
    }
    // o botão de atualizar e o projeto já chamam atualizarDocker(), que atualiza a lista junto
    window.addEventListener('focus', () => atualizarContainers()); // algo pode ter mudado no terminal
}
