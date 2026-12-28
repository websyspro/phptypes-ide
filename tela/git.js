'use strict';
/* global ponte, $, criar, tentar, recado, icone, selo, monaco, ferramenta, mostrarFerramenta, projeto, projetos, variosProjetos, usarProjeto, voltarAoArquivo,
   deixarSo, desenharAbas, abertos, dentroDe, resolverSujos, abrirArquivo, nomeDe, linguagemDe, abrirMenuEm */

const TIPOS_DE_MUDANCA = { novo: ['N', 'Novo'], mudou: ['M', 'Mudou'], apagado: ['A', 'Apagado'], conflito: ['!', 'Em conflito'] };

/** pasta => o que ponte.estadoDoGit() respondeu */
const estados = new Map();
/** pasta => a mensagem que a pessoa está escrevendo e os arquivos que ela tirou do commit */
const rascunhos = new Map();
let contaEmUso = null; // { pasta, nome }, ou null enquanto consulta
let mudanca = null; // a aba do antes e agora: { pasta, nome, tipo }
let comparador = null; // o editor dela
let trabalhandoNoGit = false; // um commit ou envio por vez
let consultaDoGit = 0; // só a mais nova pode mudar a tela
let esperaDoGit;

function rascunhoDe(pasta) {
    if (!rascunhos.has(pasta)) {
        rascunhos.set(pasta, { mensagem: '', fora: new Set() });
    }
    return rascunhos.get(pasta);
}

function abrirGit() {
    if (projeto === null) {
        return;
    }
    mostrarFerramenta('git');
    atualizarGit(0);
    tentar(consultarConta);
    $('git-mensagem').focus();
}

/** Os arquivos ou os projetos mudaram: a lista e a aba acompanham. */
function atualizarGit(espera = 400) {
    if (mudanca && !projetos.has(mudanca.pasta)) {
        fecharMudanca();
    }
    clearTimeout(esperaDoGit);
    if (ferramenta === 'git' || mudanca) {
        esperaDoGit = setTimeout(() => tentar(consultarGit), espera);
    }
}

async function consultarGit() {
    const esta = ++consultaDoGit;
    const respostas = await Promise.all([...projetos.keys()].map(async (pasta) => [pasta, await ponte.estadoDoGit(pasta).catch((e) => ({ erro: e.message }))]));
    if (esta !== consultaDoGit) {
        return;
    }
    estados.clear();
    respostas.forEach(([pasta, estado]) => estados.set(pasta, estado));
    desenharGit();
    if (contaEmUso?.pasta !== projeto?.pasta) {
        tentar(consultarConta);
    }
    await atualizarMudanca();
}

// ---------- A lista ----------

/** Por que não há o que mostrar, ou texto vazio. */
function impedimentoDoGit({ erro, instalado, repositorio, dentroDeOutro }) {
    if (erro) {
        return erro;
    }
    if (!instalado) {
        return 'O Git não está instalado nesta máquina. Baixe em git-scm.com e abra a IDE de novo.';
    }
    if (dentroDeOutro) {
        return 'Este projeto está dentro de outro repositório do Git. Abra a pasta de fora.';
    }
    return repositorio ? '' : 'Este projeto ainda não usa o Git. No terminal: git init';
}

function desenharGit() {
    const estado = estados.get(projeto?.pasta);
    if (!estado) {
        return;
    }
    const impedimento = impedimentoDoGit(estado);
    const rascunho = rascunhoDe(projeto.pasta);
    $('git-projeto').querySelector('b').textContent = projeto.nome;
    $('git-ramo').textContent = impedimento ? '' : estado.ramo ?? 'fora de um ramo';
    $('git-recado').textContent = impedimento;
    $('git-commit').hidden = $('git-conta').hidden = impedimento !== '';
    if ($('git-mensagem').value !== rascunho.mensagem) {
        $('git-mensagem').value = rascunho.mensagem;
    }
    desenharBotoesDoGit();
    const lista = $('git-lista');
    const { scrollTop } = lista;
    const foco = lista.contains(document.activeElement) ? [document.activeElement.tagName, document.activeElement.closest('[title]')?.title] : null;
    lista.replaceChildren(...(impedimento ? [] : linhasDasMudancas(estado.arquivos)), ...linhasDosOutros());
    lista.scrollTop = scrollTop;
    foco && [...lista.querySelectorAll(foco[0])].find((e) => e.closest('[title]')?.title === foco[1])?.focus();
    desenharConta();
}

function desenharBotoesDoGit() {
    const { paraEnviar = 0, origem, noGitHub, arquivos = [] } = estados.get(projeto?.pasta) ?? {};
    $('git-fazer').disabled = trabalhandoNoGit || arquivos.length === 0;
    $('git-enviar').disabled = trabalhandoNoGit || paraEnviar === 0;
    $('git-enviar').textContent = paraEnviar > 0 ? `Enviar (${paraEnviar})` : 'Enviar';
    $('git-enviar').title = paraEnviar === 0 ? 'Nenhum commit para enviar' : origem ? `Enviar para ${noGitHub ?? origem}` : 'O projeto ainda não tem um repositório';
}

