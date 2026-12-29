'use strict';
/* global ponte, $, criar, tentar, icone, monaco, mostrarFerramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, recado, abrirMenuEm, pedirNome */

const NOMES_DOS_BANCOS = { mysql: 'MySQL', postgres: 'PostgreSQL', sqlserver: 'SQL Server', sqlite: 'SQLite' };
const PORTAS_DOS_BANCOS = { mysql: 3306, postgres: 5432, sqlserver: 1433 };
const USUARIOS_DOS_BANCOS = { mysql: 'root', postgres: 'postgres', sqlserver: 'sa' };
const PAUSA_DO_SQL = 600; // salva quando a pessoa para de escrever

let conexoes = []; // como ponte.lerConexoes() respondeu
/** Chaves abertas na árvore, e o que o banco respondeu para cada uma: uma lista, { erro } ou 'lendo'. */
const abertosNaArvore = new Set(JSON.parse(localStorage.getItem('pastas-dos-bancos') ?? '[]'));
const lidosDoBanco = new Map();
let noMarcado = null; // a linha escolhida na árvore
let fichaDaConexao = null; // a aba da conexão: { id, dentro, dados, seguranca }
let tabelaAberta = null; // { id, base, tabela, pagina, resposta }
let sqlAberto = null; // { id, base }
let editorDoSql = null;
let trocandoSql = false; // o texto está sendo trocado pela IDE
const resultadosDoSql = new Map(); // chave => a última resposta
let sqlPorSalvar = null; // { espera, salvar }

const conexaoDe = (id) => conexoes.find((c) => c.id === id);
const chaveDoNo = (...partes) => JSON.stringify(partes);

function abrirBancos() {
    if (projeto === null && !soFerramentas) {
        return;
    }
    mostrarFerramenta('bancos');
    return tentar(carregarConexoes);
}

async function carregarConexoes() {
    conexoes = await ponte.lerConexoes();
    desenharBancos();
}

// ---------- Árvore ----------

function desenharBancos() {
    const foco = document.activeElement?.closest?.('#bancos-lista')?.contains(document.activeElement) ? noMarcado : null;
    $('bancos-vazio').hidden = conexoes.length > 0;
    $('bancos-lista').replaceChildren(...linhasDe(null, 0));
    foco && [...$('bancos-lista').children].find((l) => l.dataset.no === foco)?.focus();
}

const porNome = (a, b) => (a.tipo === b.tipo ? a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }) : a.tipo === 'pasta' ? -1 : 1);

function linhasDe(dentro, nivel) {
    return conexoes.filter((c) => (c.dentro ?? null) === dentro).sort(porNome).flatMap((item) => {
        const chave = chaveDoNo(item.id);
        const linha = linhaDoBanco({ chave, nivel, nome: item.nome, desenho: item.tipo === 'pasta' ? (abertosNaArvore.has(chave) ? 'pastaAberta' : 'pasta') : 'banco',
            detalhe: NOMES_DOS_BANCOS[item.banco], ler: item.tipo === 'pasta' ? null : () => ponte.basesDaConexao(item.id), menu: () => menuDoItem(item), tipo: item.banco ?? 'pasta' });
        ligarArrasto(linha, item);
        const filhos = !abertosNaArvore.has(chave) ? []
            : item.tipo === 'pasta' ? linhasDe(item.id, nivel + 1) : filhosDoBanco(chave, nivel + 1, (bases) => (bases === null ? gruposDoArquivo(item, nivel + 1)
                : bases.map((base) => linhasDaBase(item, base, nivel + 1))));
        return [linha, ...filhos.flat(Infinity)];
    });
}

function linhasDaBase(conexao, base, nivel) {
    const chave = chaveDoNo(conexao.id, base);
    return [linhaDoBanco({ chave, nivel, nome: base, desenho: 'esquema', ler: () => lerTabelas(conexao.id, base), menu: () => menuDaBase(conexao, base) }),
        ...(abertosNaArvore.has(chave) ? gruposDaBase(conexao, base, nivel + 1) : [])];
}

/** O SQLite não tem bancos dentro: os grupos ficam direto na conexão. */
function gruposDoArquivo(conexao, nivel) {
    const chave = chaveDoNo(conexao.id, '');
    if (!lidosDoBanco.has(chave)) {
        lerDoBanco(chave, () => lerTabelas(conexao.id, ''));
    }
    return gruposDaBase(conexao, '', nivel);
}

/** O grupo das tabelas já vem aberto: é o que a pessoa quase sempre procura. */
function lerTabelas(id, base) {
    abertosNaArvore.add(chaveDoGrupo(id, base, 'tabelas'));
    return ponte.tabelasDaBase(id, base);
}

/** O null separa os grupos das tabelas, que têm o esquema neste lugar. */
const chaveDoGrupo = (id, base, grupo) => chaveDoNo(id, base, null, grupo);

