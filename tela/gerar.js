/* global ponte, $, tentar, opcao, monaco, deixarSo, desenharAbas, conexaoDe, nomeDaTabela, voltarDosBancos */
/* exported abrirGerado, mostrarGerado, abasDosGerados, fecharGeradosDe, ligarGerados, opcoesDeGerar */

// Gerar SQL: o comando pronto de uma tabela, numa aba com o editor inteiro, para conferir e copiar.

const gerados = new Map(); // chave => { chave, id, nome, modelo }
let geradoAberto = null;
let editorDoGerado = null;

const DESENHO_DO_COMANDO = { select: 'lupa', insert: 'mais', update: 'lapis', delete: 'lixeira', merge: 'mesclar', create: 'tabela' };
const COMANDOS_A_GERAR = [ // [qual, nome, atalho, vale em visão]
    ['select', 'SELECT', 'Alt+Shift+S', true], ['insert', 'INSERT', 'Alt+Shift+I', false], ['update', 'UPDATE', 'Alt+Shift+U', false],
    ['delete', 'DELETE', 'Alt+Shift+D', false], ['merge', 'MERGE', 'Alt+Shift+M', false], null, ['create', 'DDL', 'Alt+Shift+L', true],
];

/** O submenu "Gerar SQL" do menu da tabela. */
const opcoesDeGerar = (id, base, tabela) => COMANDOS_A_GERAR.filter((item) => item === null || item[3] || tabela.tipo !== 'visao')
    .map((item) => item && opcao(item[1], DESENHO_DO_COMANDO[item[0]], () => abrirGerado(id, base, tabela, item[0], item[1]), item[2]));

/** Pedido de novo, gera outra vez na mesma aba: a tabela pode ter mudado. */
async function abrirGerado(id, base, tabela, qual, rotulo) {
    const texto = await ponte.scriptDaTabela(id, base, tabela, qual);
    const chave = `gerado-${JSON.stringify([id, base, tabela.esquema, tabela.nome, qual])}`;
    const aba = gerados.get(chave) ?? { chave, id, nome: `${rotulo} · ${nomeDaTabela(tabela)}`, onde: [conexaoDe(id)?.nome, base].filter(Boolean).join(' · '), modelo: monaco.editor.createModel('', 'sql') };
    gerados.set(chave, aba);
    aba.modelo.setValue(texto);
    mostrarGerado(true, aba);
}

function mostrarGerado(mostrar = true, aba = geradoAberto) {
    mostrar && deixarSo('gerado-pagina');
    $('gerado-pagina').hidden = !mostrar;
    if (mostrar) {
        geradoAberto = aba;
        $('gerado-titulo').textContent = aba.nome;
        $('gerado-onde').textContent = aba.onde;
        $('gerado-copiar').textContent = 'Copiar';
        editorDoGerado ??= monaco.editor.create($('gerado-texto'), {
            model: null, fixedOverflowWidgets: true, wordBasedSuggestions: 'off', theme: 'phptypes', automaticLayout: true, scrollBeyondLastLine: false, minimap: { enabled: false }, lineNumbersMinChars: 3,
            fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 13, stickyScroll: { enabled: false }, bracketPairColorization: { enabled: false }, guides: { indentation: false }, ariaLabel: 'SQL gerado',
        });
        editorDoGerado.setModel(aba.modelo);
        editorDoGerado.focus();
    }
    desenharAbas();
}

function fecharGerado(aba) {
    const naFrente = !$('gerado-pagina').hidden && aba === geradoAberto;
    gerados.delete(aba.chave);
    editorDoGerado?.getModel() === aba.modelo && editorDoGerado.setModel(null);
    aba.modelo.dispose();
    geradoAberto = aba === geradoAberto ? [...gerados.values()].at(-1) ?? null : geradoAberto;
    if (naFrente && geradoAberto) {
        mostrarGerado();
        return;
    }
    naFrente && mostrarGerado(false);
    desenharAbas();
    naFrente && voltarDosBancos();
}

/** Como as de diagrama, dividem a mesma página. */
const abasDosGerados = () => [...gerados.values()].map((a) => ({ id: a === geradoAberto ? 'gerado-pagina' : a.chave,
    nome: a.nome, desenho: 'sql', mostrar: () => mostrarGerado(true, a), fechar: () => fecharGerado(a) }));

const fecharGeradosDe = (id) => [...gerados.values()].filter((a) => a.id === id).forEach(fecharGerado);

function ligarGerados() {
    $('gerado-fechar').onclick = () => fecharGerado(geradoAberto);
    $('gerado-copiar').onclick = () => tentar(async () => {
        await navigator.clipboard.writeText(editorDoGerado.getValue()); // com o que a pessoa tiver ajustado
        $('gerado-copiar').textContent = 'Copiado!';
        setTimeout(() => { $('gerado-copiar').textContent = 'Copiar'; }, 2000);
    });
}