const tituloDaLista = (texto, numero = '') => criar('h2', {}, texto, criar('span', { textContent: numero }));

function linhasDasMudancas(arquivos) {
    const { fora } = rascunhoDe(projeto.pasta);
    const { length: escolhidos } = arquivos.filter(({ nome }) => !fora.has(nome));
    return [
        tituloDaLista('Mudanças', escolhidos === arquivos.length ? arquivos.length : `${escolhidos} de ${arquivos.length}`),
        ...(arquivos.length === 0 ? [criar('p', { textContent: 'Nenhuma mudança desde o último commit.' })] : arquivos.map(linhaDaMudanca)),
    ];
}

function linhaDaMudanca({ nome, tipo }) {
    const { pasta } = projeto;
    const { fora } = rascunhoDe(pasta);
    const corte = nome.lastIndexOf('/');
    const [letra, texto] = TIPOS_DE_MUDANCA[tipo];
    const marca = criar('input', { type: 'checkbox', checked: !fora.has(nome), onchange: () => {
        marca.checked ? fora.delete(nome) : fora.add(nome);
        desenharGit();
    } });
    marca.setAttribute('aria-label', `Pôr ${nome} no commit`);
    const sinal = criar('b', { textContent: letra, className: tipo });
    sinal.setAttribute('aria-label', texto);
    const linha = criar('div', { className: 'mudado', title: `${nome}\n${texto}` }, marca, criar('button', { onclick: () => tentar(() => abrirMudanca(pasta, nome)) },
        selo(nome), criar('span', { textContent: nome.slice(corte + 1) }), criar('em', { textContent: nome.slice(0, Math.max(corte, 0)) }), sinal));
    linha.classList.toggle('ativo', !$('mudanca').hidden && mudanca?.pasta === pasta && mudanca.nome === nome);
    return linha;
}

function linhasDosOutros() {
    const outros = [...projetos.values()].filter((p) => p !== projeto);
    const resumo = ({ pasta }) => {
        const estado = estados.get(pasta) ?? {};
        const { length } = estado.arquivos ?? [];
        return !estado.repositorio ? 'sem Git' : length === 0 ? 'sem mudanças' : length === 1 ? '1 mudança' : `${length} mudanças`;
    };
    return outros.length === 0 ? [] : [tituloDaLista('Outros projetos'), ...outros.map((p) => criar('button', { className: 'outro', title: p.pasta, onclick: () => usarProjeto(p) },
        icone('pasta'), criar('span', { textContent: p.nome }), criar('small', { textContent: resumo(p) })))];
}

// ---------- Commit e enviar ----------

async function trabalharNoGit(fazer) {
    if (trabalhandoNoGit) {
        return;
    }
    trabalhandoNoGit = true;
    desenharBotoesDoGit();
    try {
        await fazer();
    } finally {
        trabalhandoNoGit = false;
        await consultarGit();
    }
}

/** O commit guarda o que está no disco: antes, a pessoa salva o que falta. */
async function fazerCommit() {
    const { pasta } = projeto;
    const rascunho = rascunhoDe(pasta);
    if (rascunho.mensagem.trim() === '') {
        $('git-recado').textContent = 'Escreva o que mudou.';
        return $('git-mensagem').focus();
    }
    if (!await resolverSujos([...abertos.values()].filter((a) => dentroDe(a.caminho, pasta)))) {
        return;
    }
    await trabalharNoGit(async () => {
        const { arquivos } = await ponte.estadoDoGit(pasta);
        await ponte.fazerCommit(pasta, rascunho.mensagem, arquivos.map((a) => a.nome).filter((nome) => !rascunho.fora.has(nome)));
        rascunhos.delete(pasta);
        recado('Commit feito. Ele está no seu computador; use Enviar para mandar ao repositório.');
    });
}

async function enviarAoGit() {
    const { pasta } = projeto;
    const { origem, noGitHub, ramo } = estados.get(pasta);
    if (!origem) {
        throw new Error('O projeto ainda não tem um repositório. No terminal: git remote add origin com o endereço dele.');
    }
    await trabalharNoGit(async () => {
        await ponte.enviarAoGit(pasta);
        recado(`Enviado para ${noGitHub ?? origem}, no ramo ${ramo}.`);
    });
}

// ---------- A conta ----------

async function consultarConta() {
    const { pasta } = projeto ?? {};
    if (!pasta) {
        return;
    }
    contaEmUso = { pasta, nome: undefined };
    desenharConta();
    const nome = await ponte.contaDoGit(pasta);
    if (projeto?.pasta === pasta) {
        contaEmUso = { pasta, nome };
        desenharConta();
    }
}

function desenharConta() {
    const { noGitHub, origem } = estados.get(projeto?.pasta) ?? {};
    $('git-conta').hidden ||= !noGitHub || !origem.startsWith('https:'); // com SSH, a conta é a da chave
    $('git-conta').querySelector('span').textContent = contaEmUso?.nome === undefined ? 'Vendo a conta…' : contaEmUso.nome ?? 'Nenhuma conta';
    $('git-conta').title = 'A conta do GitHub que este projeto usa para enviar';
}

