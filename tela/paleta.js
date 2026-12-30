/* global $, criar, icone, monaco, fecharCsv */
/* exported abrirPaleta, fecharPaleta, temaDoEditor, aplicarPaleta */

// Configurações → Paleta de cores: os dois tons escuros da IDE, vistos na hora.

const TEMA_DO_EDITOR = {
    base: 'vs-dark',
    inherit: true,
    rules: [
        { token: 'comment', foreground: '7d8696' },
        { token: 'keyword', foreground: 'c79bf0' },
        { token: 'type', foreground: '6fd3bd' },
        { token: 'function', foreground: 'f0d28a' },
        { token: 'property', foreground: 'c3d3ee' },
        { token: 'constant', foreground: 'f0a07a' },
        { token: 'metatag.php', foreground: '7d8696' },
        { token: 'delimiter', foreground: '9aa3b2' },
        { token: 'variable', foreground: '8fc7f5' },
        { token: 'string', foreground: 'e5b77d' },
        { token: 'string.sql', foreground: 'e5b77d' }, // o tema base pinta de vermelho as do SQL
        { token: 'string.marca', foreground: 'ee91b8', fontStyle: 'bold' },
        { token: 'number', foreground: '8fd6a8' },
    ],
    colors: {
        'editor.background': '#1f1f1f',
        'editorLineNumber.foreground': '#6a6a6a',
        'editorLineNumber.activeForeground': '#c9ced8',
        'editor.lineHighlightBorder': '#00000000',
        'editor.lineHighlightBackground': '#272727',
        'editorSuggestWidget.background': '#272727',
        'editorSuggestWidget.border': '#4a4a4a',
        ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, '#9aa3b2'])),
        'editorError.foreground': '#f0787a',
        'diffEditor.insertedLineBackground': '#5cc99526',
        'diffEditor.insertedTextBackground': '#5cc99540',
        'diffEditor.removedLineBackground': '#f0787a26',
        'diffEditor.removedTextBackground': '#f0787a40',
    },
};

const PADRAO = { fundo: '#1f1f1f', barra: '#272727' };
const PRONTAS = [
    ['Cinza 31', PADRAO],
    ['Tudo 25', { fundo: '#191919', barra: '#191919' }],
    ['Cinza 25', { fundo: '#191919', barra: '#212121' }],
    ['Azulado (anterior)', { fundo: '#15171c', barra: '#1b1e25' }],
];

const paletaSalva = () => ({ ...PADRAO, ...JSON.parse(localStorage.getItem('paleta') ?? '{}') });
const canais = (cor) => [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
const emRgb = (cor) => `rgb ${canais(cor).join(', ')}`;
/** A mesma cor, um tanto mais clara: realce, linhas e contornos acompanham a barra. */
const clarear = (cor, quanto) => `#${canais(cor).map((n) => Math.min(n + quanto, 255).toString(16).padStart(2, '0')).join('')}`;

function aplicarPaleta({ fundo, barra } = paletaSalva()) {
    const tons = { fundo, barra, realce: clarear(barra, 10), linha: clarear(barra, 15), contorno: clarear(barra, 35) };
    Object.entries(tons).forEach(([nome, cor]) => document.documentElement.style.setProperty(`--${nome}`, cor));
    if (window.monaco?.editor) {
        temaDoEditor();
        monaco.editor.setTheme('phptypes');
    }
}

/** O editor não lê as variáveis do CSS: o tema é refeito com os mesmos tons. */
function temaDoEditor() {
    const tom = (nome) => getComputedStyle(document.documentElement).getPropertyValue(`--${nome}`).trim();
    monaco.editor.defineTheme('phptypes', { ...TEMA_DO_EDITOR, colors: { ...TEMA_DO_EDITOR.colors,
        'editor.background': tom('fundo'), 'editor.lineHighlightBackground': tom('barra'),
        'editorSuggestWidget.background': tom('barra'), 'editorSuggestWidget.border': tom('contorno') } });
}

function fecharPaleta() {
    $('paleta').hidden = true;
}

/** A gaveta fica sem fundo escurecido: é a IDE que se quer ver mudando. */
function abrirPaleta() {
    fecharCsv();
    const gaveta = $('paleta');
    const atual = paletaSalva();
    const escolher = (nova) => {
        Object.assign(atual, nova);
        localStorage.setItem('paleta', JSON.stringify(atual));
        aplicarPaleta(atual);
        mostrar();
    };
    const campos = gaveta.querySelectorAll('input[type="color"]');
    const mostrar = () => campos.forEach((campo) => {
        campo.value = atual[campo.name];
        campo.nextElementSibling.textContent = emRgb(atual[campo.name]);
    });
    campos.forEach((campo) => { campo.oninput = () => escolher({ [campo.name]: campo.value }); });
    gaveta.querySelector('.prontas').replaceChildren(...PRONTAS.map(([nome, cores]) => criar('button',
        { type: 'button', className: 'botao', textContent: nome, onclick: () => escolher(cores) })));
    gaveta.querySelector('.topo button').onclick = fecharPaleta;
    gaveta.onkeydown = (e) => { e.key === 'Escape' && (e.stopPropagation(), fecharPaleta()); };
    mostrar();
    gaveta.hidden = false;
    gaveta.querySelector('.prontas button').focus({ preventScroll: true });
}

aplicarPaleta();
