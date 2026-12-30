'use strict';
/* global ponte, $, criar, tentar, icone, monaco, confirmar, ligarSugestoesDoSql, esquecerSugestoes, mostrarFerramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, recado, abrirMenuEm, pedirNome */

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
const tabelasAbertas = new Map(); // chave => { chave, id, base, tabela, pagina, resposta, rolagem }: uma aba por abertura, para comparar
let tabelaAberta = null; // a que está na página
let tabelasNovas = 0;
/** As abas de SQL: o rascunho de cada banco, os scripts novos e os salvos abertos. chave => { chave, id, base, tabela, salvo, novo, modelo, visao } */
const sqlsAbertos = new Map();
let sqlAberto = null; // a que está no editor
let salvosAbertos = null; // a aba dos cards de uma tabela: { id, base, tabela, lista }
let scriptsNovos = 0;
let tituloEmEdicao = null; // { aba, executarDepois }
let editorDoSql = null;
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
            const linha = linhaDoBanco({ chave, nivel, nome, desenho, entre: Array.isArray(itens) ? String(itens.length) : '', ler });
            const filhos = !abertosNaArvore.has(chave) ? [] : ler ? filhosDoBanco(chave, nivel + 1, (l) => l.map(desenhar)) : itens.length === 0 ? avisoNaArvore('Vazio', nivel + 1) : itens.map(desenhar);
            return [linha, ...filhos];
        };
        const daTabela = (t) => linhasDaTabela(conexao, base, t, nivel + 1);
        const daRotina = (r) => linhasDaRotina(conexao, base, r, nivel + 1);
        const rotinas = (id, nome, desenho, tipo) => {
            const chave = chaveDoGrupo(conexao.id, base, id);
            const ler = () => ponte.rotinasDaBase(conexao.id, base, tipo);
            lerParaContar(chave, ler);
            return grupo(id, nome, desenho, lidosDoBanco.get(chave), daRotina, ler);
        };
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

/** O que cada tabela mostra, em grupos. Uma visão só tem as colunas e os SQLs salvos. */
const GRUPOS_DA_TABELA = [
    { id: 'campos', nome: 'Colunas', desenho: 'grupoDeColunas', ler: (...onde) => ponte.colunasDaTabela(...onde), item: (c) => linhaDaColuna(c) },
    { id: 'chaves', nome: 'Chaves', desenho: 'grupoDeChaves', soTabela: true, ler: (...onde) => chavesDaTabela(...onde),
        item: ({ nome, colunas }) => ({ nome: `${nome}(${colunas.join(', ')})`, desenho: 'chave', tipo: 'coluna-chave', dica: `${nome}(${colunas.join(', ')}) · chave primária` }) },
    { id: 'estrangeiras', nome: 'Chaves estrangeiras', desenho: 'grupoDeEstrangeiras', soTabela: true, ler: (...onde) => ponte.estrangeirasDaTabela(...onde),
        item: (e) => ({ nome: e.nome, desenho: 'ligacao', dica: `${e.nome} · ${e.colunas.join(', ')} → ${e.alvo}(${e.colunasDoAlvo.join(', ')})` }) },
    { id: 'indices', nome: 'Índices', desenho: 'grupoDeIndices', soTabela: true, ler: (...onde) => ponte.indicesDaTabela(...onde),
        item: (i) => ({ nome: i.nome, desenho: 'indice', tipo: 'ligada', dica: `${i.nome} · ${i.colunas.join(', ')}${i.chave ? ' · chave primária' : i.unico ? ' · único' : ''}` }) },
    { id: 'referencias', nome: 'Referências', desenho: 'grupoDeReferencias', soTabela: true, ler: (...onde) => ponte.referenciasDaTabela(...onde),
        item: (r) => ({ nome: `${r.tabela}.${r.nome}`, desenho: 'referencia', tipo: 'ligada', dica: `${r.tabela}.${r.nome} · ${r.colunas.join(', ')} → ${r.colunasDoAlvo.join(', ')}` }) },
    { id: 'gatilhos', nome: 'Gatilhos', desenho: 'grupoDeGatilhos', soTabela: true, ler: (...onde) => ponte.gatilhosDaTabela(...onde),
        item: (g) => ({ nome: g.nome, desenho: 'raio', detalhe: g.quando.toLowerCase() }) },
];

const NUMERICO = /^((tiny|small|medium|big)?int(eger|[248])?|(small|big)?serial|decimal|numeric|number|float[48]?|double|real|(small)?money|bit)\b/i;

/** Como nos clientes de banco: 123 para números, A-Z para o resto, e o tipo sem o tamanho. O completo fica na dica. */
function linhaDaColuna({ nome, tipo, nulo, chave }) {
    return { nome, sigla: NUMERICO.test(tipo) ? '123' : 'A-Z', tipo: chave ? 'coluna-chave' : '', entre: tipo.replace(/\s*\([^)]*\)/g, '').toUpperCase(),
        dica: [nome, tipo.toLowerCase(), nulo ? 'aceita NULL' : 'obrigatória', ...(chave ? ['chave primária'] : [])].join(' · ') };
}

/** A chave primária, com o nome que o banco deu a ela. */
async function chavesDaTabela(...onde) {
    const doIndice = (await ponte.indicesDaTabela(...onde)).filter((i) => i.chave && !i.nome.startsWith('sqlite_autoindex_'));
    if (doIndice.length > 0) {
        return doIndice;
    }
    // a chave primária do SQLite não tem nome próprio, e a INTEGER PRIMARY KEY nem índice: TABELA_PK
    const colunas = (await ponte.colunasDaTabela(...onde)).filter((c) => c.chave).map((c) => c.nome);
    return colunas.length > 0 ? [{ nome: `${onde[2].nome.toUpperCase()}_PK`, colunas }] : [];
}

