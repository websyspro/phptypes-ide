'use strict';

/** Vários projetos na mesma janela: npx electron testes/varios.js */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const pastaDeTeste = require('./preparar');
const { app, dialog } = require('electron');

const base = pastaDeTeste('phptypes-varios-');
const PORTAS = { site: 18561, api: 18562, outro: 18561 };
const pastaDe = (nome) => path.join(base, nome);
const escrever = (caminho, texto) => {
    fs.mkdirSync(path.dirname(path.join(base, caminho)), { recursive: true });
    fs.writeFileSync(path.join(base, caminho), texto);
};
escrever('site/index.tphp', "<?php\n\n$nome: string = 'site';\necho $nome;\n");
escrever('api/index.tphp', "<?php\n\n$nome: string = 'api';\necho json_encode($nome);\n");
escrever('api/src/Pedido.tphp', '<?php\n\nnamespace App;\n\nclass Pedido\n{\n    public function total(): int\n    {\n        return 0;\n    }\n}\n');
escrever('outro/index.php', "<?php\n\necho 'outro';\n");
escrever('site/tphp.json', JSON.stringify({ servidor: { porta: PORTAS.site } }));
escrever('api/tphp.json', JSON.stringify({ servidor: { porta: PORTAS.api, tipo: 'api' } }));
escrever('outro/tphp.json', JSON.stringify({ servidor: { porta: PORTAS.outro } }));
escrever('api/composer.json', JSON.stringify({ name: 'teste/api', scripts: { ola: '@php -r "echo 1;"' } }, null, 4));

process.env.PHPTYPES_DADOS = path.join(base, 'dados');
process.env.PHPTYPES_SEM_NAVEGADOR = '1';
fs.mkdirSync(process.env.PHPTYPES_DADOS);
// Como se a IDE tivesse fechado com os dois abertos.
fs.writeFileSync(path.join(process.env.PHPTYPES_DADOS, 'preferencias.json'), JSON.stringify({ abertas: [pastaDe('site'), pastaDe('api'), pastaDe('sumiu')] }));
dialog.showMessageBox = async () => ({ response: 0 });
dialog.showMessageBoxSync = () => 0;

let tela;
const fotos = process.env.PHPTYPES_FOTOS;
const js = (codigo) => tela.executeJavaScript(codigo);
const foto = async (nome) => fotos && fs.writeFileSync(path.join(fotos, `${nome}.png`), (await tela.capturePage()).toPNG());
async function espera(nome, codigo, segundos = 10) {
    for (const fim = Date.now() + segundos * 1000; Date.now() < fim;) {
        if (await (typeof codigo === 'string' ? js(codigo).catch(() => false) : codigo())) {
            console.log('ok', nome);
            return;
        }
        await new Promise((r) => setTimeout(r, 60));
    }
    throw new Error(`não aconteceu: ${nome}\n${await js('document.body.innerText')}`);
}
/** null se ninguém responde */
const pagina = (nome) => new Promise((ok) => http.get({ host: 'localhost', port: PORTAS[nome] }, (r) => {
    let t = '';
    r.on('data', (d) => { t += d; }).on('end', () => ok(t));
}).on('error', () => ok(null)));
const caminho = (...partes) => JSON.stringify(path.join(base, ...partes));
const abrir = (...partes) => js(`abrirArquivo(${caminho(...partes)})`);
const linha = (nome) => `[...document.querySelectorAll('.raiz')].find((l) => l.dataset.caminho === ${caminho(nome)})`;
const apertar = (nome, classe) => js(`${linha(nome)}.querySelector('.${classe}').click()`);
const mudar = (de, para) => js(`(async () => { const a = abertos.get(ativo); a.modelo.setValue(a.modelo.getValue().replace(${JSON.stringify(de)}, ${JSON.stringify(para)})); await salvar(a); })()`);
const raizes = "[...document.querySelectorAll('.raiz span')].map((s) => s.textContent).join()";

