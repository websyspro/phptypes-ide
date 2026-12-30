'use strict';
/* global opcoesDeGerar, abasDosGerados, fecharGeradosDe, ligarGerados, arrastar, fecharMenu, ponte, $, criar, tentar, icone, monaco, confirmar, ligarSugestoesDoSql, esquecerSugestoes, mostrarFerramenta, projeto, voltarAoArquivo, deixarSo, desenharAbas, recado, abrirMenuEm, pedirNome */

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
let editorDoFiltro = null; // o campo do filtro é um editor de uma linha, com as mesmas sugestões
const filtrosDosResultados = new Map(); // painel => o campo de filtro que acompanha a aba de resultado
let editorDaConsulta = null; // o SQL aberto no lugar do filtro, na página da tabela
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
        const grupo = (id, nome, desenho, itens, desenhar, ler = null, menu = undefined) => {
            const chave = chaveDoGrupo(conexao.id, base, id);
            const linha = linhaDoBanco({ chave, nivel, nome, desenho, entre: Array.isArray(itens) ? String(itens.length) : '', ler, menu });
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
            grupo('tabelas', 'Tabelas', 'tabela', tabelas.filter((t) => t.tipo !== 'visao'), daTabela, null, () => [opcao('Criar diagrama', 'diagrama', () => abrirDiagrama(conexao.id, base), 'Ctrl+D')]),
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
        abrir: () => abrir('codigo'), menu: () => [opcao('Ver código', 'codigo', () => abrir('codigo'), 'Enter'), opcao('Script para executar', 'rodar', () => abrir('chamada'), 'Ctrl+Enter')] }),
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
    linha.menuDoNo = menu;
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

/** Um item de menu com desenho e tecla; na árvore, a tecla vale com a linha escolhida. */
const opcao = (nome, desenho, fazer, atalho = '') => [nome, fazer, atalho, () => true, '', desenho];

const itensNovos = (dentro) => [
    opcao('Nova conexão', 'banco', () => abrirFichaDaConexao({ dentro }), 'Ctrl+N'),
    opcao('Nova pasta', 'novaPasta', () => nomearPasta({ dentro }), 'Ctrl+Shift+N'),
];

const menuDoItem = (item) => (item.tipo === 'pasta' ? [...itensNovos(item.id), null, opcao('Renomear', 'lapis', () => nomearPasta(item), 'F2')] : [
    opcao('Abrir SQL', 'sql', () => abrirSql(item.id, item.base ?? ''), 'F3'),
    opcao('Atualizar', 'recarregar', () => esquecerLidos(item.id, true), 'F5'),
    opcao('Desconectar', 'parar', () => desconectarBanco(item.id), 'Ctrl+Shift+X'),
    null,
    opcao('Editar conexão', 'lapis', () => abrirFichaDaConexao(item), 'F4'),
]).concat([
    ...(item.dentro ? [opcao('Tirar da pasta', 'voltar', () => moverConexao(item.id, conexaoDe(item.dentro)?.dentro ?? null), 'Ctrl+Shift+P')] : []),
    opcao('Excluir', 'lixeira', () => excluirConexao(item), 'Delete'),
]);

const menuDaBase = (conexao, base) => [
    opcao('Abrir SQL', 'sql', () => abrirSql(conexao.id, base), 'F3'),
    opcao('Atualizar', 'recarregar', () => atualizarBase(conexao.id, base), 'F5'),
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
    opcao('Ver dados', 'tabela', () => abrirTabela(conexao.id, base, tabela), 'Enter'),
    ...(tabela.tipo === 'visao' ? [] : [opcao('Criar diagrama', 'diagrama', () => abrirDiagrama(conexao.id, base, tabela), 'Ctrl+D')]),
    opcao('Abrir SQL', 'sql', () => abrirSql(conexao.id, base), 'F3'),
    null,
    opcao('Gerar SQL', 'sql', opcoesDeGerar(conexao.id, base, tabela)),
];

const TECLAS_DE_EXPORTAR = { csv: 'Ctrl+Shift+C', xlsx: 'Ctrl+Shift+L' };

/** Exporta o Grid que está à vista. No editor de SQL as teclas continuam do editor. */
function exportarPeloAtalho(e, tecla) {
    const formato = Object.keys(TECLAS_DE_EXPORTAR).find((f) => TECLAS_DE_EXPORTAR[f] === tecla);
    const botao = formato && !e.target.closest?.('.monaco-editor') && [...$('area').querySelectorAll('[id$="-exportar"]')].find((b) => b.offsetParent && !b.disabled);
    if (!botao) {
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    fecharMenu(false);
    e.repeat || tentar(() => botao.exportar(formato));
    return true;
}

/** A tecla mostrada no menu, feita direto na linha da árvore. Vem antes dos atalhos da IDE: F5 aqui atualiza. */
function usarAtalhoDosBancos(e) {
    const tecla = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.key.length === 1 ? e.key.toUpperCase() : e.key);
    if (exportarPeloAtalho(e, tecla)) {
        return true;
    }
    const menu = e.target.closest?.('#bancos-lista .no-do-banco')?.menuDoNo;
    // as dos submenus também valem na linha da árvore
    const item = menu?.().flatMap((i) => (Array.isArray(i?.[1]) ? i[1] : [i])).find((i) => i?.[2] === tecla);
    if (!item) {
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    e.repeat || tentar(item[1]);
    return true;
}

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
    fecharDiagramasDe(item.id);
    fecharGeradosDe(item.id);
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

function abrirTabela(id, base, tabela, filtro = '') {
    const aba = { chave: `tabela-${++tabelasNovas}`, id, base, tabela, filtro, resposta: null, rolagem: [0, 0], antes: [], depois: [] };
    tabelasAbertas.set(aba.chave, aba);
    mostrarTabela(true, aba);
    return lerTabela(aba);
}

const tamanhoDaPagina = () => Number(localStorage.getItem('linhas-por-pagina')) || 200;

async function lerTabela(esta, rolagem = [0, 0]) {
    const pedido = {};
    Object.assign(esta, { pedido, resposta: null, rolagem, edicao: null, mudancas: new Map(), excluidas: new Set(), novas: [], total: null });
    esta === tabelaAberta && desenharTabela();
    const antes = performance.now();
    const porVez = tamanhoDaPagina();
    const [resposta, colunas] = await Promise.all([ponte.linhasDaTabela(esta.id, esta.base, esta.tabela, 0, porVez, esta.ordem, esta.filtro),
        esta.tabela.tipo === 'visao' ? [] : ponte.colunasDaTabela(esta.id, esta.base, esta.tabela)]).catch((e) => [{ erro: e.message }, []]);
    // sem as chaves a grade abre do mesmo jeito, só sem os atalhos
    const estrangeiras = esta.tabela.tipo === 'visao' || resposta.erro ? [] : await ponte.estrangeirasDaTabela(esta.id, esta.base, esta.tabela).catch(() => []);
    esta.porVez = porVez; // as próximas vêm do mesmo tamanho, mesmo que outra aba mude o dela
    if (esta.pedido === pedido) {
        esta.tempo = Math.round(performance.now() - antes);
        esta.edicao = resposta.erro ? null : edicaoDe(esta, resposta, colunas);
        esta.tipos = new Map(colunas.map((coluna) => [coluna.nome, coluna.tipo]));
        if (!resposta.erro) {
            resposta.ligacao = ligacoesDe(esta, resposta, estrangeiras);
            resposta.opcoes = opcoesDe(esta, resposta, estrangeiras, colunas);
        }
        esta.resposta = resposta; // mesmo que outra aba esteja na página
        esta === tabelaAberta && desenharTabela();
    }
}

// Voltar e avançar, como num navegador: cada aba lembra as tabelas, os filtros e as ordens por onde passou.

const lugarDaAba = ({ base, tabela, filtro = '', ordem, larguras, rolagem }) => ({ base, tabela, filtro, ordem, larguras, rolagem });

/** Chamado antes de sair de onde se está; um caminho novo esquece o que havia para avançar. */
function lembrar(aba, lugar = lugarDaAba(aba)) {
    aba.antes.push(lugar);
    aba.depois = [];
}

function mostrarLugar(aba, { rolagem, ...lugar }) {
    if (aba.consulta) { // o SQL escrito era da tela de onde se saiu
        aba.consulta = false;
        resultadosDoSql.get(aba.chave)?.rodando || resultadosDoSql.delete(aba.chave);
    }
    Object.assign(aba, lugar, { releu: false, aviso: null });
    aba.modeloDoFiltro && escreverNoFiltro(aba, aba.filtro);
    const leitura = lerTabela(aba, rolagem);
    desenharAbas(); // o nome da aba acompanha a tabela
    return leitura;
}

function andarNoHistorico(aba, de, para) {
    if (pendentes(aba) > 0) {
        recado('Salve ou cancele as mudanças antes de sair.');
        return;
    }
    const lugar = de.pop();
    if (lugar) {
        para.push(lugarDaAba(aba));
        return mostrarLugar(aba, lugar);
    }
}

/** @returns {(i: number, c: number, valor: ?string) => ?Function} para a célula de uma chave estrangeira, o que abre a linha apontada */
function ligacoesDe(aba, { colunas, linhas }, estrangeiras) {
    const daColuna = new Map(estrangeiras.flatMap((chave) => chave.colunas.map((nome) => [colunas.indexOf(nome), chave])));
    return (i, c, valor) => {
        const chave = daColuna.get(c);
        const valores = chave?.colunas.map((nome) => (colunas.indexOf(nome) === c ? valor : linhas[i]?.[colunas.indexOf(nome)]));
        if (!valores?.every((v) => v !== null && v !== undefined && v !== '' && !semEdicao(v))) {
            return null;
        }
        return () => tentar(() => abrirApontada(aba, chave, valores));
    };
}

/** A tabela que a chave nomeia, e o banco dela. */
async function tabelaApontada(aba, alvo, quieto = false) {
    const procurado = alvo.replaceAll('"', ''); // o PostgreSQL põe aspas em nome com maiúscula
    const achar = (tabelas, nome) => tabelas.find((t) => nomeDaTabela(t) === nome) ?? tabelas.find((t) => nomeDaTabela(t).toLowerCase() === nome.toLowerCase());
    let base = aba.base;
    let tabela = achar(await ponte.tabelasDaBase(aba.id, base), procurado);
    if (!tabela && procurado.includes('.')) { // no MySQL a chave pode apontar para outro banco
        let nome;
        [base, nome] = procurado.split('.');
        tabela = achar(await ponte.tabelasDaBase(aba.id, base), nome);
    }
    tabela || quieto || recado(`A tabela ${alvo} não foi encontrada.`);
    return tabela && { base, tabela };
}

/** Para a coluna que sozinha é uma chave estrangeira, de onde vêm as escolhas; nas outras, null. */
function opcoesDe(aba, { colunas }, estrangeiras, daTabela) {
    const daColuna = new Map(estrangeiras.filter((chave) => chave.colunas.length === 1).map((chave) => [colunas.indexOf(chave.colunas[0]), chave]));
    let apontadas = new Map(); // alvo => a tabela, achada uma vez
    return (c) => {
        const chave = daColuna.get(c);
        return chave && {
            aceitaNulo: Boolean(daTabela.find((coluna) => coluna.nome === colunas[c])?.nulo),
            buscar: async (texto) => {
                apontadas.has(chave.alvo) || apontadas.set(chave.alvo, await tabelaApontada(aba, chave.alvo));
                const apontada = apontadas.get(chave.alvo);
                return apontada ? ponte.opcoesDaChave(aba.id, apontada.base, apontada.tabela, chave.colunasDoAlvo[0], texto) : { opcoes: [], temMais: false };
            },
        };
    };
}

/** Na mesma aba, a tabela apontada já filtrada na linha; o ← volta. */
async function abrirApontada(aba, { colunas, alvo, colunasDoAlvo }, valores) {
    if (pendentes(aba) > 0) {
        recado('Salve ou cancele as mudanças antes de sair.');
        return;
    }
    const apontada = await tabelaApontada(aba, alvo);
    if (!apontada) {
        return;
    }
    const { base, tabela } = apontada;
    const filtro = await ponte.filtroDaChave(aba.id, colunasDoAlvo.map((coluna, n) => [coluna, valores[n], ehNumero(aba.tipos.get(colunas[n]) ?? '')]));
    if (aba.deSql) { // vindo do resultado de um SQL: a própria aba de resultado segue
        await aba.seguir(base, tabela, filtro);
        return;
    }
    lembrar(aba);
    await mostrarLugar(aba, { base, tabela, filtro, ordem: null, larguras: new Map(), rolagem: [0, 0] });
}

const maisDaTabela = (aba, { linhas }) => ponte.linhasDaTabela(aba.id, aba.base, aba.tabela, linhas.length / aba.porVez, aba.porVez, aba.ordem, aba.filtro);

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
    if (aba === tabelaAberta && aba.resposta === resposta && !emResultado(aba)) {
        $('tabela-dados').querySelector('.grade').completar();
        $('tabela-quais').textContent = resumoDaTabela(resposta);
        gridDaTabela(aba).acertar();
    }
}

