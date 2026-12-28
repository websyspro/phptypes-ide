'use strict';
// MySQL, PostgreSQL e SQL Server de verdade: containers do Docker e uma instância do LocalDB, só do teste.
// Uso: npm run test:conectores (ou com os nomes: node testes/conectores.js mysql postgres sqlserver)

const assert = require('assert');
const net = require('net');
const { execFileSync } = require('child_process');
const { randomBytes } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CONECTORES } = require('../principal/conectores');
const { Bancos } = require('../principal/bancos');

const SENHA = `Aa1${randomBytes(12).toString('hex')}`;
const NOME = `phptypes-teste-${randomBytes(3).toString('hex')}`;
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const rodar = (programa, ...argumentos) => execFileSync(programa, argumentos, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const desfazer = [];
const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'phptypes-conectores-')); // o LocalDB criaria os arquivos na pasta do usuário
desfazer.push(() => fs.rmSync(PASTA, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

function container(imagem, interna, ...env) {
    const nome = `${NOME}-${interna}`;
    desfazer.push(() => rodar('docker', 'rm', '--force', '--volumes', nome));
    rodar('docker', 'run', '--detach', '--pull', 'never', '--name', nome, '--publish', `127.0.0.1::${interna}`, ...env.flatMap((e) => ['--env', e]), imagem);
    return Number(/:(\d+)/.exec(rodar('docker', 'port', nome, String(interna)))[1]);
}

/** O LocalDB só atende por um pipe do Windows; aqui ele ganha uma porta. */
async function localDb() {
    desfazer.push(() => { rodar('sqllocaldb', 'stop', NOME, '-k'); rodar('sqllocaldb', 'delete', NOME); });
    rodar('sqllocaldb', 'create', NOME, '-s');
    const pipe = /np:(\\\\\S+)/.exec(rodar('sqllocaldb', 'info', NOME))[1];
    rodar('sqlcmd', '-S', `np:${pipe}`, '-E', '-b', '-Q', `CREATE LOGIN teste WITH PASSWORD = '${SENHA}'; ALTER SERVER ROLE sysadmin ADD MEMBER teste;`);
    const ponte = net.createServer((s) => {
        const p = net.connect(pipe);
        s.pipe(p).pipe(s);
        [s, p].forEach((x) => x.on('error', () => { s.destroy(); p.destroy(); }));
    });
    await new Promise((r) => { ponte.listen(0, '127.0.0.1', r); });
    desfazer.push(() => ponte.close());
    return ponte.address().port;
}

const BANCOS = {
    mysql: {
        subir: async () => ({ porta: container('mysql:8.4', 3306, `MYSQL_ROOT_PASSWORD=${SENHA}`), usuario: 'root' }),
        criar: 'CREATE DATABASE loja; CREATE TABLE loja.livro (id BIGINT PRIMARY KEY, titulo VARCHAR(40) NOT NULL, preco DECIMAL(20,4), quando DATETIME, capa BLOB, extra JSON); CREATE VIEW loja.caros AS SELECT * FROM loja.livro WHERE preco > 10',
        inserir: "INSERT INTO loja.livro VALUES (9007199254740993, 'Ação ''x''', 1234567890123456.7891, '2026-12-28 10:20:30', x'00ff', '{\"a\": 1}'), (2, 'b', NULL, NULL, NULL, NULL)",
        linha: ['9007199254740993', "Ação 'x'", '1234567890123456.7891', '2026-12-28 10:20:30', '0x00ff', '{"a": 1}'],
        colunas: [['id', 'bigint', '0', '1'], ['titulo', 'varchar(40)', '0', '0']],
        lenta: 'SELECT SLEEP(30)', esquema: '', muitas: 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 900) SELECT a.x FROM n a, (SELECT 1 UNION ALL SELECT 2) b',
    },
    postgres: {
        subir: async () => ({ porta: container('postgres:17', 5432, `POSTGRES_PASSWORD=${SENHA}`), usuario: 'postgres' }),
        antes: 'CREATE DATABASE loja',
        criar: 'CREATE TABLE livro (id BIGINT PRIMARY KEY, titulo VARCHAR(40) NOT NULL, preco DECIMAL(20,4), quando TIMESTAMP, capa BYTEA, extra JSONB); CREATE VIEW caros AS SELECT * FROM livro WHERE preco > 10',
        inserir: "INSERT INTO livro VALUES (9007199254740993, 'Ação ''x''', 1234567890123456.7891, '2026-12-28 10:20:30', '\\x00ff', '{\"a\": 1}'), (2, 'b', NULL, NULL, NULL, NULL)",
        linha: ['9007199254740993', "Ação 'x'", '1234567890123456.7891', '2026-12-28 10:20:30', '\\x00ff', '{"a": 1}'],
        colunas: [['id', 'bigint', 'f', 't'], ['titulo', 'character varying(40)', 'f', 'f']],
        lenta: 'SELECT pg_sleep(30)', esquema: 'public', muitas: 'SELECT generate_series(1, 1800)',
    },
    sqlserver: {
        subir: async () => ({ porta: await localDb(), usuario: 'teste' }),
        antes: `CREATE DATABASE loja ON (NAME = loja, FILENAME = '${path.join(PASTA, 'loja.mdf')}') LOG ON (NAME = loja_log, FILENAME = '${path.join(PASTA, 'loja_log.ldf')}')`,
        criar: 'CREATE TABLE livro (id BIGINT PRIMARY KEY, titulo NVARCHAR(40) NOT NULL, preco DECIMAL(10,2), quando DATETIME2(0), capa VARBINARY(9), extra DATE)\nGO\nCREATE VIEW caros AS SELECT * FROM livro WHERE preco > 10',
        inserir: "INSERT INTO livro VALUES (9007199254740993, N'Ação ''x''', 12.5, '2026-12-28 10:20:30', 0x00ff, '2026-12-28'), (2, 'b', NULL, NULL, NULL, NULL)",
        linha: ['9007199254740993', "Ação 'x'", '12.5', '2026-12-28 10:20:30.000', '0x00ff', '2026-12-28'],
        colunas: [['id', 'bigint', '0', '1'], ['titulo', 'nvarchar(40)', '0', '0']],
        lenta: "WAITFOR DELAY '00:00:30'", esquema: 'dbo', muitas: 'SELECT TOP 1800 a.object_id FROM sys.all_columns a',
    },
};

async function conferir(qual) {
    const { subir, antes, criar, inserir, linha, colunas, lenta, esquema, muitas } = BANCOS[qual];
    const c = CONECTORES[qual];
    const conexao = { servidor: '127.0.0.1', senha: SENHA, seguranca: 'nenhuma', ...await subir() };
    const abrir = async (base) => {
        for (const fim = Date.now() + 60_000; ;) { // o container ainda está começando
            try {
                return await c.abrir(conexao, base, () => {});
            } catch (e) {
                if (Date.now() > fim) {
                    throw e;
                }
                await pausa(1000);
            }
        }
    };
    let banco = await abrir('');
    if (qual === 'postgres') { // o primeiro início dele reinicia uma vez
        await pausa(3000);
        banco = await abrir('');
    }
    const fora = await c.abrir({ ...conexao, senha: 'errada' }, '', () => {}).then(() => null, (e) => e);
    assert(fora, 'a senha errada não entra');
    console.log(qual, 'recusa:', fora.code ?? '', fora.message.split('\n')[0]);
    if (antes) {
        await banco.rodar(antes);
        banco.fechar();
        banco = await abrir('loja');
    }
    await banco.rodar(criar);
    const [feito] = await banco.rodar(inserir);
    assert.deepStrictEqual(feito, { afetadas: 2 });
    assert((await banco.rodar(c.bases))[0].linhas.some(([n]) => n === 'loja'));
    assert.deepStrictEqual((await banco.rodar(c.tabelas('loja')))[0].linhas, [[esquema, 'caros', 'visao'], [esquema, 'livro', 'tabela']]);
    const livro = { base: 'loja', esquema, nome: 'livro' };
    assert.deepStrictEqual((await banco.rodar(c.colunas(livro)))[0].linhas.slice(0, 2), colunas);
    const [pagina] = await banco.rodar(`SELECT * FROM ${c.tabela(livro)} ORDER BY ${c.nome('id')} ${c.pagina(1, 1)}`);
    assert.deepStrictEqual(pagina.linhas, [linha]);
    const [grande] = await banco.rodar(muitas);
    assert.deepStrictEqual([grande.linhas.length, grande.total], [1000, 1800]);
    const dois = await banco.rodar('SELECT 1 AS a; SELECT 2 AS b');
    assert.deepStrictEqual(dois.map((r) => [r.colunas, r.linhas]), [[['a'], [['1']]], [['b'], [['2']]]]);
    await assert.rejects(banco.rodar('SELEC 1'));
    const inicio = Date.now();
    const espera = banco.rodar(lenta).then((r) => r, (e) => e);
    await pausa(500);
    await banco.cancelar();
    await espera;
    assert(Date.now() - inicio < 10_000, 'cancela de verdade');
    assert.deepStrictEqual((await banco.rodar('SELECT 1 AS a'))[0].linhas, [['1']], 'e a conexão continua');
    banco.fechar();
    await explorar(qual, conexao, livro, linha);
    console.log('ok', qual);
}

/** O caminho da tela: da conexão guardada até a página da tabela. */
async function explorar(banco, conexao, livro, linha) {
    const semCifra = { isEncryptionAvailable: () => true, encryptString: (t) => Buffer.from(t), decryptString: (b) => b.toString() };
    const bancos = new Bancos(() => path.join(PASTA, `conexoes-${banco}`), semCifra);
    try {
        const id = bancos.guardarConexao({ ...conexao, banco, nome: 'teste', base: '' });
        await bancos.testar({ ...conexao, id, banco, nome: 'teste', base: '', senha: '' });
        assert((await bancos.bases(id)).includes('loja'));
        assert.deepStrictEqual((await bancos.tabelas(id, 'loja')).map((t) => t.nome), ['caros', 'livro']);
        assert.deepStrictEqual((await bancos.colunas(id, 'loja', livro)).slice(0, 2).map((c) => [c.nome, c.nulo, c.chave]), [['id', false, true], ['titulo', false, false]]);
        assert.deepStrictEqual((await bancos.linhas(id, 'loja', livro, 0)).linhas[1], linha);
        assert.deepStrictEqual((await bancos.linhas(id, 'loja', { ...livro, nome: 'caros' }, 0)).linhas, [linha], 'uma visão não tem chave');
        assert.strictEqual((await bancos.rodarSql(id, 'loja', 'SELECT 1 AS a')).resultados.length, 1);
    } finally {
        bancos.fechar();
    }
}

const pedidos = process.argv.slice(2).filter((n) => Object.hasOwn(BANCOS, n));
Promise.allSettled((pedidos.length > 0 ? pedidos : Object.keys(BANCOS)).map((n) => conferir(n).catch((e) => { e.message = `${n}: ${e.message}`; throw e; }))).then((fins) => {
    for (const f of desfazer.reverse()) {
        try { f(); } catch (e) { console.log('não limpou:', e.message); }
    }
    const erros = fins.filter((f) => f.reason);
    erros.forEach((f) => console.log(`FALHOU: ${f.reason.stack}`));
    erros.length > 0 || console.log('TUDO CERTO');
    process.exit(erros.length > 0 ? 1 : 0);
});