function linhasDaTabela(conexao, base, tabela, nivel) {
    const { esquema, nome, tipo } = tabela;
    const partes = [conexao.id, base, esquema, nome];
    const chave = chaveDoNo(...partes);
    const linha = linhaDoBanco({ chave, nivel, nome: nomeDaTabela(tabela), desenho: tipo === 'visao' ? 'olho' : 'tabela', abrir: () => abrirTabela(conexao.id, base, tabela), noDuplo: true, menu: () => menuDaTabela(conexao, base, tabela) });
    if (!abertosNaArvore.has(chave)) {
        return [linha];
    }
    const grupos = GRUPOS_DA_TABELA.filter((g) => !g.soTabela || tipo !== 'visao').map((g) => {
        const doGrupo = chaveDoNo(...partes, g.id);
        const ler = () => g.ler(conexao.id, base, tabela);
        lerParaContar(doGrupo, ler);
        return [linhaDoBanco({ chave: doGrupo, nivel: nivel + 1, nome: g.nome, desenho: g.desenho, entre: Array.isArray(lidosDoBanco.get(doGrupo)) ? String(lidosDoBanco.get(doGrupo).length) : '', ler }),
            ...(abertosNaArvore.has(doGrupo) ? filhosDoBanco(doGrupo, nivel + 2, (itens) => itens.map((item, i) => linhaDoBanco({ chave: `${doGrupo}/${i}`, nivel: nivel + 2, folha: true, ...g.item(item) }))) : [])];
    });
    const salvos = linhaDoBanco({ chave: chaveDoNo(...partes, 'scripts'), nivel: nivel + 1, nome: 'Scripts SQL', desenho: 'pasta', tipo: 'pasta', folha: true, abrir: () => tentar(() => abrirSalvos(conexao.id, base, `${esquema}.${nome}`)) });
    return [linha, ...grupos, salvos];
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

/** A quantidade aparece no grupo ainda fechado: lê assim que ele é desenhado, uma vez só. */
const lerParaContar = (chave, ler) => lidosDoBanco.has(chave) || lerDoBanco(chave, ler);

async function lerDoBanco(chave, ler) {
    lidosDoBanco.set(chave, 'lendo');
    const resposta = await ler().catch((e) => ({ erro: e.message }));
    if (lidosDoBanco.get(chave) === 'lendo') { // pode ter sido desconectada no caminho
        lidosDoBanco.set(chave, resposta);
        desenharBancos();
    }
}

function linhaDoBanco({ chave, nivel, nome, desenho, detalhe = '', ler = null, abrir, menu, folha = false, tipo = '', sigla = '', entre = '', dica = '', noDuplo = false }) {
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
    const linha = criar('button', { className: `no-do-banco ${tipo}`, title: dica || (detalhe ? `${nome} · ${detalhe}` : nome) }, seta, sigla ? criar('b', { className: 'sigla', textContent: sigla }) : icone(desenho), criar('span', { textContent: nome }),
        ...(entre ? [criar('em', { className: Number(entre) >= 0 ? 'conta' : '', textContent: `(${entre})` })] : []), criar('small', { textContent: detalhe }));
    linha.dataset.no = chave;
    linha.style.setProperty('--nivel', nivel);
    linha.classList.toggle('ativo', chave === noMarcado);
    folha || linha.setAttribute('aria-expanded', aberto);
    linha.onclick = (e) => {
        if (noDuplo && !seta.contains(e.target)) {
            // um clique só escolhe a linha, sem redesenhar: o segundo precisa cair no mesmo botão. Enter (detail 0) já abre
            noMarcado = chave;
            $('bancos-lista').querySelector('.ativo')?.classList.remove('ativo');
            linha.classList.add('ativo');
            (e.detail === 0 || e.detail === 2) && abrir();
        } else if (abrir && !seta.contains(e.target)) {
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
    esquecerSugestoes(id);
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
    [...tabelasAbertas.values()].filter((a) => a.id === item.id).forEach(fecharTabela);
    [...sqlsAbertos.values()].filter((a) => a.id === item.id).forEach(fecharSql);
    salvosAbertos?.id === item.id && fecharSalvos();
    esquecerLidos(item.id);
    await carregarConexoes();
}

/** O que foi lido do banco pode ter mudado. */
function esquecerLidos(id, lerDeNovo = false) {
    esquecerSugestoes(id);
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
    const naFrente = !$('conexao-pagina').hidden;
    fichaDaConexao = null;
    $('con-senha').value = '';
    mostrarFichaDaConexao(false);
    naFrente && voltarDosBancos();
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
    const aba = { chave: `tabela-${++tabelasNovas}`, id, base, tabela, resposta: null, rolagem: [0, 0] };
    tabelasAbertas.set(aba.chave, aba);
    mostrarTabela(true, aba);
    return lerTabela(aba);
}

const tamanhoDaPagina = () => Number(localStorage.getItem('linhas-por-pagina')) || 200;

async function lerTabela(esta, rolagem = [0, 0], ate = 0) {
    const pedido = {};
    Object.assign(esta, { pedido, resposta: null, rolagem, edicao: null, mudancas: new Map(), excluidas: new Set(), novas: [], total: null });
    esta === tabelaAberta && desenharTabela();
    const antes = performance.now();
    const porVez = tamanhoDaPagina();
    const [resposta, colunas] = await Promise.all([ponte.linhasDaTabela(esta.id, esta.base, esta.tabela, 0, porVez),
        esta.tabela.tipo === 'visao' ? [] : ponte.colunasDaTabela(esta.id, esta.base, esta.tabela)]).catch((e) => [{ erro: e.message }, []]);
    esta.porVez = porVez; // as próximas vêm do mesmo tamanho, mesmo que outra aba mude o dela
    while (esta.pedido === pedido && resposta.temMais && resposta.linhas.length < ate) {
        await juntarMais(resposta, () => maisDaTabela(esta, resposta)).catch((e) => { resposta.temMais = false; recado(e.message); });
    }
    if (esta.pedido === pedido) {
        esta.tempo = Math.round(performance.now() - antes);
        esta.edicao = resposta.erro ? null : edicaoDe(esta, resposta, colunas);
        esta.resposta = resposta; // mesmo que outra aba esteja na página
        esta === tabelaAberta && desenharTabela();
    }
}

const maisDaTabela = (aba, { linhas }) => ponte.linhasDaTabela(aba.id, aba.base, aba.tabela, linhas.length / aba.porVez, aba.porVez);

const juntando = new WeakMap(); // resultado => a leitura em andamento

/** Põe no fim do resultado o pedaço seguinte dele; quem pede durante uma leitura espera a mesma. @returns {Promise<boolean>} se entrou algo */
function juntarMais(resultado, pedir) {
    if (!resultado.temMais) {
        return Promise.resolve(false);
    }
    juntando.has(resultado) || juntando.set(resultado, pedir().then(({ linhas, temMais }) => {
        resultado.linhas.push(...linhas);
        resultado.temMais = temMais;
        return true;
    }).finally(() => juntando.delete(resultado)));
    return juntando.get(resultado);
}

const resumoDaTabela = ({ linhas = [], pular = 0 }) => (linhas.length > 0 ? `${(pular + 1).toLocaleString('pt-BR')} a ${(pular + linhas.length).toLocaleString('pt-BR')}` : '');

/** O Grid chegou ao fim: junta as próximas linhas embaixo. Com linha nova por gravar espera, senão ela sairia da vista. */
async function avancarTabela(aba) {
    const { resposta } = aba;
    if (!resposta?.linhas || aba.novas.length > 0 || !await juntarMais(resposta, () => maisDaTabela(aba, resposta))) {
        return;
    }
    if (aba === tabelaAberta && aba.resposta === resposta) {
        $('tabela-dados').querySelector('.grade').completar();
        $('tabela-quais').textContent = resumoDaTabela(resposta);
        acertarBarra();
    }
}

function desenharTabela() {
    const aba = tabelaAberta;
    const { id, base, tabela, resposta, rolagem: [x, y] } = aba;
    $('tabela-nome').textContent = nomeDaTabela(tabela);
    $('tabela-onde').textContent = [conexaoDe(id)?.nome, base].filter(Boolean).join(' · ');
    const { erro, pular = 0 } = resposta ?? {};
    const pronta = Boolean(resposta && !erro);
    $('tabela-dados').replaceChildren(...painelDaGrade({
        nome: 'tabela', resultado: pronta ? resposta : null, pular,
        aviso: resposta === null ? criar('p', { textContent: 'Lendo…' }) : erro ? criar('p', { className: 'com-erro', textContent: erro }) : null,
        resumo: resumoDaTabela(resposta ?? {}),
        tempo: resposta ? `${aba.tempo} ms` : '',
        edicao: aba.edicao,
        avancar: () => tentar(() => avancarTabela(aba)),
        exportar: (formato) => exportarTabela(aba, formato),
        acoes: {
            atualizar: () => lerTabela(aba),
            contar: () => tentar(() => contarTabela(aba)),
            tamanho: (quantas) => { localStorage.setItem('linhas-por-pagina', quantas); lerTabela(aba); },
            ...(aba.edicao ? acoesDeEdicao(aba) : {}),
        },
    }));
    $('tabela-dados').querySelector('.listagem').scrollTo(x, y); // cada aba volta onde estava
    acertarBarra();
}

async function contarTabela(aba) {
    const total = await ponte.contarLinhas(aba.id, aba.base, aba.tabela);
    aba.total = total;
    aba === tabelaAberta && acertarBarra();
    return total;
}

// ---------- Edição no Grid ----------

const BINARIO = /blob|binary|bytea|image|geometry|geography|point|rowversion/i;
const semEdicao = (valor) => valor !== null && (valor.length > 5000 || /^0x[0-9a-f]*$/i.test(valor)); // cortado ou binário: gravar estragaria

/** @returns {?object} o que o Grid precisa para editar; null sem chave primária. O resultado do SQL não passa por aqui: é só leitura. */
function edicaoDe(aba, { colunas, linhas }, daTabela) {
    const chaves = daTabela.filter((c) => c.chave).map((c) => colunas.indexOf(c.nome));
    if (chaves.length === 0 || chaves.includes(-1)) {
        return null;
    }
    const bloqueadas = new Set(daTabela.filter((c) => BINARIO.test(c.tipo) || /^timestamp$/i.test(c.tipo) && conexaoDe(aba.id)?.banco === 'sqlserver').map((c) => colunas.indexOf(c.nome)));
    const onde = (i, c) => `${i},${c}`;
    const nova = (i) => aba.novas[i - linhas.length]; // as novas vêm depois das lidas, com as colunas preenchidas
    const original = (i, c) => linhas[i]?.[c];
    return {
        chaves, bloqueadas, original, nova,
        quantas: () => linhas.length + aba.novas.length,
        excluida: (i) => aba.excluidas.has(i),
        mudada: (i, c) => (nova(i) ? nova(i).has(c) : aba.mudancas.has(onde(i, c))),
        valor: (i, c) => (nova(i) ? nova(i).get(c) : aba.mudancas.has(onde(i, c)) ? aba.mudancas.get(onde(i, c)) : linhas[i][c]),
        podeEditar: (i, c) => !bloqueadas.has(c) && !aba.excluidas.has(i)
            && (Boolean(nova(i)) || (!semEdicao(linhas[i][c]) && chaves.every((k) => linhas[i][k] !== null && !semEdicao(linhas[i][k])))),
        mudar: (i, c, novo) => {
            if (nova(i)) {
                nova(i).set(c, novo);
            } else {
                novo === linhas[i][c] ? aba.mudancas.delete(onde(i, c)) : aba.mudancas.set(onde(i, c), novo);
            }
            acertarBarra();
            desenharAbas();
        },
        editando: () => { $('tabela-salvar').disabled = $('tabela-descartar').disabled = false; }, // o clique direto neles grava a caixa aberta
    };
}

const pendentes = (aba) => (aba?.mudancas?.size ?? 0) + (aba?.excluidas?.size ?? 0) + (aba?.novas?.length ?? 0);

/** Redesenha mantendo o lugar, e marca de novo a célula. */
function redesenharEm(i, c) {
    const lista = () => $('tabela-dados').querySelector('.listagem');
    tabelaAberta.rolagem = [lista().scrollLeft, lista().scrollTop];
    desenharTabela();
    desenharAbas();
    lista().querySelector('tbody')?.rows[i]?.cells[c + 1]?.click();
}

function acoesDeEdicao(aba) {
    const marcada = () => {
        const celula = $('tabela-dados').querySelector('td.marcada');
        return celula && { celula, i: celula.parentElement.sectionRowIndex, c: celula.cellIndex - 1 };
    };
    const novaLinha = (valores) => {
        aba.novas.push(valores);
        redesenharEm(aba.edicao.quantas() - 1, 0);
    };
    return {
        salvar: () => pendentes(aba) > 0 && tentar(() => salvarEdicao(aba)),
        descartar: () => { aba.mudancas.clear(); aba.excluidas.clear(); aba.novas = []; desenharTabela(); desenharAbas(); },
        editar: () => { const m = marcada(); m && editarCelula(m.celula, aba.edicao); },
        incluir: () => novaLinha(new Map()),
        // a chave e o que não dá para editar ficam com o valor que o banco der
        duplicar: () => {
            const m = marcada();
            m && novaLinha(new Map(aba.resposta.colunas.map((_, c) => [c, aba.edicao.valor(m.i, c)])
                .filter(([c, v]) => v !== undefined && !aba.edicao.chaves.includes(c) && !aba.edicao.bloqueadas.has(c) && !semEdicao(v))));
        },
        excluir: () => {
            const m = marcada();
            if (!m) {
                return;
            }
            if (aba.edicao.nova(m.i)) {
                aba.novas.splice(m.i - aba.resposta.linhas.length, 1);
                redesenharEm(Math.max(0, m.i - 1), m.c);
            } else {
                aba.excluidas.has(m.i) ? aba.excluidas.delete(m.i) : aba.excluidas.add(m.i);
                redesenharEm(m.i, m.c);
            }
        },
    };
}

/** O que foi mudado e ainda não gravado: a chave como foi lida e os valores novos. */
function linhasMudadas({ mudancas, excluidas, novas, edicao, resposta: { colunas, linhas } }) {
    const chaveDa = (i) => Object.fromEntries(edicao.chaves.map((k) => [colunas[k], linhas[i][k]]));
    const porNomeDaColuna = (valores) => Object.fromEntries([...valores].map(([c, v]) => [colunas[c], v]));
    const porLinha = new Map();
    for (const [onde, valor] of mudancas) {
        const [i, c] = onde.split(',').map(Number);
        porLinha.has(i) || porLinha.set(i, new Map());
        porLinha.get(i).set(c, valor);
    }
    return [
        ...[...excluidas].map((i) => ({ tipo: 'excluir', chave: chaveDa(i) })),
        ...[...porLinha].filter(([i]) => !excluidas.has(i)).map(([i, valores]) => ({ tipo: 'mudar', chave: chaveDa(i), valores: porNomeDaColuna(valores) })),
        ...novas.map((valores) => ({ tipo: 'incluir', valores: porNomeDaColuna(valores) })),
    ];
}

/** Liga e desliga os botões da barra. Com algo pendente não se troca de página nem se atualiza: se perderia. */
function acertarBarra() {
    const aba = tabelaAberta;
    const quantas = pendentes(aba);
    const { resposta, total, edicao } = aba;
    const pronta = Boolean(resposta && !resposta.erro);
    const parada = quantas === 0;
    const desligar = (qual, sim) => { const b = $(`tabela-${qual}`); b && (b.disabled = sim); };
    desligar('atualizar', !parada);
    desligar('tamanho', !parada);
    desligar('contar', !pronta);
    desligar('salvar', quantas === 0);
    desligar('descartar', quantas === 0);
    ['editar', 'incluir', 'duplicar', 'excluir'].forEach((qual) => desligar(qual, !edicao));
    $('tabela-pendentes') && ($('tabela-pendentes').textContent = quantas === 0 ? '' : quantas === 1 ? '1 mudança por gravar' : `${quantas} mudanças por gravar`);
    $('tabela-total') && ($('tabela-total').textContent = total === null || total === undefined ? '' : `de ${Number(total).toLocaleString('pt-BR')}`);
}

async function salvarEdicao(aba) {
    const mudancas = linhasMudadas(aba);
    const comandos = await ponte.comandosDaEdicao(aba.id, aba.base, aba.tabela, mudancas);
    const texto = comandos.slice(0, 8).join(';\n') + (comandos.length > 8 ? `;\n… e mais ${comandos.length - 8}` : '');
    if (!await confirmar({ titulo: `Gravar em "${conexaoDe(aba.id)?.nome}"?`, texto, botao: 'Gravar', desenho: 'salvar' })) {
        return;
    }
    const quantas = await ponte.salvarEdicao(aba.id, aba.base, aba.tabela, mudancas);
    recado(`Gravado: ${emLinhas(quantas)}.`);
    const lidas = aba.resposta.linhas.length;
    aba.mudancas.clear();
    aba.excluidas.clear();
    aba.novas = [];
    desenharAbas();
    await lerTabela(aba, aba.rolagem, lidas);
}

async function pedirFechoDaTabela(aba) {
    if (!pendentes(aba) || await confirmar({ titulo: 'Fechar sem salvar?', texto: 'As mudanças no Grid ainda não foram gravadas.', botao: 'Descartar' })) {
        tabelasAbertas.has(aba.chave) && fecharTabela(aba);
    }
}

async function exportarTabela({ id, base, tabela }, formato) {
    const onde = await ponte.exportarTabela(id, base, tabela, formato);
    onde && recado(`Exportado: ${onde}`);
}

/**
 * O Grid da IDE, o mesmo para a tabela e para o resultado do SQL: as linhas e, embaixo, a barra.
 * O que se fizer aqui vale para os dois; o que um deles não tem fica desligado.
 * @param {{ nome: string, resultado: ?{ colunas?: string[], linhas?: (?string)[][] }, pular?: number, aviso?: ?Node, resumo: string, tempo?: string,
 *   edicao?: ?object, avancar?: () => void, exportar: (formato: 'csv'|'xlsx') => Promise<void>, acoes?: Object<string, Function> }} grid
 */
function painelDaGrade({ nome, resultado, pular = 0, aviso = null, resumo, tempo = '', edicao = null, avancar, exportar, acoes = {} }) {
    const botao = (qual, desenho, title, texto = '') => {
        const b = criar('button', { id: `${nome}-${qual}`, className: texto ? 'com-texto' : 'icone', title, disabled: !acoes[qual], onclick: acoes[qual] ?? null },
            icone(desenho), ...(texto ? [texto] : []));
        b.setAttribute('aria-label', title);
        return b;
    };
    const grupo = (...filhos) => criar('span', { className: 'grupo' }, ...filhos);
    const texto = (qual, textContent = '') => criar('p', { id: `${nome}-${qual}`, className: qual, textContent });
    const baixar = criar('button', { id: `${nome}-exportar`, className: 'com-texto', title: 'Exportar os dados', disabled: !resultado?.colunas }, icone('exportar'), 'Exportar');
    baixar.onclick = (e) => {
        e.stopPropagation();
        const { left, top } = baixar.getBoundingClientRect();
        abrirMenuEm(left, top, [['CSV', () => tentar(() => exportar('csv'))], ['Excel', () => tentar(() => exportar('xlsx'))]]);
    };
    const tamanho = criar('input', { id: `${nome}-tamanho`, type: 'number', min: 1, max: 1000, title: 'Linhas por página', disabled: !acoes.tamanho, value: acoes.tamanho ? tamanhoDaPagina() : '' });
    tamanho.setAttribute('aria-label', 'Linhas por página');
    tamanho.onchange = () => acoes.tamanho(Math.min(Math.max(Math.trunc(Number(tamanho.value)) || 200, 1), 1000));
    // As setas andam pelos registros já lidos; passando do último, leem mais antes
    const irPara = async (destino) => {
        const corpo = listagem.querySelector('tbody');
        const marcada = corpo?.querySelector('td.marcada');
        const alvo = destino(marcada ? marcada.parentElement.sectionRowIndex : -1);
        alvo >= corpo.rows.length && await avancar?.();
        corpo.rows[Math.min(Math.max(alvo, 0), corpo.rows.length - 1)]?.cells[marcada?.cellIndex ?? 1].click();
    };
    const seta = (qual, desenho, title, destino) => {
        const b = botao(qual, desenho, title);
        b.disabled = !resultado?.linhas?.length && !edicao?.quantas();
        b.onclick = () => tentar(() => irPara(destino));
        return b;
    };
    const fimDaPagina = (i) => (Math.floor((i + 1) / tamanhoDaPagina()) + 1) * tamanhoDaPagina() - 1; // já no fim de uma, vai ao da próxima
    const quais = texto('quais', resumo);
    quais.setAttribute('role', 'status');
    const listagem = criar('div', { className: 'listagem' }, ...(aviso ? [aviso] : resultado?.colunas ? [grade(resultado, pular, edicao)] : []));
    if (avancar) {
        const noFim = () => listagem.scrollHeight - listagem.scrollTop - listagem.clientHeight < 200;
        let antes = 0; // só descendo: rolar para o lado não pede nada
        listagem.onscroll = () => { const agora = listagem.scrollTop; agora > antes && noFim() && avancar(); antes = agora; };
        listagem.onwheel = (e) => { e.deltaY > 0 && noFim() && avancar(); }; // com poucas linhas não há barra de rolagem
    }
    return [
        listagem,
        criar('footer', { className: 'pe-da-grade' },
            grupo(botao('atualizar', 'recarregar', 'Atualizar', 'Atualizar')),
            grupo(botao('salvar', 'salvar', 'Gravar as mudanças no banco', 'Salvar'), botao('descartar', 'fechar', 'Desfazer o que não foi gravado', 'Cancelar')),
            grupo(botao('editar', 'lapis', 'Editar a célula (Enter)'), botao('incluir', 'mais', 'Nova linha'), botao('duplicar', 'duplicar', 'Duplicar a linha'), botao('excluir', 'lixeira', 'Excluir a linha')),
            grupo(seta('primeira', 'primeira', 'Primeiro registro', () => 0), seta('antes', 'anterior', 'Registro anterior', (i) => i - 1),
                seta('depois', 'lado', 'Próximo registro', (i) => i + 1), seta('ultima', 'ultima', 'Fim da página', fimDaPagina)),
            grupo(baixar),
            grupo(tamanho, botao('contar', 'soma', 'Contar todas as linhas')),
            quais, texto('total'), texto('tempo', tempo), texto('pendentes')),
    ];
}

/** @param {{ colunas: string[], linhas: (?string)[][] }} resultado */
function grade({ colunas, linhas }, pular = 0, edicao = null) {
    const cabeca = criar('tr', {}, criar('th'), ...colunas.map((c) => criar('th', { textContent: c, title: c })));
    const quantas = edicao?.quantas() ?? linhas.length;
    const linhaDaGrade = (i) => {
        const nova = Boolean(edicao?.nova(i));
        return criar('tr', { className: nova ? 'nova' : edicao?.excluida(i) ? 'excluida' : '' }, criar('th', { textContent: nova ? '+' : pular + i + 1 }), ...colunas.map((_, c) => {
            const celula = criar('td', { tabIndex: -1 });
            escreverCelula(celula, edicao ? edicao.valor(i, c) : linhas[i][c]);
            edicao?.mudada(i, c) && celula.classList.add('mudada');
            return celula;
        }));
    };
    const corpo = criar('tbody', {}, ...Array.from({ length: quantas }, (_, i) => linhaDaGrade(i)));
    const tabela = criar('table', {}, criar('thead', {}, cabeca), corpo);
    ligarCelulas(tabela, linhas, edicao);
    const grid = criar('div', { className: 'grade' }, tabela, ...(quantas === 0 ? [criar('p', { textContent: 'Nenhuma linha.' })] : []));
    // as lidas que ainda não estão na tela entram antes das novas, sem mexer no que está marcado ou em edição
    grid.completar = () => {
        for (let i = corpo.querySelectorAll('tr:not(.nova)').length; i < linhas.length; i++) {
            corpo.insertBefore(linhaDaGrade(i), corpo.querySelector('tr.nova'));
        }
    };
    return grid;
}

/** undefined é a coluna não preenchida de uma linha nova. */
function escreverCelula(celula, valor) {
    celula.classList.toggle('nulo', valor === null);
    celula.textContent = valor === null ? 'NULL' : valor?.slice(0, 300) ?? '';
    celula.title = valor?.length > 40 ? valor.slice(0, 2000) : '';
}

/** Troca a célula por uma caixa: Enter ou sair dela aceita, Esc desiste, Shift+Enter quebra a linha. */
function editarCelula(celula, edicao) {
    let i = celula.parentElement.sectionRowIndex;
    const c = celula.cellIndex - 1;
    if (celula.querySelector('textarea') || !edicao.podeEditar(i, c)) {
        return;
    }
    const atual = edicao.valor(i, c);
    const inicial = (atual ?? '').replaceAll('\r\n', '\n');
    const caixa = criar('textarea', { value: inicial, rows: inicial.split('\n').length, spellcheck: false });
    caixa.setAttribute('aria-label', 'Novo valor');
    let aberta = true;
    const fechar = (aceitar) => {
        if (!aberta) {
            return;
        }
        aberta = false;
        i = celula.parentElement?.sectionRowIndex ?? i; // uma nova desce quando chegam mais linhas
        const digitado = edicao.original(i, c)?.includes('\r\n') ? caixa.value.replaceAll('\n', '\r\n') : caixa.value;
        aceitar && caixa.value !== inicial && edicao.mudar(i, c, digitado);
        escreverCelula(celula, edicao.valor(i, c));
        celula.classList.toggle('mudada', edicao.mudada(i, c));
        acertarBarra();
    };
    caixa.onblur = () => fechar(true);
    caixa.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
            e.preventDefault();
            fechar(e.key !== 'Escape');
            celula.focus();
        }
    };
    celula.style.minWidth = `${celula.offsetWidth}px`;
    celula.replaceChildren(caixa);
    edicao.editando();
    caixa.focus();
    caixa.select();
}

/** Uma célula marcada por vez: clique ou setas escolhem, Ctrl+C copia o valor inteiro. NULL copia vazio. */
function ligarCelulas(tabela, linhas, edicao) {
    let marcada = null;
    // a primeira entra na ordem do Tab: daí em diante, as setas
    const primeira = tabela.querySelector('td');
    primeira && (primeira.tabIndex = 0);
    const marcar = (target) => {
        if (target.tagName !== 'TD' || target === marcada) {
            return;
        }
        // a coluna e o número da linha dela também se destacam
        tabela.querySelectorAll('.do-marcado').forEach((c) => c.classList.remove('do-marcado'));
        tabela.tHead.rows[0].cells[target.cellIndex].classList.add('do-marcado');
        target.parentElement.cells[0].classList.add('do-marcado');
        marcada?.classList.remove('marcada');
        marcada && (marcada.tabIndex = -1);
        primeira.tabIndex = -1;
        marcada = target;
        marcada.classList.add('marcada');
        marcada.tabIndex = 0;
    };
    const ir = (celula) => { marcar(celula); celula.focus(); };
    tabela.onfocusin = ({ target }) => marcar(target); // quem chega com o Tab
    tabela.onclick = ({ target }) => target.tagName === 'TD' && ir(target);
    tabela.ondblclick = ({ target }) => edicao && target.tagName === 'TD' && editarCelula(target, edicao);
    tabela.onkeydown = (e) => {
        if (e.target !== marcada) {
            return;
        }
        const linha = marcada.parentElement;
        const [i, c] = [linha.sectionRowIndex, marcada.cellIndex - 1];
        if (edicao && (e.key === 'Enter' || e.key === 'F2')) {
            e.preventDefault();
            editarCelula(marcada, edicao);
            return;
        }
        if (e.ctrlKey && e.key === 'Delete' && edicao?.podeEditar(i, c)) {
            e.preventDefault();
            edicao.mudar(i, c, null);
            escreverCelula(marcada, null);
            marcada.classList.toggle('mudada', edicao.mudada(i, c));
            return;
        }
        const vizinha = { // o índice 0 de cada linha é o número dela
            ArrowLeft: () => marcada.previousElementSibling,
            ArrowRight: () => marcada.nextElementSibling,
            ArrowUp: () => linha.previousElementSibling?.children[marcada.cellIndex],
            ArrowDown: () => linha.nextElementSibling?.children[marcada.cellIndex],
        }[e.key];
        if (vizinha) {
            e.preventDefault();
            const alvo = vizinha();
            alvo?.tagName === 'TD' && ir(alvo);
        } else if (e.ctrlKey && e.code === 'KeyC') {
            e.preventDefault();
            tentar(() => navigator.clipboard.writeText((edicao ? edicao.valor(i, c) : linhas[i][c]) ?? ''));
        }
    };
}

function mostrarTabela(mostrar = true, aba = tabelaAberta) {
    mostrar && deixarSo('tabela-pagina');
    $('tabela-pagina').hidden = !mostrar;
    if (mostrar) {
        tabelaAberta = aba;
        desenharTabela();
    }
    desenharAbas();
}

/** Fechada a da frente, a última das outras tabelas toma o lugar. */
function fecharTabela(aba) {
    const naFrente = !$('tabela-pagina').hidden && aba === tabelaAberta;
    tabelasAbertas.delete(aba.chave);
    tabelaAberta = aba === tabelaAberta ? [...tabelasAbertas.values()].at(-1) ?? null : tabelaAberta;
    if (naFrente && tabelaAberta) {
        mostrarTabela();
        return;
    }
    naFrente && mostrarTabela(false);
    desenharAbas();
    naFrente && voltarDosBancos();
}

/** Duas abas da mesma tabela se distinguem pelo número. */
function nomeDaAbaDeTabela(aba) {
    const nome = nomeDaTabela(aba.tabela);
    const iguais = [...tabelasAbertas.values()].filter((a) => nomeDaTabela(a.tabela) === nome);
    return iguais.length > 1 ? `${nome} (${iguais.indexOf(aba) + 1})` : nome;
}

// ---------- SQL ----------

async function abrirSql(id, base) {
    const chave = chaveDoNo(id, base);
    if (!sqlsAbertos.has(chave)) {
        const texto = await ponte.lerSql(id, base);
        novaAbaDeSql({ chave, id, base, salvo: null }, texto);
    }
    ativarSql(sqlsAbertos.get(chave));
}

/** Cada SQL salvo tem a sua aba; pedido de novo, volta a ela. */
function abrirSalvo(id, base, salvo) {
    const chave = chaveDoNo(id, base, salvo.id);
    sqlsAbertos.has(chave) || novaAbaDeSql({ chave, id, base, tabela: salvo.tabela, salvo }, salvo.sql);
    ativarSql(sqlsAbertos.get(chave));
}

function novaAbaDeSql(aba, texto) {
    if (!sqlsAbertos.has(aba.chave)) { // outro clique pode ter chegado antes
        sqlsAbertos.set(aba.chave, { ...aba, modelo: monaco.editor.createModel(texto, 'sql'), visao: null });
    }
}

function ativarSql(aba) {
    editorDoSql ??= criarEditorDoSql();
    if (sqlAberto !== aba) {
        salvarSql(); // a outra aba não perde o que estava por salvar
        sqlAberto && (sqlAberto.visao = editorDoSql.saveViewState());
        sqlAberto = aba;
        editorDoSql.setModel(aba.modelo);
        aba.visao && editorDoSql.restoreViewState(aba.visao);
    }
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
        model: null, fixedOverflowWidgets: true, wordBasedSuggestions: 'off', theme: 'phptypes', automaticLayout: true, contextmenu: false, scrollBeyondLastLine: false, minimap: { enabled: false }, lineNumbersMinChars: 3,
        fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 13, stickyScroll: { enabled: false }, bracketPairColorization: { enabled: false }, ariaLabel: 'Comando SQL',
    });
    ligarSugestoesDoSql();
    novo.onDidChangeModelContent(() => {
        const aba = sqlAberto;
        clearTimeout(sqlPorSalvar?.espera);
        sqlPorSalvar = { salvar: () => guardarTexto(aba, aba.modelo.getValue()), espera: setTimeout(salvarSql, PAUSA_DO_SQL) };
    });
    novo.onDidChangeCursorSelection(() => mostrarBotaoDoSql());
    return novo;
}

