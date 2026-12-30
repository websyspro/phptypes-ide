'use strict';

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

/** O que se guarda de um resultado, para exportar; a tela mostra menos. O resto só é contado. */
const LINHAS = 100_000;
const RESULTADOS = 20;
const LETRAS = 5000; // de uma célula
const ESPERA = 15_000;
const DO_SQL = { funcao: 'FUNCTION', procedimento: 'PROCEDURE' };
const comAspas = (nome, abre, fecha = abre) => abre + nome.replaceAll(fecha, fecha + fecha) + fecha;

/** Um resultado de cada comando: { colunas, linhas, total } de uma consulta, ou { afetadas }. */
class Resultados {
    constructor() {
        this.lista = [];
    }

    abrir(colunas) {
        this.atual = { colunas, linhas: [], total: 0 };
        this.lista.length < RESULTADOS && this.lista.push(this.atual);
    }

    linha(valores) {
        this.atual.total++;
        this.atual.linhas.length < LINHAS && this.atual.linhas.push(valores.map(escrito));
    }

    afetou(afetadas) {
        this.lista.length < RESULTADOS && this.lista.push({ afetadas });
    }
}

/** @returns {?string} como a tela mostra o valor; null é o NULL do banco */
function escrito(valor) {
    if (valor === null || valor === undefined) {
        return null;
    }
    const texto = ArrayBuffer.isView(valor) ? `0x${Buffer.from(valor.buffer, valor.byteOffset, Math.min(valor.byteLength, LETRAS / 2)).toString('hex')}`
        : typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
    return texto.length > LETRAS ? `${texto.slice(0, LETRAS)}…` : texto;
}

/** O certificado do servidor é conferido, menos quando a pessoa escolhe não conferir. */
const tls = ({ seguranca }) => (seguranca === 'nenhuma' ? undefined : { rejectUnauthorized: seguranca !== 'sem-conferir' });

const ehDaqui = ({ servidor }) => ['localhost', '127.0.0.1', '::1'].includes(servidor.toLowerCase());

/** @param {string[][]} partes colunas e regras, uma por linha @param {string[][]} indices comandos à parte */
const tabelaMontada = (nome, partes, indices) => [`-- Montado pela IDE a partir da estrutura. Confira antes de usar.\nCREATE TABLE ${nome} (\n    ${partes.map(([p]) => p).join(',\n    ')}\n)`,
    ...indices.map(([i]) => i)].join(';\n');

// ---------- MySQL ----------