/** Duplo clique no título: ordena a tabela toda no banco; de novo, ao contrário. */
async function ordenarTabela(aba, coluna) {
    if (pendentes(aba) > 0) {
        recado('Salve ou cancele as mudanças antes de ordenar.');
        return;
    }
    const antes = aba.ordem;
    const de = lugarDaAba(aba);
    const nome = aba.resposta.colunas[coluna];
    aba.ordem = { coluna: nome, desc: antes?.coluna === nome && !antes.desc };
    const lado = [aba.rolagem[0], 0];
    const onde = celulaMarcada('tabela-dados');
    await lerTabela(aba, lado);
    if (aba.resposta?.erro) { // coluna que o banco não ordena: volta como estava
        recado(aba.resposta.erro);
        aba.ordem = antes;
        await lerTabela(aba, lado);
        return;
    }
    lembrar(aba, de);
    desenharFiltro(aba); // o ← acende
    aba === tabelaAberta && escolherColuna('tabela-dados', coluna, onde);
}

const celulaMarcada = (onde) => {
    const celula = $(onde).querySelector('td.marcada');
    return celula && [celula.parentElement.sectionRowIndex, celula.cellIndex];
};

/** Depois de ordenar, a célula marcada continua no mesmo lugar e a coluna, escolhida. */
function escolherColuna(onde, c, marcada) {
    marcada && $(onde).querySelector('tbody')?.rows[marcada[0]]?.cells[marcada[1]].click();
    $(onde).querySelector('thead tr')?.cells[c + 1]?.click();
}

/** O que se está esperando do banco para esta aba, ou ''. */
function esperando(aba) {
    if (emResultado(aba)) {
        return resultadosDoSql.get(aba.chave).rodando ? 'Executando…' : '';
    }
    return aba?.resposta === null ? 'Lendo…' : '';
}

/** A leitura em andamento e o aviso da gravação ficam no cabeçalho, ao lado do banco. */
function mostrarAvisoDaTabela() {
    const aba = tabelaAberta;
    const dono = emResultado(aba) ? gridAVista(aba.chave)?.estado : aba;
    mostrarAviso('tabela', dono?.aviso, esperando(aba) || dono?.ocupado);
}

/** O Grid de uma aba de tabela: os dados vêm da tabela, página por página. */
const gridDaTabela = (aba) => aba.grid ??= new Grid(aba, {
    prefixo: 'tabela',
    painel: 'tabela-dados',
    ativo: () => aba === tabelaAberta && !emResultado(aba),
    redesenhar: () => desenharTabela(),
    resumo: () => resumoDaTabela(aba.resposta),
    mostrarAviso: () => aba === tabelaAberta && mostrarAvisoDaTabela(),
    reler: () => relerNoLugar(aba).catch(() => lerTabela(aba, aba.rolagem)), // se não der para trocar no lugar, lê tudo
});

/** Depois de gravar, lê o que o banco guardou, até onde já se estava, e troca só o que mudou. */
async function relerNoLugar(aba) {
    const { resposta } = aba;
    await juntando.get(resposta);
    const lidas = resposta.linhas.length;
    const nova = await ponte.linhasDaTabela(aba.id, aba.base, aba.tabela, 0, aba.porVez, aba.ordem, aba.filtro);
    while (nova.temMais && nova.linhas.length < lidas) {
        await juntarMais(nova, () => maisDaTabela(aba, nova));
    }
    if (aba.resposta === resposta) {
        resposta.linhas.splice(0, resposta.linhas.length, ...nova.linhas);
        resposta.temMais = nova.temMais;
        aba.total = null;
        gridDaTabela(aba).sincronizar();
    }
}

function desenharTabela() {
    const aba = tabelaAberta;
    mostrarAvisoDaTabela();
    const { id, base, tabela, resposta, rolagem: [x, y] } = aba;
    $('tabela-nome').textContent = nomeDaTabela(tabela);
    $('tabela-onde').textContent = [conexaoDe(id)?.nome, base].filter(Boolean).join(' · ');
    desenharFiltro(aba);
    // enquanto lê, a grade desta aba fica na tela, sem aceitar cliques: não pisca
    const area = $('tabela-dados');
    area.inert = esperando(aba) !== '';
    if (area.inert && area.dataset.de === aba.chave && area.querySelector('.grade')) {
        return;
    }
    area.dataset.de = aba.chave;
    if (emResultado(aba)) {
        const { rodando, erro: falha, cancelado, resultados = [], tempo: levou } = resultadosDoSql.get(aba.chave);
        const nota = rodando ? '' : falha ?? (cancelado ? 'Comando cancelado.' : resultados.length === 0 ? `Feito em ${levou} ms.` : '');
        $('tabela-dados').replaceChildren(...(nota ? [criar('p', { className: falha ? 'com-erro' : '', textContent: nota })] : rodando ? [] : abasDoResultado(alvoDaConsulta(aba))));
        return;
    }
    const { erro, pular = 0 } = resposta ?? {};
    const pronta = Boolean(resposta && !erro);
    $('tabela-dados').replaceChildren(...painelDaGrade({
        nome: 'tabela', resultado: pronta ? resposta : null, pular,
        aviso: erro ? criar('p', { className: 'com-erro', textContent: erro }) : null,
        resumo: resumoDaTabela(resposta ?? {}),
        tempo: resposta ? `${aba.tempo} ms` : '',
        edicao: aba.edicao,
        larguras: aba.larguras ??= new Map(),
        tipos: aba.tipos,
        ordem: aba.ordem && pronta ? { c: resposta.colunas.indexOf(aba.ordem.coluna), desc: aba.ordem.desc } : null,
        ordenar: (c) => tentar(() => ordenarTabela(aba, c)),
        avancar: () => tentar(() => avancarTabela(aba)),
        exportar: (formato) => gridDaTabela(aba).exportar(formato, (opcoes) => ponte.exportarTabela(aba.id, aba.base, aba.tabela, formato, aba.ordem, aba.filtro, opcoes)),
        acoes: gridDaTabela(aba).usar({
            atualizar: () => lerTabela(aba),
            contar: () => tentar(() => contarTabela(aba)),
            tamanho: (quantas) => { localStorage.setItem('linhas-por-pagina', quantas); lerTabela(aba); },
            ...(aba.edicao ? gridDaTabela(aba).acoes() : {}),
        }),
    }));
    $('tabela-dados').querySelector('.listagem').scrollTo(x, y); // cada aba volta onde estava
    gridDaTabela(aba).acertar();
}

// ---------- Filtro rápido e SQL na página da tabela ----------

const emResultado = (aba) => Boolean(aba?.consulta && resultadosDoSql.has(aba.chave)); // a listagem é a do SQL, e não a da tabela

function desenharFiltro(aba) {
    const comSql = Boolean(aba.consulta);
    $('tabela-filtro').classList.toggle('com-sql', comSql);
    $('tabela-mostrar-sql').hidden = $('tabela-onde-filtro').hidden = comSql;
    $('tabela-consulta').hidden = !comSql;
    editorDoFiltro ??= criarEditorDoFiltro($('tabela-onde-filtro'), (texto) => filtrarTabela(tabelaAberta, texto), () => tabelaAberta.filtro ?? '');
    aba.modeloDoFiltro ??= monaco.editor.createModel(aba.filtro ?? '', 'sql');
    editorDoFiltro.getModel() !== aba.modeloDoFiltro && editorDoFiltro.setModel(aba.modeloDoFiltro);
    editorDoFiltro.hasTextFocus() || escreverNoFiltro(aba, aba.filtro ?? '');
    const rodando = Boolean(resultadosDoSql.get(aba.chave)?.rodando);
    const [aplicar, limpar] = [$('tabela-filtrar'), $('tabela-limpar')];
    aplicar.title = comSql ? (rodando ? 'Cancelar' : 'Executar (Alt+X)') : 'Aplicar o filtro (Enter)';
    aplicar.replaceChildren(icone(comSql && rodando ? 'fechar' : 'rodar'));
    limpar.title = comSql ? 'Fechar o SQL' : 'Limpar o filtro';
    limpar.hidden = !comSql && !aba.filtro;
    [aplicar, limpar].forEach((b) => b.setAttribute('aria-label', b.title));
    $('tabela-voltar').disabled = aba.antes.length === 0;
    $('tabela-avancar').disabled = aba.depois.length === 0;
    comSql && editorDaConsulta.getModel() !== aba.modelo && editorDaConsulta.setModel(aba.modelo);
}

/** O filtro vale no banco, na tabela toda, e a listagem continua editável. */
async function filtrarTabela(aba, texto) {
    if (pendentes(aba) > 0) {
        recado('Salve ou cancele as mudanças antes de filtrar.');
        return;
    }
    texto.trim() === (aba.filtro ?? '') || lembrar(aba);
    aba.filtro = texto.trim();
    await lerTabela(aba);
}