async function testar() {
    await espera('abre na tela inicial, sem reabrir nada', "!!editor && !$('inicio').hidden && projeto === null");
    await js(`abrirPasta(${caminho('site')}).then(() => adicionarPasta(${caminho('api')})).then(() => usarProjeto(projetos.get(${caminho('site')})))`);
    await espera('os dois projetos na janela', `${raizes} === 'site,api' && projeto.nome === 'site'`);
    assert.strictEqual(await pagina('site'), null, 'o servidor ligou sozinho');

    // Sem trocar de projeto antes: o botão tem que falar com o que está na tela, e não com o último que abriu.
    const ligarEParar = async (nome) => {
        await js("$('rodar').click()");
        await espera(`${nome}: Play liga o site`, "projeto.servidor !== null && !projeto.rodando");
        assert.strictEqual(await pagina('site'), 'site');
        await js("$('rodar').click()");
        await espera(`${nome}: Stop para o site`, "projeto.servidor === null", 4);
        assert.strictEqual(await pagina('site'), null, 'o servidor continuou ligado');
    };
    await ligarEParar('ao abrir a IDE');

    // O atual é o do arquivo aberto.
    await abrir('api', 'index.tphp');
    await espera('o arquivo muda o projeto atual', "projeto.nome === 'api' && /api/.test($('rodar').title) && document.title.startsWith('api')");
    await abrir('site', 'index.tphp');
    await espera('abas iguais dizem de qual projeto são', "projeto.nome === 'site' && [...document.querySelectorAll('.aba small')].map((s) => s.textContent).join() === 'api,site'");

    // Dois servidores ao mesmo tempo.
    await js('rodar()');
    await espera('F5 liga o site', "projetos.get(projeto.pasta).servidor !== null && !projeto.rodando");
    assert.strictEqual(await pagina('site'), 'site');
    assert.strictEqual(await pagina('api'), null);
    await apertar('api', 'ligar');
    await espera('o botão da lista liga a api', `${linha('api')}.querySelector('.porta')?.textContent === '${PORTAS.api}'`);
    assert.deepStrictEqual([await pagina('site'), await pagina('api')], ['site', '"api"']);
    assert.strictEqual(await js('projeto.nome'), 'site', 'ligar outro projeto trocou o atual');
    await foto('41-varios');

    // Cada um com a sua Saída.
    await espera('a Saída mostra quem foi ligado', `$('saida-de').value === ${caminho('api')} && $('saida').textContent.includes('A API está em') && !$('saida').textContent.includes('${PORTAS.site}')`);
    await js(`$('saida-de').value = ${caminho('site')}; $('saida-de').onchange()`);
    await espera('escolhe a Saída do site', `$('saida').textContent.includes('${PORTAS.site}') && !$('saida').textContent.includes('A API está em')`);

    // Salvar em um não mexe no outro.
    await abrir('api', 'index.tphp');
    await mudar("'api'", "'api 2'");
    await espera('hot reload só da api', async () => await pagina('api') === '"api 2"' && await pagina('site') === 'site');
    await espera('aviso na Saída da api', "/A API já usa as mudanças/.test($('saida').textContent)");

    // Os erros de cada um ficam separados.
    await js(`abrirArquivo(${caminho('site', 'index.tphp')}).then(() => abertos.get(ativo).modelo.setValue("<?php\\n\\n$nome: string = 5;\\necho $nome;\\n"))`);
    await espera('erro do site', "/site · index.tphp:3/.test($('problemas').textContent)");
    await js('rodar()');
    await espera('F5 com erro fala do site', "/O projeto site tem 1 erro/.test($('recados').textContent)");
    assert.strictEqual(await pagina('api'), '"api 2"', 'o erro do site parou a api');
    await mudar('5', "'site 2'");
    await js("$('recados').replaceChildren(); rodar()");
    await espera('site corrigido', async () => await pagina('site') === 'site 2');

    // Pesquisa e scripts.
    await js("$('pesquisa').focus()");
    await espera('pesquisa em todos', "[...document.querySelectorAll('.encontrado')].map((l) => l.querySelector('small').textContent).filter((t) => ['site', 'api', 'api/src'].includes(t)).length >= 3");
    await js("$('pesquisa').value = 'Pedido'; $('pesquisa').oninput(); abrirEncontrado(0)");
    await espera('abre da pesquisa', `ativo === ${caminho('api', 'src', 'Pedido.tphp')} && projeto.nome === 'api'`);
    await abrir('site', 'index.tphp');

    // Configurações de um projeto que não é o do arquivo aberto.
    await js(`noProjeto(projetos.get(${caminho('api')}), abrirConfiguracoes)()`);
    await espera('configurações da api', "projeto.nome === 'api' && nomeDaFicha() === 'Configurações de api' && campoDe('nome').value === 'teste/api' && campoDe('alvo').value === 'api'");
    await js('fecharFicha()');
    await espera('volta ao projeto do arquivo', "projeto.nome === 'site'");

    // Pesquisar dentro dos arquivos.
    const procurar = (texto) => js(`$('conteudo-texto').value = ${JSON.stringify(texto)}; $('conteudo-texto').oninput()`);
    const resumo = (texto) => `$('conteudo-resumo').textContent === '${texto}'`;
    const achados = "[...document.querySelectorAll('.achado')]";
    await js("editor.focus(); editor.setSelection({ startLineNumber: 3, startColumn: 1, endLineNumber: 3, endColumn: 6 }); ATALHOS['ctrl+shift+f']()");
    await espera('começa pela seleção', `${resumo('4 resultados em 2 arquivos')} && $('arquivos').hidden && $('conteudo-texto').value === '$nome'`);
    await foto('43-conteudo');
    await procurar('PEDIDO');
    await espera('acha sem diferenciar maiúsculas', resumo('1 resultado em 1 arquivo'));
    await js("$('conteudo-maiusculas').click()");
    await espera('diferencia maiúsculas', resumo('Nenhum resultado.'));
    await js("$('conteudo-maiusculas').click()");
    await procurar('Pedid');
    await espera('parte da palavra', resumo('1 resultado em 1 arquivo'));
    await js("$('conteudo-palavra').click()");
    await espera('palavra inteira', resumo('Nenhum resultado.'));
    await js("$('conteudo-palavra').click()");
    await procurar('total(');
    await espera('símbolos valem como texto', resumo('1 resultado em 1 arquivo'));
    await js(`${achados}[0].click()`);
    await espera('abre com o achado selecionado', "/Pedido\\.tphp$/.test(ativo) && editor.getPosition().lineNumber === 7 && editor.getModel().getValueInRange(editor.getSelection()) === 'total('");
    await procurar('agulhá');
    await espera('ainda não existe', resumo('Nenhum resultado.'));
    escrever('site/latin.php', Buffer.from("<?php // agulhá\n", 'latin1'));
    await espera('acompanha o disco', resumo('1 resultado em 1 arquivo'));
    await js("abrirArquivo(projetos.keys().next().value + '\\\\index.tphp').then(() => { abertos.get(ativo).modelo.setValue('agulhá'); return procurarNoConteudo(); })");
    await espera('conta o que não foi salvo', resumo('2 resultados em 2 arquivos'));
    await js("reverter(abertos.get(ativo))");
    fs.rmSync(path.join(base, 'site', 'latin.php'));

    // Substituir: um arquivo fechado em Latin-1, um com linhas do Windows e um aberto.
    const latin = Buffer.from("<?php // é velho$1, velho$1\n", 'latin1');
    escrever('site/latin.php', latin);
    escrever('api/windows.txt', 'a\r\nvelho$1\r\nVELHO$1');
    await js("(() => { const a = abertos.get(ativo); a.modelo.setValue(\"<?php\\n// velho$1\\n$nome: string = 'site 2';\\necho $nome;\\n\"); return salvar(a); })()");
    const noDisco = (...partes) => fs.readFileSync(path.join(base, ...partes));
    const original = noDisco('site', 'index.tphp');
    await js("ATALHOS['ctrl+shift+h']()");
    await procurar('velho$1');
    await espera('acha o que vai mudar', resumo('5 resultados em 3 arquivos'));
    await js("$('conteudo-novo').value = 'novo$&'; $('conteudo-novo').oninput()");
    assert.ok(await js("[...document.querySelectorAll('.achado')].every((l) => l.querySelector('del') && l.querySelector('ins').textContent === 'novo$&')"), 'prévia');
    await foto('44-substituir');
    const noRecado = (nome) => js(`[...document.querySelectorAll('.recado button')].findLast((b) => b.textContent === '${nome}').click()`);
    await js("$('recados').replaceChildren(); $('conteudo-tudo').click()");
    await espera('pede confirmação', "/Trocar \"velho\\$1\" por \"novo\\$&\" em 5 lugares, em 3 arquivos/.test($('recados').textContent)");
    assert.deepStrictEqual(noDisco('site', 'latin.php'), latin, 'trocou sem confirmar');
    await noRecado('Substituir');
    await espera('troca tudo', `/5 lugares trocados, em 3 arquivos/.test($('recados').textContent) && ${resumo('Nenhum resultado.')}`);
    assert.deepStrictEqual(noDisco('site', 'latin.php'), Buffer.from("<?php // é novo$&, novo$&\n", 'latin1'));
    assert.strictEqual(noDisco('api', 'windows.txt').toString(), 'a\r\nnovo$&\r\nnovo$&');
    assert.match(noDisco('site', 'index.tphp').toString(), /\/\/ novo\$&\n/);
    escrever('api/windows.txt', 'mudei depois');
    await noRecado('Desfazer');
    await espera('desfaz, menos o que mudou depois', "/Estes não voltaram[^]*windows\\.txt/.test($('recados').textContent)");
    assert.deepStrictEqual([noDisco('site', 'latin.php'), noDisco('site', 'index.tphp'), noDisco('api', 'windows.txt').toString()], [latin, original, 'mudei depois']);
    await espera('a lista volta', resumo('3 resultados em 2 arquivos'));
    await js("[...document.querySelectorAll('.com-troca')].filter((l) => l.querySelector('.achado')).at(-1).querySelector('.trocar').click()");
    await espera('troca um lugar só', resumo('2 resultados em 2 arquivos'));
    assert.strictEqual(noDisco('site', 'latin.php').toString('latin1'), "<?php // é velho$1, novo$&\n");
    await js("[...document.querySelectorAll('.com-troca')].find((l) => l.textContent.startsWith('Tindex')).querySelector('.trocar').click()");
    await espera('troca um arquivo só', resumo('1 resultado em 1 arquivo'));
    assert.match(noDisco('site', 'index.tphp').toString(), /\/\/ novo\$&\n/);
    await js("$('conteudo-novo').value = '✓'; $('conteudo-novo').oninput(); document.querySelector('.com-troca .trocar').click()");
    await espera('letra que o arquivo não aceita', "/não consegui gravar: latin\\.php/.test($('recados').textContent)");
    assert.strictEqual(noDisco('site', 'latin.php').toString('latin1'), "<?php // é velho$1, novo$&\n");
    fs.rmSync(path.join(base, 'site', 'latin.php'));
    fs.rmSync(path.join(base, 'api', 'windows.txt'));
    await js("mostrarTroca(false); $('recados').replaceChildren(); document.querySelector('[data-ferramenta=conteudo]').click()");
    await espera('o ícone aberto esconde o painel', "$('lateral').hidden && !document.querySelector('#ferramentas [aria-pressed=true]')");
    await js("document.querySelector('[data-ferramenta=arquivos]').click()");
    await espera('volta para os arquivos', "!$('lateral').hidden && !$('arquivos').hidden && $('conteudo').hidden");

    // O menu Arquivo.
    await js("abertos.get(ativo).modelo.setValue('rascunho')");
    await js("abrirMenu($('menus').firstChild)");
    await new Promise((r) => setTimeout(r, 200)); // a foto espera o menu ser pintado
    await foto('42-menu-arquivo');
    const doMenu = (nome) => `[...document.querySelectorAll('#menu button')].find((b) => b.querySelector('span').textContent === ${JSON.stringify(nome)})`;
    assert.ok(await js(`!${doMenu('Fechar projeto site')}.disabled && ${doMenu('Abrir recente')}.disabled`), 'menu Arquivo');
    await js(`${doMenu('Reverter arquivo')}.click()`);
    await espera('reverter volta ao disco', "/site 2/.test(editor.getValue()) && !estaSujo(abertos.get(ativo))");
    await js(`tirarProjeto(projetos.get(${caminho('api')}))`);
    await js("abrirMenu($('menus').firstChild)");
    await js(`${doMenu('Adicionar recente')}.click()`);
    await espera('submenu dos recentes', "[...document.querySelectorAll('#submenu button')].some((b) => b.textContent.startsWith('api'))");
    await js("[...document.querySelectorAll('#submenu button')].find((b) => b.textContent.startsWith('api')).click()");
    await espera('adiciona um recente', `${raizes} === 'site,api' && projeto.nome === 'site'`);
    await js(`rodar(false, projetos.get(${caminho('api')}))`);
    await espera('api de novo', async () => await pagina('api') === '"api 2"');

    // Mais um, com a porta do site.
    await js(`adicionarPasta(${caminho('outro')})`);
    await espera('acrescenta na lista', `${raizes} === 'site,api,outro' && projeto.nome === 'site'`);
    await apertar('outro', 'ligar');
    await espera('porta repetida diz quem usa', "/já está em uso pelo projeto site/.test($('recados').textContent)");
    assert.match(await js(`adicionarPasta(${caminho('api', 'src')}).then(() => '', (e) => e.message)`), /dentro da outra/);
    assert.match(await js(`adicionarPasta(${JSON.stringify(base)}).then(() => '', (e) => e.message)`), /dentro da outra/);
    await js(`adicionarPasta(${caminho('api')})`);
    assert.strictEqual(await js(raizes), 'site,api,outro', 'abriu duas vezes');
    assert.strictEqual(await js("ponte.opcoesDoNovo().then((o) => o.porta >= 8000)"), true);

    // Parar um só, e tirar da janela.
    await apertar('api', 'desligar');
    await espera('para só a api', async () => await pagina('api') === null && await pagina('site') === 'site 2');
    await js(`tirarProjeto(projetos.get(${caminho('site')}))`);
    await espera('tira o site da janela', `${raizes} === 'api,outro' && projeto.nome === 'api' && [...abertos.keys()].every((c) => c.startsWith(${caminho('api')}))`);
    await espera('o servidor dele para', async () => await pagina('site') === null);
    assert.ok(fs.existsSync(path.join(base, 'site', 'index.tphp')), 'apagou arquivos');
    await apertar('outro', 'ligar');
    await espera('a porta ficou livre', async () => await pagina('outro') === 'outro');
    await js(`tirarProjeto(projetos.get(${caminho('api')}))`);
    await espera('com um só, a lista fica simples', `${raizes} === 'outro' && !document.querySelector('.do-servidor') && $('saida-de').hidden && $('rodar').classList.contains('ligado')`);
    await js(`tirarProjeto(projetos.get(${caminho('outro')}))`);
    await espera('sem nenhum, volta o começo', "projeto === null && !$('inicio').hidden && $('trabalho').hidden && $('rodar').disabled && $('endereco').hidden && $('caixa').hidden");
    await espera('todos parados', async () => await pagina('outro') === null);
    await js(`abrirPasta(${caminho('site')})`);
    await espera('abre de novo', `${raizes} === 'site' && !$('trabalho').hidden && !$('rodar').disabled && !$('versao').hidden`);
    await js(`abrirPasta(${caminho('site')})`);
    await espera('reabre a mesma pasta', 'projetos.get(projeto.pasta) === projeto');
    await js("$('rodar').click()");
    await espera('Play liga a reaberta', "projeto.servidor !== null && !projeto.rodando");
    await js("$('rodar').click()");
    await espera('Stop para a reaberta', async () => await js('projeto.servidor === null') && await pagina('site') === null);
}

app.on('web-contents-created', (_, conteudo) => {
    tela = conteudo;
    tela.on('console-message', (e) => ['error', 'warning'].includes(e.level) && console.log('CONSOLE', e.message));
    tela.once('did-finish-load', async () => {
        const erro = await testar().then(() => null, (e) => e);
        console.log(erro ? `FALHOU: ${erro.stack}` : 'TUDO CERTO');
        app.exit(erro ? 1 : 0);
    });
});
require('../principal/main');
