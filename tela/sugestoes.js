'use strict';
/* global ponte, monaco, conexaoDe, sqlsAbertos, tabelasAbertas, chaveDoNo */
/* global abaDoFiltroDoResultado */
/* exported ligarSugestoesDoSql, esquecerSugestoes */

// Sugestões e assinaturas do editor SQL da ferramenta Bancos de dados, com o que o banco conectado tem.

const PALAVRAS_DO_SQL = {
    comum: 'SELECT FROM WHERE AND OR NOT IN IS NULL LIKE BETWEEN EXISTS AS DISTINCT ORDER BY GROUP HAVING ASC DESC JOIN LEFT RIGHT INNER OUTER CROSS ON UNION ALL INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW INDEX PRIMARY KEY FOREIGN REFERENCES DEFAULT CASE WHEN THEN ELSE END WITH BEGIN COMMIT ROLLBACK',
    mysql: 'LIMIT OFFSET SHOW DESCRIBE EXPLAIN USE REPLACE IGNORE DUPLICATE AUTO_INCREMENT REGEXP CALL TRUNCATE',
    postgres: 'LIMIT OFFSET ILIKE RETURNING CONFLICT DO NOTHING EXPLAIN ANALYZE LATERAL FULL SERIAL CALL TRUNCATE',
    sqlserver: 'TOP OFFSET FETCH NEXT ROWS ONLY EXEC DECLARE OUTPUT IDENTITY MERGE FULL APPLY NOLOCK GO TRUNCATE',
    sqlite: 'LIMIT OFFSET PRAGMA RETURNING CONFLICT REPLACE AUTOINCREMENT EXPLAIN VACUUM',
};

