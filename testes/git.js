'use strict';
// A ferramenta Git: mudanças, antes e agora, commit, enviar, desfazer e conta. O GitHub é uma pasta, e a conta é de mentira.
// Uso: npm run test:git

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const pastaDeTeste = require('./preparar');
const { app, dialog, shell } = require('electron');

const base = pastaDeTeste('phptypes-git-');
const [loja, api, remoto] = ['loja', 'api', 'remoto.git'].map((n) => path.join(base, n));
const barras = (c) => c.replaceAll('\\', '/');

// Nada das configurações nem das contas da pessoa.
fs.writeFileSync(path.join(base, 'gitconfig'), `[user]\n\tname = Teste\n\temail = teste@exemplo.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n[url "file:///${barras(remoto)}"]\n\tinsteadOf = https://github.com/empresa/loja.git\n[credential "https://github.com"]\n\thelper = "!f() { echo username=ana; echo password=segredo; }; f"\n`);
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', PHPTYPES_DADOS: path.join(base, 'dados'), PHPTYPES_SEM_NAVEGADOR: '1' });
const git = (pasta, ...a) => execFileSync('git', ['-C', pasta, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const gravar = (pasta, nome, texto) => {
    fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    fs.writeFileSync(path.join(pasta, nome), texto);
};

fs.mkdirSync(remoto);
git(remoto, 'init', '--bare', '--quiet');
gravar(loja, 'src/Livro.php', '<?php\nclass Livro\n{\n    public $preco = 1;\n}\n');
gravar(loja, 'antigo.php', '<?php echo 1;\n');
gravar(loja, 'latin.php', Buffer.from('<?php // não\n', 'latin1'));
git(loja, 'init', '--quiet');
git(loja, 'remote', 'add', 'origin', 'https://github.com/empresa/loja.git');
git(loja, 'add', '-A');
git(loja, 'commit', '-qm', 'Primeiro');
gravar(api, 'index.php', '<?php\n');
process.argv.push(loja);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

const perguntas = [];
let resposta = 1;
dialog.showMessageBox = async (_, opcoes) => { perguntas.push(opcoes.message); return { response: resposta }; };
const naLixeira = [];
shell.trashItem = async (c) => { naLixeira.push(path.basename(c)); fs.rmSync(c); };

async function testar(tela) {
    const js = (codigo) => tela.executeJavaScript(codigo);
    const ate = async (nome, conferir) => {
        for (const fim = Date.now() + 12_000; Date.now() < fim;) {
            if (await Promise.resolve().then(() => (typeof conferir === 'string' ? js(conferir) : conferir())).catch(() => false)) {
                return console.log('ok', nome);
            }
            await pausa(50);
        }
        throw new Error(`não aconteceu: ${nome}\n${await js("$('git').innerText + '\\n---\\n' + $('recados').innerText")}`);
    };
    const foto = async (nome) => process.env.PHPTYPES_FOTOS && (await pausa(400), fs.writeFileSync(path.join(process.env.PHPTYPES_FOTOS, `${nome}.png`), (await tela.capturePage()).toPNG()));
    const lista = "[...document.querySelectorAll('.mudado')].map((l) => l.title.replace('\\n', ' ')).join(', ')";
    const mudados = (nome, esperado) => ate(nome, `${lista} === ${JSON.stringify(esperado)}`);
    const abrirMudado = (nome) => js(`[...document.querySelectorAll('.mudado')].find((l) => l.title.startsWith(${JSON.stringify(nome)})).querySelector('button').click()`);
    const escrever = (texto) => js(`$('git-mensagem').value = ${JSON.stringify(texto)}; $('git-mensagem').oninput()`);
    const recados = () => js("$('recados').innerText");

    await ate('abre', '!!editor && projeto !== null');
    await js("document.querySelector('[data-ferramenta=git]').click()");
    await ate('sem mudanças', "$('git-lista').innerText.includes('Nenhuma mudança') && $('git-ramo').textContent === 'main'");
    await ate('mostra a conta que o Git usa', "$('git-conta').querySelector('span').textContent === 'ana' && !$('git-conta').hidden");
    assert(!(await js("document.body.innerText + JSON.stringify([...estados.values(), contaEmUso])")).includes('segredo'), 'a senha não chega à tela');
    await ate('o ramo que ninguém enviou pode ir', "$('git-enviar').textContent === 'Enviar (1)' && $('git-fazer').disabled");

    // Mudanças
    gravar(loja, 'src/Livro.php', '<?php\nclass Livro\n{\n    public $preco = 2;\n}\n');
    gravar(loja, 'latin.php', Buffer.from('<?php // não é\n', 'latin1'));
    gravar(loja, 'src/não lido.php', '<?php\necho "novo";\n');
    gravar(loja, '.env', 'SENHA=1\n');
    fs.rmSync(path.join(loja, 'antigo.php'));
    await mudados('lista o que mudou no disco', 'antigo.php Apagado, latin.php Mudou, src/Livro.php Mudou, .env Novo, src/não lido.php Novo');

    // Antes e agora
    await abrirMudado('src/Livro.php');
    await ate('compara', "comparador?.getModel()?.original.getValue().includes('= 1') && comparador.getModel().modified.getValue().includes('= 2')");
    await ate('marca a diferença', "comparador.getLineChanges()?.length === 1 && document.querySelectorAll('.aba.ativa')[0].innerText.includes('antes e agora')");
    await foto('70-git');
    gravar(loja, 'src/Livro.php', '<?php\nclass Livro\n{\n    public $preco = 3;\n}\n');
    await ate('a comparação acompanha o disco', "comparador.getModel().modified.getValue().includes('= 3')");
    await abrirMudado('latin.php');
    await ate('lê o Latin-1 dos dois lados', "comparador.getModel().original.getValue().includes('não') && comparador.getModel().modified.getValue().includes('não é')");
    await abrirMudado('src/não lido.php');
    await ate('o novo não tem antes', "comparador.getModel().original.getValue() === '' && $('mudanca-desfazer').textContent === 'Excluir arquivo'");
    await abrirMudado('antigo.php');
    await ate('o apagado não tem agora', "comparador.getModel().modified.getValue() === '' && $('mudanca-abrir').hidden");

    // Commit
    await js("$('git-fazer').click()");
    await ate('pede a mensagem', "$('git-recado').textContent === 'Escreva o que mudou.'");
    await escrever('Muda o preço');
    await js("$('git-fazer').click()");
    await ate('não deixa ir senha', "$('recados').innerText.includes('.env pode ter senhas')");
    assert.strictEqual(git(loja, 'rev-list', '--count', 'HEAD'), '1');
    await js("[...document.querySelectorAll('.mudado')].filter((l) => /^(\\.env|latin|antigo)/.test(l.title)).map((l) => l.title).forEach((t) => [...document.querySelectorAll('.mudado')].find((l) => l.title === t).querySelector('input').click())");
    git(loja, 'add', 'latin.php'); // preparado no terminal, mas fora da escolha
    await js("$('git-fazer').click()");
    await ate('faz o commit', () => git(loja, 'log', '-1', '--format=%s') === 'Muda o preço');
    assert.deepStrictEqual(git(loja, '-c', 'core.quotepath=false', 'show', '--name-only', '--format=').split('\n').sort(), ['src/Livro.php', 'src/não lido.php'], 'só o que foi escolhido');
    assert.strictEqual(git(loja, 'diff', '--cached', '--name-only'), 'latin.php', 'o que estava preparado continua');
    await ate('limpa a mensagem e a lista', `$('git-mensagem').value === '' && ${lista}.split(', ').length === 3`);

    // Enviar
    await ate('conta os commits', "$('git-enviar').textContent === 'Enviar (2)'");
    await js("$('git-enviar').click()");
    await ate('envia', () => git(remoto, 'rev-parse', 'main') === git(loja, 'rev-parse', 'HEAD'));
    await ate('nada mais para enviar', "$('git-enviar').disabled && $('git-enviar').textContent === 'Enviar'");
    assert((await recados()).includes('Enviado para empresa/loja, no ramo main'));

    // Desfazer
    await abrirMudado('antigo.php');
    await ate('abre o apagado', "$('mudanca-nome').textContent === 'antigo.php'");
    await js("$('mudanca-desfazer').click()");
    await ate('pergunta antes', () => perguntas.length === 1);
    await pausa(300);
    assert(!fs.existsSync(path.join(loja, 'antigo.php')), 'cancelar não muda nada');
    resposta = 0;
    await js("$('mudanca-desfazer').click()");
    await ate('desfaz', () => fs.readFileSync(path.join(loja, 'antigo.php'), 'utf8') === '<?php echo 1;\n');
    await ate('a aba fecha', "mudanca === null && $('mudanca').hidden");
    await abrirMudado('.env');
    await ate('abre o novo', "$('mudanca-nome').textContent === '.env'");
    await js("$('mudanca-desfazer').click()");
    await ate('o novo vai para a Lixeira', () => naLixeira.join() === '.env');
    await mudados('e sai da lista', 'latin.php Mudou');
    await ate('termina', "!$('git-fazer').disabled");

    // O que já estava no repositório de lá
    const outro = path.join(base, 'outro');
    git(base, 'clone', '--quiet', remoto, outro);
    gravar(outro, 'de-fora.php', '<?php\n');
    git(outro, 'add', '-A');
    git(outro, 'commit', '-qm', 'De fora');
    git(outro, 'push', '--quiet');
    await escrever('Latin');
    await js("document.querySelectorAll('.mudado input').forEach((c) => c.checked || c.click())");
    await js("$('git-mensagem').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))");
    await ate('Ctrl+Enter faz o commit', () => git(loja, 'log', '-1', '--format=%s') === 'Latin');
    await ate('pode enviar de novo', "!$('git-enviar').disabled");
    await js("$('git-enviar').click()");
    await ate('explica que é preciso receber antes', "$('recados').innerText.includes('git pull')");
    assert.strictEqual(git(remoto, 'log', '-1', '--format=%s', 'main'), 'De fora', 'não passa por cima');

    // Conta, só neste projeto
    await js("$('git-conta').querySelector('button').click()");
    await ate('oferece as contas', "$('menu').innerText.includes('✓ Conta padrão do Git') && $('menu').innerText.includes('Entrar em outra conta…')");
    await foto('71-conta');
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await assert.rejects(js("ponte.usarContaDoGit(projeto.pasta, 'nao-existe-aqui')"), /não está mais guardada/);

    // Outro projeto, sem Git
    await js(`adicionarPasta(${JSON.stringify(api)})`);
    await ate('mostra os outros projetos', "$('git-lista').innerText.includes('Outros projetos') && $('git-lista').innerText.includes('sem Git')");
    await js("document.querySelector('.outro').click()");
    await ate('explica quando não há Git', "$('git-recado').textContent.includes('git init') && $('git-commit').hidden && $('git-conta').hidden");
    await foto('72-sem-git');
    git(api, 'init', '--quiet');
    await js("$('git-atualizar').click()");
    await mudados('repositório ainda sem commit', 'index.php Novo');
    await escrever('Começo');
    await js("$('git-fazer').click()");
    await ate('primeiro commit', () => git(api, 'log', '-1', '--format=%s') === 'Começo');
    await ate('ele pode ir', "!$('git-enviar').disabled");
    await js("$('git-enviar').click()");
    await ate('sem repositório, explica', "$('recados').innerText.includes('git remote add origin')");
}

const limite = setTimeout(() => terminar(new Error('passou de 100 segundos')), 100_000);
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