function gruposDaBase(conexao, base, nivel) {
    return filhosDoBanco(chaveDoNo(conexao.id, base), nivel, (tabelas) => {
        const grupo = (id, nome, desenho, itens, desenhar, ler = null) => {
            const chave = chaveDoGrupo(conexao.id, base, id);
            const linha = linhaDoBanco({ chave, nivel, nome, desenho, detalhe: Array.isArray(itens) ? itens.length : '', ler });
            const filhos = !abertosNaArvore.has(chave) ? [] : ler ? filhosDoBanco(chave, nivel + 1, (l) => l.map(desenhar)) : itens.length === 0 ? avisoNaArvore('Vazio', nivel + 1) : itens.map(desenhar);
            return [linha, ...filhos];
        };
        const daTabela = (t) => linhasDaTabela(conexao, base, t, nivel + 1);
        const daRotina = (r) => linhasDaRotina(conexao, base, r, nivel + 1);
        const rotinas = (id, nome, desenho, tipo) => grupo(id, nome, desenho, lidosDoBanco.get(chaveDoGrupo(conexao.id, base, id)), daRotina, () => ponte.rotinasDaBase(conexao.id, base, tipo));
        return [
            grupo('tabelas', 'Tabelas', 'tabela', tabelas.filter((t) => t.tipo !== 'visao'), daTabela),
            grupo('visoes', 'Visões', 'olho', tabelas.filter((t) => t.tipo === 'visao'), daTabela),
            ...(conexao.banco === 'sqlite' ? [] : [ // ele não tem
                rotinas('funcoes', 'Funções', 'funcao', 'funcao'),
                rotinas('procedimentos', 'Procedures', 'engrenagem', 'procedimento'),
            ]),
        ];
    }, false); // sem tabelas, ainda pode ter functions
}

/** Aberta, mostra os parâmetros; o clique no nome abre o código. */
function linhasDaRotina(conexao, base, rotina, nivel) {
    const chave = chaveDoNo(conexao.id, base, null, rotina.tipo, rotina.esquema, rotina.nome, rotina.numero);
    const abrir = (qual) => tentar(async () => abrirScript(conexao.id, base, await ponte.scriptDaRotina(conexao.id, base, rotina, qual)));
    return [linhaDoBanco({ chave, nivel, nome: nomeDaTabela(rotina), desenho: rotina.tipo === 'funcao' ? 'funcao' : 'engrenagem', detalhe: rotina.detalhe, ler: () => ponte.parametrosDaRotina(conexao.id, base, rotina),
        abrir: () => abrir('codigo'), menu: () => [['Ver código', () => abrir('codigo')], ['Script para executar', () => abrir('chamada')]] }),
    ...(abertosNaArvore.has(chave) ? filhosDoBanco(chave, nivel + 1, (parametros) => parametros.map((p, i) => linhaDoBanco({
        chave: `${chave}/${i}`, nivel: nivel + 1, folha: true, nome: p.modo === 'RETORNO' ? 'Retorna' : p.nome, desenho: p.modo === 'RETORNO' ? 'voltar' : 'coluna',
        detalhe: p.tipo.toLowerCase() + (['OUT', 'INOUT'].includes(p.modo) ? ` · ${p.modo.toLowerCase()}` : ''),
    }))) : [])];
}

/** O que cada tabela mostra, em grupos. Uma visão só tem os campos e os scripts. */
const GRUPOS_DA_TABELA = [
    { id: 'campos', nome: 'Campos', desenho: 'coluna', ler: (...onde) => ponte.colunasDaTabela(...onde),
        item: (c) => ({ nome: c.nome, desenho: c.chave ? 'chave' : 'coluna', detalhe: c.tipo.toLowerCase() + (c.nulo ? ' ?' : '') }) },
    { id: 'indices', nome: 'Índices', desenho: 'lista', soTabela: true, ler: (...onde) => ponte.indicesDaTabela(...onde),
        item: (i) => ({ nome: i.nome, desenho: i.chave ? 'chave' : 'lista', detalhe: i.colunas.join(', ') + (i.unico && !i.chave ? ' · único' : '') }) },
    { id: 'estrangeiras', nome: 'Chaves estrangeiras', desenho: 'ligacao', soTabela: true, ler: (...onde) => ponte.estrangeirasDaTabela(...onde),
        item: (e) => ({ nome: `${e.colunas.join(', ')} → ${e.alvo}`, desenho: 'ligacao', detalhe: e.colunasDoAlvo.join(', ') }) },
    { id: 'gatilhos', nome: 'Gatilhos', desenho: 'raio', soTabela: true, ler: (...onde) => ponte.gatilhosDaTabela(...onde),
        item: (g) => ({ nome: g.nome, desenho: 'raio', detalhe: g.quando.toLowerCase() }) },
];
const SCRIPTS_DA_TABELA = ['select', 'insert', 'update', 'delete', 'create'];