/** As funções mais usadas, como se chamam. [x] é opcional. */
const FUNCOES_DO_SQL = {
    comum: ['COUNT(expressao)', 'SUM(expressao)', 'AVG(expressao)', 'MIN(expressao)', 'MAX(expressao)', 'COALESCE(valor, outro, ...)', 'NULLIF(valor, outro)', 'CAST(valor AS tipo)',
        'UPPER(texto)', 'LOWER(texto)', 'TRIM(texto)', 'LTRIM(texto)', 'RTRIM(texto)', 'REPLACE(texto, procurado, novo)', 'ABS(numero)', 'ROUND(numero, [casas])',
        'ROW_NUMBER()', 'RANK()', 'DENSE_RANK()', 'LAG(expressao, [quantas], [padrao])', 'LEAD(expressao, [quantas], [padrao])'],
    mysql: ['CONCAT(texto, outro, ...)', 'CONCAT_WS(separador, texto, ...)', 'GROUP_CONCAT(expressao)', 'SUBSTRING(texto, inicio, [quantos])', 'SUBSTRING_INDEX(texto, separador, quantos)', 'LENGTH(texto)',
        'CHAR_LENGTH(texto)', 'LEFT(texto, quantos)', 'RIGHT(texto, quantos)', 'LPAD(texto, tamanho, com)', 'RPAD(texto, tamanho, com)', 'LOCATE(procurado, texto, [inicio])', 'INSTR(texto, procurado)',
        'IF(condicao, se_sim, se_nao)', 'IFNULL(valor, padrao)', 'CEIL(numero)', 'FLOOR(numero)', 'MOD(numero, divisor)', 'RAND([semente])', 'FORMAT(numero, casas, [idioma])',
        'NOW()', 'CURDATE()', 'CURTIME()', 'DATE(data)', 'YEAR(data)', 'MONTH(data)', 'DAY(data)', 'DATE_FORMAT(data, formato)', 'STR_TO_DATE(texto, formato)', 'DATEDIFF(data_final, data_inicial)',
        'DATE_ADD(data, INTERVAL quanto unidade)', 'DATE_SUB(data, INTERVAL quanto unidade)', 'TIMESTAMPDIFF(unidade, inicio, fim)', 'UNIX_TIMESTAMP([data])', 'FROM_UNIXTIME(segundos, [formato])',
        'JSON_EXTRACT(json, caminho)', 'JSON_OBJECT(chave, valor, ...)', 'UUID()', 'LAST_INSERT_ID()', 'MD5(texto)', 'SHA2(texto, bits)'],
    postgres: ['CONCAT(texto, outro, ...)', 'CONCAT_WS(separador, texto, ...)', 'STRING_AGG(expressao, separador)', 'ARRAY_AGG(expressao)', 'SUBSTRING(texto FROM inicio FOR quantos)', 'LENGTH(texto)',
        'LEFT(texto, quantos)', 'RIGHT(texto, quantos)', 'LPAD(texto, tamanho, [com])', 'RPAD(texto, tamanho, [com])', 'POSITION(procurado IN texto)', 'SPLIT_PART(texto, separador, parte)',
        'REGEXP_REPLACE(texto, padrao, novo, [opcoes])', 'GREATEST(valor, outro, ...)', 'LEAST(valor, outro, ...)', 'CEIL(numero)', 'FLOOR(numero)', 'MOD(numero, divisor)', 'RANDOM()',
        'NOW()', 'AGE(data_final, [data_inicial])', 'DATE_TRUNC(unidade, data)', 'DATE_PART(unidade, data)', 'EXTRACT(unidade FROM data)', 'TO_CHAR(valor, formato)', 'TO_DATE(texto, formato)',
        'TO_TIMESTAMP(texto, formato)', 'TO_NUMBER(texto, formato)', 'JSON_BUILD_OBJECT(chave, valor, ...)', 'JSON_AGG(expressao)', 'GENERATE_SERIES(inicio, fim, [passo])', 'GEN_RANDOM_UUID()', 'MD5(texto)'],
    sqlserver: ['CONCAT(texto, outro, ...)', 'CONCAT_WS(separador, texto, ...)', 'STRING_AGG(expressao, separador)', 'SUBSTRING(texto, inicio, quantos)', 'LEN(texto)', 'DATALENGTH(valor)', 'LEFT(texto, quantos)',
        'RIGHT(texto, quantos)', 'CHARINDEX(procurado, texto, [inicio])', 'PATINDEX(padrao, texto)', 'STUFF(texto, inicio, quantos, novo)', 'STRING_SPLIT(texto, separador)', 'FORMAT(valor, formato, [idioma])',
        'ISNULL(valor, padrao)', 'IIF(condicao, se_sim, se_nao)', 'CONVERT(tipo, valor, [estilo])', 'TRY_CAST(valor AS tipo)', 'TRY_CONVERT(tipo, valor, [estilo])', 'CEILING(numero)', 'FLOOR(numero)', 'RAND([semente])',
        'GETDATE()', 'SYSDATETIME()', 'DATEADD(parte, quanto, data)', 'DATEDIFF(parte, inicio, fim)', 'DATEPART(parte, data)', 'DATENAME(parte, data)', 'EOMONTH(data, [meses])', 'YEAR(data)', 'MONTH(data)', 'DAY(data)',
        'JSON_VALUE(json, caminho)', 'NEWID()', 'SCOPE_IDENTITY()', 'HASHBYTES(algoritmo, valor)'],
    sqlite: ['SUBSTR(texto, inicio, [quantos])', 'LENGTH(texto)', 'INSTR(texto, procurado)', 'PRINTF(formato, ...)', 'IFNULL(valor, padrao)', 'IIF(condicao, se_sim, se_nao)', 'GROUP_CONCAT(expressao, [separador])',
        'DATE(quando, [ajuste])', 'TIME(quando, [ajuste])', 'DATETIME(quando, [ajuste])', 'STRFTIME(formato, quando, [ajuste])', 'JULIANDAY(quando)', 'JSON_EXTRACT(json, caminho)', 'RANDOM()', 'TYPEOF(valor)', 'LAST_INSERT_ROWID()'],
};

const RESERVADAS = new Set(`${Object.values(PALAVRAS_DO_SQL).join(' ')} USER CHECK COLUMN CONSTRAINT GRANT LIMIT LEVEL`.split(' '));

const palavrasDe = (banco) => `${PALAVRAS_DO_SQL.comum} ${PALAVRAS_DO_SQL[banco]}`.split(' ');
const funcoesDe = (banco) => [...FUNCOES_DO_SQL.comum, ...FUNCOES_DO_SQL[banco]];

/** O que já foi perguntado a cada banco: chave => Promise. Uma falha é perguntada de novo depois. */
const sabidoDoBanco = new Map();