async function escolherConta() {
    const { pasta } = projeto;
    const { contas, escolhida } = await ponte.contasDoGit(pasta);
    const usar = (conta) => async () => {
        await ponte.usarContaDoGit(pasta, conta);
        await consultarConta();
    };
    const marcar = (nome, sim) => (sim ? `✓ ${nome}` : nome);
    const { left, top } = $('git-conta').getBoundingClientRect();
    abrirMenuEm(left, top - 40 - 28 * (contas.length + 1), [
        ...contas.map((conta) => [marcar(conta, conta === escolhida), usar(conta), '', () => true, 'Só neste projeto']),
        [marcar('Conta padrão do Git', escolhida === null), usar(null)],
        null,
        ['Entrar em outra conta…', async () => {
            await ponte.entrarNoGitHub();
            await escolherConta();
        }],
    ]);
}

// ---------- Antes e agora ----------

const nomeDaMudanca = () => `${nomeDe(mudanca.nome)} (antes e agora)`;

async function abrirMudanca(pasta, nome) {
    const textos = await ponte.compararNoGit(pasta, nome);
    mudanca = { pasta, nome, tipo: textos.tipo };
    mostrarMudanca(true);
    mostrarTextos(textos);
}

/** Mostra a aba por cima do editor, ou volta para ele. A aba continua. */
function mostrarMudanca(mostrar) {
    if (mostrar) {
        deixarSo('mudanca');
        usarProjeto(projetos.get(mudanca.pasta));
    }
    $('mudanca').hidden = !mostrar;
    desenharAbas();
    desenharGit();
}

function mostrarTextos({ antes, agora, tipo }) {
    comparador ??= monaco.editor.createDiffEditor($('comparador'), {
        theme: 'phptypes', automaticLayout: true, readOnly: true, originalEditable: false, contextmenu: false, scrollBeyondLastLine: false,
        fontFamily: '"Cascadia Code", Consolas, monospace', minimap: { enabled: false }, renderOverviewRuler: false, useInlineViewWhenSpaceIsLimited: false,
        stickyScroll: { enabled: false }, hideUnchangedRegions: { enabled: true }, bracketPairColorization: { enabled: false },
    });
    const { original, modified } = comparador.getModel() ?? {};
    const lingua = linguagemDe(mudanca.nome, agora || antes);
    comparador.setModel({ original: monaco.editor.createModel(antes, lingua), modified: monaco.editor.createModel(agora, lingua) });
    [original, modified].forEach((m) => m?.dispose());
    $('mudanca-nome').textContent = mudanca.nome;
    $('mudanca-abrir').hidden = tipo === 'apagado';
    $('mudanca-desfazer').textContent = tipo === 'novo' ? 'Excluir arquivo' : 'Desfazer mudança';
}

/** O arquivo mudou de novo, ou já não tem mudança: aí a aba fecha. */
async function atualizarMudanca() {
    if (!mudanca) {
        return;
    }
    const { pasta, nome } = mudanca;
    const estado = estados.get(pasta);
    if (!estado?.arquivos?.some((a) => a.nome === nome)) {
        return estado?.erro ? undefined : fecharMudanca();
    }
    const textos = await ponte.compararNoGit(pasta, nome).catch(() => null); // mudou outra vez no caminho
    const { original, modified } = comparador.getModel() ?? {};
    if (textos && mudanca?.nome === nome && mudanca.pasta === pasta && (original?.getValue() !== textos.antes || modified?.getValue() !== textos.agora)) {
        mostrarTextos(textos);
    }
}

function fecharMudanca() {
    const { original, modified } = comparador?.getModel() ?? {};
    comparador?.setModel(null);
    [original, modified].forEach((m) => m?.dispose());
    mudanca = null;
    mostrarMudanca(false);
    voltarAoArquivo();
}

const caminhoDaMudanca = () => mudanca.pasta.replace(/[\\/]$/, '') + (mudanca.pasta.includes('\\') ? `\\${mudanca.nome.replaceAll('/', '\\')}` : `/${mudanca.nome}`);

function ligarGit() {
    $('git-atualizar').onclick = () => {
        atualizarGit(0);
        tentar(consultarConta);
    };
    $('git-mensagem').oninput = () => {
        rascunhoDe(projeto.pasta).mensagem = $('git-mensagem').value;
        $('git-recado').textContent = '';
    };
    $('git-mensagem').onkeydown = (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            $('git-fazer').click();
        }
    };
    $('git-commit').onsubmit = (e) => {
        e.preventDefault();
        tentar(fazerCommit);
    };
    $('git-enviar').onclick = () => tentar(enviarAoGit);
    $('git-conta').querySelector('button').onclick = () => tentar(escolherConta);
    $('mudanca-abrir').onclick = () => tentar(() => abrirArquivo(caminhoDaMudanca()));
    $('mudanca-desfazer').onclick = () => tentar(() => trabalharNoGit(() => ponte.desfazerNoGit(mudanca.pasta, mudanca.nome)));
    window.addEventListener('focus', () => atualizarGit(0)); // um commit pode ter sido feito no terminal
}