/** O campo do filtro cresce e vira o editor SQL, já com o SELECT do que está na tela. */
async function mostrarConsulta(aba) {
    const texto = await ponte.sqlDaTabela(aba.id, aba.base, aba.tabela, aba.ordem, aba.modeloDoFiltro.getValue());
    if (aba !== tabelaAberta) {
        return;
    }
    if (!editorDaConsulta) {
        editorDaConsulta = monaco.editor.create($('tabela-consulta'), {
            model: null, fixedOverflowWidgets: true, wordBasedSuggestions: 'off', theme: 'phptypes', automaticLayout: true, contextmenu: false, scrollBeyondLastLine: false, minimap: { enabled: false }, lineNumbersMinChars: 3,
            fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 13, stickyScroll: { enabled: false }, bracketPairColorization: { enabled: false }, ariaLabel: 'Comando SQL da tabela',
            guides: { indentation: false },
        });
        ligarSugestoesDoSql();
    }
    aba.modelo ??= monaco.editor.createModel('', 'sql');
    // o que a pessoa escreveu à mão fica; o que a IDE montou acompanha o filtro e a ordem
    if (aba.modelo.getValue() === (aba.gerado ?? '')) {
        aba.modelo.setValue(texto);
        aba.gerado = aba.modelo.getValue();
    }
    aba.consulta = true;
    desenharTabela();
    editorDaConsulta.focus();
}

function fecharConsulta(aba) {
    if (porGravarNoResultado(aba.chave)) {
        recado('Salve ou cancele as mudanças antes de fechar o SQL.');
        return;
    }
    aba.consulta = false;
    resultadosDoSql.get(aba.chave)?.rodando || resultadosDoSql.delete(aba.chave);
    if (aba.releu && !pendentes(aba)) { // o SQL pode ter mudado os dados
        aba.releu = false;
        lerTabela(aba);
        return;
    }
    desenharTabela();
}

async function rodarConsulta(aba) {
    if (resultadosDoSql.get(aba.chave)?.rodando) {
        await ponte.cancelarSql(aba.id, aba.base);
        return;
    }
    if (porGravarNoResultado(aba.chave)) {
        recado('Salve ou cancele as mudanças antes de executar de novo.');
        return;
    }
    const selecao = aba.modelo.getValueInRange(editorDaConsulta.getSelection());
    const sql = selecao.trim() || aba.modelo.getValue();
    if (sql.trim() === '') {
        return;
    }
    const antes = resultadosDoSql.get(aba.chave);
    resultadosDoSql.set(aba.chave, { rodando: true });
    aba === tabelaAberta && desenharTabela();
    const resposta = await ponte.rodarSql(aba.id, aba.base, sql, aba.chave, tamanhoDaPagina()).catch((e) => ({ erro: e.message }));
    resposta && !resposta.erro && await prepararResultados(resposta, sql, alvoDaConsulta(aba));
    /\b(create|alter|drop|rename)\b/i.test(sql) && esquecerSugestoes(aba.id);
    aba.releu ||= /\b(insert|update|delete|create|alter|drop|truncate|rename|replace|merge)\b/i.test(sql);
    resposta === null && !antes ? resultadosDoSql.delete(aba.chave) : resultadosDoSql.set(aba.chave, resposta ?? antes); // null: a pessoa desistiu
    aba === tabelaAberta && aba.consulta && desenharTabela();
}

const alvoDaConsulta = (aba) => ({
    chave: aba.chave, id: aba.id, base: aba.base, prefixo: 'consulta', painel: 'tabela-dados', nome: aba.tabela.nome, desenhar: desenharTabela,
    ativo: () => aba === tabelaAberta && aba.consulta,
    acoes: { atualizar: () => tentar(() => rodarConsulta(aba)) },
});

const escreverNoFiltro = ({ modeloDoFiltro }, texto) => modeloDoFiltro.getValue() === texto || modeloDoFiltro.setValue(texto);

function criarEditorDoFiltro(onde, aplicar, aplicado) {
    const dica = 'Informe uma expressão SQL para filtrar os resultados (use Ctrl+Espaço)';
    const novo = monaco.editor.create(onde, {
        model: null, placeholder: dica, ariaLabel: 'Filtro das linhas',
        fixedOverflowWidgets: true, wordBasedSuggestions: 'off', theme: 'phptypes', automaticLayout: true, contextmenu: false,
        fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 12, lineHeight: 22, lineNumbers: 'off', glyphMargin: false, folding: false,
        lineDecorationsWidth: 4, lineNumbersMinChars: 0, minimap: { enabled: false }, renderLineHighlight: 'none', scrollBeyondLastLine: false, scrollBeyondLastColumn: 0,
        overviewRulerLanes: 0, overviewRulerBorder: false, hideCursorInOverviewRuler: true, scrollbar: { vertical: 'hidden', horizontal: 'hidden', alwaysConsumeMouseWheel: false },
        stickyScroll: { enabled: false }, bracketPairColorization: { enabled: false }, find: { addExtraSpaceOnTop: false },
    });
    ligarSugestoesDoSql();
    // com a lista de sugestões aberta, Enter e Esc são dela
    novo.addAction({ id: 'filtro.aplicar', label: 'Aplicar o filtro', keybindings: [monaco.KeyCode.Enter], precondition: '!suggestWidgetVisible',
        run: () => tentar(() => aplicar(novo.getValue())) });
    novo.addAction({ id: 'filtro.voltar', label: 'Voltar ao filtro aplicado', keybindings: [monaco.KeyCode.Escape], precondition: '!suggestWidgetVisible',
        run: () => novo.getValue() === aplicado() || novo.setValue(aplicado()) });
    // o Monaco não revê a dica quando a aba troca o texto de uma vez: ela ficava por cima do filtro
    const acertarDica = () => novo.updateOptions({ placeholder: novo.getValue() ? '' : dica });
    novo.onDidChangeModel(acertarDica);
    novo.onDidChangeModelContent(() => { // uma linha só, mesmo colando várias
        acertarDica();
        const texto = novo.getValue();
        /[\r\n]/.test(texto) && novo.setValue(texto.replace(/[\r\n]+/g, ' '));
    });
    return novo;
}

async function contarTabela(aba) {
    const total = await ponte.contarLinhas(aba.id, aba.base, aba.tabela, aba.filtro);
    aba.total = total;
    gridDaTabela(aba).acertar();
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
            aba.grid.acertar();
            desenharAbas();
        },
        editando: () => aba.grid.acertar(), // com a caixa aberta o resto da barra espera
    };
}

const pendentes = (aba) => (aba?.mudancas?.size ?? 0) + (aba?.excluidas?.size ?? 0) + (aba?.novas?.length ?? 0);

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

async function pedirFechoDaTabela(aba) {
    if (!pendentes(aba) || await confirmar({ titulo: 'Fechar sem salvar?', texto: 'As mudanças no Grid ainda não foram gravadas.', botao: 'Descartar' })) {
        tabelasAbertas.has(aba.chave) && fecharTabela(aba);
    }
}

/**
 * O Grid da IDE, o mesmo para a tabela e para o resultado do SQL: as linhas e, embaixo, a barra.
 * O que se fizer aqui vale para os dois; o que um deles não tem fica desligado.
 * @param {{ nome: string, resultado: ?{ colunas?: string[], linhas?: (?string)[][] }, pular?: number, aviso?: ?Node, resumo: string, tempo?: string,
 *   edicao?: ?object, avancar?: () => void, exportar: (formato: 'csv'|'xlsx') => Promise<void>, acoes?: Object<string, Function> }} grid
 */
const PERTO_DO_FIM = 5; // linhas que faltam quando se pede o próximo pedaço

/**
 * O que sobra abaixo da última linha continua em branco, com as faixas e as colunas, como numa planilha.
 * Vai no tfoot: não é linha do resultado, não se marca nem se copia.
 */
function preencher(listagem) {
    const tabela = listagem.querySelector('.grade table');
    if (!tabela) {
        return;
    }
    const corpo = tabela.tBodies[0];
    const rodape = tabela.createTFoot();
    rodape.setAttribute('aria-hidden', 'true');
    const medir = () => {
        rodape.replaceChildren();
        if (tabela.hidden || listagem.clientHeight === 0) {
            return;
        }
        esticarUltima(listagem, tabela);
        const titulos = [...tabela.tHead.rows[0].cells];
        const alta = corpo.rows[0]?.offsetHeight || 27;
        for (let sobra = listagem.clientHeight - tabela.offsetHeight, n = corpo.rows.length + 1; sobra > 0; sobra -= alta, n++) {
            const linha = criar('tr', { className: n % 2 === 0 ? 'faixa' : '' }, ...titulos.map((th, k) => {
                const celula = criar(k === 0 ? 'th' : 'td');
                Object.assign(celula.style, { width: th.style.width, minWidth: th.style.minWidth, maxWidth: th.style.maxWidth, height: `${Math.min(sobra, alta)}px` });
                return celula;
            }));
            rodape.append(linha);
        }
    };
    tabela.medir = medir; // mudou a largura de uma coluna ou chegaram linhas
    new ResizeObserver(medir).observe(listagem);
}

/** Sobrando espaço à direita, a última coluna vai até a borda; a que foi ajustada à mão fica como está. */
function esticarUltima(listagem, tabela) {
    const c = tabela.padroes.length - 1;
    const titulo = tabela.tHead.rows[0].cells[c + 1];
    if (!titulo || tabela.larguras.has(c)) {
        return;
    }
    const sobra = listagem.clientWidth - (tabela.offsetWidth - titulo.offsetWidth + tabela.padroes[c]);
    const largura = `${tabela.padroes[c] + Math.max(sobra, 0)}px`;
    for (const linha of tabela.rows) {
        const celula = linha.cells[c + 1];
        celula && Object.assign(celula.style, { width: largura, minWidth: largura, maxWidth: largura });
    }
}

function painelDaGrade({ nome, resultado, pular = 0, aviso = null, resumo, tempo = '', edicao = null, ordem = null, ordenar, avancar, exportar, acoes = {}, larguras, tipos }) {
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
        abrirMenuEm(left, top, [opcao('CSV', 'lista', () => tentar(() => exportar('csv')), TECLAS_DE_EXPORTAR.csv), opcao('Excel', 'tabela', () => tentar(() => exportar('xlsx')), TECLAS_DE_EXPORTAR.xlsx)]);
    };
    baixar.exportar = exportar; // o atalho chama direto, sem abrir o menu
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
    const listagem = criar('div', { className: 'listagem' }, ...(aviso ? [aviso] : resultado?.colunas ? [grade(resultado, pular, edicao, ordem, ordenar, larguras, tipos)] : []));
    preencher(listagem);
    if (avancar) {
        const tabela = listagem.querySelector('.grade table');
        // andando pelas linhas, as próximas vêm antes de se chegar à última
        tabela && (tabela.aoAndar = (i) => tabela.tBodies[0].rows.length - 1 - i <= PERTO_DO_FIM && avancar());
        const noFim = () => listagem.scrollHeight - listagem.scrollTop - listagem.clientHeight < (PERTO_DO_FIM + 1) * 27;
        let antes = 0; // só descendo: rolar para o lado não pede nada
        listagem.onscroll = () => { const agora = listagem.scrollTop; agora > antes && noFim() && avancar(); antes = agora; };
        listagem.onwheel = (e) => { e.deltaY > 0 && noFim() && avancar(); }; // com poucas linhas não há barra de rolagem
    }
    return [
        listagem,
        criar('footer', { className: 'pe-da-grade' },
            grupo(botao('atualizar', 'recarregar', 'Atualizar', 'Atualizar')),
            grupo(botao('salvar', 'salvar', 'Gravar as mudanças no banco', 'Salvar'), botao('descartar', 'fechar', 'Desfazer o que não foi gravado', 'Cancelar')),
            grupo(botao('editar', 'lapis', 'Editar a célula (F2 ou Enter)'), botao('incluir', 'mais', 'Nova linha'), botao('duplicar', 'duplicar', 'Duplicar a linha'), botao('excluir', 'lixeira', 'Excluir a linha')),
            grupo(seta('primeira', 'primeira', 'Primeiro registro', () => 0), seta('antes', 'anterior', 'Registro anterior', (i) => i - 1),
                seta('depois', 'lado', 'Próximo registro', (i) => i + 1), seta('ultima', 'ultima', 'Fim da página', fimDaPagina)),
            grupo(baixar),
            grupo(tamanho, botao('contar', 'soma', 'Contar todas as linhas')),
            quais, texto('total'), texto('tempo', tempo)),
    ];
}