function perguntar(chave, fazer) {
    if (!sabidoDoBanco.has(chave)) {
        sabidoDoBanco.set(chave, fazer().catch(() => {
            sabidoDoBanco.delete(chave);
            return [];
        }));
    }
    return sabidoDoBanco.get(chave);
}

/** Depois de um CREATE, ALTER ou DROP, ou de Atualizar na árvore. */
function esquecerSugestoes(id) {
    [...sabidoDoBanco.keys()].filter((chave) => JSON.parse(chave)[0] === id).forEach((chave) => sabidoDoBanco.delete(chave));
}

const tabelasDe = ({ id, base }) => perguntar(chaveDoNo(id, base, 'tabelas'), () => ponte.tabelasDaBase(id, base));
const colunasDe = ({ id, base }, t) => perguntar(chaveDoNo(id, base, 'colunas', t.esquema, t.nome), () => ponte.colunasDaTabela(id, base, t));
const parametrosDe = ({ id, base }, r) => perguntar(chaveDoNo(id, base, 'parametros', r.esquema, r.nome, r.numero), () => ponte.parametrosDaRotina(id, base, r));

async function rotinasDe({ id, base }, banco) {
    if (banco === 'sqlite') { // ele não tem
        return [];
    }
    const listas = await Promise.all(['funcao', 'procedimento'].map((tipo) => perguntar(chaveDoNo(id, base, tipo), () => ponte.rotinasDaBase(id, base, tipo))));
    return listas.flat();
}

/** O comando em que o cursor está: o de antes dele e o todo, sem o que está entre aspas simples ou em comentário. */
function comandoDoCursor(modelo, posicao) {
    const texto = modelo.getValue().replace(/--[^\n]*|\/\*[\s\S]*?(\*\/|$)|'(?:[^'\\]|\\.|'')*'?/g, (achado) => achado.replace(/[^\n]/g, ' '));
    const cursor = modelo.getOffsetAt(posicao);
    const inicio = texto.lastIndexOf(';', cursor - 1) + 1;
    const fim = texto.indexOf(';', cursor);
    return { antes: texto.slice(inicio, cursor), todo: texto.slice(inicio, fim < 0 ? texto.length : fim) };
}

