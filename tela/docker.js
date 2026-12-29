'use strict';
/* global ponte, $, criar, tentar, icone, mostrarFerramenta, ferramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, recado, atualizarContainers, abrirGrupo */

const ESTADOS_DO_DOCKER = { parado: 'parado', iniciando: 'iniciando…', rodando: 'rodando', erro: 'com erro' };
const DESENHO_DO_GRUPO = { 'Banco de dados': 'banco', Cache: 'raio' };
const ESPERA_DO_DOCKER = 4000; // um container pode parar sozinho

let docker = null; // { pasta, ...o que ponte.estadoDoDocker() respondeu }
let abaDoDocker = false; // a aba continua quando outra fica na frente
let noDocker = null; // a ferramenta escolhida
/** pasta => o que está sendo feito nela, como "Iniciando MySQL…" */
const fazendoNoDocker = new Map();
let consultaDoDocker = 0; // só a mais nova pode mudar a tela
let esperaDoDocker;

const dockerNaFrente = () => !$('docker-pagina').hidden;

function abrirDocker() {
    if (projeto === null) {
        return;
    }
    mostrarFerramenta('docker');
    abrirGrupo('containers'); // quem chega à ferramenta vê os containers
    atualizarDocker();
}

/** O que põe MySQL, Redis e os outros no projeto aberto. */
function abrirFerramentasDoProjeto() {
    if (projeto === null) {
        return;
    }
    mostrarFerramenta('docker'); // o grupo aberto na lista fica como está
    mostrarDocker(true);
    atualizarDocker();
}

/** Mostra a aba por cima do editor, ou volta para ele. A aba continua. */
function mostrarDocker(mostrar) {
    if (mostrar) {
        deixarSo('docker-pagina');
        abaDoDocker = true;
    }
    $('docker-pagina').hidden = !mostrar;
    desenharAbas();
}

function fecharDocker() {
    abaDoDocker = false;
    mostrarDocker(false);
    voltarAoArquivo();
}

/** Consulta agora e, com a tela à vista, de tempos em tempos. */
function atualizarDocker() {
    clearTimeout(esperaDoDocker);
    atualizarContainers();
    if (projeto === null) {
        abaDoDocker && fecharDocker();
        return;
    }
    if (dockerNaFrente()) {
        tentar(consultarDocker);
    }
}

async function consultarDocker() {
    const esta = ++consultaDoDocker;
    const { pasta } = projeto;
    const estado = await ponte.estadoDoDocker(pasta).catch((e) => ({ erro: e.message }));
    if (esta !== consultaDoDocker || projeto?.pasta !== pasta) {
        return;
    }
    docker = { pasta, ...estado };
    desenharDocker();
    clearTimeout(esperaDoDocker);
    esperaDoDocker = setTimeout(atualizarDocker, ESPERA_DO_DOCKER);
}

/** Uma mudança por projeto; a tela diz o que está em andamento. */
async function trabalharNoDocker(texto, fazer) {
    const { pasta } = docker;
    if (fazendoNoDocker.has(pasta)) {
        return;
    }
    fazendoNoDocker.set(pasta, texto);
    desenharDocker();
    try {
        await fazer(pasta);
    } finally {
        fazendoNoDocker.delete(pasta);
        desenharDocker(); // os botões voltam já, sem esperar a consulta
        atualizarDocker();
    }
}

// ---------- Desenho ----------

/** Por que não dá para usar, ou texto vazio. */
function impedimentoDoDocker({ erro, instalado, situacao }) {
    if (erro) {
        return erro;
    }
    if (!instalado) {
        return 'O Docker não está instalado nesta máquina. Baixe o Docker Desktop em docker.com e abra a IDE de novo.';
    }
    return {
        outro: 'Este projeto já tem um arquivo do Docker Compose, que não foi feito pela IDE. Ela não mexe nele.',
        mudado: 'O compose.yaml foi mudado à mão, e a IDE não mexe nele. Para usar a tela, desfaça a mudança.',
    }[situacao] ?? '';
}

function desenharDocker() {
    if (docker === null || docker.pasta !== projeto?.pasta) {
        return;
    }
    const { ligado, ferramentas = [], catalogo = [] } = docker;
    const impedimento = impedimentoDoDocker(docker);
    const fazendo = fazendoNoDocker.get(docker.pasta) ?? '';
    if (!ferramentas.some((f) => f.id === noDocker)) {
        noDocker = ferramentas[0]?.id ?? null;
    }
    const foco = document.activeElement?.dataset?.docker;
    $('docker-projeto').textContent = projeto.nome;
    $('docker-recado').textContent = impedimento;
    $('docker-lista').replaceChildren(...ferramentas.map(linhaDaFerramenta));
    $('docker-vazio').hidden = impedimento !== '' || ferramentas.length > 0;

    const alguma = ferramentas.some((f) => f.estado !== 'parado');
    $('docker-todos').hidden = ferramentas.length < 2;
    $('docker-todos').textContent = alguma ? 'Parar todos' : 'Iniciar todos';
    $('docker-todos').disabled = fazendo !== '' || !ligado;

    $('docker-andamento').hidden = fazendo === '';
    $('docker-andamento').textContent = fazendo;
    const escolhida = ferramentas.find((f) => f.id === noDocker);
    $('docker-ficha').hidden = !escolhida;
    $('docker-ficha').replaceChildren(...(escolhida ? fichaDaFerramenta(escolhida) : []));
    $('docker-catalogo').hidden = impedimento !== '';
    $('docker-catalogo').querySelector('div').replaceChildren(...catalogo.map(cartaoDaFerramenta));
    foco && document.querySelector(`[data-docker="${foco}"]`)?.focus();
}