const mysql = {
    porta: 3306,
    comoTexto: (x) => `CAST(${x} AS CHAR)`,
    nome: (n) => comAspas(n, '`'),
    texto: (v) => require('mysql2').escape(v),
    tabela: ({ base, nome }) => `${mysql.nome(base)}.${mysql.nome(nome)}`,
    pagina: (quantas, pular) => `LIMIT ${quantas} OFFSET ${pular}`,
    bases: "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys') ORDER BY 1",
    tabelas: (base) => `SELECT '', table_name, IF(table_type LIKE '%VIEW%', 'visao', 'tabela') FROM information_schema.tables WHERE table_schema = ${mysql.texto(base)} ORDER BY 2`,
    colunas: ({ base, nome }) => `SELECT column_name, column_type, is_nullable = 'YES', column_key = 'PRI' FROM information_schema.columns
        WHERE table_schema = ${mysql.texto(base)} AND table_name = ${mysql.texto(nome)} ORDER BY ordinal_position`,
    indices: ({ base, nome }) => `SELECT index_name, column_name, non_unique = 0, index_name = 'PRIMARY' FROM information_schema.statistics
        WHERE table_schema = ${mysql.texto(base)} AND table_name = ${mysql.texto(nome)} ORDER BY index_name <> 'PRIMARY', index_name, seq_in_index`,
    estrangeiras: ({ base, nome }) => `SELECT constraint_name, column_name, IF(referenced_table_schema = table_schema, referenced_table_name, CONCAT(referenced_table_schema, '.', referenced_table_name)), referenced_column_name
        FROM information_schema.key_column_usage WHERE table_schema = ${mysql.texto(base)} AND table_name = ${mysql.texto(nome)} AND referenced_table_name IS NOT NULL ORDER BY constraint_name, ordinal_position`,
    referencias: ({ base, nome }) => `SELECT constraint_name, column_name, IF(table_schema = referenced_table_schema, table_name, CONCAT(table_schema, '.', table_name)), referenced_column_name
        FROM information_schema.key_column_usage WHERE referenced_table_schema = ${mysql.texto(base)} AND referenced_table_name = ${mysql.texto(nome)} ORDER BY table_schema, table_name, constraint_name, ordinal_position`,
    gatilhos: ({ base, nome }) => `SELECT trigger_name, CONCAT(action_timing, ' ', event_manipulation) FROM information_schema.triggers
        WHERE event_object_schema = ${mysql.texto(base)} AND event_object_table = ${mysql.texto(nome)} ORDER BY 1`,
    criacao: async (t, ler) => (await ler(`SHOW CREATE TABLE ${mysql.tabela(t)}`))[0][1],
    rotinas: (base, tipo) => `SELECT '', routine_name, '', '' FROM information_schema.routines WHERE routine_schema = ${mysql.texto(base)} AND routine_type = ${mysql.texto(DO_SQL[tipo])} ORDER BY 2`,
    parametros: ({ base, nome, tipo }) => `SELECT COALESCE(parameter_name, ''), dtd_identifier, COALESCE(parameter_mode, 'RETORNO') FROM information_schema.parameters
        WHERE specific_schema = ${mysql.texto(base)} AND specific_name = ${mysql.texto(nome)} AND routine_type = ${mysql.texto(DO_SQL[tipo])} ORDER BY ordinal_position`,
    codigo: async (r, ler) => (await ler(`SHOW CREATE ${DO_SQL[r.tipo]} ${mysql.tabela(r)}`))[0][2],
    chamada: (r, parametros) => `${r.tipo === 'funcao' ? 'SELECT' : 'CALL'} ${mysql.tabela(r)}(${parametros.map(({ nome, modo }) => (modo === 'IN' ? `:${nome}` : `@${nome}`)).join(', ')});`,

    async abrir(conexao, base, aoCair) {
        const { servidor, porta, usuario, senha } = conexao;
        const opcoes = {
            host: servidor, port: porta, user: usuario, password: senha, database: base || undefined, ssl: tls(conexao), connectTimeout: ESPERA, charset: 'utf8mb4',
            multipleStatements: true, rowsAsArray: true, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, jsonStrings: true,
            allowPublicKeyRetrieval: ehDaqui(conexao), // pela rede e sem criptografia, alguém no caminho trocaria a chave e leria a senha
            flags: ['-LOCAL_FILES'], // um servidor não pode pedir arquivos daqui
        };
        const conectar = () => new Promise((resolve, reject) => {
            const c = require('mysql2').createConnection(opcoes);
            c.on('error', aoCair);
            c.connect((e) => (e ? reject(e) : resolve(c)));
        });
        const c = await conectar();
        return {
            rodar: (sql) => new Promise((resolve, reject) => {
                const r = new Resultados();
                c.query(sql)
                    .on('fields', (colunas) => colunas && r.abrir(colunas.map((f) => f.name)))
                    .on('result', (linha) => (Array.isArray(linha) ? r.linha(linha) : r.afetou(linha.affectedRows)))
                    .on('error', reject)
                    .on('end', () => resolve(r.lista));
            }),
            cancelar: async () => {
                const outra = await conectar();
                await new Promise((resolve) => { outra.query(`KILL QUERY ${c.threadId}`, resolve); });
                outra.destroy();
            },
            fechar: () => c.destroy(),
        };
    },
};

// ---------- PostgreSQL ----------