function linhasDaTabela(conexao, base, tabela, nivel) {
    const { esquema, nome, tipo } = tabela;
    const partes = [conexao.id, base, esquema, nome];
    const chave = chaveDoNo(...partes);
    const linha = linhaDoBanco({ chave, nivel, nome: nomeDaTabela(tabela), desenho: tipo === 'visao' ? 'olho' : 'tabela', abrir: () => abrirTabela(conexao.id, base, tabela), menu: () => menuDaTabela(conexao, base, tabela) });
    if (!abertosNaArvore.has(chave)) {
        return [linha];
    }
    const grupos = GRUPOS_DA_TABELA.filter((g) => !g.soTabela || tipo !== 'visao').map((g) => {
        const doGrupo = chaveDoNo(...partes, g.id);
        return [linhaDoBanco({ chave: doGrupo, nivel: nivel + 1, nome: g.nome, desenho: g.desenho, detalhe: Array.isArray(lidosDoBanco.get(doGrupo)) ? lidosDoBanco.get(doGrupo).length : '', ler: () => g.ler(conexao.id, base, tabela) }),
            ...(abertosNaArvore.has(doGrupo) ? filhosDoBanco(doGrupo, nivel + 2, (itens) => itens.map((item, i) => linhaDoBanco({ chave: `${doGrupo}/${i}`, nivel: nivel + 2, folha: true, ...g.item(item) }))) : [])];
    });
    const dosScripts = chaveDoNo(...partes, 'scripts');
    const scripts = SCRIPTS_DA_TABELA.filter((qual) => tipo !== 'visao' || ['select', 'create'].includes(qual)).map((qual) => linhaDoBanco({
        chave: `${dosScripts}/${qual}`, nivel: nivel + 2, nome: qual.toUpperCase(), desenho: 'script', folha: true, abrir: () => tentar(async () => abrirScript(conexao.id, base, await ponte.scriptDaTabela(conexao.id, base, tabela, qual))),
    }));
    return [linha, ...grupos, linhaDoBanco({ chave: dosScripts, nivel: nivel + 1, nome: 'Scripts SQL', desenho: 'script' }), ...(abertosNaArvore.has(dosScripts) ? scripts : [])];
}

const nomeDaTabela = ({ esquema, nome }) => (['', 'public', 'dbo'].includes(esquema) ? nome : `${esquema}.${nome}`);

function avisoNaArvore(texto, nivel, classe = '') {
    const p = criar('p', { className: classe, textContent: texto, title: texto });
    p.style.setProperty('--nivel', nivel);
    return [p];
}

/** O que o banco respondeu, ou uma linha que diz por que ainda não há nada. */
function filhosDoBanco(chave, nivel, desenhar, dizerVazio = true) {
    const lido = lidosDoBanco.get(chave);
    const aviso = (texto, classe) => avisoNaArvore(texto, nivel, classe);
    return lido === undefined || lido === 'lendo' ? aviso('Lendo…') : lido?.erro ? aviso(lido.erro, 'com-erro') : dizerVazio && lido?.length === 0 ? aviso('Vazio') : desenhar(lido);
}

async function lerDoBanco(chave, ler) {
    lidosDoBanco.set(chave, 'lendo');
    const resposta = await ler().catch((e) => ({ erro: e.message }));
    if (lidosDoBanco.get(chave) === 'lendo') { // pode ter sido desconectada no caminho
        lidosDoBanco.set(chave, resposta);
        desenharBancos();
    }
}