/** Um salvo apagado por inteiro fica como estava. */
async function guardarTexto({ id, base, salvo, novo }, texto) {
    if (novo) {
        desenharAbas(); // só é guardado pelo botão Salvar
    } else if (salvo === null) {
        await ponte.guardarSql(id, base, texto);
    } else if (texto.trim() !== '') {
        salvo.sql = texto;
        await ponte.guardarSalvo(id, base, salvo);
        salvosAbertos?.id === id && salvosAbertos.base === base && await lerSalvos();
    }
}

/** Também ao trocar de banco e ao fechar a IDE. */
async function salvarSql() {
    const { espera, salvar } = sqlPorSalvar ?? {};
    clearTimeout(espera);
    sqlPorSalvar = null;
    salvar && await tentar(salvar);
}

const selecaoDoSql = () => editorDoSql.getModel().getValueInRange(editorDoSql.getSelection());
const chaveDoSql = () => sqlAberto.chave;

function mostrarBotaoDoSql() {
    if (!editorDoSql.getModel()) { // a aba está fechando
        return;
    }
    const { rodando } = resultadosDoSql.get(chaveDoSql()) ?? {};
    $('sql-rodar').textContent = rodando ? 'Cancelar' : selecaoDoSql().trim() ? 'Executar seleção' : 'Executar tudo';
    $('sql-rodar').classList.toggle('principal', !rodando);
}