const semAspas = (nome) => nome.replace(/[`"[\]]/g, '');
const mesmo = (a, b) => a.toLowerCase() === b.toLowerCase();

/** As tabelas que o comando cita, com o apelido de cada uma. */
function citadas(comando, tabelas) {
    const nome = String.raw`[\w$\x60"\[\].]+`;
    const achadas = [];
    for (const [, lista] of comando.matchAll(new RegExp(String.raw`\b(?:from|join|update|into)\s+(${nome}(?:\s+(?:as\s+)?\w+)?(?:\s*,\s*${nome}(?:\s+(?:as\s+)?\w+)?)*)`, 'gi'))) {
        for (const pedaco of lista.split(',')) {
            const [completo, depois, outro] = pedaco.trim().split(/\s+/);
            const apelido = depois?.toLowerCase() === 'as' ? outro : depois;
            const partes = semAspas(completo).split('.').filter(Boolean);
            const tabela = tabelas.find((t) => mesmo(t.nome, partes.at(-1) ?? '') && (partes.length < 2 || !t.esquema || mesmo(t.esquema, partes.at(-2))));
            tabela && achadas.push({ tabela, apelido: apelido && !RESERVADAS.has(apelido.toUpperCase()) ? apelido : null });
        }
    }
    return achadas;
}

/** Com aspas só quando o banco precisa delas para achar o nome. */
function nomeNoSql(banco, nome) {
    const simples = banco === 'postgres' ? /^[a-z_][a-z0-9_$]*$/ : /^[A-Za-z_][\w$]*$/;
    if (simples.test(nome) && !RESERVADAS.has(nome.toUpperCase())) {
        return nome;
    }
    const [abre, fecha] = { mysql: ['`', '`'], sqlserver: ['[', ']'] }[banco] ?? ['"', '"'];
    return abre + nome.replaceAll(fecha, fecha + fecha) + fecha;
}

const CONDICOES = ['AND', 'OR', 'NOT', 'IN', 'LIKE', 'BETWEEN', 'IS NULL', 'IS NOT NULL'];

/** @returns {?object} a aba da ferramenta dona deste texto; os outros editores não são dela */
const abaDoModelo = (modelo) => [...sqlsAbertos.values(), ...tabelasAbertas.values()].find((a) => a.modelo === modelo || a.modeloDoFiltro === modelo) ?? abaDoFiltroDoResultado(modelo);

async function sugestoesDoSql(modelo, posicao, gatilho) {
    const aba = abaDoModelo(modelo);
    if (!aba) {
        return [];
    }
    const { banco } = conexaoDe(aba.id);
    const palavra = modelo.getWordUntilPosition(posicao);
    const range = new monaco.Range(posicao.lineNumber, palavra.startColumn, posicao.lineNumber, palavra.endColumn);
    const { antes, todo } = comandoDoCursor(modelo, posicao);
    const comAspas = /[`"[]$/.test(antes.slice(0, antes.length - palavra.word.length));
    const escrever = (nome) => (comAspas ? nome : nomeNoSql(banco, nome));
    const Tipo = monaco.languages.CompletionItemKind;
    const item = (label, kind, ordem, detail = '', insertText = label) => ({ label, kind, detail, insertText, range, sortText: `${ordem}${label.toLowerCase()}` });
    const qualificador = antes.match(/([\w$\x60"[\]]+)\.[\x60"[]?[\w$]*$/)?.[1];
    const pedeTabela = /\b(?:from|join|update|into|table)\s+(?:[\w$\x60"[\].]+(?:\s+\w+)?\s*,\s*)*[\x60"[]?[\w$]*$/i.test(antes);
    if (gatilho === ' ' && !pedeTabela) {
        return [];
    }
    const tabelas = await tabelasDe(aba);
    const itemDaTabela = (t, comEsquema) => item(t.nome, t.tipo === 'visao' ? Tipo.Interface : Tipo.Class, 1, t.tipo === 'visao' ? 'visão' : 'tabela',
        (comEsquema && !['', 'public', 'dbo', 'main'].includes(t.esquema) ? `${escrever(t.esquema)}.` : '') + escrever(t.nome));
    const campos = async (tabela) => (await colunasDe(aba, tabela)).map((c) => item(c.nome, Tipo.Field, 0, `${c.tipo.toLowerCase()} · ${tabela.nome}`, escrever(c.nome)));
    // no filtro rápido a tabela já é a da aba: só o que cabe numa condição
    const noFiltro = modelo === aba.modeloDoFiltro;
    const usadas = !noFiltro ? citadas(todo, tabelas)
        : aba.vista ? citadas(aba.vista.sql, tabelas) : [{ tabela: aba.tabela, apelido: null }]; // no filtro do SQL, as do SELECT
    if (qualificador) {
        const dono = semAspas(qualificador);
        const citada = usadas.find((u) => u.apelido && mesmo(u.apelido, dono))?.tabela ?? tabelas.find((t) => mesmo(t.nome, dono));
        if (citada) {
            return campos(citada);
        }
        // o nome do banco ou do esquema: o que mora nele
        const doEsquema = tabelas.filter((t) => mesmo(t.esquema, dono) || (mesmo(dono, aba.base ?? '') && banco === 'mysql'));
        return doEsquema.map((t) => itemDaTabela(t, false));
    }
    if (pedeTabela) {
        return tabelas.map((t) => itemDaTabela(t, true));
    }
    const colunas = (await Promise.all([...new Set(usadas.map((u) => u.tabela))].map(campos))).flat();
    const temParentese = modelo.getLineContent(posicao.lineNumber)[palavra.endColumn - 1] === '(';
    const chamavel = (nome, assinatura, semParametros, ordem) => ({
        ...item(nome, Tipo.Function, ordem, assinatura, temParentese ? nome : semParametros ? `${nome}()` : `${nome}($0)`),
        ...(temParentese || semParametros ? {} : { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, command: { id: 'editor.action.triggerParameterHints', title: '' } }),
    });
    const nativas = funcoesDe(banco).map((f) => chamavel(f.slice(0, f.indexOf('(')), f, f.endsWith('()'), 3));
    const doBanco = (await rotinasDe(aba, banco)).map((r) => ({
        ...chamavel(r.nome, r.tipo === 'funcao' ? 'função do banco' : 'procedure do banco', false, 2),
        kind: r.tipo === 'funcao' ? Tipo.Function : Tipo.Method,
    }));
    if (noFiltro) {
        return [...colunas, ...doBanco.filter((r) => r.kind === Tipo.Function), ...nativas, ...CONDICOES.map((p) => item(p, Tipo.Keyword, 1))];
    }
    return [...colunas, ...tabelas.map((t) => itemDaTabela(t, true)), ...doBanco, ...nativas, ...palavrasDe(banco).map((p) => item(p, Tipo.Keyword, 4))];
}

/** O parêntese ainda aberto antes do cursor: de quem é, e em qual parâmetro se está. */
function chamadaDoCursor(antes) {
    let fundo = 0;
    let parametro = 0;
    for (let i = antes.length - 1; i >= 0; i--) {
        const letra = antes[i];
        if (letra === ')') {
            fundo++;
        } else if (letra === '(' && fundo > 0) {
            fundo--;
        } else if (letra === '(') {
            const nome = antes.slice(0, i).match(/([\w$\x60"\]]+)\s*$/)?.[1];
            return nome ? { nome: semAspas(nome), parametro } : null;
        } else if (letra === ',' && fundo === 0) {
            parametro++;
        }
    }
    return null;
}

/** Corta "NOME(a, [b], ...)" nos parâmetros. */
const parametrosEscritos = (assinatura) => assinatura.slice(assinatura.indexOf('(') + 1, -1).split(', ').filter(Boolean);

async function assinaturaDoSql(modelo, posicao) {
    const aba = abaDoModelo(modelo);
    const chamada = aba && chamadaDoCursor(comandoDoCursor(modelo, posicao).antes);
    if (!chamada) {
        return null;
    }
    const { banco } = conexaoDe(aba.id);
    let assinaturas = funcoesDe(banco).filter((f) => mesmo(f.slice(0, f.indexOf('(')), chamada.nome)).map((f) => ({ label: f, parametros: parametrosEscritos(f) }));
    if (assinaturas.length === 0) {
        const rotinas = (await rotinasDe(aba, banco)).filter((r) => mesmo(r.nome, chamada.nome));
        assinaturas = await Promise.all(rotinas.map(async (r) => {
            const todos = await parametrosDe(aba, r);
            const parametros = todos.filter((p) => !['RETORNO', 'COLUNA'].includes(p.modo)).map((p) => `${p.nome} ${p.tipo.toLowerCase()}${p.modo === 'IN' ? '' : ` ${p.modo}`}`);
            const retorno = todos.find((p) => p.modo === 'RETORNO');
            return { label: `${r.nome}(${parametros.join(', ')})${retorno ? ` → ${retorno.tipo.toLowerCase()}` : ''}`, parametros };
        }));
    }
    if (assinaturas.length === 0) {
        return null;
    }
    // com "..." o último se repete
    const ativo = (parametros) => (parametros.at(-1) === '...' ? Math.min(chamada.parametro, parametros.length - 1) : chamada.parametro);
    return {
        signatures: assinaturas.map(({ label, parametros }) => ({ label, parameters: parametros.map((p) => ({ label: p })) })),
        activeSignature: 0,
        activeParameter: ativo(assinaturas[0].parametros),
    };
}

let sugestoesLigadas = false;

/** Uma vez só, quando o primeiro editor SQL nasce. */
function ligarSugestoesDoSql() {
    if (sugestoesLigadas) {
        return;
    }
    sugestoesLigadas = true;
    monaco.languages.registerCompletionItemProvider('sql', {
        triggerCharacters: ['.', ' '],
        provideCompletionItems: async (modelo, posicao, contexto) => ({ suggestions: await sugestoesDoSql(modelo, posicao, contexto.triggerCharacter) }),
    });
    monaco.languages.registerSignatureHelpProvider('sql', {
        signatureHelpTriggerCharacters: ['(', ','],
        signatureHelpRetriggerCharacters: [')'],
        provideSignatureHelp: async (modelo, posicao) => {
            const value = await assinaturaDoSql(modelo, posicao);
            return value && { value, dispose: () => {} };
        },
    });
}
