'use strict';

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

/** O que a tela mostra de um resultado. O resto é contado, mas não guardado. */
const LINHAS = 1000;
const RESULTADOS = 20;
const LETRAS = 5000; // de uma célula
const ESPERA = 15_000;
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

// ---------- MySQL ----------

const mysql = {
    porta: 3306,
    nome: (n) => comAspas(n, '`'),
    texto: (v) => require('mysql2').escape(v),
    tabela: ({ base, nome }) => `${mysql.nome(base)}.${mysql.nome(nome)}`,
    pagina: (quantas, pular) => `LIMIT ${quantas} OFFSET ${pular}`,
    bases: "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys') ORDER BY 1",
    tabelas: (base) => `SELECT '', table_name, IF(table_type LIKE '%VIEW%', 'visao', 'tabela') FROM information_schema.tables WHERE table_schema = ${mysql.texto(base)} ORDER BY 2`,
    colunas: ({ base, nome }) => `SELECT column_name, column_type, is_nullable = 'YES', column_key = 'PRI' FROM information_schema.columns
        WHERE table_schema = ${mysql.texto(base)} AND table_name = ${mysql.texto(nome)} ORDER BY ordinal_position`,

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
    nome: (n) => comAspas(n, '"'),
    texto: (v) => `'${v.replaceAll("'", "''")}'`,
    tabela: ({ nome }) => `main.${sqlite.nome(nome)}`,
    pagina: (quantas, pular) => `LIMIT ${quantas} OFFSET ${pular}`,
    tabelas: () => "SELECT '', name, CASE type WHEN 'view' THEN 'visao' ELSE 'tabela' END FROM main.sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY 2",
    colunas: ({ nome }) => `SELECT name, type, "notnull" = 0 AND pk = 0, pk > 0 FROM pragma_table_xinfo(${sqlite.texto(nome)}, 'main') WHERE hidden <> 1 ORDER BY cid`,

    /** Em outra linha de execução: uma consulta demorada não pode travar a IDE. */
    async abrir({ arquivo }, _, aoCair) {
        if (!fs.existsSync(arquivo)) {
            throw new Error('O arquivo deste banco não existe mais neste lugar.'); // abrir criaria um vazio
        }
        const trabalho = new Worker(path.join(__dirname, 'sqlite.js'), { workerData: { arquivo, linhas: LINHAS, resultados: RESULTADOS } });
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
            cancelar: () => { trabalho.terminate(); },
            fechar: () => { trabalho.terminate(); },
        };
    },
};

module.exports = { CONECTORES: { mysql, postgres, sqlserver, sqlite } };