function linhaDoBanco({ chave, nivel, nome, desenho, detalhe = '', ler = null, abrir, menu, folha = false, tipo = '' }) {
    const aberto = abertosNaArvore.has(chave);
    const alternar = (abrirNo = !abertosNaArvore.has(chave)) => {
        noMarcado = chave;
        if (!folha) {
            abertosNaArvore[abrirNo ? 'add' : 'delete'](chave);
            localStorage.setItem('pastas-dos-bancos', JSON.stringify(conexoes.filter((c) => c.tipo === 'pasta').map((c) => chaveDoNo(c.id)).filter((c) => abertosNaArvore.has(c))));
            const falhou = lidosDoBanco.get(chave)?.erro;
            abrirNo && ler && (falhou || !lidosDoBanco.has(chave)) && lerDoBanco(chave, ler);
        }
        desenharBancos();
    };
    const seta = criar('i', {}, ...(folha ? [] : [icone(aberto ? 'baixo' : 'lado')]));
    const linha = criar('button', { className: `no-do-banco ${tipo}`, title: detalhe ? `${nome} · ${detalhe}` : nome }, seta, icone(desenho), criar('span', { textContent: nome }), criar('small', { textContent: detalhe }));
    linha.dataset.no = chave;
    linha.style.setProperty('--nivel', nivel);
    linha.classList.toggle('ativo', chave === noMarcado);
    folha || linha.setAttribute('aria-expanded', aberto);
    linha.onclick = (e) => {
        if (abrir && !seta.contains(e.target)) {
            noMarcado = chave;
            abrir();
            desenharBancos();
        } else {
            alternar();
        }
    };
    linha.oncontextmenu = (e) => {
        e.preventDefault();
        noMarcado = chave;
        desenharBancos();
        menu && abrirMenuEm(e.clientX, e.clientY, menu());
    };
    linha.onkeydown = (e) => {
        const passo = { ArrowDown: linha.nextElementSibling, ArrowUp: linha.previousElementSibling }[e.key];
        if (passo) {
            e.preventDefault();
            passo.focus();
        } else if ((e.key === 'ArrowRight' && !aberto) || (e.key === 'ArrowLeft' && aberto)) {
            e.preventDefault();
            alternar(e.key === 'ArrowRight');
        }
    };
    linha.onfocus = () => { noMarcado = chave; };
    return linha;
}

/** Arrastar para uma pasta, ou para o espaço vazio, que é fora de todas. */
function ligarArrasto(linha, item) {
    linha.draggable = true;
    linha.ondragstart = (e) => { e.dataTransfer.setData('text/phptypes-conexao', item.id); };
    item.tipo === 'pasta' && receberArrasto(linha, item.id);
}

function receberArrasto(alvo, dentro) {
    const ehNosso = (e) => e.dataTransfer.types.includes('text/phptypes-conexao');
    alvo.ondragover = (e) => { if (ehNosso(e)) { e.preventDefault(); e.stopPropagation(); alvo.classList.add('recebe'); } };
    alvo.ondragleave = () => alvo.classList.remove('recebe');
    alvo.ondrop = (e) => {
        if (ehNosso(e)) {
            e.preventDefault();
            e.stopPropagation();
            alvo.classList.remove('recebe');
            tentar(() => moverConexao(e.dataTransfer.getData('text/phptypes-conexao'), dentro));
        }
    };
}

async function moverConexao(id, dentro) {
    if (id !== dentro) {
        await ponte.moverConexao(id, dentro);
        dentro && abertosNaArvore.add(chaveDoNo(dentro));
        await carregarConexoes();
    }
}

// ---------- Menus ----------

const itensNovos = (dentro) => [
    ['Nova conexão', () => abrirFichaDaConexao({ dentro })],
    ['Nova pasta', () => nomearPasta({ dentro })],
];

const menuDoItem = (item) => (item.tipo === 'pasta' ? [...itensNovos(item.id), null] : [
    ['Abrir SQL', () => abrirSql(item.id, item.base ?? '')],
    ['Atualizar', () => esquecerLidos(item.id, true)],
    ['Desconectar', () => desconectarBanco(item.id)],
    null,
    ['Editar conexão', () => abrirFichaDaConexao(item)],
]).concat([
    ...(item.tipo === 'pasta' ? [['Renomear', () => nomearPasta(item)]] : []),
    ...(item.dentro ? [['Tirar da pasta', () => moverConexao(item.id, conexaoDe(item.dentro)?.dentro ?? null)]] : []),
    ['Excluir', () => excluirConexao(item)],
]);

const menuDaBase = (conexao, base) => [
    ['Abrir SQL', () => abrirSql(conexao.id, base)],
    ['Atualizar', () => atualizarBase(conexao.id, base)],
];

/** O que estava aberto lá dentro fecha, porque pode ter mudado. */
function atualizarBase(id, base) {
    const chave = chaveDoNo(id, base);
    const eraAberta = abertosNaArvore.has(chave);
    for (const colecao of [lidosDoBanco, abertosNaArvore]) {
        [...colecao.keys()].filter((c) => { const [i, b] = JSON.parse(c); return i === id && b === base; }).forEach((c) => colecao.delete(c));
    }
    if (eraAberta) {
        abertosNaArvore.add(chave);
        lerDoBanco(chave, () => lerTabelas(id, base));
    }
    desenharBancos();
}

const menuDaTabela = (conexao, base, tabela) => [
    ['Ver dados', () => abrirTabela(conexao.id, base, tabela)],
    ['Abrir SQL', () => abrirSql(conexao.id, base)],
];