async function rodarSql() {
    const aba = sqlAberto;
    const { id, base } = aba;
    const sql = selecaoDoSql().trim() || editorDoSql.getValue();
    if (sql.trim() === '' || resultadosDoSql.get(aba.chave)?.rodando) {
        return;
    }
    // o script é guardado antes de executar; um novo precisa do título para isso
    if (aba.novo) {
        if (!aba.titulo) {
            return editarTitulo(true);
        }
        await guardarNovo(aba);
        if (sqlAberto !== aba) {
            return;
        }
    } else {
        salvarSql();
    }
    const chave = aba.chave;
    const antes = resultadosDoSql.get(chave);
    resultadosDoSql.set(chave, { rodando: true });
    desenharSql();
    const resposta = await ponte.rodarSql(id, base, sql, chave).catch((e) => ({ erro: e.message }));
    /\b(create|alter|drop|rename)\b/i.test(sql) && esquecerSugestoes(id); // as tabelas podem ter mudado
    resposta === null && !antes ? resultadosDoSql.delete(chave) : resultadosDoSql.set(chave, resposta ?? antes); // null: a pessoa desistiu
    sqlAberto && chaveDoSql() === chave && desenharSql();
}

function desenharSql() {
    const { id, base, salvo } = sqlAberto;
    const script = Boolean(salvo || sqlAberto.novo); // o rascunho do banco não é de uma tabela
    $('sql-titulo').textContent = script ? tituloDaAba(sqlAberto) : 'SQL';
    $('sql-titulo').hidden = tituloEmEdicao?.aba === sqlAberto;
    $('sql-novo-titulo').hidden = !$('sql-titulo').hidden;
    $('sql-editar-titulo').hidden = !script || $('sql-titulo').hidden;
    $('sql-titulo').classList.toggle('editavel', script);
    $('sql-titulo').title = script ? 'Clique para editar o título' : '';
    $('sql-onde').textContent = [conexaoDe(id)?.nome, base].filter(Boolean).join(' · ');
    mostrarBotaoDoSql();
    const { rodando, erro, cancelado, resultados = [], tempo } = resultadosDoSql.get(chaveDoSql()) ?? {};
    const aviso = rodando ? 'Executando…' : erro ?? (cancelado ? 'Comando cancelado.' : tempo === undefined ? 'O resultado aparece aqui. Execute com o botão, com Alt+X ou com Ctrl+Enter.' : resultados.length === 0 ? `Feito em ${tempo} ms.` : '');
    $('sql-resultado').replaceChildren(...(aviso ? [criar('p', { className: erro ? 'com-erro' : '', textContent: aviso })] : abasDoResultado()));
}

