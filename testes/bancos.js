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
    await ate('tabelas', `Boolean(${no('livro')} && ${no('vazia')}) && !${no('bons')} && ${no('Tabelas')}.innerText.endsWith('(3)') && !${no('Funções')}`);
    await js(`${no('Visões')}.click()`);
    await ate('visões', `Boolean(${no('bons')})`);
    await js(`${no('livro')}.querySelector('i').click()`);
    await ate('agrupa', "[...document.querySelectorAll('.no-do-banco span')].map((s) => s.textContent).join('|').includes('livro|Colunas|Chaves|Chaves estrangeiras|Índices|Referências|Gatilhos|Scripts SQL|vazia|Visões|bons')");
    await ate('conta sem abrir o grupo', `${no('Colunas')}.innerText.endsWith('(3)') && ${no('Colunas')}.getAttribute('aria-expanded') === 'false'`);
    await js(`${no('Colunas')}.click()`);
    await ate('colunas', `${no('titulo')}?.innerText.includes('(TEXT)') && ${no('titulo')}.innerText.startsWith('A-Z') && ${no('nota')}?.innerText.startsWith('123') && ${no('nota')}.title.includes('aceita NULL') && ${no('id')}.classList.contains('coluna-chave')`);
    await js(`{ const [de, para] = [${no('loja.sqlite')}, ${no('Clientes')}]; const d = new DataTransfer(); de.dispatchEvent(new DragEvent('dragstart', { dataTransfer: d })); para.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }`);
    await ate('arrasta para a pasta', "conexaoDe(conexoes.find((c) => c.nome === 'loja.sqlite').dentro)?.nome === 'Clientes'");
    await assert.rejects(js("ponte.moverConexao(conexoes.find((c) => c.nome === 'Clientes').id, conexoes.find((c) => c.nome === 'Loja do Centro').id)"), /dentro dela mesma/);

    // Grupos e scripts
    await js(`${no('livro')}.querySelector('i').click(); ${no('item')}.querySelector('i').click()`);
    for (const grupo of ['Chaves', 'Índices', 'Chaves estrangeiras', 'Gatilhos']) {
        await js(`${no(grupo)}.click()`);
    }
    await ate('chave primária', `Boolean(${no('ITEM_PK(id)')}) && ${no('Chaves')}.innerText.endsWith('(1)')`);
    await js(`${no('livro')}.querySelector('i').click()`);
    const doLivro = `[...document.querySelectorAll('.no-do-banco')].filter((l) => l.dataset.no.includes('livro'))`;
    await js(`${doLivro}.find((l) => l.querySelector('span').textContent === 'Referências').click()`);
    await ate('referências', `${doLivro}.some((l) => l.title === 'item.FK_item_livro_id_livro_id · livro_id → id')`);
    await js(`${no('livro')}.querySelector('i').click()`);
    await ate('índices', `${no('item_livro')}?.title.includes('livro_id, codigo') && [...document.querySelectorAll('.no-do-banco')].some((l) => l.title.endsWith('codigo · único'))`);
    await ate('chaves estrangeiras e gatilhos', `${no('FK_item_livro_id_livro_id')}?.title.endsWith('livro_id → livro(id)') && Boolean(${no('item_novo')})`);
    await ate('Scripts SQL é uma pasta, sem itens dentro', `!${no('UPDATE')} && !${no('SELECT')} && !${no('Scripts SQL')}.hasAttribute('aria-expanded')`);
    await foto('103-grupos');
    await js(`${no('item')}.querySelector('i').click()`);

    // Dados
    await js(`${no('livro')}.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))`);
    assert.strictEqual(await js('tabelasAbertas.size'), 0, 'um clique não abre');
    await js(`${no('livro')}.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))`);
    await ate('mostra a tabela', "document.querySelectorAll('#tabela-dados tbody tr').length === 200 && $('tabela-quais').textContent === '1 a 200'");
    assert.deepStrictEqual(await js("[...document.querySelectorAll('#tabela-dados tbody tr')].slice(0, 2).map((l) => [...l.children].map((c) => c.textContent))"), [['1', '1', 'Livro 1 <b>', '4.5'], ['2', '2', 'Livro 2 <b>', 'NULL']]);
    // Seleção de célula: clique, setas e Ctrl+C
    await js("window.copiado = null; navigator.clipboard.writeText = async (t) => { window.copiado = t; }; 0");
    const marcada = "[...document.querySelectorAll('#tabela-dados td.marcada')].map((c) => c.textContent).join()";
    await js("document.querySelectorAll('#tabela-dados tbody tr')[0].children[2].click()");
    assert.strictEqual(await js(marcada), 'Livro 1 <b>');
    assert.strictEqual(await js("[...document.querySelectorAll('#tabela-dados .do-marcado')].map((c) => c.textContent).join()"), 'titulo,1', 'destaca a coluna e a linha');
    const tecla = (opcoes) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...${JSON.stringify(opcoes)} }))`);
    await tecla({ key: 'ArrowDown' });
    await tecla({ key: 'ArrowRight' });
    assert.strictEqual(await js(marcada), 'NULL');
    await tecla({ key: 'ArrowLeft' });
    await tecla({ key: 'c', code: 'KeyC', ctrlKey: true });
    await ate('copia a célula', "window.copiado === 'Livro 2 <b>'");
    await foto('101-tabela');

    // Edição no Grid: fica na tela até Salvar, que mostra o UPDATE antes
    const celula = (linha, coluna) => `document.querySelectorAll('#tabela-dados tbody tr')[${linha}].children[${coluna}]`;
    const digitar = async (linha, coluna, valor, tecla = 'Enter') => {
        await js(`${celula(linha, coluna)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
        await js(`{ const t = ${celula(linha, coluna)}.querySelector('textarea'); t.value = ${JSON.stringify(valor)}; t.dispatchEvent(new KeyboardEvent('keydown', { key: '${tecla}', bubbles: true, cancelable: true })); }`);
    };
    const noBanco = async () => (await js("ponte.linhasDaTabela(tabelaAberta.id, tabelaAberta.base, tabelaAberta.tabela, 0).then((r) => r.linhas.slice(0, 2))"));
    const antes = await noBanco();
    await digitar(0, 2, 'desisti', 'Escape');
    assert.strictEqual(await js('tabelaAberta.mudancas.size'), 0, 'Esc desiste');
    await digitar(0, 2, "D'Ávila; DROP TABLE livro");
    await digitar(1, 3, '3.5');
    assert.deepStrictEqual(await js("[$('tabela-pendentes').textContent, $('tabela-depois').disabled, $('tabela-atualizar').disabled, abasDosBancos()[0].suja]"), ['2 mudanças por gravar', false, true, true]);
    assert.deepStrictEqual(await noBanco(), antes, 'nada gravado antes de Salvar');
    await foto('114-editando');
    await js("$('tabela-salvar').click()");
    await ate('mostra o UPDATE', "$('confirmacao').open && $('confirmacao-texto').textContent.includes('UPDATE main.\"livro\" SET \"titulo\" = ')");
    await foto('115-gravar');
    await js("$('confirmacao-ok').click()");
    await ate('gravou', "$('recados').innerText.includes('Gravado: 2 linhas') && tabelaAberta.resposta?.linhas[0][1] === \"D'Ávila; DROP TABLE livro\"");
    assert.deepStrictEqual((await noBanco()).map((l) => [l[1], l[2]]), [["D'Ávila; DROP TABLE livro", antes[0][2]], [antes[1][1], '3.5']]);
    // um que falha (titulo é NOT NULL) não deixa o outro gravado
    await digitar(1, 2, 'não fica');
    await js(`${celula(0, 2)}.click(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await js("$('tabela-salvar').click()");
    await ate('pede para gravar', "$('confirmacao').open");
    await js("$('confirmacao-ok').click()");
    await ate('recusa', "$('recados').innerText.includes('NOT NULL')");
    assert.strictEqual((await noBanco())[1][1], antes[1][1], 'tudo ou nada');
    await js("$('tabela-descartar').click()");
    assert.strictEqual(await js('tabelaAberta.mudancas.size'), 0);
    // volta ao que era, para o resto do teste
    await digitar(0, 2, antes[0][1]);
    await js(`${celula(1, 3)}.click(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await js("$('tabela-salvar').click()");
    await ate('pede de novo', "$('confirmacao').open");
    await js("$('confirmacao-ok').click()");
    await ate('restaurado', "tabelaAberta.mudancas.size === 0 && tabelaAberta.resposta?.linhas[1][2] === null && tabelaAberta.resposta.linhas[0][1] === 'Livro 1 <b>'");

    // A barra: duplicar, nova linha, excluir, contar, última e tamanho da página
    const gravar = async (nome) => {
        await js("$('tabela-salvar').click()");
        await ate(`confirma ${nome}`, "$('confirmacao').open");
        await js("$('confirmacao-ok').click()");
        await ate(nome, "pendentes(tabelaAberta) === 0 && Boolean(tabelaAberta.resposta)");
    };
    const total = async () => { await js("$('tabela-contar').click()"); await ate('conta', "$('tabela-total').textContent !== ''"); return js("$('tabela-total').textContent"); };
    await js(`${celula(0, 2)}.click(); $('tabela-duplicar').click()`);
    assert.deepStrictEqual(await js("[...document.querySelector('#tabela-dados tr.nova').children].map((c) => c.textContent)"), ['+', '', 'Livro 1 <b>', '4.5'], 'sem a chave');
    await js("$('tabela-incluir').click(); $('tabela-excluir').click()");
    assert.strictEqual(await js('tabelaAberta.novas.length'), 1, 'excluir uma nova só a tira');
    await gravar('duplicou');
    assert.strictEqual(await total(), 'de 451');
    // As setas: o fim da página, o da seguinte, um para cada lado e o primeiro
    const linhaMarcada = "document.querySelector('#tabela-dados td.marcada')?.parentElement.sectionRowIndex + 1";
    const seta = async (qual, linha) => { await js(`$('tabela-${qual}').click()`); await ate(`${qual} leva à ${linha}`, `${linhaMarcada} === ${linha}`); };
    await js(`${celula(101, 2)}.click()`);
    await seta('ultima', 200);
    await seta('ultima', 400);
    await seta('depois', 401);
    await seta('antes', 400);
    await seta('primeira', 1);
    await seta('antes', 1);
    await seta('depois', 2);
    await seta('ultima', 200);
    await seta('ultima', 400);
    await seta('ultima', 451);
    await seta('depois', 451);
    assert.strictEqual(await js("$('tabela-quais').textContent"), '1 a 451');
    await js(`${celula(450, 2)}.click(); $('tabela-excluir').click()`);
    assert.deepStrictEqual(await js("[document.querySelectorAll('#tabela-dados tr.excluida').length, $('tabela-pendentes').textContent, $('tabela-atualizar').disabled]"), [1, '1 mudança por gravar', true]);
    await gravar('excluiu');
    await ate('lê de novo até onde estava', "$('tabela-quais').textContent === '1 a 450'");
    assert.strictEqual(await total(), 'de 450');
    await js("$('tabela-tamanho').value = 100; $('tabela-tamanho').dispatchEvent(new Event('change'))");
    await ate('100 por página', "$('tabela-quais').textContent === '1 a 100'");
    await js("$('tabela-tamanho').value = 200; $('tabela-tamanho').dispatchEvent(new Event('change'))");
    await ate('200 de novo', "$('tabela-quais').textContent === '1 a 200'");
    await js(`${celula(0, 2)}.click()`);
    await foto('116-barra');
    // No fim da rolagem entram as próximas linhas, sem perder a marcada
    const aoFim = (qual) => js(`{ const l = document.querySelector('#${qual} .listagem'); l.scrollTop = l.scrollHeight; }`);
    await aoFim('tabela-dados');
    await ate('avança sozinho', "$('tabela-quais').textContent === '1 a 400'");
    assert.deepStrictEqual(await js("[document.querySelectorAll('#tabela-dados tbody tr').length, document.querySelector('#tabela-dados td.marcada').textContent, document.querySelector('#tabela-dados tbody tr:last-child th').textContent]"), [400, 'Livro 1 <b>', '400']);
    await aoFim('tabela-dados');
    await ate('até a última', "$('tabela-quais').textContent === '1 a 450'");
    // Gravar lê de novo até onde já se estava
    await js(`${celula(420, 2)}.click(); $('tabela-duplicar').click()`);
    await gravar('duplicou lá embaixo');
    await ate('continua com todas', "$('tabela-quais').textContent === '1 a 451'");
    await js(`${celula(450, 2)}.click(); $('tabela-excluir').click()`);
    await gravar('excluiu lá embaixo');
    await ate('450 de novo', "$('tabela-quais').textContent === '1 a 450'");
    await js("$('tabela-atualizar').click()");
    await ate('atualizar volta ao começo', "$('tabela-quais').textContent === '1 a 200'");

    await aoFim('tabela-dados');
    await ate('próximas', "$('tabela-quais').textContent === '1 a 400'");

    // Cada duplo clique é uma aba nova, para comparar
    await js(`${no('livro')}.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))`);
    await ate('a segunda aba da mesma tabela', "$('tabela-quais').textContent === '1 a 200' && abasDosBancos().map((a) => a.nome).join('|') === 'livro (1)|livro (2)'");
    await js("abasDosBancos()[0].mostrar()");
    await ate('a primeira continua onde estava', "$('tabela-quais').textContent === '1 a 400'");
    await js("abasDosBancos()[1].mostrar(); abasDosBancos()[1].fechar()");
    await ate('fecha uma e mostra a outra', "!$('tabela-pagina').hidden && $('tabela-quais').textContent === '1 a 400' && abasDosBancos().map((a) => a.nome).join() === 'livro'");

    // O Grid da tabela é o mesmo do SQL: exporta a tabela toda, e cada aba volta onde a rolagem estava
    dialog.showSaveDialog = async (_, o) => ({ canceled: false, filePath: path.join(base, `tabela${path.extname(o.defaultPath)}`) });
    await js("$('tabela-exportar').click(); [...$('menu').querySelectorAll('button')].find((b) => b.textContent.startsWith('CSV')).click()");
    await ate('exporta a tabela', "$('recados').innerText.includes('tabela.csv')");
    assert.strictEqual(fs.readFileSync(path.join(base, 'tabela.csv'), 'utf8').trim().split('\r\n').length, 451, 'todas as linhas, e não a página');
    await js("document.querySelector('#tabela-dados .listagem').scrollTop = 300");
    await pausa(200);
    await js(`abrirSql(tabelaAberta.id, tabelaAberta.base)`);
    await pausa(200);
    await js("abasDosBancos().find((a) => a.nome === 'livro').mostrar()");
    await ate('a rolagem volta', "document.querySelector('#tabela-dados .listagem').scrollTop === 300");
    await foto('113-grid-tabela');

    // SQL
    await js("$('tabela-sql').click()");
    await ate('abre o SQL', "!$('sql-pagina').hidden && editorDoSql.hasTextFocus()");

    // Sugestões e assinatura: o "|" é o cursor
    const noCursor = (texto) => `(() => { const t = ${JSON.stringify(texto)}; editorDoSql.setValue(t.replace('|', '')); const p = editorDoSql.getModel().getPositionAt(t.indexOf('|')); editorDoSql.setPosition(p); return [editorDoSql.getModel(), p]; })()`;
    const sugeridos = (texto) => js(`sugestoesDoSql(...${noCursor(texto)}).then((l) => l.map((i) => i.label))`);
    const assinatura = (texto) => js(`assinaturaDoSql(...${noCursor(texto)}).then((a) => a && [a.signatures[0].label, a.activeParameter])`);
    assert.deepStrictEqual((await sugeridos('SELECT * FROM |')).sort(), ['bons', 'item', 'livro', 'vazia']);
    assert.deepStrictEqual(await sugeridos('SELECT l.| FROM livro l'), ['id', 'titulo', 'nota']);
    assert.deepStrictEqual(await sugeridos('SELECT livro.|'), ['id', 'titulo', 'nota']);
    const gerais = await sugeridos('SELECT | FROM livro');
    assert(['titulo', 'COUNT', 'SUBSTR', 'WHERE', 'item'].every((n) => gerais.includes(n)) && !gerais.includes('ISNULL'), 'campos, funções do SQLite e palavras');
    assert.deepStrictEqual(await assinatura("SELECT SUBSTR(titulo, 'a,b', |) FROM livro"), ['SUBSTR(texto, inicio, [quantos])', 2]);
    assert.strictEqual(await assinatura('SELECT (1 + |'), null);
    assert(await js("funcoesDe('sqlserver').some((f) => f.startsWith('ISNULL(')) && !funcoesDe('mysql').some((f) => f.startsWith('ISNULL('))"));
    await js(`${noCursor('SELECT * FROM |')}; editorDoSql.trigger('teste', 'editor.action.triggerSuggest')`);
    await ate('a lista aparece no editor', "document.querySelector('.suggest-widget.visible')?.innerText.includes('livro')");
    await foto('110-sugestoes');
    await js(`editorDoSql.trigger('teste', 'hideSuggestWidget'); ${noCursor('SELECT SUBSTR(titulo, |')}; editorDoSql.trigger('teste', 'editor.action.triggerParameterHints')`);
    await ate('a assinatura aparece no editor', "document.querySelector('.parameter-hints-widget.visible')?.innerText.includes('SUBSTR')");
    await foto('111-assinatura');
    await js("editorDoSql.setValue('')");
    const executar = async (sql) => {
        await js(`editorDoSql.setValue(${JSON.stringify(sql)}); $('sql-rodar').click()`);
        await ate(sql.slice(0, 40), '!resultadosDoSql.get(chaveDoSql())?.rodando');
        return js("$('sql-resultado').innerText");
    };
    assert.match(await executar("SELECT count(*) AS total FROM livro; INSERT INTO vazia VALUES (1), (2)"), /Resultado 1[^]*Resultado 2[^]*total[^]*450[^]*1 linha/);
    await js("document.querySelectorAll('.abas-do-resultado button')[1].click()");
    await ate('a segunda aba, sem exportar', "$('sql-resultado').innerText.includes('Feito: 2 linhas') && $('sql-exportar') === null || $('sql-exportar').disabled");

    // Exportar: o arquivo leva todas as linhas, e não só as da tela
    const exportado = path.join(base, 'saida');
    dialog.showSaveDialog = async (_, o) => ({ canceled: false, filePath: `${exportado}${path.extname(o.defaultPath)}` });
    await executar("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 1500) SELECT x, 'João; \"a\"' AS nome, '007' AS cod, '=1+1' AS f, NULL AS vazio FROM n");
    await foto('112-exportar');
    await aoFim('sql-resultado');
    await ate('o resultado também avança', "$('sql-quais').textContent === '1.500 linhas' && document.querySelectorAll('#sql-resultado tbody tr').length === 1500");
    for (const [texto, fim] of [['CSV', 'csv'], ['Excel', 'xlsx']]) {
        await js(`$('sql-exportar').click(); [...$('menu').querySelectorAll('button')].find((b) => b.textContent.startsWith('${texto}')).click()`);
        await ate(`exporta ${texto}`, `$('recados').innerText.includes('saida.${fim}')`);
    }
    const linhas = fs.readFileSync(`${exportado}.csv`, 'utf8').split('\r\n');
    assert.deepStrictEqual([linhas[0], linhas[1], linhas.length], ['\uFEFFx;nome;cod;f;vazio', '1;"João; ""a""";007;\'=1+1;', 1502]);
    const excel = fs.readFileSync(`${exportado}.xlsx`);
    assert.strictEqual(excel.toString('latin1', 0, 2), 'PK');

    await js("editorDoSql.setValue('SELECT 1 AS um;\\nSELECT 2 AS dois;'); editorDoSql.setSelection({ startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 18 })");
    await ate('a seleção muda o botão', "$('sql-rodar').textContent === 'Executar seleção'");
    await js("$('sql-rodar').click()");
    await ate('executa só a seleção', "$('sql-resultado').innerText.includes('dois') && !$('sql-resultado').innerText.includes('um')");
    await foto('102-sql');
    await js("editorDoSql.setValue('SELECT 8 AS atalho'); editorDoSql.focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', altKey: true, bubbles: true, cancelable: true }))");
    await ate('Alt+X executa', "$('sql-resultado').innerText.includes('atalho')");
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

    // Scripts SQL: os cards são de cada tabela
    const card = (titulo) => `[...document.querySelectorAll('.salvo')].find((c) => c.querySelector('b').textContent === '${titulo}')`;
    const botao = (titulo, texto) => js(`[...${card(titulo)}.querySelectorAll('button')].find((b) => b.title === '${texto}').click()`);
    const scripts = async (tabela) => {
        await js(`${no(tabela)}.getAttribute('aria-expanded') === 'true' || ${no(tabela)}.querySelector('i').click()`);
        await ate(`os grupos de ${tabela}`, `Boolean(${no('Scripts SQL')})`);
        await js(`${no('Scripts SQL')}.click()`);
        await ate(`cards de ${tabela}`, `!$('salvos-pagina').hidden && $('salvos-onde').textContent.endsWith('${tabela}')`);
    };
    await ate('não há botão Salvar', "!$('sql-salvar') && !$('sql-titulo').classList.contains('editavel')");
    await js(`${no('item')}.getAttribute('aria-expanded') === 'true' && ${no('item')}.querySelector('i').click()`);
    await scripts('livro');
    await js("$('salvos-novo').click()");
    await ate('o Novo abre o editor vazio', "!$('sql-pagina').hidden && editorDoSql.getValue() === '' && $('sql-titulo').textContent === 'Novo script' && !$('sql-editar-titulo').hidden");
    await js("editorDoSql.setValue('SELECT 1 AS um,\\n2 AS dois,\\n3 AS tres,\\n4 AS quatro')");
    perguntas.length = 0;
    await js("document.querySelector('.aba.ativa .fechar').click()");
    await ate('pergunta antes de descartar', "$('confirmacao').open");
    await js("$('confirmacao').close()");
    await js("$('sql-rodar').click()");
    await ate('executar sem título pede o nome', "!$('sql-novo-titulo').hidden && $('sql-titulo').hidden && document.activeElement === $('sql-novo-titulo')");
    const enter = (texto) => js(`$('sql-novo-titulo').value = '${texto}'; $('sql-novo-titulo').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`);
    await enter('Sem relatório');
    await ate('salva e executa na mesma aba', "$('sql-titulo').textContent === 'Sem relatório' && $('sql-resultado').innerText.includes('quatro') && sqlsAbertos.size === 2");
    await js("editorDoSql.setValue(editorDoSql.getValue() + ' '); $('sql-rodar').click()");
    await ate('executar de novo não duplica', "!resultadosDoSql.get(chaveDoSql())?.rodando");
    assert.strictEqual(await js("ponte.lerSalvos(sqlAberto.id, sqlAberto.base, sqlAberto.tabela).then((l) => l.length + '|' + l[0].sql.endsWith('quatro '))"), '1|true');
    await js("document.querySelector('.aba.ativa .fechar').click()");
    await ate('o card está na lista', `!$('salvos-pagina').hidden && ${card('Sem relatório')}.querySelectorAll('button .desenho').length === 3 && sqlsAbertos.size === 1`);
    await foto('105-salvos');
    await js(`${card('Sem relatório')}.querySelector('b').click()`); // o card é o lápis
    await ate('abre em outra aba, sem executar', "!$('sql-pagina').hidden && $('sql-titulo').textContent === 'Sem relatório' && $('sql-resultado').innerText.startsWith('O resultado') && sqlsAbertos.size === 2");
    await scripts('livro');
    await botao('Sem relatório', 'Executar');
    await ate('executa na mesma aba', "$('sql-resultado').innerText.includes('quatro') && sqlsAbertos.size === 2");
    await foto('106-executado');
    await js("$('sql-titulo').click()"); // o título também abre a edição
    await enter('Sem relatório 2');
    await ate('renomeia no lugar', "!$('sql-titulo').hidden && $('sql-titulo').textContent === 'Sem relatório 2' && document.querySelector('.aba.ativa').innerText.startsWith('Sem relatório 2') ");
    await js("$('sql-editar-titulo').click()");
    await enter('Sem relatório');
    await ate('e volta o nome', "$('sql-titulo').textContent === 'Sem relatório'");
    await js("document.querySelector('.aba.ativa .fechar').click()");
    await ate('fechar o script volta aos cards', `!$('salvos-pagina').hidden && Boolean(${card('Sem relatório')}) && document.querySelector('.aba.ativa').innerText.startsWith('Scripts SQL')`);
    await js(`${card('Sem relatório')}.querySelector('b').click()`);
    await ate('e ele abre de novo', "!$('sql-pagina').hidden && sqlsAbertos.size === 2");
    await js(`${no('livro')}.querySelector('i').click()`);
    await scripts('item');
    await ate('a outra tabela não vê os cards', "!document.querySelector('.salvo')");
    await js(`${no('item')}.querySelector('i').click()`);
    await scripts('livro');
    await botao('Sem relatório', 'Excluir');
    await ate('pergunta no diálogo da IDE', "$('confirmacao').open");
    await foto('107-excluir');
    await js("$('confirmacao-ok').click()");
    await ate('exclui o card e a aba dele', "!document.querySelector('.salvo') && sqlsAbertos.size === 1");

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
    assert.deepStrictEqual(await js("(async () => { esquecerSugestoes(sqlAberto.id); editorDoSql.setValue('SELECT somar('); const m = editorDoSql.getModel(); const a = await assinaturaDoSql(m, m.getPositionAt(13)); return a.signatures[0].label; })()"), 'somar(@a int) → int');
    await js("editorDoSql.setValue('-- codigo somar'); editorDoSql.setSelection(editorDoSql.getModel().getFullModelRange())");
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
    await ate('exclui a conexão e fecha as abas dela', `!${no('loja.sqlite')} && !abasDosBancos().some((a) => a.nome.includes('loja.sqlite')) && ![...sqlsAbertos.values()].some((a) => !conexaoDe(a.id)) && $('tabela-pagina').hidden`);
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