/** O nome é escrito na própria árvore. */
function nomearPasta({ id, nome = '', dentro = null }) {
    dentro && abertosNaArvore.add(chaveDoNo(dentro));
    desenharBancos();
    const campo = criar('input', { value: nome, spellcheck: false, maxLength: 120, placeholder: 'Nome da pasta' });
    campo.setAttribute('aria-label', 'Nome da pasta');
    const linha = criar('div', { className: 'no-do-banco' }, criar('i'), icone('pasta'), campo);
    const lugar = [...$('bancos-lista').children].find((l) => l.dataset.no === chaveDoNo(id ?? dentro));
    linha.style.setProperty('--nivel', id ? lugar.style.getPropertyValue('--nivel') : dentro ? Number(lugar.style.getPropertyValue('--nivel')) + 1 : 0);
    $('bancos-vazio').hidden = true;
    id ? lugar.replaceWith(linha) : lugar ? lugar.after(linha) : $('bancos-lista').prepend(linha);
    campo.focus();
    campo.select();
    pedirNome(campo, async (novo) => {
        if (novo && novo !== nome) {
            await ponte.guardarPastaDeConexoes({ id, nome: novo, dentro });
        }
        await carregarConexoes();
    });
}

async function excluirConexao(item) {
    if (!await ponte.excluirConexao(item.id)) {
        return;
    }
    await salvarSql(); // o rascunho dela não pode ser salvo depois
    fichaDaConexao?.id === item.id && fecharFichaDaConexao();
    tabelaAberta?.id === item.id && fecharTabela();
    sqlAberto?.id === item.id && fecharSql();
    esquecerLidos(item.id);
    await carregarConexoes();
}

/** O que foi lido do banco pode ter mudado. */
function esquecerLidos(id, lerDeNovo = false) {
    const eraAberta = abertosNaArvore.has(chaveDoNo(id));
    for (const colecao of [lidosDoBanco, abertosNaArvore]) {
        [...colecao.keys()].filter((c) => JSON.parse(c)[0] === id).forEach((c) => colecao.delete(c));
    }
    if (lerDeNovo && eraAberta) {
        abertosNaArvore.add(chaveDoNo(id));
        lerDoBanco(chaveDoNo(id), () => ponte.basesDaConexao(id));
    }
    desenharBancos();
}

async function desconectarBanco(id) {
    await ponte.desconectarBanco(id);
    esquecerLidos(id);
}

// ---------- Ficha da conexão ----------