/** Uma aba para cada resultado; embaixo da listagem, a exportação dela. */
function abasDoResultado() {
    const resposta = resultadosDoSql.get(chaveDoSql());
    const { resultados, tempo } = resposta;
    const qual = resposta.qual ?? 0;
    const r = resultados[qual];
    const abas = criar('div', { className: 'abas-do-resultado' }, ...resultados.map((_, i) => {
        const aba = criar('button', { textContent: `Resultado ${i + 1}`, onclick: () => { resposta.qual = i; desenharSql(); } });
        aba.setAttribute('role', 'tab');
        aba.setAttribute('aria-selected', i === qual);
        return aba;
    }));
    abas.setAttribute('role', 'tablist');
    const { chave } = sqlAberto;
    return [abas, ...painelDaGrade({ nome: 'sql', resultado: r, resumo: resumoDoResultado(r), tempo: `${tempo} ms`, avancar: () => tentar(() => avancarResultado(chave, qual)), exportar: (formato) => exportarResultado(qual, formato) })];
}

/** Como na tabela: chegou ao fim do resultado, entram as próximas linhas dele. */
async function avancarResultado(chave, qual) {
    const resposta = resultadosDoSql.get(chave);
    const r = resposta?.resultados?.[qual];
    if (!r?.linhas || !await juntarMais(r, () => ponte.maisDoResultado(chave, qual, r.linhas.length))) {
        return;
    }
    if (chaveDoSql() === chave && resultadosDoSql.get(chave) === resposta && (resposta.qual ?? 0) === qual) {
        $('sql-resultado').querySelector('.grade').completar();
        $('sql-quais').textContent = resumoDoResultado(r);
    }
}