const postgres = {
    porta: 5432,
    comoTexto: (x) => `CAST(${x} AS TEXT)`,
    nome: (n) => comAspas(n, '"'),
    texto: (v) => require('pg').escapeLiteral(v),
    tabela: ({ esquema, nome }) => `${postgres.nome(esquema)}.${postgres.nome(nome)}`,
    pagina: (quantas, pular) => `LIMIT ${quantas} OFFSET ${pular}`,
    padrao: 'postgres', // sem banco escolhido, entra por este
    bases: "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate AND has_database_privilege(datname, 'CONNECT') ORDER BY 1",
    tabelas: () => `SELECT n.nspname, c.relname, CASE WHEN c.relkind IN ('v', 'm') THEN 'visao' ELSE 'tabela' END FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_' ORDER BY n.nspname <> 'public', 1, 2`,
    colunas: (t) => `SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary AND a.attnum = ANY (i.indkey))
        FROM pg_attribute a WHERE a.attrelid = ${postgres.texto(postgres.tabela(t))}::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`,
    indices: (t) => `SELECT c.relname, pg_get_indexdef(i.indexrelid, k, true), i.indisunique, i.indisprimary FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid, generate_series(1, i.indnkeyatts) k
        WHERE i.indrelid = ${postgres.oid(t)} ORDER BY NOT i.indisprimary, 1, k`,
    estrangeiras: (t) => `SELECT r.conname, a.attname, r.confrelid::regclass::text, b.attname FROM pg_constraint r, unnest(r.conkey, r.confkey) WITH ORDINALITY u(de, para, ordem), pg_attribute a, pg_attribute b
        WHERE r.contype = 'f' AND r.conrelid = ${postgres.oid(t)} AND a.attrelid = r.conrelid AND a.attnum = u.de AND b.attrelid = r.confrelid AND b.attnum = u.para ORDER BY 1, u.ordem`,
    referencias: (t) => `SELECT r.conname, a.attname, r.conrelid::regclass::text, b.attname FROM pg_constraint r, unnest(r.conkey, r.confkey) WITH ORDINALITY u(de, para, ordem), pg_attribute a, pg_attribute b
        WHERE r.contype = 'f' AND r.confrelid = ${postgres.oid(t)} AND a.attrelid = r.conrelid AND a.attnum = u.de AND b.attrelid = r.confrelid AND b.attnum = u.para ORDER BY 3, 1, u.ordem`,
    gatilhos: (t) => `SELECT tgname, CASE WHEN tgtype & 2 > 0 THEN 'BEFORE' WHEN tgtype & 64 > 0 THEN 'INSTEAD OF' ELSE 'AFTER' END || ' '
        || concat_ws(' OR ', CASE WHEN tgtype & 4 > 0 THEN 'INSERT' END, CASE WHEN tgtype & 16 > 0 THEN 'UPDATE' END, CASE WHEN tgtype & 8 > 0 THEN 'DELETE' END, CASE WHEN tgtype & 32 > 0 THEN 'TRUNCATE' END)
        FROM pg_trigger WHERE tgrelid = ${postgres.oid(t)} AND NOT tgisinternal ORDER BY 1`,
    /** Sem as que vieram com as extensões. Duas podem ter o mesmo nome: o número diz qual é. */
    rotinas: (_, tipo) => `SELECT n.nspname, p.proname, p.oid, pg_get_function_identity_arguments(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE p.prokind = '${tipo === 'funcao' ? 'f' : 'p'}' AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.classid = 'pg_proc'::regclass AND d.deptype = 'e')
        ORDER BY n.nspname <> 'public', 1, 2, 4`,
    parametros: ({ numero }) => `SELECT nome, tipo, modo FROM (SELECT u.ordem, COALESCE(NULLIF(p.proargnames[u.ordem], ''), 'arg' || u.ordem) AS nome, format_type(u.tipo, NULL) AS tipo,
            CASE p.proargmodes[u.ordem] WHEN 'o' THEN 'OUT' WHEN 'b' THEN 'INOUT' WHEN 't' THEN 'COLUNA' ELSE 'IN' END AS modo FROM pg_proc p, unnest(COALESCE(p.proallargtypes, p.proargtypes::oid[])) WITH ORDINALITY u(tipo, ordem) WHERE p.oid = ${numero}
        UNION ALL SELECT 0, '', pg_get_function_result(oid), 'RETORNO' FROM pg_proc WHERE oid = ${numero} AND prokind = 'f') t ORDER BY ordem`,
    codigo: async ({ numero }, ler) => (await ler(`SELECT pg_get_functiondef(${numero})`))[0][0],
    chamada: (r, parametros) => (r.tipo === 'funcao'
        ? `SELECT * FROM ${postgres.tabela(r)}(${parametros.filter(({ modo }) => ['IN', 'INOUT'].includes(modo)).map(({ nome }) => `:${nome}`).join(', ')});`
        : `CALL ${postgres.tabela(r)}(${parametros.map(({ nome, modo }) => (modo === 'OUT' ? 'NULL' : `:${nome}`)).join(', ')});`),
    oid: (t) => `${postgres.texto(postgres.tabela(t))}::regclass`,
    /** O PostgreSQL não tem um comando que devolva o CREATE inteiro. */
    async criacao(t, ler) {
        const nome = postgres.tabela(t);
        if (t.tipo === 'visao') {
            const [[tipo, texto]] = await ler(`SELECT relkind, pg_get_viewdef(oid, true) FROM pg_class WHERE oid = ${postgres.oid(t)}`);
            return `CREATE ${tipo === 'm' ? 'MATERIALIZED ' : ''}VIEW ${nome} AS\n${texto}`;
        }
        const colunas = await ler(`SELECT quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod)
                || CASE WHEN a.attgenerated <> '' THEN ' GENERATED ALWAYS AS (' || pg_get_expr(d.adbin, d.adrelid) || ') STORED'
                    WHEN a.attidentity <> '' THEN ' GENERATED ' || CASE a.attidentity WHEN 'a' THEN 'ALWAYS' ELSE 'BY DEFAULT' END || ' AS IDENTITY'
                    ELSE COALESCE(' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid), '') END || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END
            FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = ${postgres.oid(t)} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`);
        const regras = await ler(`SELECT 'CONSTRAINT ' || quote_ident(conname) || ' ' || pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = ${postgres.oid(t)} AND contype IN ('p', 'u', 'f', 'c', 'x') ORDER BY contype <> 'p', conname`);
        const indices = await ler(`SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = ${postgres.oid(t)} AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid AND c.contype IN ('p', 'u', 'x')) ORDER BY 1`);
        return tabelaMontada(nome, [...colunas, ...regras], indices);
    },

    async abrir(conexao, base, aoCair) {
        const { Client, Query } = require('pg');
        const { servidor, porta, usuario, senha } = conexao;
        const conectar = async () => {
            const c = new Client({
                host: servidor, port: porta, user: usuario, password: senha, database: base || postgres.padrao, ssl: tls(conexao) ?? false, connectionTimeoutMillis: ESPERA,
                types: { getTypeParser: () => (v) => v }, // como o banco escreveu
            });
            c.on('error', aoCair);
            await c.connect();
            return c;
        };
        const c = await conectar();
        return {
            rodar: (sql) => new Promise((resolve, reject) => {
                const r = new Resultados();
                const consulta = new Query({ text: sql, rowMode: 'array' });
                let lendo = false; // um INSERT com RETURNING também traz linhas
                const { handleRowDescription, handleCommandComplete } = consulta;
                consulta.handleRowDescription = function (m) {
                    lendo = true;
                    r.abrir(m.fields.map((f) => f.name));
                    handleRowDescription.call(this, m);
                };
                consulta.handleCommandComplete = function (m, ligacao) {
                    lendo || r.afetou(Number(/^(?:INSERT \d+|UPDATE|DELETE|MERGE|COPY) (\d+)$/.exec(m.text)?.[1] ?? 0));
                    lendo = false;
                    handleCommandComplete.call(this, m, ligacao);
                };
                consulta.on('row', (linha) => r.linha(linha)).on('error', reject).on('end', () => resolve(r.lista));
                c.query(consulta);
            }),
            cancelar: async () => {
                const outra = await conectar();
                await outra.query(`SELECT pg_cancel_backend(${c.processID})`).finally(() => outra.end());
            },
            fechar: () => { c.end().catch(() => {}); },
        };
    },
};