/** @param {{ colunas: string[], linhas: (?string)[][] }} resultado */
function grade(resultado, pular = 0, edicao = null, ordem = null, ordenar = null, larguras = new Map(), tipos = null) {
    const { colunas, linhas } = resultado;
    const cabeca = criar('tr', {}, criar('th'), ...colunas.map((nome, c) => {
        const th = criar('th', { textContent: nome, title: `${nome}\nDuplo clique ordena`, ondblclick: () => ordenar?.(c) });
        if (ordem?.c === c) {
            th.className = ordem.desc ? 'ordem desc' : 'ordem';
            th.setAttribute('aria-sort', ordem.desc ? 'descending' : 'ascending');
        }
        th.append(alcaDaColuna(th, c, larguras));
        return th;
    }));
    const quantas = edicao?.quantas() ?? linhas.length;
    const dosCampos = colunas.map((nome, c) => tipos?.get(nome) ?? tipoDosValores(linhas, c));
    const casas = dosCampos.map(casasDoDecimal);
    const escrever = (celula, i, c) => {
        const valor = edicao ? edicao.valor(i, c) : linhas[i][c];
        escreverCelula(celula, valor, casas[c], resultado.ligacao?.(i, c, valor));
    };
    const linhaDaGrade = (i) => {
        const nova = Boolean(edicao?.nova(i));
        return criar('tr', { className: nova ? 'nova' : edicao?.excluida(i) ? 'excluida' : '' }, criar('th', { textContent: nova ? '+' : pular + i + 1 }), ...colunas.map((_, c) => {
            const celula = criar('td', { tabIndex: -1 });
            escrever(celula, i, c);
            edicao?.mudada(i, c) && celula.classList.add('mudada');
            return celula;
        }));
    };
    const corpo = criar('tbody', {}, ...Array.from({ length: quantas }, (_, i) => linhaDaGrade(i)));
    const tabela = criar('table', {}, criar('thead', {}, cabeca), corpo);
    tabela.larguras = larguras;
    tabela.padroes = colunas.map((nome, c) => larguraPadrao(nome, dosCampos[c]));
    tabela.numeros = dosCampos.map(ehNumero);
    tabela.casas = casas;
    ligarCelulas(tabela, linhas, edicao);
    colunas.forEach((_, c) => acertarLargura(tabela, c));
    const grid = criar('div', { className: 'grade' }, tabela, ...(quantas === 0 ? [criar('p', { textContent: 'Nenhuma linha.' })] : []));
    // as lidas que ainda não estão na tela entram antes das novas, sem mexer no que está marcado ou em edição
    grid.completar = () => {
        for (let i = corpo.querySelectorAll('tr:not(.nova)').length; i < linhas.length; i++) {
            corpo.insertBefore(linhaDaGrade(i), corpo.querySelector('tr.nova'));
        }
        pintarEscolha(tabela);
    };
    grid.sincronizar = () => {
        const total = edicao?.quantas() ?? linhas.length;
        while (corpo.rows.length > total) {
            corpo.lastElementChild.remove();
        }
        for (let i = 0; i < total; i++) {
            const linha = corpo.rows[i];
            const modelo = linhaDaGrade(i);
            if (!linha) {
                corpo.append(modelo);
                continue;
            }
            linha.className = modelo.className;
            [...modelo.cells].forEach((certa, n) => {
                const celula = linha.cells[n];
                if (celula.querySelector('textarea')) {
                    return;
                }
                celula.textContent === certa.textContent || (celula.textContent = certa.textContent);
                celula.title = certa.title;
                ['nulo', 'mudada'].forEach((classe) => celula.classList.toggle(classe, certa.classList.contains(classe)));
            });
        }
        grid.querySelector(':scope > p')?.remove();
        pintarEscolha(tabela);
        tabela.aoMarcar?.();
    };
    ligarRegistro(grid, { resultado, tabela, pular, edicao, escrever });
    tabela.escrever = escrever;
    grid.opcoes = resultado.opcoes;
    return grid;
}

/** @returns {number|undefined} o mínimo de casas de uma coluna decimal; undefined se não é decimal */
function casasDoDecimal(tipo) {
    if (!/dec|numeric|float|double|real|money/i.test(tipo)) {
        return undefined;
    }
    return /money/i.test(tipo) ? 2 : Number(tipo.match(/\(\s*\d+\s*,\s*(\d+)\s*\)/)?.[1] ?? 0);
}

/** 1234.5 vira 1.234,50. Só na tela, e no texto: passar por Number perderia casas. */
function formatarDecimal(valor, casas) {
    const partes = valor.match(/^(-?)(\d+)(?:\.(\d+))?$/);
    if (!partes) {
        return valor;
    }
    const [, sinal, inteiro, fracao = ''] = partes;
    const depois = fracao.padEnd(casas, '0');
    return `${sinal}${inteiro.replace(/\B(?=(\d{3})+$)/g, '.')}${depois ? `,${depois}` : ''}`;
}

/** Quem digita com vírgula, como vê na tela, grava o número certo. */
const lerDecimal = (texto) => (/^\s*-?(\d{1,3}(\.\d{3})+|\d+),\d+\s*$/.test(texto) ? texto.trim().replaceAll('.', '').replace(',', '.') : texto);

/** undefined é a coluna não preenchida de uma linha nova. */
function escreverCelula(celula, valor, casas, ligar = null) {
    celula.classList.toggle('nulo', valor === null);
    const texto = casas === undefined || !valor ? valor : formatarDecimal(valor, casas);
    celula.textContent = valor === null ? 'NULL' : texto?.slice(0, 300) ?? '';
    celula.title = valor?.length > 10 ? valor.slice(0, 2000) : '';
    celula.classList.toggle('com-ligacao', Boolean(ligar));
    if (ligar) {
        const botao = criar('button', { type: 'button', className: 'ligacao', tabIndex: -1, title: 'Abrir o registro relacionado' }, icone('externo'));
        botao.setAttribute('aria-label', botao.title);
        botao.onclick = (e) => { e.stopPropagation(); ligar(); };
        botao.ondblclick = (e) => e.stopPropagation(); // não abre a edição
        botao.onmousedown = (e) => e.preventDefault();
        celula.append(botao);
    }
}

/** Troca a célula por uma caixa: Enter, Tab ou sair dela confirmam; só o Esc volta o valor. Shift+Enter quebra a linha. */
function editarCelula(celula, edicao) {
    const grid = celula.closest('.grade');
    celula = grid?.campoDoRegistro?.(celula) ?? celula; // com o registro aberto, edita lá
    const doRegistro = celula.dataset.c !== undefined;
    let i = doRegistro ? Number(celula.dataset.i) : celula.parentElement.sectionRowIndex;
    const c = doRegistro ? Number(celula.dataset.c) : celula.cellIndex - 1;
    if (celula.querySelector('textarea') || !edicao.podeEditar(i, c)) {
        return;
    }
    const atual = edicao.valor(i, c);
    const escolhas = grid?.opcoes?.(c); // chave estrangeira: em vez de digitar o código, escolhe
    const inicial = escolhas ? '' : (atual ?? '').replaceAll('\r\n', '\n');
    const caixa = criar('textarea', { value: inicial, rows: inicial.split('\n').length, spellcheck: false });
    caixa.setAttribute('aria-label', 'Novo valor');
    let aberta = true;
    let lista = null; // a das escolhas
    const fechar = (aceitar) => {
        if (!aberta) {
            return;
        }
        aberta = false;
        celula.style.minWidth = minima;
        doRegistro || (i = celula.parentElement?.sectionRowIndex ?? i); // uma nova desce quando chegam mais linhas
        const casas = grid?.querySelector('table').casas[c];
        const escrito = casas === undefined ? caixa.value : lerDecimal(caixa.value);
        const digitado = edicao.original(i, c)?.includes('\r\n') ? escrito.replaceAll('\n', '\r\n') : escrito;
        if (lista) {
            const escolhido = lista.escolhido();
            lista.fechar();
            aceitar && escolhido !== undefined && escolhido !== atual && edicao.mudar(i, c, escolhido);
        } else {
            aceitar && caixa.value !== inicial && edicao.mudar(i, c, digitado);
        }
        for (const alvo of doRegistro ? [celula, grid.querySelector('tbody').rows[i].cells[c + 1]] : [celula]) {
            grid.querySelector('table').escrever(alvo, i, c);
            alvo.classList.toggle('mudada', edicao.mudada(i, c));
        }
        edicao.editando();
    };
    // se foi a janela que perdeu o foco (Alt+Tab), a caixa continua aberta com o que foi digitado
    caixa.onblur = () => document.activeElement !== caixa && fechar(true);
    caixa.onkeydown = (e) => {
        e.stopPropagation();
        if (lista && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            lista.andar(e.key === 'ArrowDown' ? 1 : -1);
            return;
        }
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
            e.preventDefault();
            fechar(e.key !== 'Escape');
            (doRegistro ? grid.querySelector('.registro') : celula).focus();
        }
    };
    const minima = celula.style.minWidth;
    celula.style.minWidth = `${celula.offsetWidth}px`;
    celula.replaceChildren(caixa);
    if (escolhas) {
        caixa.placeholder = atual ?? 'NULL';
        caixa.setAttribute('aria-label', 'Procurar o registro relacionado');
        lista = listaDeEscolhas(celula, caixa, escolhas, atual, () => {
            fechar(true);
            (doRegistro ? grid.querySelector('.registro') : celula).focus();
        });
    }
    edicao.editando();
    caixa.focus();
    caixa.select();
}

/**
 * A lista que se abre sob a célula de uma chave estrangeira; o que se digita nela procura no banco.
 * escolhido() dá undefined enquanto a pessoa não apontou nada: sair assim não muda o valor.
 */
