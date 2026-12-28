'use strict';

/**
 * Separa o que é PHP, HTML, CSS e JavaScript em uma página. Cada linguagem recebe o texto inteiro, com as outras
 * trocadas por espaços: assim linhas e colunas são as mesmas do arquivo.
 */

const DENTRO_DO_PHP = /\?>|'[^'\\]*(?:\\[\s\S][^'\\]*)*'|"[^"\\]*(?:\\[\s\S][^"\\]*)*"|`[^`\\]*(?:\\[\s\S][^`\\]*)*`|\/\*[\s\S]*?(?:\*\/|$)|(?:\/\/|#(?!\[))(?:(?!\?>)[^\n])*|<<<[ \t]*["']?(\w+)["']?\r?\n[\s\S]*?\n[ \t]*\1\b/g;
const ATRIBUTOS = '(?:"[^"]*"|\'[^\']*\'|[^"\'>])*';
const PARTES_DO_HTML = new RegExp(`<!--[\\s\\S]*?(?:-->|$)|<(script|style)\\b(${ATRIBUTOS})>([\\s\\S]*?)(?=</\\1|$)|<[a-z][\\w:-]*(${ATRIBUTOS})`, 'gi');
const COM_CODIGO = /\s(style|on[a-z]+)\s*=\s*("[^"]*"|'[^']*')/gi;
const TIPOS_DE_SCRIPT = /^(|module|(text|application)\/(java|ecma)script)$/i;

const apagar = (texto) => texto.replace(/[^\r\n]/g, ' ');

/** @returns {{ inicio: number, fim: number, fechado: boolean }[]} do "<?" até depois do "?>" */
function trechosDePhp(texto) {
    const trechos = [];
    const abertura = /<\?(?!xml)/gi;
    for (let m; (m = abertura.exec(texto)) !== null;) {
        DENTRO_DO_PHP.lastIndex = m.index + 2;
        let dentro;
        do {
            dentro = DENTRO_DO_PHP.exec(texto);
        } while (dentro !== null && dentro[0] !== '?>');
        const fim = dentro === null ? texto.length : dentro.index + 2;
        trechos.push({ inicio: m.index, fim, fechado: dentro !== null });
        abertura.lastIndex = fim;
    }
    return trechos;
}

/** @returns {string} o texto com cada trecho passado por trocar(trecho), que devolve o mesmo tamanho */
function trocarPhp(texto, php, trocar) {
    let [novo, ate] = ['', 0];
    for (const trecho of php) {
        novo += texto.slice(ate, trecho.inicio) + trocar(trecho);
        ate = trecho.fim;
    }
    return novo + texto.slice(ate);
}

/** @returns {{ tipo: 'css' | 'js', inicio: number, fim: number, antes: string, depois: string }[]} antes e depois: o que falta para o pedaço ser um código inteiro */
function regioesDoHtml(html) {
    const regioes = [];
    for (const m of html.matchAll(PARTES_DO_HTML)) {
        const [tudo, tag, daTag, conteudo, dosOutros] = m;
        const atributos = daTag ?? dosOutros;
        if (atributos === undefined) {
            continue; // um comentário
        }
        const inicioDosAtributos = m.index + tudo.indexOf(atributos, 1 + (tag?.length ?? 0));
        for (const a of atributos.matchAll(COM_CODIGO)) {
            const fim = inicioDosAtributos + a.index + a[0].length - 1;
            const ehCss = a[1].toLowerCase() === 'style';
            regioes.push({ tipo: ehCss ? 'css' : 'js', inicio: fim - a[2].length + 2, fim, antes: ehCss ? '_{' : ';()=>{', depois: '}' });
        }
        const tipo = /\stype\s*=\s*["']?([^"'\s>]*)/i.exec(atributos)?.[1] ?? '';
        if (tag && (tag.toLowerCase() === 'style' || TIPOS_DE_SCRIPT.test(tipo))) {
            const fim = m.index + tudo.length;
            const ehCss = tag.toLowerCase() === 'style';
            regioes.push({ tipo: ehCss ? 'css' : 'js', inicio: fim - conteudo.length, fim, antes: ehCss ? '' : ';', depois: '' });
        }
    }
    return regioes;
}

/** No CSS e no JavaScript, um "<?= … ?>" vira um nome qualquer, para o resto da linha continuar certo. */
function nomeNoLugar(texto, { inicio, fim }, tipo) {
    const trecho = texto.slice(inicio, fim);
    const vazio = apagar(trecho);
    if (!/^<\?(=|php\s+echo\b)/i.test(trecho)) {
        return vazio;
    }
    const antes = texto.slice(Math.max(0, inicio - 200), inicio);
    const depois = /^\s*(\S?)/.exec(texto.slice(fim, fim + 200))[1];
    const comecaInstrucao = /(^|[{};>])\s*$/.test(antes);
    if (comecaInstrucao && depois !== ':' && !(tipo === 'js' && /[}),.]/.test(depois))) {
        return vazio;
    }
    const nome = /\d$/.test(antes) ? '0' : (comecaInstrucao && tipo === 'css' ? '--_' : '_');
    return nome + vazio.slice(nome.length);
}

/** @returns {string} só o CSS ou só o JavaScript da página */
function soDe(tipo, texto, regioes, php) {
    const comNomes = trocarPhp(texto, php, (trecho) => nomeNoLugar(texto, trecho, tipo));
    let [novo, ate] = ['', 0];
    for (const r of regioes.filter((x) => x.tipo === tipo)) {
        const antes = r.inicio - r.antes.length;
        novo += apagar(texto.slice(ate, antes)) + r.antes + comNomes.slice(r.inicio, r.fim) + r.depois;
        ate = r.fim + r.depois.length;
    }
    return novo + apagar(texto.slice(ate));
}

/** @param {boolean} comPhp um .html não tem PHP */
function separar(texto, comPhp) {
    const php = comPhp ? trechosDePhp(texto) : [];
    const html = trocarPhp(texto, php, ({ inicio, fim }) => apagar(texto.slice(inicio, fim)));
    const regioes = regioesDoHtml(html);
    return { php, html, regioes, css: soDe('css', texto, regioes, php), js: soDe('js', texto, regioes, php) };
}

/** @returns {'php' | 'css' | 'js' | 'html'} */
function linguagemEm({ php, regioes }, lugar) {
    if (php.some(({ inicio, fim, fechado }) => lugar > inicio && (lugar < fim || !fechado))) {
        return 'php';
    }
    return regioes.find(({ inicio, fim }) => lugar >= inicio && lugar <= fim)?.tipo ?? 'html';
}