// ---------- SQL Server ----------

const sqlserver = {
    porta: 1433,
    comoTexto: (x) => `CAST(${x} AS NVARCHAR(4000))`,
    nome: (n) => comAspas(n, '[', ']'),
    texto: (v) => `N'${v.replaceAll("'", "''")}'`,
    tabela: ({ base, esquema, nome }) => [base, esquema, nome].map(sqlserver.nome).join('.'),
    ordem: '(SELECT NULL)', // paginar exige uma ordem
    pagina: (quantas, pular) => `OFFSET ${pular} ROWS FETCH NEXT ${quantas} ROWS ONLY`,
    bases: 'SELECT name FROM sys.databases WHERE database_id > 4 AND state = 0 AND HAS_DBACCESS(name) = 1 ORDER BY 1',
    tabelas: (base) => `SELECT s.name, o.name, CASE o.type WHEN 'V' THEN 'visao' ELSE 'tabela' END FROM ${sqlserver.nome(base)}.sys.objects o JOIN ${sqlserver.nome(base)}.sys.schemas s ON s.schema_id = o.schema_id
        WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0 ORDER BY CASE s.name WHEN 'dbo' THEN 0 ELSE 1 END, 1, 2`,
    colunas: (t) => {
        const b = `${sqlserver.nome(t.base)}.sys`;
        return `SELECT c.name, y.name + CASE WHEN y.name IN ('varchar', 'char', 'varbinary', 'binary') THEN '(' + IIF(c.max_length = -1, 'max', CAST(c.max_length AS varchar(9))) + ')'
                WHEN y.name IN ('nvarchar', 'nchar') THEN '(' + IIF(c.max_length = -1, 'max', CAST(c.max_length / 2 AS varchar(9))) + ')'
                WHEN y.name IN ('decimal', 'numeric') THEN CONCAT('(', c.precision, ',', c.scale, ')') ELSE '' END, CAST(c.is_nullable AS int),
            IIF(EXISTS (SELECT 1 FROM ${b}.indexes i JOIN ${b}.index_columns k ON k.object_id = i.object_id AND k.index_id = i.index_id WHERE i.object_id = c.object_id AND i.is_primary_key = 1 AND k.column_id = c.column_id), 1, 0)
            FROM ${b}.columns c JOIN ${b}.types y ON y.user_type_id = c.user_type_id WHERE c.object_id = OBJECT_ID(${sqlserver.texto(sqlserver.tabela(t))}) ORDER BY c.column_id`;
    },
    oid: (t) => `OBJECT_ID(${sqlserver.texto(sqlserver.tabela(t))})`,
    indices: (t) => {
        const b = `${sqlserver.nome(t.base)}.sys`;
        return `SELECT i.name, c.name, CAST(i.is_unique AS int), CAST(i.is_primary_key AS int) FROM ${b}.indexes i JOIN ${b}.index_columns k ON k.object_id = i.object_id AND k.index_id = i.index_id
            JOIN ${b}.columns c ON c.object_id = k.object_id AND c.column_id = k.column_id WHERE i.object_id = ${sqlserver.oid(t)} AND i.name IS NOT NULL AND k.is_included_column = 0
            ORDER BY i.is_primary_key DESC, i.name, k.key_ordinal`;
    },
    estrangeiras: (t) => {
        const b = `${sqlserver.nome(t.base)}.sys`;
        return `SELECT f.name, c.name, IIF(s.name = 'dbo', '', s.name + '.') + o.name, r.name FROM ${b}.foreign_keys f JOIN ${b}.foreign_key_columns k ON k.constraint_object_id = f.object_id
            JOIN ${b}.columns c ON c.object_id = k.parent_object_id AND c.column_id = k.parent_column_id JOIN ${b}.columns r ON r.object_id = k.referenced_object_id AND r.column_id = k.referenced_column_id
            JOIN ${b}.objects o ON o.object_id = f.referenced_object_id JOIN ${b}.schemas s ON s.schema_id = o.schema_id WHERE f.parent_object_id = ${sqlserver.oid(t)} ORDER BY f.name, k.constraint_column_id`;
    },
    referencias: (t) => {
        const b = `${sqlserver.nome(t.base)}.sys`;
        return `SELECT f.name, c.name, IIF(s.name = 'dbo', '', s.name + '.') + o.name, r.name FROM ${b}.foreign_keys f JOIN ${b}.foreign_key_columns k ON k.constraint_object_id = f.object_id
            JOIN ${b}.columns c ON c.object_id = k.parent_object_id AND c.column_id = k.parent_column_id JOIN ${b}.columns r ON r.object_id = k.referenced_object_id AND r.column_id = k.referenced_column_id
            JOIN ${b}.objects o ON o.object_id = f.parent_object_id JOIN ${b}.schemas s ON s.schema_id = o.schema_id WHERE f.referenced_object_id = ${sqlserver.oid(t)} ORDER BY 3, f.name, k.constraint_column_id`;
    },
    gatilhos: (t) => `SELECT name, IIF(is_instead_of_trigger = 1, 'INSTEAD OF', 'AFTER') FROM ${sqlserver.nome(t.base)}.sys.triggers WHERE parent_id = ${sqlserver.oid(t)} ORDER BY 1`,
    /** O número diz se a função devolve uma tabela. */
    rotinas: (base, tipo) => `SELECT s.name, o.name, IIF(o.type IN ('IF', 'TF'), 1, 0), '' FROM ${sqlserver.nome(base)}.sys.objects o JOIN ${sqlserver.nome(base)}.sys.schemas s ON s.schema_id = o.schema_id
        WHERE o.type IN (${tipo === 'funcao' ? "'FN', 'IF', 'TF'" : "'P'"}) AND o.is_ms_shipped = 0 ORDER BY CASE s.name WHEN 'dbo' THEN 0 ELSE 1 END, 1, 2`,
    parametros: (r) => `SELECT p.name, y.name, CASE WHEN p.parameter_id = 0 THEN 'RETORNO' WHEN p.is_output = 1 THEN 'OUT' ELSE 'IN' END FROM ${sqlserver.nome(r.base)}.sys.parameters p
        JOIN ${sqlserver.nome(r.base)}.sys.types y ON y.user_type_id = p.user_type_id WHERE p.object_id = ${sqlserver.oid(r)} ORDER BY p.parameter_id`,
    codigo: async (r, ler) => (await ler(`SELECT definition FROM ${sqlserver.nome(r.base)}.sys.sql_modules WHERE object_id = ${sqlserver.oid(r)}`))[0]?.[0] ?? '-- O código é protegido.',
    chamada: (r, parametros) => {
        const valor = ({ nome }) => `:${nome.slice(1)}`;
        return r.tipo === 'funcao' ? `SELECT ${r.numero === '1' ? '* FROM ' : ''}${sqlserver.tabela(r)}(${parametros.map(valor).join(', ')});`
            : `EXEC ${sqlserver.tabela(r)}${parametros.map((p, i) => `${i === 0 ? ' ' : ', '}${p.nome} = ${valor(p)}`).join('')};`;
    },
    /** O SQL Server só guarda o texto das visões. */
    async criacao(t, ler) {
        const b = `${sqlserver.nome(t.base)}.sys`;
        const oid = sqlserver.oid(t);
        if (t.tipo === 'visao') {
            return (await ler(`SELECT definition FROM ${b}.sql_modules WHERE object_id = ${oid}`))[0]?.[0] ?? '-- O texto desta visão é protegido.';
        }
        const q = (coluna) => `QUOTENAME(${coluna})`;
        const tipos = new Map((await ler(sqlserver.colunas(t))).map(([nome, tipo]) => [nome, tipo]));
        const colunas = (await ler(`SELECT c.name, x.definition, CONCAT(IIF(c.is_identity = 1, CONCAT(' IDENTITY(', CAST(i.seed_value AS varchar(40)), ',', CAST(i.increment_value AS varchar(40)), ')'), ''),
                ' DEFAULT ' + d.definition, IIF(c.is_nullable = 0, ' NOT NULL', ' NULL'))
            FROM ${b}.columns c LEFT JOIN ${b}.identity_columns i ON i.object_id = c.object_id AND i.column_id = c.column_id LEFT JOIN ${b}.computed_columns x ON x.object_id = c.object_id AND x.column_id = c.column_id
            LEFT JOIN ${b}.default_constraints d ON d.object_id = c.default_object_id WHERE c.object_id = ${oid} ORDER BY c.column_id`))
            .map(([nome, conta, resto]) => [`${sqlserver.nome(nome)} ${conta === null ? tipos.get(nome) + resto : `AS ${conta}`}`]);
        const indices = await ler(`SELECT i.name, ${q('c.name')} + IIF(k.is_descending_key = 1, ' DESC', ''), i.is_primary_key + 2 * i.is_unique_constraint, CAST(i.is_unique AS int), i.type_desc, i.filter_definition, CAST(k.is_included_column AS int)
            FROM ${b}.indexes i JOIN ${b}.index_columns k ON k.object_id = i.object_id AND k.index_id = i.index_id JOIN ${b}.columns c ON c.object_id = k.object_id AND c.column_id = k.column_id
            WHERE i.object_id = ${oid} AND i.type IN (1, 2) ORDER BY i.is_primary_key DESC, i.name, k.is_included_column, k.key_ordinal`);
        const chaves = await ler(`SELECT f.name, ${q('c.name')}, ${q('s.name')} + '.' + ${q('o.name')}, ${q('r.name')}, REPLACE(f.delete_referential_action_desc, '_', ' '), REPLACE(f.update_referential_action_desc, '_', ' ')
            FROM ${b}.foreign_keys f JOIN ${b}.foreign_key_columns k ON k.constraint_object_id = f.object_id JOIN ${b}.columns c ON c.object_id = k.parent_object_id AND c.column_id = k.parent_column_id
            JOIN ${b}.columns r ON r.object_id = k.referenced_object_id AND r.column_id = k.referenced_column_id JOIN ${b}.objects o ON o.object_id = f.referenced_object_id JOIN ${b}.schemas s ON s.schema_id = o.schema_id
            WHERE f.parent_object_id = ${oid} ORDER BY f.name, k.constraint_column_id`);
        const condicoes = await ler(`SELECT CONCAT('CONSTRAINT ', ${q('name')}, ' CHECK ', definition) FROM ${b}.check_constraints WHERE parent_object_id = ${oid} ORDER BY name`);
        const lista = (linhas, i) => linhas.map((l) => l[i]).join(', ');
        const porNome = (linhas) => [...Map.groupBy(linhas, ([nome]) => nome)];
        const regras = porNome(indices.filter((l) => l[2] !== '0')).map(([nome, l]) => [`CONSTRAINT ${sqlserver.nome(nome)} ${l[0][2] === '2' ? 'UNIQUE' : 'PRIMARY KEY'} ${l[0][4]} (${lista(l, 1)})`]);
        const ligacoes = porNome(chaves).map(([nome, l]) => [`CONSTRAINT ${sqlserver.nome(nome)} FOREIGN KEY (${lista(l, 1)}) REFERENCES ${l[0][2]} (${lista(l, 3)}) ON DELETE ${l[0][4]} ON UPDATE ${l[0][5]}`]);
        const soltos = porNome(indices.filter((l) => l[2] === '0')).map(([nome, l]) => {
            const [incluidas, daChave] = ['1', '0'].map((sim) => l.filter((c) => c[6] === sim));
            return [`CREATE ${l[0][3] === '1' ? 'UNIQUE ' : ''}${l[0][4]} INDEX ${sqlserver.nome(nome)} ON ${sqlserver.tabela(t)} (${lista(daChave, 1)})${incluidas.length > 0 ? ` INCLUDE (${lista(incluidas, 1)})` : ''}${l[0][5] ? ` WHERE ${l[0][5]}` : ''}`];
        });
        return tabelaMontada(sqlserver.tabela(t), [...colunas, ...regras, ...ligacoes, ...condicoes], soltos);
    },

    async abrir(conexao, base, aoCair) {
        const { Connection, Request } = require('tedious');
        const { servidor, porta, usuario, senha, seguranca } = conexao;
        const c = new Connection({
            server: servidor,
            authentication: { type: 'default', options: { userName: usuario, password: senha } },
            options: {
                port: porta, database: base || undefined, connectTimeout: ESPERA, requestTimeout: 0, encrypt: seguranca !== 'nenhuma',
                trustServerCertificate: seguranca === 'sem-conferir', appName: 'PHPTypes', rowCollectionOnRequestCompletion: false,
            },
        });
        await new Promise((resolve, reject) => c.connect((e) => (e ? reject(e) : resolve())));
        c.on('error', aoCair).on('end', aoCair);
        const lote = (sql, r) => new Promise((resolve, reject) => {
            let colunas = null; // da consulta em andamento
            const pedido = new Request(sql, (e) => (e ? reject(e.errors?.[0] ?? e) : resolve()));
            const terminou = (quantas) => {
                colunas === null && quantas !== undefined && r.afetou(quantas);
                colunas = null;
            };
            pedido.on('columnMetadata', (m) => { colunas = m; r.abrir(m.map((f) => f.colName)); });
            pedido.on('row', (celulas) => r.linha(celulas.map((v) => valorDoSqlServer(v))));
            pedido.on('done', terminou).on('doneInProc', terminou);
            c.execSqlBatch(pedido);
        });
        return {
            rodar: async (sql) => {
                const r = new Resultados();
                for (const parte of sql.split(/^[ \t]*GO[ \t]*;?[ \t]*\r?$/im).filter((p) => p.trim() !== '')) {
                    await lote(parte, r);
                }
                return r.lista;
            },
            cancelar: () => { c.cancel(); },
            fechar: () => c.close(),
        };
    },
};