function listaDeEscolhas(celula, caixa, { aceitaNulo, buscar }, atual, confirmar) {
    const painel = criar('div', { className: 'escolhas' });
    painel.setAttribute('role', 'listbox');
    let itens = [];
    let marcado = -1;
    let mexeu = false;
    let pedido = 0;
    let espera = null;
    const posicionar = () => {
        const { left, top, bottom, width } = celula.getBoundingClientRect();
        painel.style.width = `${width}px`; // nunca mais larga que a célula
        const acima = bottom + painel.offsetHeight > innerHeight && top > painel.offsetHeight;
        painel.classList.toggle('acima', acima);
        Object.assign(painel.style, { left: `${left}px`, top: `${acima ? top - painel.offsetHeight : bottom}px` });
    };
    const marcar = (n) => {
        marcado = n;
        itens.forEach((item, k) => item.elemento?.setAttribute('aria-selected', String(k === n)));
        itens[n]?.elemento.scrollIntoView({ block: 'nearest' });
    };
    const mostrar = async () => {
        const meu = ++pedido;
        const resposta = await buscar(caixa.value).catch((e) => ({ erro: e.message }));
        if (meu !== pedido || !painel.isConnected) {
            return;
        }
        const { erro, opcoes = [], temMais } = resposta;
        itens = [...(aceitaNulo && caixa.value === '' ? [{ valor: null }] : []), ...opcoes.map(([valor, texto]) => ({ valor, texto }))];
        for (const item of itens) {
            item.elemento = criar('div', { className: 'escolha', title: item.texto ?? '' }, criar('b', { textContent: item.valor ?? 'NULL' }), criar('span', { textContent: item.texto ?? '' }));
            item.elemento.setAttribute('role', 'option');
            item.elemento.onclick = () => { mexeu = true; marcado = itens.indexOf(item); confirmar(); };
        }
        const nota = erro ?? (itens.length === 0 ? 'Nada encontrado' : temMais ? 'Digite para achar os demais' : '');
        painel.replaceChildren(...itens.map((item) => item.elemento), ...(nota ? [criar('p', { textContent: nota })] : []));
        // sem digitar, a marca fica no valor de agora; procurando, no primeiro achado
        marcar(caixa.value ? (itens.length > 0 ? 0 : -1) : itens.findIndex((item) => item.valor === atual));
        posicionar();
    };
    painel.onmousedown = (e) => e.preventDefault(); // o foco continua na caixa
    caixa.oninput = () => {
        mexeu = caixa.value !== '';
        itens = [];
        clearTimeout(espera);
        espera = setTimeout(mostrar, 200);
    };
    document.body.append(painel);
    addEventListener('scroll', posicionar, true);
    painel.replaceChildren(criar('p', { textContent: 'Lendo…' }));
    posicionar();
    mostrar();
    return {
        escolhido: () => (mexeu ? itens[marcado]?.valor : undefined),
        andar: (passo) => {
            mexeu = true;
            marcar(Math.min(Math.max(marcado + passo, 0), itens.length - 1));
        },
        fechar: () => {
            clearTimeout(espera);
            removeEventListener('scroll', posicionar, true);
            painel.remove();
        },
    };
}

/**
 * O registro da célula marcada, um campo por linha. O Tab alterna entre ele e a grade; o botão direito também abre.
 * A grade continua por baixo: é dela a marca, e por isso as setas da barra e a edição valem nos dois.
 */
function ligarRegistro(grid, { resultado, tabela, pular, edicao, escrever }) {
    const { colunas, linhas } = resultado;
    const corpo = tabela.tBodies[0];
    let registro = null;
    const marcada = () => corpo.querySelector('td.marcada');
    const lugar = () => [marcada()?.parentElement.sectionRowIndex ?? 0, (marcada()?.cellIndex ?? 1) - 1];
    const ir = (i, c) => corpo.rows[Math.min(Math.max(i, 0), corpo.rows.length - 1)]?.cells[Math.min(Math.max(c, 0), colunas.length - 1) + 1].click();
    const desenhar = () => {
        if (!registro || registro.querySelector('textarea')) {
            return;
        }
        if (corpo.rows.length === 0) {
            fechar();
            return;
        }
        const [i, c] = lugar();
        resultado.registro = [i, c]; // redesenhada a página, o registro volta
        // as células ficam as mesmas: trocadas no primeiro clique, o duplo clique se perderia
        if (!registro.tHead) {
            registro.append(criar('thead', {}, criar('tr', {}, criar('th', { textContent: 'Campo' }), criar('th'))),
                criar('tbody', {}, ...colunas.map((nome) => criar('tr', {}, criar('th', { textContent: nome }), criar('td')))));
        }
        registro.tHead.rows[0].cells[1].textContent = edicao?.nova(i) ? 'Linha nova' : `Linha #${pular + i + 1}`;
        [...registro.tBodies[0].rows].forEach((linha, n) => {
            const valor = linha.cells[1];
            Object.assign(valor.dataset, { i, c: n });
            valor.removeAttribute('title');
            valor.className = '';
            escrever(valor, i, n);
            valor.classList.toggle('mudada', Boolean(edicao?.mudada(i, n)));
            valor.classList.toggle('campo-atual', n === c);
        });
        registro.querySelector('.campo-atual').scrollIntoView({ block: 'nearest' });
    };
    const abrir = () => {
        marcada() || ir(0, 0);
        registro = criar('table', { className: 'registro', tabIndex: 0 });
        registro.setAttribute('aria-label', 'Registro');
        tabela.hidden = true;
        grid.append(registro);
        desenhar();
        registro.onclick = ({ target }) => {
            const campo = target.closest('tbody tr');
            campo && !target.closest('textarea') && ir(lugar()[0], campo.sectionRowIndex);
        };
        registro.ondblclick = ({ target }) => edicao && target.closest('td') && editarCelula(marcada(), edicao);
        registro.onkeydown = (e) => {
            const [i, c] = lugar();
            const passo = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
            if (passo) {
                e.preventDefault();
                ir(i + passo[0], c + passo[1]);
            } else if (edicao && (e.key === 'Enter' || e.key === 'F2')) {
                e.preventDefault();
                e.stopPropagation();
                editarCelula(marcada(), edicao);
            } else if (e.key === 'Escape' || (e.key === 'Tab' && !e.shiftKey)) {
                e.preventDefault();
                e.stopPropagation();
                fechar();
            }
        };
        registro.focus({ preventScroll: true });
    };
    const fechar = () => {
        registro.remove();
        registro = null;
        delete resultado.registro;
        tabela.hidden = false;
        marcada()?.focus();
    };
    tabela.aoMarcar = desenhar;
    grid.alternarRegistro = () => (registro ? fechar() : abrir());
    grid.campoDoRegistro = () => registro && (desenhar(), registro.querySelector('.campo-atual'));
    grid.oncontextmenu = (e) => {
        const celula = e.target.closest('tbody td');
        if (!celula || e.target.closest('textarea')) {
            return;
        }
        e.preventDefault();
        if (registro) {
            ir(lugar()[0], Number(celula.dataset.c));
        } else {
            celula.click();
        }
        abrirMenuEm(e.clientX, e.clientY, [registro ? opcao('Voltar à grade', 'tabela', fechar, 'Esc') : opcao('Ver o registro', 'lista', abrir, 'Tab')]);
    };
    if (resultado.registro) {
        const [i, c] = resultado.registro;
        ir(i, c);
        abrir();
    }
}

/** A coluna ou a linha escolhida fica toda destacada, também nas linhas que chegarem depois. */
function pintarEscolha(tabela) {
    const coluna = tabela.tHead.rows[0].querySelector('.escolhida')?.cellIndex;
    for (const linha of tabela.tBodies[0].rows) {
        const toda = linha.cells[0].classList.contains('escolhida');
        for (const celula of linha.cells) {
            celula.classList.toggle('da-coluna', celula.cellIndex === coluna);
            celula.classList.toggle('da-linha', toda && celula.tagName === 'TD');
        }
    }
    tabela.padroes?.forEach((_, c) => acertarLargura(tabela, c)); // as linhas que chegaram depois também
}

/** O resultado do SQL não diz os tipos: os primeiros valores dizem o bastante. */
function tipoDosValores(linhas, c) {
    const valores = linhas.slice(0, 50).map((l) => l[c]).filter((v) => v !== null && v !== undefined);
    const todos = (padrao) => valores.length > 0 && valores.every((v) => padrao.test(v));
    // o banco manda 150 e 50.01 na mesma coluna decimal: basta um ter casas
    const comCasas = todos(/^-?\d+(\.\d+)?$/) && valores.some((v) => v.includes('.'));
    return todos(/^-?\d{1,15}$/) ? 'int' : comCasas ? 'decimal' : todos(/^\d{4}-\d\d-\d\d$/) ? 'date' : todos(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/) ? 'datetime'
        : 'text';
}

/** Número vai à direita, para as casas se alinharem; booleano não conta. */
const ehNumero = (tipo) => /int|serial|dec|numeric|float|double|real|money/i.test(tipo) && !/interval|point|bool|tinyint\(1\)/i.test(tipo);

