'use strict';
// A ferramenta Bancos de dados, com um SQLite de verdade. Os outros três bancos estão em testes/conectores.js.
// Uso: npm run test:bancos

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const pastaDeTeste = require('./preparar');
const { app, dialog, shell } = require('electron');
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
    assert.deepStrictEqual(await js("[...document.querySelectorAll('#tabela-dados tbody tr')].slice(0, 2).map((l) => [...l.children].map((c) => c.textContent))"), [['1', '1', 'Livro 1 <b>', '4,5'], ['2', '2', 'Livro 2 <b>', 'NULL']]);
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

    // Edição no Grid: fica na tela até Salvar, que grava direto; em edição só valem Salvar e Cancelar
    const celula = (linha, coluna) => `document.querySelectorAll('#tabela-dados tbody tr')[${linha}].children[${coluna}]`;
    const digitar = async (linha, coluna, valor, tecla = 'Enter') => {
        await js(`${celula(linha, coluna)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
        await js(`{ const t = ${celula(linha, coluna)}.querySelector('textarea'); t.value = ${JSON.stringify(valor)}; t.dispatchEvent(new KeyboardEvent('keydown', { key: '${tecla}', bubbles: true, cancelable: true })); }`);
    };
    const noBanco = async () => (await js("ponte.linhasDaTabela(tabelaAberta.id, tabelaAberta.base, tabelaAberta.tabela, 0).then((r) => r.linhas.slice(0, 2))"));
    const antes = await noBanco();
    await digitar(0, 2, 'desisti', 'Escape');
    assert.strictEqual(await js('tabelaAberta.mudancas.size'), 0, 'Esc desiste');
    const botoes = "[$('tabela-salvar').disabled, $('tabela-descartar').disabled, $('tabela-atualizar').disabled]";
    await js(`${celula(0, 2)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); ${celula(0, 2)}.querySelector('textarea').value = 'ainda digitando'`);
    assert.deepStrictEqual(await js(botoes), [true, true, true], 'antes do Enter não há o que salvar');
    await js(`${celula(0, 2)}.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    assert.deepStrictEqual(await js(`[tabelaAberta.mudancas.size, ${celula(0, 2)}.textContent, $('tabela-atualizar').disabled]`), [0, 'Livro 1 <b>', false], 'o Esc volta o valor');
    // F2 abre a célula marcada, com o foco nela ou não
    for (const alvo of ['document.activeElement', 'document.body']) {
        await js(`${celula(0, 2)}.click(); ${alvo === 'document.body' ? 'document.activeElement.blur();' : ''} ${alvo}.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }))`);
        assert.strictEqual(await js(`Boolean(${celula(0, 2)}.querySelector('textarea'))`), true, `F2 em ${alvo}`);
        await js(`${celula(0, 2)}.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    }
    // decimal aparece no formato daqui, e digitado assim grava o número certo
    await digitar(0, 3, '1.234,5');
    assert.deepStrictEqual(await js(`[[...tabelaAberta.mudancas.values()][0], ${celula(0, 3)}.textContent]`), ['1234.5', '1.234,5']);
    assert.strictEqual(await js("formatarDecimal('-1234567.8', 2)"), '-1.234.567,80');
    await js("$('tabela-descartar').click()");
    // Botão direito na célula: o registro da linha, um campo por linha, que também edita
    await js(`${celula(2, 2)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 500, clientY: 300 })); [...$('menu').querySelectorAll('button')].find((b) => b.textContent.startsWith('Ver o registro')).click()`);
    const registro = "[...document.querySelectorAll('#tabela-dados .registro tbody tr')].map((l) => l.children[1].textContent)";
    assert.deepStrictEqual(await js(registro), ['3', 'Livro 3 <b>', '4,5']);
    await foto('130-registro');
    await js("$('tabela-depois').click()");
    await ate('a seta leva ao próximo registro', `${registro}[0] === '4'`);
    { // com o mouse de verdade: o duplo clique no valor abre a caixa
        const wc = require('electron').BrowserWindow.getAllWindows()[0].webContents;
        const ponto = await js("{ const r = document.querySelectorAll('#tabela-dados .registro tbody td')[1].getBoundingClientRect(); ({ x: Math.round(r.x + 40), y: Math.round(r.y + r.height / 2) }) }");
        for (const clickCount of [1, 2]) {
            wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount, ...ponto });
            wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount, ...ponto });
        }
        await ate('duplo clique edita', "Boolean(document.querySelector('#tabela-dados .registro textarea'))");
        await js("document.querySelector('#tabela-dados .registro textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
    }
    await js("document.querySelector('#tabela-dados .registro').dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }))");
    await js("{ const t = document.querySelector('#tabela-dados .registro textarea'); t.value = 'pelo registro'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }");
    assert.deepStrictEqual(await js("[[...tabelaAberta.mudancas.values()], $('tabela-salvar').disabled]"), [['pelo registro'], false]);
    await js("$('tabela-descartar').click()");
    await ate('cancela ali também', `${registro}[1] === 'Livro 4 <b>'`);
    await js("document.querySelector('#tabela-dados .registro').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
    assert.strictEqual(await js("Boolean(document.querySelector('#tabela-dados .registro'))"), false, 'Esc volta à grade');
    // Tab na célula marcada abre o registro, e Tab de novo volta
    const tab = () => js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))");
    await js(`${celula(1, 2)}.click()`);
    await tab();
    assert.strictEqual(await js("Boolean(document.querySelector('#tabela-dados .registro'))"), true, 'Tab abre');
    await tab();
    assert.deepStrictEqual(await js("[Boolean(document.querySelector('#tabela-dados .registro')), document.activeElement.textContent]"), [false, 'Livro 2 <b>'], 'Tab volta à célula');
    // O SELECT de uma tabela só, com a chave, é editável como ela; os outros são só leitura
    assert.deepStrictEqual(await js(`['select * from livro', 'SELECT id, titulo FROM "livro" WHERE id < 3 ORDER BY 1;', 'select * from livro l join item i on 1', 'select count(*) from livro', 'select titulo as t from livro', 'select * from livro, item'].map(tabelaDoSelect)`),
        ['livro', 'livro', null, null, null, null]);
    // No Banco de dados o painel de Problemas e Saída não aparece, a não ser que o peçam
    const painelVisivel = "$('painel').getBoundingClientRect().height > 0";
    assert.strictEqual(await js(painelVisivel), false, 'sem o painel');
    assert.strictEqual(await js(`mostrarPainel('saida'); ${painelVisivel}`), true, 'pedido, aparece');
    await js("mostrarFerramenta('bancos')");
    // Lendo: o spinner fica no cabeçalho, e a grade não some nem aceita clique
    assert.deepStrictEqual(await js("{ lerTabela(tabelaAberta); [$('tabela-aviso').textContent, Boolean($('tabela-aviso').querySelector('.spinner')), $('tabela-dados').inert, $('tabela-dados').querySelectorAll('tbody tr').length > 0] }"), ['Lendo…', true, true, true]);
    await ate('terminou de ler', "!$('tabela-dados').inert && !$('tabela-aviso').querySelector('.spinner') && !!document.querySelector('#tabela-dados tbody tr')");
    // Chave estrangeira: o ícone ao lado do valor leva, na mesma aba, à tabela apontada já filtrada; ← e → andam
    {
        const rodar = (sql) => { const banco = new DatabaseSync(arquivo); banco.exec(sql); banco.close(); };
        rodar("INSERT INTO item VALUES (1, 2, 'a')");
        await js("abrirTabela(tabelaAberta.id, tabelaAberta.base, { esquema: '', nome: 'item', tipo: 'tabela' })");
        await ate('só a chave estrangeira tem o ícone', "document.querySelectorAll('#tabela-dados tbody td .ligacao').length === 1");
        // Editar a chave estrangeira: escolhe na lista, procurando pela descrição
        const editarChave = "{ const t = document.querySelectorAll('#tabela-dados tbody td')[1]; t.click(); t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }";
        const opcoes = "[...document.querySelectorAll('.escolhas .escolha')].map((e) => [...e.children].map((f) => f.textContent).join('|'))";
        const tecla = (key) => js(`document.querySelector('#tabela-dados td textarea').dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`);
        await js(editarChave);
        await ate('as escolhas', `${opcoes}.length === 51`);
        assert.deepStrictEqual(await js(`${opcoes}.slice(0, 2)`), ['NULL|', '1|Livro 1 <b>']);
        await js("{ const t = document.querySelector('#tabela-dados td textarea'); t.value = 'livro 45'; t.dispatchEvent(new Event('input')); }");
        await ate('procura no banco', `${opcoes}[0] === '45|Livro 45 <b>' && ${opcoes}.length === 2`);
        await foto('136-escolhas');
        assert.strictEqual(await js("document.querySelector('.escolhas').offsetWidth === document.querySelector('#tabela-dados td textarea').closest('td').offsetWidth"), true, 'da largura da célula');
        await tecla('ArrowDown');
        await tecla('Enter');
        assert.deepStrictEqual(await js("[[...tabelaAberta.mudancas.values()], Boolean(document.querySelector('.escolhas')), $('tabela-salvar').disabled]"), [['450'], false, false]);
        await js("$('tabela-descartar').click()");
        await js(editarChave);
        await ate('de novo', `${opcoes}.length === 51`);
        await tecla('Enter');
        assert.strictEqual(await js('tabelaAberta.mudancas.size'), 0, 'sem escolher, não muda');
        await foto('132-ligacao');
        await js("document.querySelector('#tabela-dados .ligacao').click()");
        const quantas = "document.querySelectorAll('#abas [role=tab], #abas > *').length";
        const antes = await js(quantas);
        await ate('abre a apontada filtrada', "tabelaAberta.tabela.nome === 'livro' && document.querySelectorAll('#tabela-dados tbody tr').length === 1");
        assert.deepStrictEqual(await js("[tabelaAberta.filtro, document.querySelector('#tabela-dados tbody td').textContent]"), ['"id" = 2', '2']);
        await pausa(300);
        await foto('133-filtrada');
        assert.strictEqual(await js("{ const l = document.querySelector('#tabela-dados .listagem'); document.querySelectorAll('#tabela-dados tfoot tr').length > 3 && l.scrollHeight <= l.clientHeight + 1 }"), true, 'o vazio se preenche, sem criar rolagem');
        assert.strictEqual(await js("document.querySelector('#tabela-onde-filtro').textContent.includes('Informe uma')"), false, 'a dica não fica por cima do filtro');
        assert.strictEqual(await js(quantas), antes, 'na mesma aba');
        await js("$('tabela-voltar').click()");
        await ate('← volta à tabela de onde veio', "tabelaAberta.tabela.nome === 'item' && tabelaAberta.filtro === '' && !!document.querySelector('#tabela-dados .ligacao') && $('tabela-voltar').disabled");
        await js("$('tabela-avancar').click()");
        await ate('→ vai de novo', "tabelaAberta.tabela.nome === 'livro' && tabelaAberta.filtro === '\"id\" = 2' && $('tabela-avancar').disabled");
        await js("fecharTabela(tabelaAberta)");
        rodar('DELETE FROM item');
        await ate('volta à tabela de antes', "tabelaAberta.tabela.nome === 'livro' && !!document.querySelector('#tabela-dados tbody tr')");
    }
    // sair da caixa confirma: clicar em Salvar com uma célula ainda aberta não a perde
    await digitar(0, 2, 'uma');
    await js(`${celula(1, 2)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); { const t = ${celula(1, 2)}.querySelector('textarea'); t.value = 'outra'; t.blur(); t.onblur?.(); }`);
    assert.deepStrictEqual(await js("[...tabelaAberta.mudancas.values()]"), ['uma', 'outra']);
    await js("$('tabela-descartar').click()");
    await digitar(0, 2, "D'Ávila; DROP TABLE livro");
    await digitar(1, 3, '3.5');
    assert.deepStrictEqual(await js("[pendentes(tabelaAberta), $('tabela-depois').disabled, $('tabela-atualizar').disabled, abasDosBancos()[0].suja]"), [2, true, true, true]);
    assert.deepStrictEqual(await noBanco(), antes, 'nada gravado antes de Salvar');
    const ligados = "[...document.querySelectorAll('#tabela-dados .pe-da-grade :is(button, input)')].filter((b) => !b.disabled).map((b) => b.id.slice(7))";
    assert.deepStrictEqual(await js(ligados), ['salvar', 'descartar']);
    await foto('114-editando');
    await js(`${celula(0, 2)}.mesma = true; ${celula(5, 2)}.mesma = true`);
    await js("$('tabela-salvar').click()");
    await ate('gravou', "$('tabela-aviso').textContent === 'Gravado: 2 linhas.' && !$('tabela-aviso-barra').hidden && tabelaAberta.resposta?.linhas[0][1] === \"D'Ávila; DROP TABLE livro\"");
    assert.deepStrictEqual((await noBanco()).map((l) => [l[1], l[2]]), [["D'Ávila; DROP TABLE livro", antes[0][2]], [antes[1][1], '3.5']]);
    await ate('tira a cor', "!document.querySelector('#tabela-dados td.mudada')");
    assert.deepStrictEqual(await js(`[${celula(0, 2)}.mesma, ${celula(5, 2)}.mesma]`), [true, true], 'gravar não redesenha o Grid');
    // um que falha (titulo é NOT NULL) não deixa o outro gravado
    await digitar(1, 2, 'não fica');
    await js(`${celula(0, 2)}.click(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await js("$('tabela-salvar').click()");
    await ate('recusa', "$('tabela-aviso').textContent.includes('NOT NULL') && $('tabela-aviso').classList.contains('com-erro')");
    await foto('120-aviso');
    assert.strictEqual((await noBanco())[1][1], antes[1][1], 'tudo ou nada');
    await js("$('tabela-descartar').click()");
    assert.strictEqual(await js('tabelaAberta.mudancas.size'), 0);
    // volta ao que era, para o resto do teste
    await digitar(0, 2, antes[0][1]);
    await js(`${celula(1, 3)}.click(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await js("$('tabela-salvar').click()");
    await ate('restaurado', "tabelaAberta.mudancas.size === 0 && tabelaAberta.resposta?.linhas[1][2] === null && tabelaAberta.resposta.linhas[0][1] === 'Livro 1 <b>'");

    // A barra: duplicar, nova linha, excluir, contar, última e tamanho da página
    const gravar = async (nome) => {
        await js("$('tabela-salvar').click()");
        if (await js('tabelaAberta.excluidas.size > 0')) {
            await ate(`confirma ${nome}`, "$('confirmacao').open");
            await js("$('confirmacao-ok').click()");
        }
        await ate(nome, "pendentes(tabelaAberta) === 0 && Boolean(tabelaAberta.resposta)");
    };
    const total = async () => { await js("$('tabela-contar').click()"); await ate('conta', "$('tabela-total').textContent !== ''"); return js("$('tabela-total').textContent"); };
    await js(`${celula(0, 2)}.click(); $('tabela-duplicar').click()`);
    assert.deepStrictEqual(await js("[...document.querySelector('#tabela-dados tr.nova').children].map((c) => c.textContent)"), ['+', '', 'Livro 1 <b>', '4,5'], 'sem a chave');
    assert.deepStrictEqual(await js(ligados), ['salvar', 'descartar'], 'uma inserção por vez');
    await js("$('tabela-descartar').click()");
    assert.deepStrictEqual(await js("[tabelaAberta.novas.length, $('tabela-salvar').disabled, $('tabela-descartar').disabled, $('tabela-incluir').disabled]"), [0, true, true, false], 'cancelar tira a nova');
    await js(`${celula(0, 2)}.click(); $('tabela-duplicar').click()`);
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
    assert.deepStrictEqual(await js("[document.querySelectorAll('#tabela-dados tr.excluida').length, pendentes(tabelaAberta), $('tabela-atualizar').disabled]"), [1, 1, true]);
    await gravar('excluiu');
    await ate('lê de novo até onde estava', "$('tabela-quais').textContent === '1 a 450'");
    assert.strictEqual(await total(), 'de 450');
    await js("$('tabela-tamanho').value = 100; $('tabela-tamanho').dispatchEvent(new Event('change'))");
    await ate('100 por página', "$('tabela-quais').textContent === '1 a 100'");
    await js("$('tabela-tamanho').value = 200; $('tabela-tamanho').dispatchEvent(new Event('change'))");
    await ate('200 de novo', "$('tabela-quais').textContent === '1 a 200'");
    await js(`${celula(0, 2)}.click()`);
    await foto('116-barra');
    { // Com o teclado de verdade: a lista anda uma linha por vez, e as próximas vêm faltando 5
        const wc = require('electron').BrowserWindow.getAllWindows()[0].webContents;
        const rolado = "document.querySelector('#tabela-dados .listagem').scrollTop";
        const descer = async () => { wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); await pausa(30); };
        wc.focus();
        await js(`${celula(0, 2)}.focus()`);
        let antes = await js(rolado);
        const saltos = [];
        for (let n = 0; n < 20; n++) {
            await descer();
            const agora = await js(rolado);
            saltos.push(agora - antes);
            antes = agora;
        }
        assert(Math.max(...saltos) <= 28 && saltos.at(-1) >= 26, `uma linha por vez: ${saltos}`);
        await js(`${celula(193, 2)}.click()`);
        await pausa(300);
        assert.strictEqual(await js("$('tabela-quais').textContent"), '1 a 200', 'faltando mais de 5, não pede');
        await descer();
        await ate('faltando 5, vêm as próximas', "$('tabela-quais').textContent === '1 a 400'");
        await js("$('tabela-atualizar').click()");
        await ate('de volta às 200', "$('tabela-quais').textContent === '1 a 200' && !$('tabela-dados').inert");
        await js(`${celula(0, 2)}.click()`);
    }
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

    // Título: um clique escolhe a coluna, dois ordenam a tabela toda, mais dois invertem
    const titulo = (qual, c) => `document.querySelectorAll('#${qual} thead th')[${c}]`;
    const duplo = (qual, c) => js(`${titulo(qual, c)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    const primeiroId = "document.querySelector('#tabela-dados tbody td')?.textContent";
    await js(`${celula(2, 2)}.click(); ${titulo('tabela-dados', 1)}.click()`);
    assert.strictEqual(await js("document.querySelectorAll('#tabela-dados td.da-coluna').length"), 400, 'a coluna toda');
    assert.strictEqual(await js("document.querySelector('#tabela-dados td.marcada')?.textContent"), 'Livro 3 <b>', 'a célula continua marcada');
    await js(`document.querySelectorAll('#tabela-dados tbody th')[4].click()`);
    assert.deepStrictEqual(await js("[document.querySelectorAll('#tabela-dados td.da-linha').length, document.querySelectorAll('#tabela-dados td.da-coluna').length, document.querySelector('#tabela-dados td.marcada').textContent]"), [3, 0, 'Livro 5 <b>'], 'a linha toda');
    await pausa(300);
    await foto('118-linha');
    await js(`${celula(4, 2)}.click()`);
    assert.strictEqual(await js("document.querySelectorAll('#tabela-dados td.da-linha').length"), 0, 'a célula solta a linha');
    await js(`${titulo('tabela-dados', 1)}.click()`);
    await duplo('tabela-dados', 1);
    await ate('ordena', `${titulo('tabela-dados', 1)}?.getAttribute('aria-sort') === 'ascending' && ${primeiroId} === '1'`);
    assert.strictEqual(await js("document.querySelectorAll('#tabela-dados td.da-coluna').length"), 200, 'continua escolhida depois de ordenar');
    await duplo('tabela-dados', 1);
    await ate('ao contrário', `${titulo('tabela-dados', 1)}?.getAttribute('aria-sort') === 'descending' && ${primeiroId} === '450'`);
    await aoFim('tabela-dados');
    await ate('as próximas seguem a ordem', `document.querySelectorAll('#tabela-dados tbody tr').length === 400 && document.querySelector('#tabela-dados tbody tr:last-child td').textContent === '51'`);
    await foto('117-ordem');
    await duplo('tabela-dados', 1);
    await ate('volta a subir', `${primeiroId} === '1' && $('tabela-quais').textContent === '1 a 200'`);
    await aoFim('tabela-dados');
    await ate('de novo 400', "$('tabela-quais').textContent === '1 a 400'");

    // Cada duplo clique é uma aba nova, para comparar
    await js(`${no('livro')}.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))`);
    await ate('a segunda aba da mesma tabela', "$('tabela-quais').textContent === '1 a 200' && abasDosBancos().map((a) => a.nome).join('|') === 'livro (1)|livro (2)'");
    await js("abasDosBancos()[0].mostrar()");
    await ate('a primeira continua onde estava', "$('tabela-quais').textContent === '1 a 400'");
    await js("abasDosBancos()[1].mostrar(); abasDosBancos()[1].fechar()");
    await ate('fecha uma e mostra a outra', "!$('tabela-pagina').hidden && $('tabela-quais').textContent === '1 a 400' && abasDosBancos().map((a) => a.nome).join() === 'livro'");

    // O Grid da tabela é o mesmo do SQL: exporta a tabela toda, e cada aba volta onde a rolagem estava
    const abertosNoSistema = []; // no lugar do Excel da máquina
    shell.openPath = async (onde) => { abertosNoSistema.push(onde); return ''; };
    // o menu mostra as teclas, e elas exportam sem abri-lo
    await js("$('tabela-exportar').click()");
    assert.deepStrictEqual(await js("[...$('menu').querySelectorAll('kbd')].map((k) => k.textContent)"), ['Ctrl+Shift+C', 'Ctrl+Shift+L']);
    await js("fecharMenu(false); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'C', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); true");
    await ate('o CSV pergunta como', "!$('opcoes-csv').hidden");
    // só a gaveta se move: nada em volta dela sai do lugar enquanto entra
    assert.strictEqual(await js("[...document.querySelectorAll('*')].filter((e) => e.scrollLeft > 0 && e.contains($('opcoes-csv'))).length"), 0);
    await pausa(300);
    assert.strictEqual(await js("[$('opcoes-csv').getBoundingClientRect().top, $('opcoes-csv-fundo').hidden].join()"), '0,false', 'até o topo da janela, com o fundo');
    await foto('142-csv');
    assert.strictEqual(await js("(() => { const { x, y, width, height } = $('janela-fechar').getBoundingClientRect(); return $('opcoes-csv').contains(document.elementFromPoint(x + width / 2, y + height / 2)); })()"), true, 'a gaveta cobre os botões da janela');
    // a gaveta não prende o foco, e trocar de aba a fecha sem exportar
    await js(`abrirSql(tabelaAberta.id, tabelaAberta.base)`);
    await ate('fecha ao trocar de aba', "$('opcoes-csv').hidden");
    await js("abasDosBancos().find((a) => a.nome === 'livro').mostrar()");
    assert.strictEqual(abertosNoSistema.length, 0);
    await js("$('tabela-exportar').click(); [...$('menu').querySelectorAll('button')].find((b) => b.textContent.startsWith('CSV')).click()");
    await ate('abre de novo', "!$('opcoes-csv').hidden");
    await js("$('opcoes-csv').querySelector('[value=\"ok\"]').click()");
    await ate('exporta a tabela', "$('tabela-aviso').textContent === 'Exportado: livro.csv'");
    assert.ok(abertosNoSistema[0].startsWith(app.getPath('temp')) && fs.readFileSync(abertosNoSistema[0], 'utf8').includes(';4,5'), 'na pasta temporária, com vírgula no decimal');
    assert.strictEqual(fs.readFileSync(abertosNoSistema[0], 'utf8').trim().split('\r\n').length, 451, 'todas as linhas, e não a página');
    await js("document.querySelector('#tabela-dados .listagem').scrollTop = 300");
    await pausa(200);
    await js(`abrirSql(tabelaAberta.id, tabelaAberta.base)`);
    await pausa(200);
    await js("abasDosBancos().find((a) => a.nome === 'livro').mostrar()");
    await ate('a rolagem volta', "document.querySelector('#tabela-dados .listagem').scrollTop === 300");
    await foto('113-grid-tabela');

    // SQL
    // Filtro rápido: vale no banco, e a listagem continua editável
    await js("$('tabela-atualizar').click()");
    await ate('relida', "$('tabela-quais').textContent.startsWith('1 a ')");
    const filtrar = (texto) => js(`editorDoFiltro.setValue(${JSON.stringify(texto)}); $('tabela-filtrar').click()`);
    await filtrar('id <= 3');
    await ate('filtra', "$('tabela-quais').textContent === '1 a 3' && !$('tabela-limpar').hidden");
    await js("$('tabela-contar').click()");
    await ate('conta o filtrado', "$('tabela-total').textContent === 'de 3'");
    await filtrar('1=1; DROP TABLE livro');
    await ate('recusa um segundo comando', "$('tabela-dados').innerText.includes('sem \";\"')");
    await filtrar('id <= 3');
    await ate('filtra de novo', "$('tabela-quais').textContent === '1 a 3'");

    // o filtro sugere como o editor SQL, e o Enter aplica quando a lista está fechada
    const noFiltro = await js("editorDoFiltro.setValue('ti'), sugestoesDoSql(editorDoFiltro.getModel(), new monaco.Position(1, 3)).then((l) => l.map((i) => i.label))");
    assert(['id', 'titulo', 'nota', 'AND', 'LIKE', 'SUBSTR'].every((n) => noFiltro.includes(n)) && !noFiltro.includes('item'), 'colunas e condições no filtro');
    await js("editorDoFiltro.focus(); editorDoFiltro.setPosition({ lineNumber: 1, column: 3 }); editorDoFiltro.trigger('teste', 'editor.action.triggerSuggest')");
    await ate('a lista aparece no filtro', "document.querySelector('.suggest-widget.visible')?.innerText.includes('titulo')");
    await foto('124-filtro-sugestao');
    const teclar = (keyCode) => { const wc = require('electron').BrowserWindow.getAllWindows()[0].webContents; wc.focus(); wc.sendInputEvent({ type: 'keyDown', keyCode }); wc.sendInputEvent({ type: 'keyUp', keyCode }); };
    teclar('Return');
    await ate('o Enter aceita a sugestão', "editorDoFiltro.getValue() === 'titulo'");
    assert.strictEqual(await js('tabelaAberta.filtro'), 'id <= 3', 'sem aplicar ainda');
    await js("editorDoFiltro.setValue('id <= 2'); editorDoFiltro.focus()");
    await pausa(200);
    await js("editorDoFiltro.trigger('teste', 'hideSuggestWidget')");
    await pausa(200);
    teclar('Return');
    await ate('o Enter aplica', "tabelaAberta.filtro === 'id <= 2' && $('tabela-quais').textContent === '1 a 2'");
    await filtrar('id <= 3');
    await ate('três de novo', "$('tabela-quais').textContent === '1 a 3'");

    // Shift estende um bloco, e Ctrl+C leva com tabulação
    const copiar = () => js("document.querySelector('#tabela-dados td.marcada').dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true, cancelable: true }))");
    await js(`${celula(0, 1)}.click(); ${celula(1, 2)}.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))`);
    assert.strictEqual(await js("document.querySelectorAll('#tabela-dados td.no-bloco').length"), 4);
    await copiar();
    await pausa(200);
    assert.strictEqual(await js('window.copiado'), '1\tLivro 1 <b>\r\n2\tLivro 2 <b>');
    await js(`document.querySelectorAll('#tabela-dados tbody th')[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))`);
    assert.strictEqual(await js("document.querySelectorAll('#tabela-dados td.no-bloco').length"), 9, 'linhas inteiras');
    await foto('122-bloco');

    await js(`${celula(0, 2)}.click()`);
    await ate('o rodapé diz a célula', "$('celula').textContent === 'Célula [1, 2]'");
    // A largura de partida vem do tipo: id INTEGER, titulo TEXT, nota REAL
    // e a última estica até a borda
    const deInicio = await js("[...document.querySelectorAll('#tabela-dados thead th')].slice(1).map((th) => th.offsetWidth)");
    assert.deepStrictEqual(deInicio.slice(0, 2), [80, 300]);
    assert.ok(deInicio[2] > 110, `sobrou espaço: ${deInicio[2]}`);
    // Com 3 linhas, a coluna do número continua do tamanho de sempre
    assert.strictEqual(await js("document.querySelector('#tabela-dados tbody th').offsetWidth"), 46, 'não encolhe');
    assert.deepStrictEqual(await js("[...document.querySelectorAll('#tabela-dados tbody tr:first-child td')].map((td) => getComputedStyle(td).textAlign)"), ['right', 'left', 'right'], 'número à direita');
    // O canto da grade seleciona tudo o que está nela, e o Ctrl+C leva
    await js("document.querySelector('#tabela-dados th.canto').click()");
    assert.deepStrictEqual(await js("[document.querySelectorAll('#tabela-dados td.no-bloco').length, document.querySelectorAll('#tabela-dados tbody td').length].reduce((a, b) => a === b && a > 0)"), true, 'tudo selecionado');
    await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true, cancelable: true }))");
    assert.strictEqual(await js("window.copiado.split('\\r\\n').length === document.querySelectorAll('#tabela-dados tbody tr').length"), true, 'copia todas as linhas');
    await foto('135-tudo');
    await js("document.querySelector('#tabela-dados tbody td').click()");
    // Arrastar a borda do título muda a largura, sem escolher nem ordenar; duplo clique volta
    const largura = (c) => js(`[document.querySelectorAll('#tabela-dados thead th')[${c}].offsetWidth, ${celula(0, c)}.offsetWidth]`);
    const [deAntes] = await largura(2);
    const arrastar = async (quanto) => {
        const r = await js("(({ x, y, width, height }) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) }))(document.querySelectorAll('#tabela-dados thead .alca')[1].getBoundingClientRect())");
        const wc = require('electron').BrowserWindow.getAllWindows()[0].webContents;
        wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...r });
        wc.sendInputEvent({ type: 'mouseMove', button: 'left', modifiers: ['leftButtonDown'], x: r.x + quanto, y: r.y });
        wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: r.x + quanto, y: r.y });
        await pausa(300);
    };
    await arrastar(120);
    assert.deepStrictEqual(await largura(2), [deAntes + 120, deAntes + 120], 'alarga');
    await foto('126-largura');
    await arrastar(-170);
    assert.deepStrictEqual(await largura(2), [deAntes - 50, deAntes - 50], 'estreita, cortando o texto');
    await js("$('tabela-atualizar').click()");
    await ate('a largura continua depois de reler', `document.querySelectorAll('#tabela-dados thead th')[2]?.offsetWidth === ${deAntes - 50}`);
    await js("document.querySelectorAll('#tabela-dados thead .alca')[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    assert.deepStrictEqual(await largura(2), [deAntes, deAntes], 'volta à do tipo');

    // Mostrar SQL: o campo vira o editor, e fechar volta à tabela
    await js("$('tabela-mostrar-sql').click()");
    await ate('abre o editor', "Boolean(tabelaAberta.consulta) && $('tabela-mostrar-sql').hidden && editorDaConsulta.getValue().includes('WHERE id <= 3')");
    await js("editorDaConsulta.setValue('SELECT count(*) AS quantos FROM livro'); $('tabela-filtrar').click()");
    await ate('mostra o resultado ali mesmo', "$('tabela-dados').innerText.includes('quantos') && $('tabela-pagina').hidden === false");
    await foto('123-sql-no-lugar');
    await js("$('tabela-limpar').click()");
    await ate('volta à tabela', "!tabelaAberta.consulta && $('tabela-quais').textContent === '1 a 3' && !$('tabela-mostrar-sql').hidden");
    await js("$('tabela-limpar').click()");
    await ate('sem filtro', "$('tabela-quais').textContent === '1 a 200'");

    await js("abrirSql(tabelaAberta.id, tabelaAberta.base)");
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
    await executar("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 1500) SELECT x, 'João; \"a\"' AS nome, '007' AS cod, '=1+1' AS f, NULL AS vazio FROM n");
    await foto('112-exportar');
    // uma página por vez, do tamanho escolhido
    for (let n = 0; n < 12 && await js("document.querySelectorAll('#sql-resultado tbody tr').length") < 1500; n++) {
        await aoFim('sql-resultado');
        await pausa(150);
    }
    await ate('o resultado também avança', "$('sql-quais').textContent === '1.500 linhas' && document.querySelectorAll('#sql-resultado tbody tr').length === 1500");
    for (const [texto, fim] of [['CSV', 'csv'], ['Excel', 'xlsx']]) {
        await js(`$('sql-exportar').click(); [...$('menu').querySelectorAll('button')].find((b) => b.textContent.startsWith('${texto}')).click()`);
        fim === 'csv' && (await ate('pergunta', "!$('opcoes-csv').hidden"), await js("$('opcoes-csv').querySelector('[value=\"ok\"]').click()"));
        await ate(`exporta ${texto}`, `$('sql-aviso').textContent.endsWith('.${fim}')`);
    }
    const linhas = fs.readFileSync(abertosNoSistema.findLast((a) => a.endsWith('.csv')), 'utf8').split('\r\n');
    assert.deepStrictEqual([linhas[0], linhas[1], linhas.length], ['\uFEFFx;nome;cod;f;vazio', '1;"João; ""a""";007;\'=1+1;', 1502]);
    const excel = fs.readFileSync(abertosNoSistema.findLast((a) => a.endsWith('.xlsx')));
    assert.strictEqual(excel.toString('latin1', 0, 2), 'PK');
    await duplo('sql-resultado', 1);
    await duplo('sql-resultado', 1);
    await ate('o resultado ordena inteiro, como número', "document.querySelector('#sql-resultado tbody td')?.textContent === '1500'");

    { // resultado de um SELECT de uma tabela: edita, grava e relê pelo mesmo SQL
        const titulos = "[...document.querySelectorAll('#sql-resultado tbody tr')].map((l) => l.cells[2].textContent)";
        await js("editorDoSql.setValue('select * from livro where id < 4 order by id'); $('sql-rodar').click()");
        await ate('resultado editável', "!!document.querySelector('#sql-resultado tbody td') && !$('sql-editar').disabled");
        const antes = await js(titulos);
        await js("{ const t = document.querySelector('#sql-resultado tbody tr').cells[2]; t.click(); t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }");
        await js("{ const t = document.querySelector('#sql-resultado td textarea'); t.value = 'pelo resultado'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }");
        assert.strictEqual(await js("$('sql-salvar').disabled"), false);
        await foto('138-resultado-editado');
        await js("$('sql-salvar').click()");
        await ate('o mesmo aviso no cabeçalho', "$('sql-aviso').textContent === 'Gravado: 1 linha.'");
        await foto('139-resultado-gravado');
        assert.deepStrictEqual(await js("(() => { const e = getComputedStyle($('sql-aviso')); return [e.color, e.marginBottom, e.whiteSpace]; })()"),
            [await js("(() => { const s = document.body.appendChild(criar('span')); s.style.color = 'var(--verde)'; const cor = getComputedStyle(s).color; s.remove(); return cor; })()"), '0px', 'nowrap'], 'verde e alinhado');
        assert.strictEqual(await js("(() => { const l = document.querySelector('#sql-resultado .listagem'); return l.clientWidth - l.querySelector('.grade table').offsetWidth; })()"), 0, 'a última coluna vai até a borda');
        await ate('gravou e releu', `$('sql-salvar').disabled && ${titulos}[0] === 'pelo resultado' && !document.querySelector('#sql-resultado td.mudada')`);
        const banco = new DatabaseSync(arquivo);
        assert.strictEqual(banco.prepare('SELECT titulo FROM livro WHERE id = 1').get().titulo, 'pelo resultado');
        banco.prepare('UPDATE livro SET titulo = ? WHERE id = 1').run(antes[0]);
        banco.close();
        await js("editorDoSql.setValue('select count(*) from livro'); $('sql-rodar').click()");
        await ate('o que não é de uma tabela fica só leitura', "document.querySelectorAll('#sql-resultado tbody tr').length === 1 && $('sql-editar').disabled");
    }
    await js("editorDoSql.setValue('SELECT 1 AS um;\\nSELECT 2 AS dois;'); editorDoSql.setSelection({ startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 18 })");
    await ate('a seleção muda o botão', "$('sql-rodar').textContent === 'Executar seleção'");
    await js("$('sql-rodar').click()");
    await ate('executa só a seleção', "$('sql-resultado').querySelector('.listagem').innerText.includes('dois') && !$('sql-resultado').querySelector('.listagem').innerText.includes('um')");
    await foto('102-sql');
    await js("editorDoSql.setValue('SELECT 8 AS atalho'); editorDoSql.focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', altKey: true, bubbles: true, cancelable: true }))");
    await ate('Alt+X executa', "$('sql-resultado').innerText.includes('atalho')");
    assert.match(await executar('SELECT * FROM nao_tem'), /no such table/);
    perguntas.length = 0;
    resposta = 1;
    await executar('DELETE FROM livro');
    assert.match(perguntas[0].detail, /não tem WHERE/);
    assert.match(await executar('SELECT count(*) AS total FROM livro'), /450/, 'cancelar não apaga');
    assert.match(await executar('WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 2500) SELECT x FROM n'), /1 a 200 de 2\.500/);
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
    await js('trazerDoDocker()'); // o botão está comentado
    await ate('traz o banco do Docker', `Boolean(${no('loja (Docker)')}) && conexoes.find((c) => c.nome === 'loja (Docker)').temSenha`);
    await js('trazerDoDocker()'); // o botão está comentado
    await ate('sem repetir', "$('recados').innerText.includes('Não achei um banco novo')");
    resposta = 0;
    await menu('Clientes', 'Excluir');
    await ate('o que estava na pasta continua', `!${no('Clientes')} && Boolean(${no('loja.sqlite')} && ${no('Loja do Centro')})`);
    { // cada aba de resultado tem o seu filtro, o seu ← e as suas chaves, como o Ver dados
        await js("ponte.rodarSql(sqlAberto.id, sqlAberto.base, \"insert or ignore into item values (1, 2, 'a'), (2, 3, 'b')\", 'teste-filtro', 10)");
        await js("abrirSql(sqlAberto.id, sqlAberto.base).then(() => editorDoSql.setValue('select * from item;\\nselect * from livro where id < 4;')).then(() => rodarSql())");
        const linhas = "document.querySelectorAll('#sql-resultado .grade tbody tr').length";
        const campo = "monaco.editor.getEditors().find((e) => e.getDomNode()?.closest('#sql-onde-filtro'))";
        const aba = (n) => js(`document.querySelectorAll('#sql-resultado [role="tab"]')[${n}].click()`);
        const todas = await js(linhas);
        assert.ok(todas > 1, 'preciso de linhas em item');
        await js(`${campo}.setValue('id = 1'); $('sql-filtrar').click()`);
        await ate('filtra o resultado', `${linhas} === 1`);
        await foto('165-sql-filtro');
        const altura = () => js("$('sql-texto').offsetHeight");
        const antesDaDivisoria = await altura();
        await js("$('divisor-sql').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))");
        assert.strictEqual(await altura(), antesDaDivisoria - 20, 'a divisória encolhe o editor SQL');
        await foto('167-sql-divisoria');
        await js("$('divisor-sql').dispatchEvent(new MouseEvent('dblclick'))");
        assert.strictEqual(await altura(), antesDaDivisoria);
        await aba(1);
        assert.deepStrictEqual(await js(`[${linhas}, ${campo}.getValue(), $('sql-voltar').disabled]`), [3, '', true], 'a outra aba não muda');
        await aba(0);
        assert.deepStrictEqual(await js(`[${linhas}, ${campo}.getValue()]`), [1, 'id = 1']);
        await js("$('sql-voltar').click()");
        await ate('o ← desfaz o filtro', `${linhas} === ${todas} && ${campo}.getValue() === ''`);
        const abas = await js('[tabelasAbertas.size, sqlsAbertos.size]');
        await js("document.querySelector('#sql-resultado .grade .ligacao').click()");
        await ate('segue a chave nesta aba de resultado', `${campo}.getValue() !== '' && ${linhas} === 1 && document.querySelectorAll('#sql-resultado [role="tab"]').length === 2`);
        assert.deepStrictEqual(await js('[tabelasAbertas.size, sqlsAbertos.size]'), abas);
        await foto('166-sql-seguiu');
        await js("$('sql-voltar').click()");
        await ate('o ← volta ao SELECT', `${campo}.getValue() === '' && ${linhas} === ${todas}`);
    }

    { // Gerar SQL: cada comando numa aba com o editor inteiro, para copiar e fechar
        const alvo = "sqlAberto.id, sqlAberto.base, { esquema: 'main', nome: 'item', tipo: 'tabela' }";
        for (const [qual, comeco] of [['select', /^SELECT\n    "id",\n    "livro_id"/], ['insert', /^INSERT INTO .+ \(\n    "id",\n/], ['update', /\nSET\n    "livro_id" = :livro_id,\n/], ['delete', /^DELETE FROM /], ['merge', /ON CONFLICT/], ['create', /CREATE TABLE item \(\n    id INTEGER PRIMARY KEY,\n    livro_id/]]) {
            await js(`abrirGerado(${alvo}, '${qual}', '${qual.toUpperCase()}')`);
            assert.match(await js('editorDoGerado.getValue()'), comeco, qual);
        }
        assert.strictEqual(await js('$(\'gerado-pagina\').hidden'), false);
        await foto('170-gerado');
        const abertas = await js('gerados.size');
        await js("$('gerado-fechar').click()");
        assert.strictEqual(await js('gerados.size'), abertas - 1);
        await js('[...gerados.values()].forEach(fecharGerado); true');
    }

    { // fora de Arquivos, Pesquisa e Git, a barra não mostra Composer, PHP nem ▶
        const somem = () => js("['abrir-composer', 'php', 'rodar'].map((id) => getComputedStyle($(id)).display === 'none')");
        assert.deepStrictEqual(await somem(), [true, true, true]);
        await js("mostrarFerramenta('arquivos')");
        assert.strictEqual(await js("getComputedStyle($('rodar')).display === 'none'"), false);
        await js("mostrarFerramenta('bancos')");
    }

    { // o diagrama sai em PNG, SVG e PDF
        await js("abrirDiagrama(sqlAberto.id, sqlAberto.base)");
        await ate('desenha o diagrama', "document.querySelectorAll('#diagrama-desenho .caixa').length === 3");
        for (const formato of ['svg', 'png', 'pdf']) {
            await js(`exportarDiagrama('${formato}')`);
            assert.match(await js("$('diagrama-aviso').textContent"), new RegExp(`^Exportado: diagrama .+[.]${formato}$`), formato);
        }
        await js("fecharMenu(false); $('diagrama-exportar').click()");
        assert.deepStrictEqual(await js("[...$('menu').querySelectorAll('kbd')].map((k) => k.textContent)"), ['Alt+Shift+P', 'Alt+Shift+V', 'Alt+Shift+F']);
        await foto('180-diagrama-exportar');
        await js("fecharMenu(false); [...diagramas.values()].forEach(fecharDiagrama); true");
    }

    { // Configurações → Paleta de cores: muda na hora, no CSS e no editor, e fica guardada
        const fundo = "getComputedStyle(document.body).backgroundColor";
        await js("abrirPaleta()");
        await js("[...document.querySelectorAll('#paleta .prontas button')].find((b) => b.textContent === 'Tudo 25').click()");
        assert.deepStrictEqual(await js(`[${fundo}, getComputedStyle($('barra')).backgroundColor, JSON.parse(localStorage.getItem('paleta')).fundo]`), ['rgb(25, 25, 25)', 'rgb(25, 25, 25)', '#191919']);
        await foto('160-paleta');
        await js("[...document.querySelectorAll('#paleta .prontas button')].find((b) => b.textContent === 'Cinza 31').click(); $('paleta').querySelector('.topo button').click()");
        assert.deepStrictEqual(await js(`[${fundo}, $('paleta').hidden]`), ['rgb(31, 31, 31)', true]);
    }

    { // o diagrama: o banco inteiro por Tabelas, ou uma tabela com as que se ligam a ela
        const caixas = "[...document.querySelectorAll('#diagrama-desenho .caixa header b')].map((b) => b.textContent).sort()";
        const linhas = "document.querySelectorAll('#diagrama-desenho .ligacao-do-diagrama').length";
        // o primeiro nó com o nome depois do arquivo: há outros bancos abertos na árvore
        const doArquivo = (nome) => `(() => { const nos = [...document.querySelectorAll('.no-do-banco')]; return nos.slice(nos.indexOf(${no('loja.sqlite')})).find((l) => l.querySelector('span')?.textContent === '${nome}'); })()`;
        const menuDoArquivo = async (nome) => {
            await ate(`${nome} do arquivo`, `Boolean(${doArquivo(nome)})`);
            await js(`${doArquivo(nome)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 90, clientY: 200 }))`);
            await js("[...$('menu').children].find((b) => b.innerText.startsWith('Criar diagrama')).click()");
        };
        await js(`${doArquivo('Tabelas')} || ${no('loja.sqlite')}.click(); true`);
        await menuDoArquivo('Tabelas');
        // o menu traz desenho e tecla, e a tecla vale na linha escolhida
        await js(`${doArquivo('Tabelas')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 90, clientY: 200 }))`);
        assert.deepStrictEqual(await js("[...$('menu').querySelectorAll('button')].map((b) => [b.innerText.replace(/\\s+/g, ' ').trim(), Boolean(b.querySelector('svg'))])"), [['Criar diagrama Ctrl+D', true]]);
        await foto('141-menu');
        await js(`fecharMenu(false); ${doArquivo('Tabelas')}.focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true })); true`);
        await ate('desenha o banco', "Boolean(document.querySelector('#diagrama-desenho .caixa'))");
        assert.deepStrictEqual(await js(caixas), ['item', 'livro', 'vazia']);
        assert.strictEqual(await js(linhas), 1);
        await foto('140-diagrama');
        await js(`${doArquivo('item')} || ${doArquivo('Tabelas')}.click(); true`);
        await menuDoArquivo('item');
        await ate('só a tabela e as ligadas', `${caixas}.join() === 'item,livro'`);
        // o clique abre o Grid; arrastar só move
        const centro = (nome) => js(`(({ x, y, width }) => ({ x: Math.round(x + width / 2), y: Math.round(y + 14) }))([...document.querySelectorAll('#diagrama-desenho .caixa')].find((c) => c.querySelector('b').textContent === '${nome}').getBoundingClientRect())`);
        const wc = require('electron').BrowserWindow.getAllWindows()[0].webContents;
        const soltar = async (de, dx) => {
            wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...de });
            wc.sendInputEvent({ type: 'mouseMove', button: 'left', modifiers: ['leftButtonDown'], x: de.x + dx, y: de.y });
            wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: de.x + dx, y: de.y });
            await pausa(300);
        };
        const antes = await centro('livro');
        await soltar(antes, 40);
        assert.strictEqual((await centro('livro')).x, antes.x + 40, 'arrastar move');
        assert.strictEqual(await js("$('diagrama-pagina').hidden"), false);
        await soltar(await centro('livro'), 0);
        await ate('o clique abre os dados', "!$('tabela-pagina').hidden && $('tabela-nome').textContent === 'livro'");
    }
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