async function exportarResultado(qual, formato) {
    const { salvo, base, chave } = sqlAberto;
    const nome = `${salvo?.titulo ?? (base || 'resultado')}${resultadosDoSql.get(chave).resultados.length > 1 ? ` ${qual + 1}` : ''}`;
    const onde = await ponte.exportarResultado(chave, qual, formato, nome);
    onde && recado(`Exportado: ${onde}`);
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

function fecharSql(aba) {
    salvarSql();
    const naFrente = aba === sqlAberto && !$('sql-pagina').hidden;
    if (aba === sqlAberto) {
        mostrarSql(false);
        editorDoSql.setModel(null);
        sqlAberto = null;
    }
    aba.modelo.dispose();
    sqlsAbertos.delete(aba.chave);
    resultadosDoSql.get(aba.chave)?.rodando || resultadosDoSql.delete(aba.chave);
    desenharAbas();
    naFrente && voltarDosBancos();
}

/** O X da aba: um script novo com texto pergunta antes de se perder. */
async function pedirFechoDoSql(aba) {
    if (!scriptPorSalvar(aba) || await confirmar({ titulo: 'Fechar sem salvar?', texto: 'O script novo ainda não foi salvo e vai se perder.', botao: 'Descartar' })) {
        sqlsAbertos.has(aba.chave) && fecharSql(aba);
    }
}

const scriptPorSalvar = (aba) => Boolean(aba.novo) && aba.modelo.getValue().trim() !== '';

// ---------- SQLs salvos ----------

async function abrirSalvos(id, base, tabela) {
    salvosAbertos = { id, base, tabela, lista: null };
    mostrarSalvos();
    await lerSalvos();
}

async function lerSalvos() {
    const esta = salvosAbertos;
    const lista = await ponte.lerSalvos(esta.id, esta.base, esta.tabela);
    if (esta === salvosAbertos) {
        esta.lista = lista;
        desenharSalvos();
    }
}

function desenharSalvos() {
    const { id, base, tabela, lista } = salvosAbertos;
    $('salvos-onde').textContent = [conexaoDe(id)?.nome, base, tabela.replace(/^(main|public|dbo)?\./, '')].filter(Boolean).join(' · ');
    $('salvos-lista').replaceChildren(...(lista === null ? [criar('p', { textContent: 'Lendo…' })] : lista.length === 0
        ? [criar('p', { textContent: 'Nenhum script nesta tabela. Clique em Novo para criar o primeiro.' })] : lista.map((s) => cardDoSql(id, base, s))));
}

function cardDoSql(id, base, salvo) {
    const botao = (dica, desenho, fazer, classe = '') => {
        const b = criar('button', { className: `icone ${classe}`, title: dica, onclick: () => tentar(fazer) }, icone(desenho));
        b.setAttribute('aria-label', `${dica} ${salvo.titulo}`);
        return b;
    };
    // o clique no card é o mesmo do lápis; o teclado usa o botão
    const editar = (e) => e.target.closest('button') || tentar(() => abrirSalvo(id, base, salvo));
    return criar('article', { className: 'salvo', onclick: editar },
        icone('banco'),
        criar('b', { textContent: salvo.titulo, title: salvo.titulo }),
        criar('div', {},
            botao('Editar', 'lapis', () => abrirSalvo(id, base, salvo)),
            botao('Executar', 'rodar', () => executarSalvo(id, base, salvo), 'executar'),
            botao('Excluir', 'lixeira', () => excluirSalvo(id, base, salvo), 'excluir')));
}

/** Executa o SQL inteiro, mesmo que a aba já estivesse com um trecho selecionado. */
function executarSalvo(id, base, salvo) {
    abrirSalvo(id, base, salvo);
    editorDoSql.setPosition({ lineNumber: 1, column: 1 });
    return rodarSql();
}

async function excluirSalvo(id, base, salvo) {
    if (!await confirmar({ titulo: `Excluir "${salvo.titulo}"?`, texto: 'O SQL salvo sai da lista. O banco de dados continua como está.', botao: 'Excluir' })) {
        return;
    }
    const aba = sqlsAbertos.get(chaveDoNo(id, base, salvo.id));
    if (aba) {
        await salvarSql(); // nada dela fica por salvar depois
        fecharSql(aba);
    }
    await ponte.excluirSalvo(id, salvo.id);
    salvosAbertos && await lerSalvos();
}

const tituloDaAba = (aba) => aba.salvo?.titulo ?? aba.titulo ?? 'Novo script';

/** O título vira uma caixa de texto no mesmo lugar. executarDepois: o Executar parou por falta dele. */
function editarTitulo(executarDepois = false) {
    tituloEmEdicao = { aba: sqlAberto, executarDepois };
    desenharSql();
    $('sql-novo-titulo').value = sqlAberto.salvo?.titulo ?? sqlAberto.titulo ?? '';
    $('sql-novo-titulo').focus();
    $('sql-novo-titulo').select();
}

/** Enter ou clicar fora confirma; Esc ou em branco fica como estava. */
async function terminarTitulo(confirmado, peloEnter = false) {
    if (tituloEmEdicao === null) {
        return;
    }
    const { aba, executarDepois } = tituloEmEdicao;
    const titulo = $('sql-novo-titulo').value.trim();
    tituloEmEdicao = null;
    if (confirmado && titulo !== '') {
        if (aba.salvo) {
            aba.salvo.titulo = titulo;
            await ponte.guardarSalvo(aba.id, aba.base, aba.salvo);
            salvosAbertos?.id === aba.id && salvosAbertos.base === aba.base && await lerSalvos();
        } else {
            aba.titulo = titulo;
            aba.modelo.getValue().trim() === '' || await guardarNovo(aba);
        }
    }
    desenharAbas();
    sqlAberto === aba && desenharSql();
    if (peloEnter && sqlAberto === aba) {
        editorDoSql.focus();
        executarDepois && titulo !== '' && await rodarSql();
    }
}

/** O script novo passa a ser um salvo, na mesma aba. Dois pedidos juntos guardam uma vez só. */
function guardarNovo(aba) {
    if (!aba.novo) {
        return Promise.resolve();
    }
    aba.guardando ??= (async () => {
        const salvo = await ponte.guardarSalvo(aba.id, aba.base, { tabela: aba.tabela, titulo: aba.titulo, sql: aba.modelo.getValue() });
        sqlsAbertos.delete(aba.chave);
        Object.assign(aba, { chave: chaveDoNo(aba.id, aba.base, salvo.id), salvo, novo: false });
        sqlsAbertos.set(aba.chave, aba);
        desenharAbas();
        sqlAberto === aba && desenharSql();
        salvosAbertos?.id === aba.id && salvosAbertos.base === aba.base && await lerSalvos();
    })().finally(() => { aba.guardando = null; });
    return aba.guardando;
}

/** Uma aba com o editor vazio, para a tabela dos cards. */
function novoScript() {
    const { id, base, tabela } = salvosAbertos;
    const chave = chaveDoNo(id, base, tabela, 'novo', ++scriptsNovos);
    novaAbaDeSql({ chave, id, base, tabela, salvo: null, novo: true }, '');
    ativarSql(sqlsAbertos.get(chave));
}

function mostrarSalvos(mostrar = true) {
    mostrar && deixarSo('salvos-pagina');
    $('salvos-pagina').hidden = !mostrar;
    desenharAbas();
    mostrar && desenharSalvos();
}

function fecharSalvos() {
    const naFrente = !$('salvos-pagina').hidden;
    salvosAbertos = null;
    mostrarSalvos(false);
    naFrente && voltarDosBancos();
}

/** Fechada a da frente, outra da ferramenta aparece, os cards primeiro: sem isso a tela ficava vazia. */
function voltarDosBancos() {
    const abas = abasDosBancos();
    const proxima = abas.find((a) => a.id === 'salvos-pagina') ?? abas.at(-1);
    proxima ? proxima.mostrar() : voltarAoArquivo();
}

/** As abas da ferramenta, para o abasDaIde(). */
const abasDosBancos = () => [
    ...(fichaDaConexao ? [{ id: 'conexao-pagina', nome: fichaDaConexao.id ? 'Editar conexão' : 'Nova conexão', desenho: 'banco', mostrar: () => mostrarFichaDaConexao(), fechar: fecharFichaDaConexao }] : []),
    // como as de SQL, dividem a mesma página
    ...[...tabelasAbertas.values()].map((a) => ({ id: a === tabelaAberta ? 'tabela-pagina' : a.chave, nome: nomeDaAbaDeTabela(a), desenho: 'tabela', mostrar: () => mostrarTabela(true, a), fechar: () => pedirFechoDaTabela(a), suja: pendentes(a) > 0 })),
    ...(salvosAbertos ? [{ id: 'salvos-pagina', nome: 'Scripts SQL', desenho: 'script', mostrar: () => mostrarSalvos(), fechar: fecharSalvos }] : []),
    // as abas de SQL dividem a mesma página: só a que está no editor responde por ela
    ...[...sqlsAbertos.values()].map((a) => ({ id: a === sqlAberto ? 'sql-pagina' : a.chave, nome: a.salvo || a.novo ? tituloDaAba(a) : `SQL · ${a.base || conexaoDe(a.id)?.nome}`, suja: scriptPorSalvar(a),
        desenho: a.salvo || a.novo ? 'script' : 'banco', mostrar: () => ativarSql(a), fechar: () => pedirFechoDoSql(a) })),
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
    $('tabela-dados').addEventListener('scroll', (e) => { tabelaAberta && (tabelaAberta.rolagem = [e.target.scrollLeft, e.target.scrollTop]); }, true);
    $('tabela-sql').onclick = () => tentar(() => abrirSql(tabelaAberta.id, tabelaAberta.base));
    $('sql-titulo').onclick = () => (sqlAberto.salvo || sqlAberto.novo) && editarTitulo();
    $('sql-editar-titulo').onclick = () => editarTitulo();
    $('sql-novo-titulo').onblur = () => tentar(() => terminarTitulo(true));
    $('sql-novo-titulo').onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            tentar(() => terminarTitulo(e.key === 'Enter', e.key === 'Enter'));
        }
    };
    $('salvos-novo').onclick = novoScript;
    $('sql-rodar').onclick = () => tentar(() => (resultadosDoSql.get(chaveDoSql())?.rodando ? ponte.cancelarSql(sqlAberto.id, sqlAberto.base) : rodarSql()));
    // Só nesta página: no editor, o Ctrl+Enter abre uma linha.
    $('sql-pagina').addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' && e.ctrlKey) || (e.code === 'KeyX' && e.altKey && !e.ctrlKey)) {
            e.preventDefault();
            e.stopPropagation();
            tentar(rodarSql);
        }
    }, true);
}