/** Em pixels, pelo tipo do campo; o nome no título sempre cabe. */
function larguraPadrao(nome, tipo) {
    const t = String(tipo).toLowerCase();
    const tamanho = Number(t.match(/char[^(]*\((\d+)\)/)?.[1]);
    const peloTipo = /bool|^bit|tinyint\(1\)/.test(t) ? 80
        : /uuid|uniqueidentifier/.test(t) ? 280
        : /datetime|timestamp(?!.*rowversion)/.test(t) ? 170
        : /^date/.test(t) ? 110
        : /^time/.test(t) ? 90
        : /int|serial/.test(t) && !/interval|point/.test(t) ? 80
        : /dec|numeric|float|double|real|money/.test(t) ? 110
        : tamanho ? Math.min(Math.max(Math.round(tamanho * 7.3) + 22, 80), 300)
        : /json|text|clob|xml|char/.test(t) ? 300
        : 150;
    return Math.min(Math.max(peloTipo, Math.round(nome.length * 7.3) + 36), 340);
}

/** A largura escolhida para a coluna; sem escolha, a do tipo. */
function acertarLargura(tabela, c) {
    const largura = `${tabela.larguras.get(c) ?? tabela.padroes[c]}px`;
    for (const linha of tabela.rows) {
        const celula = linha.cells[c + 1];
        if (celula) {
            Object.assign(celula.style, { width: largura, minWidth: largura, maxWidth: largura });
            celula.classList.toggle('numero', tabela.numeros[c]);
        }
    }
    tabela.medir?.();
}

/** A borda direita do título: arrastar muda a largura, duplo clique volta à do tipo. */
function alcaDaColuna(th, c, larguras) {
    const alca = criar('span', { className: 'alca' });
    alca.onclick = (e) => e.stopPropagation(); // nem escolhe nem ordena a coluna
    alca.ondblclick = (e) => {
        e.stopPropagation();
        larguras.delete(c);
        acertarLargura(th.closest('table'), c);
    };
    alca.onpointerdown = (e) => {
        e.preventDefault();
        const [inicio, largura] = [e.clientX, th.offsetWidth];
        alca.setPointerCapture(e.pointerId);
        const dica = criar('div', { className: 'dica-da-largura' });
        const mostrar = ({ clientX, clientY }) => {
            dica.textContent = `${th.offsetWidth} px`;
            Object.assign(dica.style, { left: `${clientX + 12}px`, top: `${clientY + 14}px` });
        };
        document.body.append(dica);
        mostrar(e);
        alca.onpointermove = (movimento) => {
            larguras.set(c, Math.max(40, Math.round(largura + movimento.clientX - inicio)));
            acertarLargura(th.closest('table'), c);
            mostrar(movimento);
        };
        alca.onlostpointercapture = () => {
            alca.onpointermove = null;
            dica.remove();
        };
    };
    return alca;
}

/** Texto com tabulação ou quebra vai entre aspas, para colar na planilha sem desalinhar. */
const paraColar = (valor) => (/[\t\n\r"]/.test(valor ?? '') ? `"${valor.replaceAll('"', '""')}"` : valor ?? '');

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
        marcada?.classList.remove('marcada');
        marcada && (marcada.tabIndex = -1);
        primeira.tabIndex = -1;
        marcada = target;
        marcada.classList.add('marcada');
        marcada.tabIndex = 0;
        destacar();
    };
    // Shift estende um bloco a partir da célula marcada
    let fim = null; // [linha, cellIndex] da outra ponta
    const pintarBloco = () => {
        const [i, c] = marcada ? [marcada.parentElement.sectionRowIndex, marcada.cellIndex] : [0, 0];
        for (const linha of tabela.tBodies[0].rows) {
            const n = linha.sectionRowIndex;
            for (const celula of linha.cells) {
                const dentro = fim && celula.tagName === 'TD' && n >= Math.min(i, fim[0]) && n <= Math.max(i, fim[0])
                    && celula.cellIndex >= Math.min(c, fim[1]) && celula.cellIndex <= Math.max(c, fim[1]);
                celula.classList.toggle('no-bloco', Boolean(dentro));
            }
        }
    };
    const estender = (linha, coluna) => {
        destacar();
        fim = [linha, coluna];
        pintarBloco();
    };
    // o canto (ou Ctrl+A): todas as células que estão na grade
    const selecionarTudo = () => {
        const todas = tabela.tBodies[0].rows;
        if (todas.length === 0) {
            return;
        }
        marcar(todas[0].cells[1]);
        estender(todas.length - 1, todas[0].cells.length - 1);
        marcada.focus({ preventScroll: true });
    };
    const canto = tabela.tHead.rows[0].cells[0];
    canto.className = 'canto';
    canto.title = 'Selecionar tudo (Ctrl+A)';
    // o bloco, a linha, a coluna ou só a célula: o que o Ctrl+C leva
    const escolhidas = () => {
        const linhasDaTela = [...tabela.tBodies[0].rows];
        const marcadas = linhasDaTela.map((l) => [...l.cells].filter((c) => c.matches('.no-bloco, .da-linha, .da-coluna'))).filter((l) => l.length > 0);
        return marcadas.length > 0 ? marcadas : marcada ? [[marcada]] : [];
    };
    const copiar = () => {
        const valorDe = (celula) => {
            const [i, c] = [celula.parentElement.sectionRowIndex, celula.cellIndex - 1];
            return (edicao ? edicao.valor(i, c) : linhas[i][c]) ?? '';
        };
        const bloco = escolhidas();
        const uma = bloco.length === 1 && bloco[0].length === 1;
        const texto = uma ? valorDe(bloco[0][0]) : bloco.map((l) => l.map((celula) => paraColar(valorDe(celula))).join('\t')).join('\r\n');
        tentar(() => navigator.clipboard.writeText(texto));
    };
    // os títulos da célula marcada, e a coluna ou a linha escolhida por cima
    const destacar = (escolhido = null) => {
        fim = null;
        pintarBloco();
        tabela.querySelectorAll('.do-marcado, .escolhida').forEach((c) => c.classList.remove('do-marcado', 'escolhida'));
        if (marcada) {
            tabela.tHead.rows[0].cells[marcada.cellIndex].classList.add('do-marcado');
            marcada.parentElement.cells[0].classList.add('do-marcado');
        }
        escolhido?.classList.add('do-marcado', 'escolhida');
        pintarEscolha(tabela);
        tabela.aoMarcar?.();
        marcada && tabela.aoAndar?.(marcada.parentElement.sectionRowIndex);
    };
    // o focus() sozinho traz a célula para o meio, pulando várias linhas: rola só o que falta para ela aparecer
    const ir = (celula) => {
        marcar(celula);
        celula.focus({ preventScroll: true });
        celula.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    tabela.onfocusin = ({ target }) => marcar(target); // quem chega com o Tab
    // o título escolhe a coluna sem tirar a marca da célula; o número escolhe a linha e leva a marca para ela
    const escolher = (th) => {
        if (th.parentElement.parentElement.tagName === 'TBODY') {
            marcar(th.parentElement.cells[marcada?.cellIndex ?? 1]);
        }
        destacar(th);
        marcada?.focus({ preventScroll: true });
    };
    tabela.onmousedown = (e) => { e.shiftKey && e.preventDefault(); }; // sem seleção de texto ao estender
    tabela.onclick = ({ target, shiftKey }) => {
        if (shiftKey && marcada && target.closest('tbody')) {
            const linha = target.parentElement.sectionRowIndex;
            // no número da linha, vão as linhas inteiras
            if (target.tagName === 'TH') {
                const ancora = marcada.parentElement;
                marcar(ancora.cells[1]);
                estender(linha, ancora.cells.length - 1);
            } else {
                estender(linha, target.cellIndex);
            }
            marcada.focus({ preventScroll: true });
            return;
        }
        if (target.tagName === 'TD') {
            ir(target);
            destacar(); // clicar na célula solta o que estava escolhido, mesmo que já fosse a marcada
        } else if (target.tagName === 'TH' && target.cellIndex > 0 || target.tagName === 'TH' && target.closest('tbody')) {
            escolher(target);
        } else if (target === canto) {
            selecionarTudo();
        }
    };
    tabela.ondblclick = ({ target }) => edicao && target.tagName === 'TD' && editarCelula(target, edicao);
    tabela.onkeydown = (e) => {
        if (e.ctrlKey && e.code === 'KeyC' && e.target.tagName !== 'TEXTAREA') {
            e.preventDefault();
            copiar();
            return;
        }
        if (e.ctrlKey && e.code === 'KeyA' && e.target.tagName !== 'TEXTAREA') {
            e.preventDefault();
            selecionarTudo();
            return;
        }
        if (e.target !== marcada) {
            return;
        }
        if (e.key === 'Tab' && !e.shiftKey) { // Shift+Tab continua saindo da grade
            e.preventDefault();
            e.stopPropagation();
            tabela.parentElement.alternarRegistro();
            return;
        }
        const passo = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
        if (e.shiftKey && passo) {
            e.preventDefault();
            const [i, c] = fim ?? [marcada.parentElement.sectionRowIndex, marcada.cellIndex];
            const linha = Math.min(Math.max(i + passo[0], 0), tabela.tBodies[0].rows.length - 1);
            const coluna = Math.min(Math.max(c + passo[1], 1), marcada.parentElement.cells.length - 1);
            estender(linha, coluna);
            tabela.tBodies[0].rows[linha].cells[coluna].scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
            marcada.closest('table').escrever(marcada, i, c);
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
    resultadosDoSql.delete(aba.chave);
    editorDaConsulta?.getModel() === aba.modelo && editorDaConsulta?.setModel(null);
    aba.modelo?.dispose();
    editorDoFiltro?.getModel() === aba.modeloDoFiltro && editorDoFiltro?.setModel(null);
    aba.modeloDoFiltro?.dispose();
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
        guides: { indentation: false }, // sem os riscos dos TABs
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
    if (porGravarNoResultado(aba.chave)) {
        recado('Salve ou cancele as mudanças antes de executar de novo.');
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
    const resposta = await ponte.rodarSql(id, base, sql, chave, tamanhoDaPagina()).catch((e) => ({ erro: e.message }));
    resposta && !resposta.erro && await prepararResultados(resposta, sql, alvoDoSql(chave, base, aba.salvo, id));
    /\b(create|alter|drop|rename)\b/i.test(sql) && esquecerSugestoes(id); // as tabelas podem ter mudado
    resposta === null && !antes ? resultadosDoSql.delete(chave) : resultadosDoSql.set(chave, resposta ?? antes); // null: a pessoa desistiu
    sqlAberto && chaveDoSql() === chave && desenharSql();
}

// ---------- Filtro e navegação no resultado do SQL ----------

const semComentarios = (sql) => sql.replace(/('(?:[^'\\]|''|\\.)*')|--[^\n]*|\/\*[^]*?\*\//g, (_, texto) => texto ?? ' ').trim().replace(/;\s*$/, '').trim();
const foraDeTexto = (sql) => sql.replace(/'(?:[^'\\]|''|\\.)*'|"[^"]*"|`[^`]*`/g, "''");
const ehUmaConsulta = (sql) => /^select\b/i.test(semComentarios(sql)) && !foraDeTexto(semComentarios(sql)).includes(';');

/** O SELECT por dentro e a condição por fora: vale para qualquer consulta, e as colunas continuam as mesmas. */
function comFiltro(id, { sql, filtro }) {
    if (!filtro) {
        return sql;
    }
    let dentro = semComentarios(sql);
    let ordem = '';
    if (conexaoDe(id)?.banco === 'sqlserver') { // lá o ORDER BY não pode ficar por dentro
        const achada = dentro.match(/\border\s+by\b[^()']*$/i);
        if (achada && !/\boffset\b/i.test(achada[0])) {
            [dentro, ordem] = [dentro.slice(0, achada.index), `\n${achada[0]}`];
        }
    }
    return `SELECT * FROM (\n${dentro}\n) AS filtrado WHERE (${filtro}\n)${ordem}`;
}

/** Os comandos do script, na ordem: o i-ésimo é o do i-ésimo resultado. */
function comandosDoScript(sql) {
    const partes = sql.match(/(?:'(?:[^'\\]|''|\\.)*'|"[^"]*"|`[^`]*`|--[^\n]*|\/\*[^]*?\*\/|[^;'"`\-/]|[-/])+/g) ?? [];
    return partes.map((parte) => parte.trim()).filter((parte) => semComentarios(parte) !== '');
}

/** Cada SELECT ganha o seu filtro, o seu ← → e, sendo de uma tabela, a edição e as chaves. */
async function prepararResultados(resposta, sql, alvo) {
    const comandos = comandosDoScript(sql);
    const pares = comandos.length === resposta.resultados?.length ? resposta.resultados : [];
    for (const [qual, r] of pares.entries()) {
        if (r.linhas && ehUmaConsulta(comandos[qual])) {
            await prepararResultado(r, { alvo, qual, vista: { sql: comandos[qual], filtro: '', base: alvo.base }, guardado: { aba: alvo.chave, qual } }).catch(() => {});
        }
    }
}

async function prepararResultado(r, { alvo, qual, vista, guardado, antes = [], depois = [] }) {
    Object.assign(r, { vista, guardado, antes, depois });
    await tornarEditavel(r, { id: alvo.id, base: vista.base, de: vista.sql, alvo, qual });
    r.estado ??= { resposta: r, mudancas: new Map(), excluidas: new Set(), novas: [], edicao: null };
    r.estado.reler ??= () => relerResultado(alvo, qual, r);
}

/** O comando deste resultado, só ele, guardado à parte dos outros. */
async function executarDoResultado(alvo, qual, vista) {
    const aba = `${alvo.chave}#${qual}`;
    const resposta = await ponte.rodarSql(alvo.id, vista.base, comFiltro(alvo.id, vista), aba, tamanhoDaPagina());
    const lido = resposta?.resultados?.[0];
    return lido?.linhas ? { lido, guardado: { aba, qual: 0 } } : null;
}

/** Depois de gravar (ou no Atualizar): o mesmo comando de novo, até onde já se estava. */
async function relerResultado(alvo, qual, r) {
    const { lido, guardado } = await executarDoResultado(alvo, qual, r.vista) ?? {};
    if (!lido) {
        return;
    }
    r.guardado = guardado;
    if (r.ordem) {
        Object.assign(lido, await ponte.ordenarResultado(guardado.aba, 0, r.ordem.c, r.ordem.desc, tamanhoDaPagina()));
    }
    while (lido.temMais && lido.linhas.length < r.linhas.length) {
        await juntarMais(lido, () => ponte.maisDoResultado(guardado.aba, 0, lido.linhas.length, tamanhoDaPagina()));
    }
    r.linhas.splice(0, r.linhas.length, ...lido.linhas);
    r.temMais = lido.temMais;
    r.total = lido.total;
    r.grid.sincronizar();
}

/** Troca o que a aba de resultado mostra. Se o comando falha, fica o que estava. @returns {Promise<boolean>} */
async function irParaVista(alvo, qual, vista, antes, depois) {
    const resposta = resultadosDoSql.get(alvo.chave);
    if (resposta.ocupado || porGravarNoResultado(alvo.chave)) {
        resposta.ocupado || recado('Salve ou cancele as mudanças antes de sair do resultado.');
        return false;
    }
    resposta.ocupado = true;
    try {
        const { lido, guardado } = await executarDoResultado(alvo, qual, vista) ?? {};
        if (!lido || resultadosDoSql.get(alvo.chave) !== resposta) {
            return false;
        }
        await prepararResultado(lido, { alvo, qual, vista, guardado, antes, depois });
        resposta.resultados[qual] = lido;
        alvo.ativo() && alvo.desenhar();
        return true;
    } catch (e) {
        recado(e.message);
        return false;
    } finally {
        resposta.ocupado = false;
    }
}

const resultadoAVista = (alvo) => {
    const resposta = resultadosDoSql.get(alvo.chave);
    const qual = resposta?.qual ?? 0;
    return { qual, r: resposta?.resultados?.[qual] };
};

async function filtrarResultado(alvo, texto) {
    const { qual, r } = resultadoAVista(alvo);
    const filtro = texto.trim();
    if (!r?.vista) {
        return;
    }
    if (foraDeTexto(filtro).includes(';')) {
        recado('O filtro é uma condição só, sem ";".');
        return;
    }
    const antes = filtro === r.vista.filtro ? r.antes : [...r.antes, r.vista];
    await irParaVista(alvo, qual, { ...r.vista, filtro }, antes, filtro === r.vista.filtro ? r.depois : []);
}

/** A chave estrangeira troca o resultado desta aba pela linha apontada. */
async function seguirNoResultado(alvo, qual, base, tabela, filtro) {
    const r = resultadosDoSql.get(alvo.chave)?.resultados?.[qual];
    const sql = await ponte.sqlDaTabela(alvo.id, base, tabela);
    await irParaVista(alvo, qual, { sql, filtro, base }, [...r.antes, r.vista], []);
}

async function andarNoResultado(alvo, sentido) {
    const { qual, r } = resultadoAVista(alvo);
    const de = sentido < 0 ? r.antes : r.depois;
    if (de.length === 0) {
        return;
    }
    const resto = de.slice(0, -1);
    await irParaVista(alvo, qual, de.at(-1), sentido < 0 ? resto : [...r.antes, r.vista], sentido < 0 ? [...r.depois, r.vista] : resto);
}

/** O campo de filtro dentro da aba de resultado. O mesmo é reaproveitado a cada desenho. */
function barraDoFiltro(alvo, r) {
    let barra = filtrosDosResultados.get(alvo.painel);
    if (!barra) {
        const botao = (qual, desenho, title) => {
            const b = criar('button', { id: `${alvo.prefixo}-${qual}`, type: 'button', className: 'icone', title }, icone(desenho));
            b.setAttribute('aria-label', title);
            return b;
        };
        const onde = criar('div', { id: `${alvo.prefixo}-onde-filtro`, className: 'onde-filtro' });
        const botoes = [botao('filtrar', 'rodar', 'Aplicar o filtro (Enter)'), botao('limpar', 'fechar', 'Limpar o filtro'),
            botao('voltar', 'paraTras', 'Voltar'), botao('avancar', 'paraFrente', 'Avançar')];
        const traco = criar('span', { className: 'barra-vertical' });
        barra = { elemento: criar('div', { id: `${alvo.prefixo}-filtro`, className: 'filtro-rapido do-resultado' }, onde, ...botoes.slice(0, 2), traco, ...botoes.slice(2)), botoes };
        filtrosDosResultados.set(alvo.painel, barra);
        barra.editor = criarEditorDoFiltro(onde, (texto) => filtrarResultado(barra.alvo, texto), () => resultadoAVista(barra.alvo).r?.vista?.filtro ?? '');
        barra.editor.setModel(monaco.editor.createModel('', 'sql'));
        const [filtrar, limpar, voltar, avancar] = botoes;
        filtrar.onclick = () => tentar(() => filtrarResultado(barra.alvo, barra.editor.getValue()));
        limpar.onclick = () => tentar(() => filtrarResultado(barra.alvo, ''));
        voltar.onclick = () => tentar(() => andarNoResultado(barra.alvo, -1));
        avancar.onclick = () => tentar(() => andarNoResultado(barra.alvo, 1));
    }
    barra.alvo = alvo;
    const [, limpar, voltar, avancar] = barra.botoes;
    barra.editor.getValue() !== r.vista.filtro && barra.editor.setValue(r.vista.filtro);
    limpar.hidden = !r.vista.filtro;
    voltar.disabled = r.antes.length === 0;
    avancar.disabled = r.depois.length === 0;
    return barra.elemento;
}

/** Para as sugestões: de que banco e de que SELECT é o campo de filtro de um resultado. */
function abaDoFiltroDoResultado(modelo) {
    const barra = [...filtrosDosResultados.values()].find((b) => b.editor.getModel() === modelo);
    const vista = barra && resultadoAVista(barra.alvo).r?.vista;
    return vista && { id: barra.alvo.id, base: vista.base, vista, modeloDoFiltro: modelo };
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
    const dono = gridAVista(chaveDoSql())?.estado;
    mostrarAviso('sql', dono?.aviso, rodando ? 'Executando…' : dono?.ocupado);
    const aviso = rodando ? 'Executando…' : erro ?? (cancelado ? 'Comando cancelado.' : tempo === undefined ? 'O resultado aparece aqui. Execute com o botão, com Alt+X ou com Ctrl+Enter.' : resultados.length === 0 ? `Feito em ${tempo} ms.` : '');
    $('sql-resultado').replaceChildren(...(aviso ? [criar('p', { className: erro ? 'com-erro' : '', textContent: aviso })] : abasDoResultado(alvoDoSql())));
}

/** Onde o resultado está sendo mostrado: a página do SQL ou a da tabela. */
function alvoDoSql(chave = sqlAberto.chave, base = sqlAberto.base, salvo = sqlAberto.salvo, id = sqlAberto.id) {
    return { chave, id, base, prefixo: 'sql', painel: 'sql-resultado', nome: salvo?.titulo ?? (base || 'resultado'), desenhar: desenharSql, ativo: () => sqlAberto?.chave === chave };
}

// Um SELECT de uma tabela só, com a chave junto, é editável como a própria tabela.

/** @returns {?string} a tabela de um SELECT sem junção, agrupamento nem coluna calculada ou renomeada */
function tabelaDoSelect(sql) {
    const limpo = sql.replace(/--[^\n]*|\/\*[^]*?\*\//g, ' ').trim().replace(/;$/, '').trim();
    const semTexto = limpo.replace(/'(?:[^'\\]|''|\\.)*'/g, "''");
    if (/;|\b(join|union|group|having|distinct|intersect|except)\b/i.test(semTexto) || semTexto.match(/\bselect\b/gi)?.length !== 1) {
        return null;
    }
    const nome = '(?:`[^`]+`|"[^"]+"|\\[[^\\]]+\\]|[\\p{L}_][\\p{L}\\p{N}_$]*)';
    const molde = new RegExp(`^select\\s+(?:top\\s+\\d+\\s+)?(?:\\*|${nome}(?:\\s*,\\s*${nome})*)\\s+from\\s+(${nome}(?:\\.${nome}){0,2})(?=\\s*$|\\s+(?:where|order|limit|offset|fetch)\\b)`, 'iu');
    return limpo.match(molde)?.[1].replace(/[`"[\]]/g, '') ?? null;
}

/** Se der, pendura no resultado o que o Grid precisa para editar e seguir chaves. Sem isso ele fica só de leitura. */
async function tornarEditavel(r, { id, base, de, alvo, qual }) {
    const nome = tabelaDoSelect(de);
    if (!nome) {
        return;
    }
    const apontada = await tabelaApontada({ id, base }, nome, true);
    if (apontada?.tabela.tipo !== 'tabela') {
        return;
    }
    const [colunas, estrangeiras] = await Promise.all([ponte.colunasDaTabela(id, apontada.base, apontada.tabela),
        ponte.estrangeirasDaTabela(id, apontada.base, apontada.tabela).catch(() => [])]);
    const estado = { id, base: apontada.base, tabela: apontada.tabela, resposta: r, deSql: true, seguir: (outra, tabela, filtro) => seguirNoResultado(alvo, qual, outra, tabela, filtro), mudancas: new Map(), excluidas: new Set(), novas: [],
        tipos: new Map(colunas.map((coluna) => [coluna.nome, coluna.tipo])) };
    estado.edicao = edicaoDe(estado, r, colunas);
    r.ligacao = ligacoesDe(estado, r, estrangeiras);
    r.tipos = estado.tipos;
    r.estado = estado;
    if (!estado.edicao) {
        return; // sem a chave no SELECT, só se segue a estrangeira
    }
    r.opcoes = opcoesDe(estado, r, estrangeiras, colunas);
}

/** O Grid de um resultado do SQL: os dados são os que o comando trouxe. */
function gridDoResultado(alvo, r) {
    const estado = r.estado ??= { resposta: r, mudancas: new Map(), excluidas: new Set(), novas: [], edicao: null };
    const aVista = () => alvo.ativo() && gridAVista(alvo.chave) === r.grid;
    return r.grid = new Grid(estado, {
        prefixo: alvo.prefixo,
        painel: alvo.painel,
        ativo: aVista,
        redesenhar: alvo.desenhar,
        resumo: () => resumoDoResultado(r),
        // o Mostrar SQL fica dentro da página da tabela, e usa o cabeçalho dela
        mostrarAviso: () => aVista() && (alvo.prefixo === 'sql' ? mostrarAviso('sql', estado.aviso, estado.ocupado) : mostrarAvisoDaTabela()),
        reler: estado.reler,
    });
}

const gridAVista = (chave) => {
    const resposta = resultadosDoSql.get(chave);
    return resposta?.resultados?.[resposta.qual ?? 0]?.grid;
};

const porGravarNoResultado = (chave) => Boolean(resultadosDoSql.get(chave)?.resultados?.some((r) => r.estado && pendentes(r.estado) > 0));

/** Uma aba para cada resultado; embaixo da listagem, a exportação dela. */
function abasDoResultado(alvo) {
    const resposta = resultadosDoSql.get(alvo.chave);
    const { resultados, tempo } = resposta;
    const qual = resposta.qual ?? 0;
    const r = resultados[qual];
    const abas = criar('div', { className: 'abas-do-resultado' }, ...resultados.map((_, i) => {
        const aba = criar('button', { textContent: `Resultado ${i + 1}`, onclick: () => { resposta.qual = i; alvo.desenhar(); } });
        aba.setAttribute('role', 'tab');
        aba.setAttribute('aria-selected', i === qual);
        return aba;
    }));
    abas.setAttribute('role', 'tablist');
    const grid = r.grid ?? gridDoResultado(alvo, r);
    const { estado } = grid;
    // os botões e o aviso acertam depois de estarem na página
    queueMicrotask(() => { grid.acertar(); grid.tela.mostrarAviso(); });
    return [abas, ...(r.vista ? [barraDoFiltro(alvo, r)] : []), ...painelDaGrade({ edicao: estado.edicao, tipos: r.tipos, nome: alvo.prefixo, resultado: r, resumo: resumoDoResultado(r), tempo: `${tempo} ms`, avancar: () => tentar(() => avancarResultado(alvo, qual)),
        larguras: r.larguras ??= new Map(), ordem: r.ordem, ordenar: (c) => tentar(() => ordenarResultado(alvo, qual, c)), exportar: (formato) => exportarResultado(alvo, qual, formato), acoes: grid.usar({
            ...(estado.reler ? { atualizar: () => tentar(estado.reler) } : {}),
            ...alvo.acoes,
            ...(r.colunas ? {
                tamanho: (quantas) => tentar(() => paginarResultado(alvo, qual, quantas)),
                contar: () => { estado.total = r.total ?? r.linhas.length; grid.acertar(); },
            } : {}),
            ...(estado.edicao ? grid.acoes() : {}),
        }) })];
}

/** Outro tamanho de página: corta de novo o resultado guardado, sem executar o SQL. */
async function paginarResultado(alvo, qual, quantas) {
    if (porGravarNoResultado(alvo.chave)) {
        recado('Salve ou cancele as mudanças antes de mudar a página.');
        return;
    }
    localStorage.setItem('linhas-por-pagina', quantas);
    const resposta = resultadosDoSql.get(alvo.chave);
    const r = resposta.resultados[qual];
    const de = r.guardado ?? { aba: alvo.chave, qual };
    const { linhas, temMais } = await ponte.maisDoResultado(de.aba, de.qual, 0, quantas);
    if (resultadosDoSql.get(alvo.chave) !== resposta) {
        return;
    }
    r.linhas.splice(0, r.linhas.length, ...linhas); // a mesma lista: a edição aponta para ela
    r.temMais = temMais;
    alvo.ativo() && alvo.desenhar();
}

/** Ordena o resultado inteiro que ficou guardado, sem executar o SQL de novo. */
async function ordenarResultado(alvo, qual, c) {
    const resposta = resultadosDoSql.get(alvo.chave);
    const r = resposta.resultados[qual];
    if (porGravarNoResultado(alvo.chave)) {
        recado('Salve ou cancele as mudanças antes de ordenar.');
        return;
    }
    const desc = r.ordem?.c === c && !r.ordem.desc;
    const de = r.guardado ?? { aba: alvo.chave, qual };
    const { linhas, temMais } = await ponte.ordenarResultado(de.aba, de.qual, c, desc, tamanhoDaPagina());
    if (resultadosDoSql.get(alvo.chave) !== resposta) {
        return;
    }
    r.linhas.splice(0, r.linhas.length, ...linhas); // a mesma lista: a edição aponta para ela
    Object.assign(r, { temMais, ordem: { c, desc } });
    if (alvo.ativo() && (resposta.qual ?? 0) === qual) {
        const lado = $(alvo.painel).querySelector('.listagem').scrollLeft;
        const onde = celulaMarcada(alvo.painel);
        alvo.desenhar();
        $(alvo.painel).querySelector('.listagem').scrollLeft = lado;
        escolherColuna(alvo.painel, c, onde);
    }
}

/** Como na tabela: chegou ao fim do resultado, entram as próximas linhas dele. */
async function avancarResultado(alvo, qual) {
    const resposta = resultadosDoSql.get(alvo.chave);
    const r = resposta?.resultados?.[qual];
    if (!r?.linhas || r.estado?.novas.length > 0 || !await juntarMais(r, () => ponte.maisDoResultado(r.guardado?.aba ?? alvo.chave, r.guardado?.qual ?? qual, r.linhas.length, tamanhoDaPagina()))) {
        return;
    }
    if (alvo.ativo() && resultadosDoSql.get(alvo.chave) === resposta && (resposta.qual ?? 0) === qual) {
        $(alvo.painel).querySelector('.grade').completar();
        $(`${alvo.prefixo}-quais`).textContent = resumoDoResultado(r);
    }
}

function exportarResultado({ chave, nome }, qual, formato) {
    const { resultados } = resultadosDoSql.get(chave);
    const varios = resultados.length > 1;
    const de = resultados[qual].guardado ?? { aba: chave, qual };
    return gridAVista(chave).exportar(formato, (opcoes) => ponte.exportarResultado(de.aba, de.qual, formato, `${nome}${varios ? ` ${qual + 1}` : ''}`, opcoes));
}

const emLinhas = (n) => (n === 1 ? '1 linha' : `${n.toLocaleString('pt-BR')} linhas`);
// cabendo tudo, diz quantas são; em pedaços, quais estão na tela, como a tabela
const resumoDoResultado = ({ colunas, linhas, total, afetadas }) => (!colunas ? `Feito: ${emLinhas(afetadas)} com mudança`
    : total > linhas.length ? `${resumoDaTabela({ linhas })} de ${total.toLocaleString('pt-BR')}` : emLinhas(total));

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
        icone('sql'),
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
    ...abasDosDiagramas(),
    ...abasDosGerados(),
    ...(salvosAbertos ? [{ id: 'salvos-pagina', nome: 'Scripts SQL', desenho: 'sql', mostrar: () => mostrarSalvos(), fechar: fecharSalvos }] : []),
    // as abas de SQL dividem a mesma página: só a que está no editor responde por ela
    ...[...sqlsAbertos.values()].map((a) => ({ id: a === sqlAberto ? 'sql-pagina' : a.chave, nome: a.salvo || a.novo ? tituloDaAba(a) : `SQL · ${a.base || conexaoDe(a.id)?.nome}`, suja: scriptPorSalvar(a),
        desenho: 'sql', mostrar: () => ativarSql(a), fechar: () => pedirFechoDoSql(a) })),
];

/** A altura do editor SQL, puxada pela divisória; sem escolha, fica a de sempre. O resultado fica com o resto. */
function medirEditorDoSql(altura) {
    const maxima = $('sql-pagina').clientHeight - 200; // o resultado não some
    const escolhida = Math.round(Math.max(60, maxima > 60 ? Math.min(altura, maxima) : altura));
    $('sql-texto').style.flex = `0 0 ${escolhida}px`;
    return escolhida;
}

function ligarDivisorDoSql() {
    const divisor = $('divisor-sql');
    const guardar = (altura) => localStorage.setItem('altura-do-sql', medirEditorDoSql(altura));
    const guardada = Number(localStorage.getItem('altura-do-sql'));
    guardada && ($('sql-texto').style.flex = `0 0 ${guardada}px`);
    arrastar(divisor, (e) => guardar(e.clientY - $('sql-texto').getBoundingClientRect().top));
    divisor.onkeydown = (e) => {
        const passo = { ArrowUp: -20, ArrowDown: 20 }[e.key];
        passo && (e.preventDefault(), guardar($('sql-texto').offsetHeight + passo));
    };
    divisor.ondblclick = () => { localStorage.removeItem('altura-do-sql'); $('sql-texto').style.flex = ''; };
}

/** No rodapé, onde está a célula escolhida do Grid à vista: [linha, coluna], como os números da grade. */
function mostrarCelula() {
    const aVista = (seletor) => [...$('area').querySelectorAll(seletor)].find((c) => c.offsetParent);
    const campo = aVista('.registro td.campo-atual'); // com o registro aberto, a escolha é lá
    const celula = campo ?? aVista('.grade td.marcada');
    const onde = !celula ? null : campo ? [Number(campo.dataset.i) + 1, Number(campo.dataset.c) + 1] : [celula.parentElement.cells[0].textContent, celula.cellIndex];
    const texto = onde ? `Célula [${onde.join(', ')}]` : '';
    $('celula').textContent !== texto && ($('celula').textContent = texto);
}

function ligarBancos() {
    ligarDivisorDoSql();
    // marcar, trocar de aba ou redesenhar: tudo passa por uma mudança na área
    new MutationObserver(mostrarCelula).observe($('area'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    ligarDiagrama();
    ligarGerados();
    $('bancos-nova').onclick = $('bancos-primeira').onclick = () => abrirFichaDaConexao();
    $('bancos-pasta').onclick = () => nomearPasta({});
    // $('bancos-docker').onclick = () => tentar(trazerDoDocker); // o botão está comentado no index.html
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
    // F2 edita a célula marcada mesmo com o foco fora dela, como depois de um clique na barra
    window.addEventListener('keydown', (e) => {
        const daqui = e.target === document.body || e.target.closest?.('#tabela-pagina') && !e.target.closest('input, textarea, .grade');
        const celula = e.key === 'F2' && daqui && !$('tabela-pagina').hidden && !$('confirmacao').open && $('tabela-dados').querySelector('td.marcada');
        if (e.key === 'Tab' && !e.shiftKey && e.target === document.body && !$('tabela-pagina').hidden && $('tabela-dados').querySelector('td.marcada')) {
            e.preventDefault();
            $('tabela-dados').querySelector('.grade').alternarRegistro();
            return;
        }
        if (celula && tabelaAberta.edicao && !emResultado(tabelaAberta)) {
            e.preventDefault();
            editarCelula(celula, tabelaAberta.edicao);
        }
    });
    $('tabela-dados').addEventListener('scroll', (e) => { tabelaAberta && !emResultado(tabelaAberta) && (tabelaAberta.rolagem = [e.target.scrollLeft, e.target.scrollTop]); }, true);
    $('tabela-mostrar-sql').onclick = () => tentar(() => mostrarConsulta(tabelaAberta));
    $('tabela-filtrar').onclick = () => tentar(() => (tabelaAberta.consulta ? rodarConsulta(tabelaAberta) : filtrarTabela(tabelaAberta, editorDoFiltro.getValue())));
    $('tabela-voltar').onclick = () => tentar(() => andarNoHistorico(tabelaAberta, tabelaAberta.antes, tabelaAberta.depois));
    $('tabela-avancar').onclick = () => tentar(() => andarNoHistorico(tabelaAberta, tabelaAberta.depois, tabelaAberta.antes));
    $('tabela-limpar').onclick = () => tentar(() => {
        if (tabelaAberta.consulta) {
            return fecharConsulta(tabelaAberta);
        }
        escreverNoFiltro(tabelaAberta, '');
        return filtrarTabela(tabelaAberta, '');
    });
    $('tabela-consulta').addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' && e.ctrlKey) || (e.code === 'KeyX' && e.altKey && !e.ctrlKey)) {
            e.preventDefault();
            e.stopPropagation();
            tentar(() => rodarConsulta(tabelaAberta));
        }
    }, true);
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