/** O nome guardado no botão devolve o foco a ele depois de um desenho novo. */
function botaoDoDocker(nome, texto, fazer, classe = 'botao') {
    const botao = criar('button', { className: classe, textContent: texto, onclick: () => tentar(fazer) });
    botao.dataset.docker = nome;
    botao.disabled = fazendoNoDocker.has(docker.pasta) || !docker.ligado;
    return botao;
}

function linhaDaFerramenta({ id, nome, estado, porta }) {
    const linha = criar('button', { className: `do-docker ${estado}`, onclick: () => {
        noDocker = id;
        mostrarDocker(true);
        desenharDocker();
    } }, criar('i'), criar('span', { textContent: nome }), criar('small', { textContent: estado === 'rodando' ? porta : ESTADOS_DO_DOCKER[estado] }));
    linha.dataset.docker = `linha-${id}`;
    linha.classList.toggle('ativo', id === noDocker);
    return linha;
}

function fichaDaFerramenta({ id, nome, estado, porta, conexao, pagina, temSenha }) {
    const parada = estado === 'parado';
    const titulo = criar('header', { className: estado }, criar('i'), criar('h2', { textContent: nome }),
        criar('small', { textContent: estado === 'rodando' ? `rodando na porta ${porta}` : ESTADOS_DO_DOCKER[estado] }),
        parada
            ? botaoDoDocker('ligar', 'Iniciar', () => trabalharNoDocker(`Iniciando ${nome}…`, (pasta) => ponte.iniciarNoDocker(pasta, [id])), 'botao principal')
            : botaoDoDocker('ligar', 'Parar', () => trabalharNoDocker(`Parando ${nome}…`, (pasta) => ponte.pararNoDocker(pasta, [id]))),
        botaoDoDocker('tirar', 'Tirar do projeto', () => trabalharNoDocker(`Tirando ${nome}…`, (pasta) => ponte.tirarDoDocker(pasta, id)), 'botao link'));
    if (pagina) {
        const abrir = botaoDoDocker('pagina', 'Abrir no navegador', () => ponte.abrirPaginaDoDocker(docker.pasta, id));
        abrir.disabled ||= estado !== 'rodando';
        return [titulo, criar('p', {}, `http://localhost:${porta}`, abrir), criar('small', { textContent: 'Entre com o usuário e a senha do MySQL, que estão no .env.' })];
    }
    const copiar = temSenha ? [criar('p', {}, 'Conexão no .env', botaoDoDocker('senha', 'Copiar senha', async () => {
        await ponte.copiarSenhaDoDocker(docker.pasta, id);
        recado('Senha copiada. Ela sai da área de transferência em 1 minuto.');
    }, 'botao link'))] : [criar('p', { textContent: 'Conexão no .env' })];
    return [titulo, ...copiar, criar('pre', { textContent: conexao.map((v) => `${v.nome}=${v.valor ?? '••••••••'}`).join('\n') })];
}

function cartaoDaFerramenta({ id, nome, grupo, precisa }) {
    const tem = docker.ferramentas.some((f) => f.id === id);
    const falta = precisa !== null && !docker.ferramentas.some((f) => f.nome === precisa);
    const botao = tem ? criar('small', { textContent: 'No projeto' })
        : botaoDoDocker(`mais-${id}`, 'Adicionar', () => trabalharNoDocker(`Baixando e iniciando ${nome}… Na primeira vez, pode demorar alguns minutos.`, async (pasta) => {
            noDocker = id;
            await ponte.adicionarAoDocker(pasta, id);
        }));
    if (falta && !tem) {
        botao.disabled = true;
        botao.title = `Adicione o ${precisa} antes`;
    }
    return criar('div', { className: 'cartao-do-docker' }, icone(DESENHO_DO_GRUPO[grupo] ?? 'computador'),
        criar('b', { textContent: nome }), criar('small', { textContent: falta && !tem ? `${grupo} (adicione ele antes)` : grupo }), botao);
}

function ligarDocker() {
    $('docker-atualizar').onclick = atualizarDocker;
    $('docker-adicionar').onclick = abrirFerramentasDoProjeto;
    $('docker-abrir').onclick = () => tentar(async () => {
        await ponte.abrirDockerDesktop();
        recado('Abrindo o Docker. Ele leva um pouco para ficar pronto, e a tela avisa.');
    });
    $('docker-todos').onclick = () => tentar(() => {
        const alguma = docker.ferramentas.some((f) => f.estado !== 'parado');
        const ids = docker.ferramentas.map((f) => f.id);
        return trabalharNoDocker(alguma ? 'Parando…' : 'Iniciando…', (pasta) => (alguma ? ponte.pararNoDocker(pasta, ids) : ponte.iniciarNoDocker(pasta, ids)));
    });
}
