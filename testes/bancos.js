'use strict';
// A ferramenta Bancos de dados, com um SQLite de verdade. Os outros três bancos estão em testes/conectores.js.
// Uso: npm run test:bancos

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const pastaDeTeste = require('./preparar');
const { app, dialog } = require('electron');
const { perigoDe } = require('../principal/bancos');

const base = pastaDeTeste('phptypes-bancos-');
const loja = path.join(base, 'loja');
const arquivo = path.join(base, 'loja.sqlite');
fs.mkdirSync(loja);
fs.writeFileSync(path.join(loja, 'index.php'), '<?php\n');
{
    const banco = new DatabaseSync(arquivo);
    banco.exec(`CREATE TABLE livro (id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, nota REAL); CREATE TABLE vazia (x); CREATE TABLE item (id INTEGER PRIMARY KEY, livro_id INTEGER REFERENCES livro, codigo TEXT UNIQUE); CREATE INDEX item_livro ON item (livro_id, codigo); CREATE TRIGGER item_novo AFTER INSERT ON item BEGIN SELECT 1; END; CREATE VIEW bons AS SELECT * FROM livro WHERE nota > 4;
        WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 450) INSERT INTO livro SELECT x, 'Livro ' || x || ' <b>', CASE WHEN x % 2 THEN 4.5 END FROM n`);
    banco.close();
}
// Os bancos que a ferramenta Docker teria posto no projeto.
fs.writeFileSync(path.join(loja, '.env'), 'DB_HOST=127.0.0.1\nDB_PORT=1\nDB_DATABASE=loja\nDB_USERNAME=app\nDB_PASSWORD=senha-do-docker\n');
Object.assign(process.env, { PHPTYPES_DADOS: path.join(base, 'dados'), PHPTYPES_SEM_NAVEGADOR: '1' });
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

const perguntas = [];
let resposta = 0;
dialog.showMessageBox = async (_, opcoes) => { perguntas.push(opcoes); return { response: resposta }; };
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [arquivo] });