/** As datas chegam em objetos do JavaScript; na tela, elas ficam como o banco escreve. */
function valorDoSqlServer({ value, metadata }) {
    if (!(value instanceof Date)) {
        return typeof value === 'boolean' ? Number(value) : value;
    }
    const [dia, hora] = value.toISOString().split('T');
    const tipo = metadata.type.name;
    return tipo === 'Date' || metadata.type.id === 0x28 ? dia : metadata.type.id === 0x29 ? hora.slice(0, -1) : `${dia} ${hora.slice(0, -1)}${metadata.type.id === 0x2B ? ' +00:00' : ''}`;
}

// ---------- SQLite ----------

const sqlite = {
    comoTexto: (x) => `CAST(${x} AS TEXT)`,
    nome: (n) => comAspas(n, '"'),
    texto: (v) => `'${v.replaceAll("'", "''")}'`,
    tabela: ({ nome }) => `main.${sqlite.nome(nome)}`,
    pagina: (quantas, pular) => `LIMIT ${quantas} OFFSET ${pular}`,
    tabelas: () => "SELECT '', name, CASE type WHEN 'view' THEN 'visao' ELSE 'tabela' END FROM main.sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY 2",
    colunas: ({ nome }) => `SELECT name, type, "notnull" = 0 AND pk = 0, pk > 0 FROM pragma_table_xinfo(${sqlite.texto(nome)}, 'main') WHERE hidden <> 1 ORDER BY cid`,
    indices: ({ nome }) => `SELECT i.name, COALESCE(c.name, '(expressão)'), i."unique", i.origin = 'pk' FROM pragma_index_list(${sqlite.texto(nome)}, 'main') i, pragma_index_info(i.name, 'main') c ORDER BY i.origin <> 'pk', i.name, c.seqno`,
    declaracao: ({ nome }) => `SELECT sql FROM main.sqlite_schema WHERE type = 'table' AND name = ${sqlite.texto(nome)} COLLATE NOCASE`,
    estrangeiras: ({ nome }) => `SELECT id, "from", "table", COALESCE("to", (SELECT name FROM pragma_table_info("table", 'main') WHERE pk = seq + 1)) FROM pragma_foreign_key_list(${sqlite.texto(nome)}, 'main') ORDER BY id, seq`,
    referencias: ({ nome }) => `SELECT f.id, f."from", m.name, COALESCE(f."to", (SELECT name FROM pragma_table_info(f."table", 'main') WHERE pk = f.seq + 1))
        FROM main.sqlite_schema m, pragma_foreign_key_list(m.name, 'main') f WHERE m.type = 'table' AND f."table" = ${sqlite.texto(nome)} COLLATE NOCASE ORDER BY m.name, f.id, f.seq`,
    gatilhos: ({ nome }) => `SELECT name, '' FROM main.sqlite_schema WHERE type = 'trigger' AND tbl_name = ${sqlite.texto(nome)} COLLATE NOCASE ORDER BY 1`,
    criacao: async ({ nome }, ler) => (await ler(`SELECT sql FROM main.sqlite_schema WHERE tbl_name = ${sqlite.texto(nome)} AND sql IS NOT NULL AND type <> 'trigger' ORDER BY type = 'index', name`)).map(([sql]) => sql).join(';\n'),

    /** Em outra linha de execução: uma consulta demorada não pode travar a IDE. */
    async abrir({ arquivo }, _, aoCair) {
        if (!fs.existsSync(arquivo)) {
            throw new Error('O arquivo deste banco não existe mais neste lugar.'); // abrir criaria um vazio
        }
        const parar = new Int32Array(new SharedArrayBuffer(4));
        const trabalho = new Worker(path.join(__dirname, 'sqlite.js'), { workerData: { arquivo, linhas: LINHAS, resultados: RESULTADOS, parar } });
        let espera = null;
        const terminar = (e, valor) => {
            const [resolve, reject] = espera ?? [];
            espera = null;
            e ? reject?.(e) : resolve?.(valor);
        };
        trabalho.on('message', ({ erro, valor }) => terminar(erro && new Error(erro), valor));
        trabalho.on('error', (e) => { terminar(e); aoCair(); });
        trabalho.on('exit', () => { terminar(new Error('cancelado')); aoCair(); });
        const pedir = (sql) => new Promise((resolve, reject) => { espera = [resolve, reject]; trabalho.postMessage(sql); });
        await pedir('SELECT count(*) FROM sqlite_schema'); // só aqui o SQLite descobre que o arquivo é outra coisa
        return {
            rodar: async (sql) => (await pedir(sql)).map((r) => (r.linhas ? { ...r, linhas: r.linhas.map((l) => l.map(escrito)) } : r)),
            // com muitas linhas guardadas, só o terminate() não interrompe a leitura: ela também é avisada, e a tela não espera
            cancelar: () => {
                Atomics.store(parar, 0, 1);
                terminar(new Error('cancelado'));
                aoCair();
                trabalho.terminate();
            },
            fechar: () => { trabalho.terminate(); },
        };
    },
};

module.exports = { CONECTORES: { mysql, postgres, sqlserver, sqlite } };