function abrirFichaDaConexao({ id = null, dentro = null, ...dados } = {}) {
    fichaDaConexao = { id, seguranca: id !== null }; // seguranca: a pessoa já escolheu?
    const { banco = 'mysql', nome = '', servidor = 'localhost', porta, usuario, base = '', arquivo = '', seguranca, temSenha } = dados;
    $('con-titulo').textContent = id ? 'Editar conexão' : 'Nova conexão';
    document.querySelector(`#conexao-pagina [name="banco"][value="${banco}"]`).checked = true;
    const pastas = conexoes.filter((c) => c.tipo === 'pasta').map((p) => [p.id, caminhoDaPasta(p)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    $('con-pasta').replaceChildren(...[['', 'Nenhuma'], ...pastas].map(([value, textContent]) => criar('option', { value, textContent })));
    $('con-pasta').value = dentro ?? '';
    for (const [campo, valor] of Object.entries({ nome, servidor, porta: porta ?? PORTAS_DOS_BANCOS[banco] ?? '', usuario: usuario ?? USUARIOS_DOS_BANCOS[banco] ?? '', senha: '', base, arquivo })) {
        $(`con-${campo}`).value = valor;
    }
    $('con-senha').placeholder = temSenha ? 'Guardada. Escreva só para trocar.' : '';
    seguranca && ($('con-seguranca').value = seguranca);
    dizerNaConexao('');
    acertarFichaDaConexao();
    mostrarFichaDaConexao();
    $('con-nome').focus();
}

const caminhoDaPasta = (p) => (p.dentro ? `${caminhoDaPasta(conexaoDe(p.dentro))} / ` : '') + p.nome;
const bancoDaFicha = () => document.querySelector('#conexao-pagina [name="banco"]:checked').value;

/** Pela rede, a senha vai cifrada; no próprio computador, os bancos quase nunca têm certificado. */
function acertarFichaDaConexao() {
    const banco = bancoDaFicha();
    document.querySelectorAll('#conexao-pagina [data-de]').forEach((e) => { e.hidden = (e.dataset.de === 'arquivo') !== (banco === 'sqlite'); });
    if (!fichaDaConexao.seguranca) {
        const daqui = ['', 'localhost', '127.0.0.1', '::1'].includes($('con-servidor').value.trim().toLowerCase());
        $('con-seguranca').value = !daqui ? 'tls' : banco === 'sqlserver' ? 'sem-conferir' : 'nenhuma';
    }
}

function trocarBancoDaFicha() {
    const banco = bancoDaFicha();
    if (banco !== 'sqlite') {
        Object.values(PORTAS_DOS_BANCOS).includes(Number($('con-porta').value)) && ($('con-porta').value = PORTAS_DOS_BANCOS[banco]);
        [...Object.values(USUARIOS_DOS_BANCOS), ''].includes($('con-usuario').value) && ($('con-usuario').value = USUARIOS_DOS_BANCOS[banco]);
    }
    acertarFichaDaConexao();
}

const dadosDaConexao = () => ({
    id: fichaDaConexao.id, banco: bancoDaFicha(), dentro: $('con-pasta').value || null,
    ...Object.fromEntries(['nome', 'servidor', 'porta', 'usuario', 'senha', 'base', 'seguranca', 'arquivo'].map((c) => [c, $(`con-${c}`).value])),
});

function dizerNaConexao(texto, classe = '') {
    $('con-aviso').textContent = texto;
    $('con-aviso').className = classe;
}

/** Testar e salvar: os botões esperam a resposta, e o que deu errado aparece na ficha. */
async function trabalharNaConexao(andamento, fazer) {
    const esta = fichaDaConexao;
    const botoes = [$('con-testar'), $('con-salvar')];
    botoes.forEach((b) => { b.disabled = true; });
    dizerNaConexao(andamento);
    try {
        const pronto = await fazer(dadosDaConexao());
        esta === fichaDaConexao && dizerNaConexao(pronto ?? '', 'certo');
    } catch (e) {
        esta === fichaDaConexao && dizerNaConexao(e.message, 'erro');
    } finally {
        botoes.forEach((b) => { b.disabled = false; });
    }
}

const testarConexaoDaFicha = () => trabalharNaConexao('Conectando…', async (dados) => {
    await ponte.testarConexao(dados);
    return 'Conectou!';
});

const salvarConexao = () => trabalharNaConexao('', async (dados) => {
    dados.nome ||= dados.banco === 'sqlite' ? dados.arquivo.split(/[\\/]/).pop() : dados.base || dados.servidor;
    const id = await ponte.guardarConexao(dados);
    esquecerLidos(id);
    dados.dentro && abertosNaArvore.add(chaveDoNo(dados.dentro));
    noMarcado = chaveDoNo(id);
    fecharFichaDaConexao();
    await carregarConexoes();
});

function mostrarFichaDaConexao(mostrar = true) {
    mostrar && deixarSo('conexao-pagina');
    $('conexao-pagina').hidden = !mostrar;
    desenharAbas();
}

function fecharFichaDaConexao() {
    fichaDaConexao = null;
    $('con-senha').value = '';
    mostrarFichaDaConexao(false);
    voltarAoArquivo();
}

/** Os bancos que a ferramenta Docker pôs neste projeto. */
async function trazerDoDocker() {
    if (projeto === null) {
        return recado('Abra a pasta do projeto para trazer os bancos do Docker dele.');
    }
    const quantas = await ponte.conexoesDoDocker(projeto.pasta);
    await carregarConexoes();
    recado(quantas === 0 ? 'Não achei um banco novo no Docker deste projeto.' : quantas === 1 ? 'O banco do Docker entrou na lista.' : `${quantas} bancos do Docker entraram na lista.`);
}

// ---------- Dados da tabela ----------

function abrirTabela(id, base, tabela) {
    tabelaAberta = { id, base, tabela, pagina: 0, resposta: null };
    mostrarTabela();
    return lerTabela(0);
}

async function lerTabela(pagina) {
    const esta = tabelaAberta;
    const pedido = {};
    Object.assign(esta, { pagina, pedido, resposta: null });
    desenharTabela();
    const resposta = await ponte.linhasDaTabela(esta.id, esta.base, esta.tabela, pagina).catch((e) => ({ erro: e.message }));
    if (esta === tabelaAberta && esta.pedido === pedido) {
        esta.resposta = resposta;
        desenharTabela();
    }
}

function desenharTabela() {
    const { id, base, tabela, pagina, resposta } = tabelaAberta;
    $('tabela-nome').textContent = nomeDaTabela(tabela);
    $('tabela-onde').textContent = [conexaoDe(id)?.nome, base].filter(Boolean).join(' · ');
    $('tabela-antes').disabled = !resposta || pagina === 0;
    $('tabela-depois').disabled = !resposta?.temMais;
    const { erro, linhas = [], pular = 0 } = resposta ?? {};
    $('tabela-quais').textContent = linhas.length > 0 ? `${(pular + 1).toLocaleString('pt-BR')} a ${(pular + linhas.length).toLocaleString('pt-BR')}` : '';
    $('tabela-dados').replaceChildren(resposta === null ? criar('p', { textContent: 'Lendo…' }) : erro ? criar('p', { className: 'com-erro', textContent: erro }) : grade(resposta, pular));
}

/** @param {{ colunas: string[], linhas: (?string)[][] }} resultado */
function grade({ colunas, linhas }, pular = 0) {
    const cabeca = criar('tr', {}, criar('th'), ...colunas.map((c) => criar('th', { textContent: c, title: c })));
    const corpo = linhas.map((linha, i) => criar('tr', {}, criar('th', { textContent: pular + i + 1 }), ...linha.map((v) => (v === null
        ? criar('td', { className: 'nulo', textContent: 'NULL' }) : criar('td', { textContent: v.slice(0, 300), title: v.length > 40 ? v.slice(0, 2000) : '' })))));
    return criar('div', { className: 'grade' }, criar('table', {}, criar('thead', {}, cabeca), criar('tbody', {}, ...corpo)), ...(linhas.length === 0 ? [criar('p', { textContent: 'Nenhuma linha.' })] : []));
}

function mostrarTabela(mostrar = true) {
    mostrar && deixarSo('tabela-pagina');
    $('tabela-pagina').hidden = !mostrar;
    desenharAbas();
}

function fecharTabela() {
    tabelaAberta = null;
    mostrarTabela(false);
    voltarAoArquivo();
}

// ---------- SQL ----------

async function abrirSql(id, base) {
    await salvarSql();
    const texto = await ponte.lerSql(id, base);
    editorDoSql ??= criarEditorDoSql();
    sqlAberto = { id, base };
    trocandoSql = true;
    editorDoSql.setValue(texto);
    trocandoSql = false;
    mostrarSql();
    editorDoSql.focus();
}

/** Entra depois do que a pessoa já escreveu, e fica selecionado: o Ctrl+Enter executa só ele. */
async function abrirScript(id, base, script) {
    await abrirSql(id, base);
    const modelo = editorDoSql.getModel();
    const fim = modelo.getFullModelRange().getEndPosition();
    const antes = modelo.getValue().trim() === '' ? '' : modelo.getLineContent(fim.lineNumber) === '' ? '\n' : '\n\n';
    editorDoSql.pushUndoStop();
    editorDoSql.executeEdits('script', [{ range: monaco.Range.fromPositions(fim), text: antes + script }]);
    editorDoSql.pushUndoStop();
    const inicio = antes === '' ? new monaco.Position(1, 1) : new monaco.Position(fim.lineNumber + antes.length, 1);
    editorDoSql.setSelection(monaco.Range.fromPositions(inicio, modelo.getFullModelRange().getEndPosition()));
    editorDoSql.revealLineNearTop(inicio.lineNumber);
}

function criarEditorDoSql() {
    const novo = monaco.editor.create($('sql-texto'), {
        language: 'sql', theme: 'phptypes', automaticLayout: true, contextmenu: false, scrollBeyondLastLine: false, minimap: { enabled: false }, lineNumbersMinChars: 3,
        fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 13, stickyScroll: { enabled: false }, bracketPairColorization: { enabled: false }, ariaLabel: 'Comando SQL',
    });
    novo.onDidChangeModelContent(() => {
        if (!trocandoSql) {
            const { id, base } = sqlAberto;
            clearTimeout(sqlPorSalvar?.espera);
            const salvar = () => ponte.guardarSql(id, base, novo.getValue());
            sqlPorSalvar = { salvar, espera: setTimeout(salvarSql, PAUSA_DO_SQL) };
        }
    });
    novo.onDidChangeCursorSelection(() => mostrarBotaoDoSql());
    return novo;
}

/** Também ao trocar de banco e ao fechar a IDE. */
async function salvarSql() {
    const { espera, salvar } = sqlPorSalvar ?? {};
    clearTimeout(espera);
    sqlPorSalvar = null;
    salvar && await tentar(salvar);
}

const selecaoDoSql = () => editorDoSql.getModel().getValueInRange(editorDoSql.getSelection());
const chaveDoSql = () => chaveDoNo(sqlAberto.id, sqlAberto.base);

function mostrarBotaoDoSql() {
    const { rodando } = resultadosDoSql.get(chaveDoSql()) ?? {};
    $('sql-rodar').textContent = rodando ? 'Cancelar' : selecaoDoSql().trim() ? 'Executar seleção' : 'Executar tudo';
    $('sql-rodar').classList.toggle('principal', !rodando);
}

async function rodarSql() {
    const chave = chaveDoSql();
    const { id, base } = sqlAberto;
    const sql = selecaoDoSql().trim() || editorDoSql.getValue();
    if (sql.trim() === '' || resultadosDoSql.get(chave)?.rodando) {
        return;
    }
    const antes = resultadosDoSql.get(chave);
    resultadosDoSql.set(chave, { rodando: true });
    desenharSql();
    const resposta = await ponte.rodarSql(id, base, sql).catch((e) => ({ erro: e.message }));
    resposta === null && !antes ? resultadosDoSql.delete(chave) : resultadosDoSql.set(chave, resposta ?? antes); // null: a pessoa desistiu
    sqlAberto && chaveDoSql() === chave && desenharSql();
}

function desenharSql() {
    const { id, base } = sqlAberto;
    $('sql-onde').textContent = [conexaoDe(id)?.nome, base].filter(Boolean).join(' · ');
    mostrarBotaoDoSql();
    const { rodando, erro, cancelado, resultados = [], tempo } = resultadosDoSql.get(chaveDoSql()) ?? {};
    const aviso = rodando ? 'Executando…' : erro ?? (cancelado ? 'Comando cancelado.' : tempo === undefined ? 'O resultado aparece aqui. Execute com o botão ou com Ctrl+Enter.' : resultados.length === 0 ? `Feito em ${tempo} ms.` : '');
    $('sql-resultado').replaceChildren(...(aviso ? [criar('p', { className: erro ? 'com-erro' : '', textContent: aviso })] : resultados.flatMap((r) => [
        criar('p', { textContent: `${resumoDoResultado(r)} · ${tempo} ms` }), ...(r.colunas ? [grade(r)] : []),
    ])));
}

const emLinhas = (n) => (n === 1 ? '1 linha' : `${n.toLocaleString('pt-BR')} linhas`);
const resumoDoResultado = ({ colunas, linhas, total, afetadas }) => (!colunas ? `Feito: ${emLinhas(afetadas)} com mudança`
    : total > linhas.length ? `${emLinhas(total)}, mostrando as primeiras ${linhas.length.toLocaleString('pt-BR')}` : emLinhas(total));

function mostrarSql(mostrar = true) {
    mostrar && deixarSo('sql-pagina');
    $('sql-pagina').hidden = !mostrar;
    desenharAbas();
    mostrar && desenharSql();
}

function fecharSql() {
    salvarSql();
    mostrarSql(false);
    sqlAberto = null;
    desenharAbas();
    voltarAoArquivo();
}

/** As abas da ferramenta, para o abasDaIde(). */
const abasDosBancos = () => [
    ...(fichaDaConexao ? [{ id: 'conexao-pagina', nome: fichaDaConexao.id ? 'Editar conexão' : 'Nova conexão', desenho: 'banco', mostrar: () => mostrarFichaDaConexao(), fechar: fecharFichaDaConexao }] : []),
    ...(tabelaAberta ? [{ id: 'tabela-pagina', nome: nomeDaTabela(tabelaAberta.tabela), desenho: 'tabela', mostrar: () => mostrarTabela(), fechar: fecharTabela }] : []),
    ...(sqlAberto ? [{ id: 'sql-pagina', nome: `SQL · ${sqlAberto.base || conexaoDe(sqlAberto.id)?.nome}`, desenho: 'banco', mostrar: () => mostrarSql(), fechar: fecharSql }] : []),
];

function ligarBancos() {
    $('bancos-nova').onclick = $('bancos-primeira').onclick = () => abrirFichaDaConexao();
    $('bancos-pasta').onclick = () => nomearPasta({});
    $('bancos-docker').onclick = () => tentar(trazerDoDocker);
    receberArrasto($('bancos-lista'), null);
    $('bancos-lista').oncontextmenu = (e) => {
        if (e.target === $('bancos-lista')) {
            e.preventDefault();
            abrirMenuEm(e.clientX, e.clientY, itensNovos(null));
        }
    };
    document.querySelectorAll('#conexao-pagina [name="banco"]').forEach((r) => { r.onchange = trocarBancoDaFicha; });
    $('con-servidor').oninput = acertarFichaDaConexao;
    $('con-seguranca').onchange = () => { fichaDaConexao.seguranca = true; };
    $('con-escolher').onclick = () => tentar(async () => {
        const arquivo = await ponte.escolherSqlite();
        arquivo && ($('con-arquivo').value = arquivo);
    });
    $('con-testar').onclick = testarConexaoDaFicha;
    $('conexao-pagina').querySelector('form').onsubmit = (e) => { e.preventDefault(); $('con-salvar').disabled || salvarConexao(); };
    $('tabela-antes').onclick = () => lerTabela(tabelaAberta.pagina - 1);
    $('tabela-depois').onclick = () => lerTabela(tabelaAberta.pagina + 1);
    $('tabela-atualizar').onclick = () => lerTabela(tabelaAberta.pagina);
    $('tabela-sql').onclick = () => tentar(() => abrirSql(tabelaAberta.id, tabelaAberta.base));
    $('sql-rodar').onclick = () => tentar(() => (resultadosDoSql.get(chaveDoSql())?.rodando ? ponte.cancelarSql(sqlAberto.id, sqlAberto.base) : rodarSql()));
    // Só nesta página: no editor, o Ctrl+Enter abre uma linha.
    $('sql-pagina').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            e.stopPropagation();
            tentar(rodarSql);
        }
    }, true);
}