for (const [sql, perigoso] of [
    ['DELETE FROM a', true], ['delete from a where id = 1', false], ['UPDATE a SET b = 1', true], ["UPDATE a SET b = 'where'", true], ['SELECT 1; DROP TABLE a', true],
    ['-- drop table a\nSELECT 1', false], ["SELECT 'drop table'", false], ['truncate a', true], ['SELECT 1\nGO\nDELETE FROM a', true], ['/* x */ DELETE FROM a -- where', true],
]) {
    assert.strictEqual(perigoDe(sql) !== null, perigoso, sql);
}

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const ate = async (nome, codigo) => {
        for (const fim = Date.now() + 15_000; Date.now() < fim;) {
            if (await js(codigo).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(40);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("[$('bancos'), $('conexao-pagina'), $('tabela-pagina'), $('sql-pagina'), $('recados')].map((e) => e.innerText.slice(0, 1500)).join('\\n---\\n')")}`);
    };
    const foto = async (nome) => process.env.PHPTYPES_FOTOS && (await pausa(400), fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG()));
    const no = (nome) => `[...document.querySelectorAll('.no-do-banco')].find((l) => l.querySelector('span')?.textContent === '${nome}')`;
    const menu = async (nome, item) => {
        await js(`${no(nome)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 90, clientY: 200 }))`);
        await js(`[...$('menu').children].find((b) => b.innerText.startsWith('${item}')).click()`);
    };
    const escrever = async (texto) => {
        await ate('campo do nome', "document.activeElement.placeholder === 'Nome da pasta'");
        await js(`document.activeElement.value = '${texto}'; document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`);
        await ate(`pasta ${texto}`, `Boolean(${no(texto)})`);
    };
    const por = (id, valor) => js(`$('${id}').value = ${JSON.stringify(valor)}; $('${id}').dispatchEvent(new Event('input'))`);
    const salvar = () => js("$('con-salvar').click()");
    const guardado = () => fs.readFileSync(path.join(base, 'dados', 'conexoes'), 'utf8');

    await ate('abre', '!!editor && projeto !== null');
    await js("document.querySelector('[data-ferramenta=bancos]').click()");
    await ate('começa vazio', "!$('bancos-vazio').hidden");

    // Pastas
    await js("$('bancos-pasta').click()");
    await escrever('Clientes');
    await menu('Clientes', 'Nova pasta');
    await escrever('Loja Centro');
    await menu('Loja Centro', 'Renomear');
    await escrever('Loja do Centro');

    // Conexões
    await menu('Loja do Centro', 'Nova conexão');
    await ate('abre a ficha na pasta', "!$('conexao-pagina').hidden && $('con-pasta').selectedOptions[0].textContent === 'Clientes / Loja do Centro' && $('con-porta').value === '3306'");
    await js("document.querySelector('[name=banco][value=sqlserver]').click()");
    await ate('troca a porta, o usuário e a segurança', "$('con-porta').value === '1433' && $('con-usuario').value === 'sa' && $('con-seguranca').value === 'sem-conferir'");
    await por('con-servidor', 'banco.exemplo.com');
    await ate('pela rede, com criptografia', "$('con-seguranca').value === 'tls'");
    await foto('100-conexao');
    await por('con-servidor', '127.0.0.1');
    await por('con-porta', '1');
    await por('con-senha', 'segredo-123');
    await js("$('con-testar').click()");
    await ate('o teste explica o erro', "$('con-aviso').className === 'erro' && $('con-aviso').textContent.startsWith('Nada respondeu')");
    await por('con-nome', 'Servidor');
    await salvar();
    await ate('salva', `Boolean(${no('Servidor')}) && $('conexao-pagina').hidden`);
    assert(!JSON.stringify(await js('ponte.lerConexoes()')).includes('segredo'), 'a senha não vai para a tela');
    assert(!guardado().includes('segredo') && !Buffer.from(guardado(), 'base64').toString('latin1').includes('segredo'), 'e fica cifrada');
    await menu('Servidor', 'Editar conexão');
    await ate('a ficha não mostra a senha', "$('con-senha').value === '' && $('con-senha').placeholder.startsWith('Guardada')");
    await por('con-servidor', 'outro.exemplo.com');
    await salvar();
    await ate('a senha guardada não vai para outro servidor', "$('con-aviso').textContent.includes('Escreva a senha de novo')");
    await js("document.querySelector('.aba.ativa .fechar').click()");
    await js(`${no('Servidor')}.querySelector('i').click()`);
    await ate('o erro aparece na árvore', "document.querySelector('#bancos-lista p.com-erro')?.textContent.startsWith('Nada respondeu')");

    await js("$('bancos-nova').click(); document.querySelector('[name=banco][value=sqlite]').click()");
    await js("$('con-escolher').click()");
    await ate('escolhe o arquivo', "$('con-arquivo').value.endsWith('loja.sqlite') && $('con-servidor').closest('[data-de]').hidden");
    await js("$('con-testar').click()");
    await ate('conecta', "$('con-aviso').textContent === 'Conectou!'");
    await salvar();
    await ate('usa o nome do arquivo', `Boolean(${no('loja.sqlite')})`);

    // Árvore
    await js(`${no('loja.sqlite')}.click()`);
    await ate('tabelas', `Boolean(${no('livro')} && ${no('vazia')}) && !${no('bons')} && ${no('Tabelas')}.innerText.endsWith('3') && !${no('Funções')}`);
    await js(`${no('Visões')}.click()`);
    await ate('visões', `Boolean(${no('bons')})`);
    await js(`${no('livro')}.querySelector('i').click()`);
    await ate('agrupa', "[...document.querySelectorAll('.no-do-banco span')].map((s) => s.textContent).join('|').includes('livro|Campos|Índices|Chaves estrangeiras|Gatilhos|Scripts SQL|vazia|Visões|bons')");
    await js(`${no('Campos')}.click()`);
    await ate('colunas', `${no('titulo')}?.innerText.includes('text') && ${no('nota')}?.innerText.includes('real ?')`);
    await js(`{ const [de, para] = [${no('loja.sqlite')}, ${no('Clientes')}]; const d = new DataTransfer(); de.dispatchEvent(new DragEvent('dragstart', { dataTransfer: d })); para.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }`);
    await ate('arrasta para a pasta', "conexaoDe(conexoes.find((c) => c.nome === 'loja.sqlite').dentro)?.nome === 'Clientes'");
    await assert.rejects(js("ponte.moverConexao(conexoes.find((c) => c.nome === 'Clientes').id, conexoes.find((c) => c.nome === 'Loja do Centro').id)"), /dentro dela mesma/);

    // Grupos e scripts
    await js(`${no('livro')}.querySelector('i').click(); ${no('item')}.querySelector('i').click()`);
    for (const grupo of ['Índices', 'Chaves estrangeiras', 'Gatilhos', 'Scripts SQL']) {
        await js(`${no(grupo)}.click()`);
    }
    await ate('índices', `${no('item_livro')}?.innerText.includes('livro_id, codigo') && document.querySelector('#bancos-lista').innerText.includes('codigo · único')`);
    await ate('chaves estrangeiras e gatilhos', `${no('livro_id → livro')}?.innerText.endsWith('id') && Boolean(${no('item_novo')})`);
    await js(`${no('UPDATE')}.click()`);
    await ate('abre o script', "editorDoSql?.getValue().replaceAll('\\r', '') === 'UPDATE main.\"item\"\\nSET \"livro_id\" = :livro_id,\\n    \"codigo\" = :codigo\\nWHERE \"id\" = :id;' && $('sql-rodar').textContent === 'Executar seleção'");
    await foto('103-grupos');
    await js(`${no('SELECT')}.click()`);
    await ate('sem apagar o que estava escrito', "editorDoSql.getValue().startsWith('UPDATE') && selecaoDoSql().startsWith('SELECT') && selecaoDoSql().endsWith('LIMIT 100;')");
    await js("$('sql-rodar').click()");
    await ate('e executa só ele', "$('sql-resultado').innerText.includes('0 linhas') && $('sql-resultado').innerText.includes('livro_id')");
    await js("editorDoSql.setValue('')");
    await js(`${no('CREATE')}.click()`);
    await ate('o CREATE traz os índices', "/^CREATE TABLE item[^]*CREATE INDEX item_livro[^]*;$/.test(editorDoSql.getValue())");
    await js(`${no('item')}.querySelector('i').click()`);

    // Dados
    await js(`${no('livro')}.click()`);
    await ate('mostra a tabela', "document.querySelectorAll('#tabela-dados tbody tr').length === 200 && $('tabela-quais').textContent === '1 a 200'");
    assert.deepStrictEqual(await js("[...document.querySelectorAll('#tabela-dados tbody tr')].slice(0, 2).map((l) => [...l.children].map((c) => c.textContent))"), [['1', '1', 'Livro 1 <b>', '4.5'], ['2', '2', 'Livro 2 <b>', 'NULL']]);
    await foto('101-tabela');
    await js("$('tabela-depois').click()");
    await ate('próximas', "$('tabela-quais').textContent === '201 a 400'");
    await js("$('tabela-depois').click()");
    await ate('últimas', "$('tabela-quais').textContent === '401 a 450' && $('tabela-depois').disabled");

    // SQL
    await js("$('tabela-sql').click()");
    await ate('abre o SQL', "!$('sql-pagina').hidden && editorDoSql.hasTextFocus()");
    const executar = async (sql) => {
        await js(`editorDoSql.setValue(${JSON.stringify(sql)}); $('sql-rodar').click()`);
        await ate(sql.slice(0, 40), '!resultadosDoSql.get(chaveDoSql())?.rodando');
        return js("$('sql-resultado').innerText");
    };
    assert.match(await executar("SELECT count(*) AS total FROM livro; INSERT INTO vazia VALUES (1), (2)"), /1 linha[^]*total[^]*450[^]*Feito: 2 linhas/);
    await js("editorDoSql.setValue('SELECT 1 AS um;\\nSELECT 2 AS dois;'); editorDoSql.setSelection({ startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 18 })");
    await ate('a seleção muda o botão', "$('sql-rodar').textContent === 'Executar seleção'");
    await js("$('sql-rodar').click()");
    await ate('executa só a seleção', "$('sql-resultado').innerText.includes('dois') && !$('sql-resultado').innerText.includes('um')");
    await foto('102-sql');
    assert.match(await executar('SELECT * FROM nao_tem'), /no such table/);
    perguntas.length = 0;
    resposta = 1;
    await executar('DELETE FROM livro');
    assert.match(perguntas[0].detail, /não tem WHERE/);
    assert.match(await executar('SELECT count(*) AS total FROM livro'), /450/, 'cancelar não apaga');
    assert.match(await executar('WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 2500) SELECT x FROM n'), /2\.500 linhas, mostrando as primeiras 1\.000/);
    await js("editorDoSql.setValue('WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT x FROM n'); $('sql-rodar').click()");
    await ate('vira Cancelar', "$('sql-rodar').textContent === 'Cancelar'");
    await pausa(200);
    await js("$('sql-rodar').click()");
    await ate('cancela', "$('sql-resultado').innerText === 'Comando cancelado.'");
    assert.match(await executar('SELECT 7 AS sete'), /sete/, 'e continua funcionando');
    await pausa(800);
    await js("document.querySelector('.aba.ativa .fechar').click()");
    await menu('loja.sqlite', 'Abrir SQL');
    await ate('o SQL fica guardado', "editorDoSql.getValue() === 'SELECT 7 AS sete'");

    // Functions e procedures: o SQLite não tem, então aqui o banco é de mentira
    const { Bancos } = require('../principal/bancos');
    const verdade = Object.fromEntries(['bases', 'tabelas', 'rotinas', 'parametros', 'scriptDaRotina'].map((n) => [n, Bancos.prototype[n]]));
    Object.assign(Bancos.prototype, {
        bases: async () => ['loja'], tabelas: async () => [],
        rotinas: async (id, b, tipo) => (tipo === 'funcao' ? [{ esquema: 'dbo', nome: 'somar', tipo, numero: '0', detalhe: '' }] : []),
        parametros: async () => [{ nome: '', tipo: 'INT', modo: 'RETORNO' }, { nome: '@a', tipo: 'INT', modo: 'IN' }],
        scriptDaRotina: async (id, b, r, qual) => `-- ${qual} ${r.nome}`,
    });
    await menu('Servidor', 'Atualizar');
    await js(`${no('Servidor')}.getAttribute('aria-expanded') === 'true' || ${no('Servidor')}.click()`);
    await ate('o banco', `Boolean(${no('loja')})`);
    await js(`${no('loja')}.click()`);
    await ate('os quatro grupos', "[...document.querySelectorAll('.no-do-banco span')].map((s) => s.textContent).join('|').includes('loja|Tabelas|Visões|Funções|Procedures')");
    await js(`${no('Procedures')}.click(); ${no('Funções')}.click()`);
    await ate('a function', `Boolean(${no('somar')})`);
    await js(`${no('somar')}.querySelector('i').click()`);
    await ate('os parâmetros', `${no('Retorna')}?.innerText.endsWith('int') && Boolean(${no('@a')})`);
    await js(`${no('somar')}.click()`);
    await ate('abre o código', "selecaoDoSql() === '-- codigo somar'");
    await foto('104-functions');
    await menu('somar', 'Script para executar');
    await ate('e o script para executar', "selecaoDoSql() === '-- chamada somar' && editorDoSql.getValue().startsWith('-- codigo')");
    await menu('loja', 'Atualizar');
    await ate('atualiza o banco', `!${no('somar')} && Boolean(${no('Funções')})`);
    Object.assign(Bancos.prototype, verdade);
    await menu('loja.sqlite', 'Abrir SQL');
    await ate('volta ao SQL do arquivo', "$('sql-onde').textContent === 'loja.sqlite'");

    // Docker do projeto e excluir
    const { textoDoCompose } = require('../principal/docker');
    fs.writeFileSync(path.join(loja, 'compose.yaml'), textoDoCompose('loja-teste', [{ id: 'mysql', prefixo: 'DB' }]));
    await js("$('bancos-docker').click()");
    await ate('traz o banco do Docker', `Boolean(${no('loja (Docker)')}) && conexoes.find((c) => c.nome === 'loja (Docker)').temSenha`);
    await js("$('bancos-docker').click()");
    await ate('sem repetir', "$('recados').innerText.includes('Não achei um banco novo')");
    resposta = 0;
    await menu('Clientes', 'Excluir');
    await ate('o que estava na pasta continua', `!${no('Clientes')} && Boolean(${no('loja.sqlite')} && ${no('Loja do Centro')})`);
    await menu('loja.sqlite', 'Excluir');
    await ate('exclui a conexão e fecha as abas dela', `!${no('loja.sqlite')} && $('sql-pagina').hidden && $('tabela-pagina').hidden`);
    assert(fs.existsSync(arquivo), 'o arquivo continua');
}

const limite = setTimeout(() => terminar(new Error('demorou demais')), 90_000);
function terminar(erro) {
    clearTimeout(limite);
    console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
    app.once('quit', () => process.exit(erro ? 1 : 0));
    require('electron').BrowserWindow.getAllWindows().forEach((j) => j.destroy());
    app.quit();
}
app.once('web-contents-created', (_, tela) => {
    tela.on('console-message', (e) => e.level === 'error' && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', () => testar(tela).then(() => terminar(), terminar));
});
require('../principal/main.js');
