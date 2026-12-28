'use strict';
/* global ponte, monaco, editor, abertos, projeto, recado, tentar, aplicarTrocas, juntar, nomeDe, mostrarProblemas, separar, apagar, linguagemEm, linkPara, caminhoDaIde */

/** HTML, CSS e JavaScript: nos arquivos deles e dentro das páginas PHP. */
const PAGINAS_WEB = ['html', 'php', 'tphp'];
const DO_WEB = /\.(html?|css|js|mjs|cjs)$/i;
const DE_ESTILO = /\.css$/i;
const DE_SCRIPT = /(?<!\.min)\.(js|mjs|cjs)$/i;
const ARQUIVOS_DO_WEB = 400;
const TAMANHO_DO_WEB = 1_000_000; // caracteres por arquivo
const ESPERA_DO_WEB = 300;
const SEM_FECHAR = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
const NO_VALOR = /<[a-z][^<>]*?\s(class|href|src|action)\s*=\s*(?:"([^"]*)|'([^']*))$/i;

/** O que os serviços do Monaco fazem com um modelo escondido: { html, css, js }, cada um com os seus adaptadores. */
let servicos;
/** modelo da página => { versao, partes, html, css, js }, onde html, css e js são modelos escondidos */
const escondidos = new Map();
/** Do projeto atual: { pasta, arquivos, classes }. É uma promessa: vários pedidos esperam a mesma leitura. */
let doProjetoWeb = null;

function ligarWeb(php, html, [modoHtml, modoCss, modoJs]) {
    const { html: opcoesHtml, css: opcoesCss, typescript: ts } = monaco.languages;
    const doHtml = new modoHtml.WorkerManager(opcoesHtml.htmlDefaults);
    const doCss = new modoCss.WorkerManager(opcoesCss.cssDefaults);
    const doJs = async (...uris) => (await ts.getJavaScriptWorker())(...uris);
    servicos = {
        html: adaptadores(modoHtml, (...uris) => doHtml.getLanguageServiceWorker(...uris)),
        css: adaptadores(modoCss, (...uris) => doCss.getLanguageServiceWorker(...uris)),
        js: {
            pedir: doJs,
            completar: new modoJs.SuggestAdapter(doJs),
            explicar: new modoJs.QuickInfoAdapter(doJs),
            parametros: new modoJs.SignatureHelpAdapter(doJs),
        },
    };
    for (const opcoes of [opcoesCss.cssDefaults, opcoesCss.scssDefaults, opcoesCss.lessDefaults]) {
        opcoes.setOptions({ ...opcoes.options, lint: { ...opcoes.options.lint, emptyRules: 'ignore' } }); // toda regra começa vazia
    }
    ts.javascriptDefaults.setCompilerOptions({
        ...ts.javascriptDefaults.getCompilerOptions(), target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.NodeJs,
    });
    // Sem conhecer os pacotes do projeto, os tipos dariam erro em todo import: por enquanto, só a escrita é conferida.
    ts.typescriptDefaults.setCompilerOptions({
        ...ts.typescriptDefaults.getCompilerOptions(), target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.NodeJs, jsx: ts.JsxEmit.ReactJSX,
    });
    ts.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
    // Estes dois são feitos aqui, para irem até os arquivos fechados.
    ts.javascriptDefaults.setModeConfiguration({ ...ts.javascriptDefaults.modeConfiguration, definitions: false, rename: false });
    opcoesHtml.htmlDefaults.setModeConfiguration({ ...opcoesHtml.htmlDefaults.modeConfiguration, links: false });
    // Enter entre <p> e </p> abre uma linha no meio, como no HTML.
    for (const linguagem of ['php', 'tphp']) {
        monaco.languages.setLanguageConfiguration(linguagem, { ...php.conf, onEnterRules: html.conf.onEnterRules });
    }

    ligarSugestoesWeb();
    ligarDicasWeb();
    ligarRenomearWeb();
    ligarDeclaracoesWeb();
    editor.onDidType((texto) => texto === '>' && fecharTag());
    monaco.editor.onDidChangeMarkers(mudaramOsMarcadores);
}

const adaptadores = (modo, pedir) => ({
    pedir,
    completar: new modo.CompletionAdapter(pedir, []),
    explicar: new modo.HoverAdapter(pedir),
    destacar: new modo.DocumentHighlightAdapter(pedir),
    renomear: new modo.RenameAdapter(pedir),
    cores: new modo.DocumentColorAdapter(pedir),
});

// ---------- A página e as suas partes ----------

const ehPagina = (modelo) => PAGINAS_WEB.includes(modelo.getLanguageId());

/** As partes da página como ela está agora, com os modelos escondidos em dia. */
function partesDe(modelo) {
    let e = escondidos.get(modelo);
    if (!e) {
        e = { versao: null };
        escondidos.set(modelo, e);
        modelo.onWillDispose(() => {
            escondidos.delete(modelo);
            clearTimeout(e.espera);
            ['html', 'css', 'js'].forEach((tipo) => e[tipo]?.dispose());
        });
    }
    if (e.versao !== modelo.getVersionId()) {
        e.versao = modelo.getVersionId();
        e.partes = separar(modelo.getValue(), modelo.getLanguageId() !== 'html');
        // O EOL do modelo escondido tem que ser o mesmo, para as posições em caracteres baterem.
        ['html', 'css', 'js'].forEach((tipo) => e[tipo] && e[tipo].getValue() !== e.partes[tipo] && e[tipo].setValue(e.partes[tipo]));
    }
    return e;
}

/** @param {'html' | 'css' | 'js'} tipo */
function escondido(modelo, tipo) {
    const e = partesDe(modelo);
    e[tipo] ??= monaco.editor.createModel(e.partes[tipo], tipo === 'js' ? 'javascript' : tipo, modelo.uri.with({ scheme: 'escondido', path: `${modelo.uri.path}.${tipo}` }));
    return e[tipo];
}

const paginaDoEscondido = (uri) => [...escondidos].find(([, e]) => ['html', 'css', 'js'].some((tipo) => e[tipo]?.uri.toString() === uri))?.[0];

/**
 * Em que linguagem está a posição, e o modelo dela. Fora do que é cuidado aqui, null: o PHP é do tphp, e o HTML
 * de um .html o Monaco já faz.
 */
function lugarWeb(modelo, posicao, comHtml = false) {
    const tipo = linguagemEm(partesDe(modelo).partes, modelo.getOffsetAt(posicao));
    if (tipo === 'php' || (tipo === 'html' && !comHtml && modelo.getLanguageId() === 'html')) {
        return null;
    }
    return { tipo, modelo: escondido(modelo, tipo), servico: servicos[tipo] };
}

/** Chamada para cada arquivo aberto: os erros de CSS e JavaScript da página aparecem sem ninguém pedir. */
function acompanharWeb({ modelo, caminho }) {
    if (DO_WEB.test(caminho)) {
        lerProjetoWeb();
    }
    if (!ehPagina(modelo)) {
        return;
    }
    const conferir = () => {
        const { partes } = partesDe(modelo);
        for (const tipo of ['css', 'js']) {
            partes.regioes.some((r) => r.tipo === tipo) && escondido(modelo, tipo);
        }
    };
    conferir();
    modelo.onDidChangeLanguage(() => {
        partesDe(modelo).versao = null; // o PHP agora conta, ou deixou de contar
        conferir();
    });
    modelo.onDidChangeContent(() => {
        const e = escondidos.get(modelo);
        clearTimeout(e.espera);
        e.espera = setTimeout(conferir, ESPERA_DO_WEB);
    });
}

// ---------- Os arquivos do projeto ----------

/** Lê os .css e .js do projeto: as classes e as funções deles valem em todas as páginas. */
function lerProjetoWeb() {
    const pasta = projeto?.pasta;
    if (doProjetoWeb?.pasta !== pasta) {
        doProjetoWeb = Object.assign(lerArquivosWeb(pasta), { pasta });
    }
    return doProjetoWeb;
}

async function lerArquivosWeb(pasta) {
    if (!pasta) {
        return { arquivos: [], classes: new Map() };
    }
    const { arquivos } = await ponte.todosOsArquivos();
    const relativos = arquivos.filter((a) => a.pasta === pasta && !a.gerado).map((a) => a.relativo);
    const paraLer = relativos.filter((r) => DE_ESTILO.test(r) || DE_SCRIPT.test(r)).slice(0, ARQUIVOS_DO_WEB);
    const textos = await Promise.all(paraLer.map(async (r) => {
        const caminho = juntar(pasta, r.replaceAll('/', '\\'));
        const texto = await ponte.ler(caminho).catch(() => ''); // apagado agora, ou grande demais
        return { caminho, texto: texto.length > TAMANHO_DO_WEB ? '' : texto };
    }));
    const classes = new Map();
    textos.filter(({ caminho }) => DE_ESTILO.test(caminho)).forEach((t) => juntarClasses(classes, t));
    if (pasta === projeto?.pasta) {
        monaco.languages.typescript.javascriptDefaults.setExtraLibs(textos.filter(({ caminho }) => DE_SCRIPT.test(caminho))
            .map(({ caminho, texto }) => ({ content: texto, filePath: monaco.Uri.file(caminho).toString() })));
    }
    return { arquivos: relativos, classes };
}

function juntarClasses(classes, { caminho, texto }) {
    const limpo = texto.replace(/\/\*[\s\S]*?\*\/|"[^"\n]*"|'[^'\n]*'/g, apagar);
    for (const m of limpo.matchAll(/\.(-?[_a-z\u00a0-\uffff][\w\u00a0-\uffff-]*)(?=[^{};]*\{)/gi)) {
        classes.has(m[1]) || classes.set(m[1], { caminho, texto, lugar: m.index + 1, tamanho: m[1].length });
    }
}

/** Um arquivo mudou no disco: a próxima sugestão lê de novo. */
function mudouWeb(mudancas) {
    if (mudancas.some((m) => m.estrutura || DO_WEB.test(m.caminho))) {
        doProjetoWeb = null;
        [...abertos.keys()].some((c) => DO_WEB.test(c)) && lerProjetoWeb();
    }
}

/** As classes do projeto, com as dos arquivos abertos e do <style> da página como estão agora. */
async function classesPara(modelo) {
    const classes = new Map((await lerProjetoWeb()).classes);
    for (const a of abertos.values()) {
        if (DE_ESTILO.test(a.caminho)) {
            juntarClasses(classes, { caminho: a.caminho, texto: a.modelo.getValue() });
        }
    }
    const daPagina = [...abertos.values()].find((a) => a.modelo === modelo);
    daPagina && juntarClasses(classes, { caminho: daPagina.caminho, texto: partesDe(modelo).partes.css });
    return classes;
}

// ---------- Sugestões ----------

function ligarSugestoesWeb() {
    monaco.languages.registerCompletionItemProvider(PAGINAS_WEB, {
        triggerCharacters: ['<', '"', "'", '=', '/', ':', '.', '-', '#', '@'],
        provideCompletionItems: async (modelo, posicao, contexto, cancelado) => {
            const doValor = await sugerirNoValor(modelo, posicao);
            const lugar = lugarWeb(modelo, posicao);
            if (doValor || !lugar) {
                return doValor;
            }
            if (lugar.tipo === 'js') {
                await lerProjetoWeb();
            }
            return cancelado.isCancellationRequested ? null : lugar.servico.completar.provideCompletionItems(lugar.modelo, posicao, contexto, cancelado);
        },
        // O JavaScript busca a explicação de cada item só quando ele é escolhido na lista.
        resolveCompletionItem: (item, cancelado) => (item.uri ? servicos.js.completar.resolveCompletionItem(item, cancelado) : item),
    });
    monaco.languages.registerSignatureHelpProvider(PAGINAS_WEB, {
        signatureHelpTriggerCharacters: ['(', ','],
        provideSignatureHelp: (modelo, posicao, cancelado, contexto) => {
            const lugar = lugarWeb(modelo, posicao);
            return lugar?.tipo === 'js' ? lugar.servico.parametros.provideSignatureHelp(lugar.modelo, posicao, cancelado, contexto) : null;
        },
    });
}

/** Dentro das aspas de um atributo: { atributo, valor } até a posição. */
function valorAte(modelo, posicao) {
    const { partes } = partesDe(modelo);
    const lugar = modelo.getOffsetAt(posicao);
    if (linguagemEm(partes, lugar) !== 'html') {
        return null;
    }
    const m = NO_VALOR.exec(partes.html.slice(Math.max(0, lugar - 3000), lugar));
    return m && { atributo: m[1].toLowerCase(), valor: m[2] ?? m[3] };
}

/** As classes em class="", e os arquivos em href="" e src="". */
async function sugerirNoValor(modelo, posicao) {
    const aqui = valorAte(modelo, posicao);
    if (!aqui) {
        return null;
    }
    const ehClasse = aqui.atributo === 'class';
    const digitado = ehClasse ? /\S*$/.exec(aqui.valor)[0] : aqui.valor;
    const range = { startLineNumber: posicao.lineNumber, endLineNumber: posicao.lineNumber, startColumn: posicao.column - digitado.length, endColumn: posicao.column };
    const { Value, File } = monaco.languages.CompletionItemKind;
    if (ehClasse) {
        return { suggestions: [...await classesPara(modelo)].map(([nome, { caminho }]) => ({
            label: { label: nome, description: nomeDe(caminho) }, kind: Value, insertText: nome, range,
        })) };
    }
    const daPagina = [...abertos.values()].find((a) => a.modelo === modelo)?.caminho;
    if (!daPagina || /^([a-z]+:|#|\/\/)/i.test(digitado)) {
        return null;
    }
    const { arquivos } = await lerProjetoWeb();
    return { suggestions: arquivos.filter((a) => DE_USAR[aqui.atributo].test(a)).map((a) => enderecoDe(a, daPagina, digitado.startsWith('/')))
        .filter(Boolean).map((endereco) => ({ label: endereco, kind: File, insertText: endereco, range })) };
}
const DE_USAR = {
    href: /\.(php|tphp|html?|css|ico|png|svg|pdf|webmanifest)$/i,
    src: /\.(m?js|png|jpe?g|gif|svg|webp|avif|ico|mp[34]|webm|ogg)$/i,
    action: /\.(php|tphp)$/i,
};

/** @returns {?string} o arquivo do projeto como a página o chama; null se o site não chega nele */
function enderecoDe(relativo, daPagina, daRaiz) {
    const pagina = daPagina.slice(projeto.pasta.length + 1).replaceAll('\\', '/');
    const raiz = /^(public|public_html|web|www)\//.exec(pagina)?.[0] ?? '';
    if (!relativo.startsWith(raiz) || relativo === pagina) {
        return null;
    }
    const arquivo = relativo.replace(/\.tphp$/i, '.php');
    if (daRaiz) {
        return `/${arquivo.slice(raiz.length)}`;
    }
    const [de, para] = [pagina.split('/').slice(0, -1), arquivo.split('/')];
    while (de.length > 0 && de[0] === para[0]) {
        de.shift();
        para.shift();
    }
    return '../'.repeat(de.length) + para.join('/');
}

/** <p> ganha o </p> sozinho. */
function fecharTag() {
    const modelo = editor.getModel();
    if (!modelo || !ehPagina(modelo)) {
        return;
    }
    const posicao = editor.getPosition();
    const lugar = modelo.getOffsetAt(posicao);
    const { partes } = partesDe(modelo);
    const [, tag] = /<([a-z][\w:-]*)(?:"[^"]*"|'[^']*'|[^"'<>])*>$/i.exec(partes.html.slice(Math.max(0, lugar - 3000), lugar)) ?? [];
    const noMeioDoCodigo = partes.regioes.some(({ inicio, fim }) => lugar > inicio && lugar <= fim) || linguagemEm(partes, lugar) === 'php';
    const depois = partes.html.slice(lugar, lugar + 100).toLowerCase();
    if (!tag || noMeioDoCodigo || SEM_FECHAR.test(tag) || partes.html[lugar - 2] === '/' || depois.startsWith(`</${tag.toLowerCase()}`)) {
        return;
    }
    const range = monaco.Range.fromPositions(posicao);
    editor.executeEdits('fechar-tag', [{ range, text: `</${tag}>` }], [monaco.Selection.fromPositions(posicao)]);
}

// ---------- Dicas, cores e destaques ----------

function ligarDicasWeb() {
    const pedir = (tipo, metodo) => (modelo, posicao, cancelado) => {
        const lugar = lugarWeb(modelo, posicao);
        return lugar?.servico[tipo]?.[metodo](lugar.modelo, posicao, cancelado) ?? null;
    };
    monaco.languages.registerHoverProvider(PAGINAS_WEB, { provideHover: pedir('explicar', 'provideHover') });
    monaco.languages.registerDocumentHighlightProvider(PAGINAS_WEB, { provideDocumentHighlights: pedir('destacar', 'provideDocumentHighlights') });
    const comEstilo = (modelo) => partesDe(modelo).partes.regioes.some((r) => r.tipo === 'css');
    monaco.languages.registerColorProvider(PAGINAS_WEB, {
        provideDocumentColors: (modelo, cancelado) => (comEstilo(modelo) ? servicos.css.cores.provideDocumentColors(escondido(modelo, 'css'), cancelado) : []),
        provideColorPresentations: (modelo, cor, cancelado) => servicos.css.cores.provideColorPresentations(escondido(modelo, 'css'), cor, cancelado),
    });
}

// ---------- Ir para onde é declarado ----------

/** Um nome do JavaScript, uma classe do class="" ou o arquivo de um href="" ou src="". */
function ligarDeclaracoesWeb() {
    monaco.languages.registerDefinitionProvider([...PAGINAS_WEB, 'javascript'], {
        provideDefinition: async (modelo, posicao) => {
            const lugar = ehPagina(modelo) ? lugarWeb(modelo, posicao, true) : { tipo: 'js', modelo };
            if (lugar === null) {
                return null;
            }
            const achado = lugar.tipo === 'js' ? await declaracaoDoJs(lugar.modelo, posicao) : (lugar.tipo === 'html' ? await declaracaoDoHtml(modelo, posicao) : null);
            return achado && [linkPara(achado.caminho, achado.texto, intervaloEm(achado))];
        },
    });
}

/** @returns {?{ caminho: string, texto: string, lugar: number, tamanho: number, daPagina: boolean }[]} os lugares do JavaScript, nos arquivos de verdade */
function lugaresReais(lugares) {
    const libs = monaco.languages.typescript.javascriptDefaults.getExtraLibs();
    return lugares.map(({ fileName, textSpan }) => {
        const pagina = paginaDoEscondido(fileName);
        const aberto = [...abertos.values()].find((a) => a.modelo === pagina || a.modelo.uri.toString() === fileName);
        const texto = aberto?.modelo.getValue() ?? libs[fileName]?.content;
        return texto === undefined ? null : { // as do próprio navegador ficam de fora
            daPagina: Boolean(pagina), caminho: aberto?.caminho ?? caminhoDaIde(monaco.Uri.parse(fileName).fsPath), texto, lugar: textSpan.start, tamanho: textSpan.length,
        };
    });
}

/** As declarações de um nome, começando pelas deste arquivo. O serviço junta todos; aqui, o script de uma página só vale nela. */
async function declaracoesDoJs(modelo, posicao) {
    await lerProjetoWeb();
    const uri = modelo.uri.toString();
    const servico = await servicos.js.pedir(modelo.uri);
    const achadas = await servico.getDefinitionAtPosition(uri, modelo.getOffsetAt(posicao)) ?? [];
    const lugares = lugaresReais(achadas);
    const daqui = lugares.filter((_, i) => achadas[i].fileName === uri);
    const deScripts = lugares.filter((l) => l && !l.daPagina);
    return { validas: daqui.length > 0 ? daqui : deScripts, soDaqui: daqui.length > 0 && daqui[0].daPagina, dePaginas: lugares.filter((l) => l?.daPagina).map((l) => l.caminho) };
}

const declaracaoDoJs = async (modelo, posicao) => (await declaracoesDoJs(modelo, posicao)).validas[0] ?? null;

async function declaracaoDoHtml(modelo, posicao) {
    const aqui = valorAte(modelo, posicao);
    if (!aqui) {
        return null;
    }
    const linha = modelo.getLineContent(posicao.lineNumber).slice(posicao.column - 1);
    if (aqui.atributo === 'class') {
        const nome = /\S*$/.exec(aqui.valor)[0] + /^[^\s"'<]*/.exec(linha)[0];
        return (await classesPara(modelo)).get(nome) ?? null;
    }
    const endereco = (aqui.valor + /^[^"']*/.exec(linha)[0]).replace(/[?#].*$/, '');
    const daPagina = [...abertos.values()].find((a) => a.modelo === modelo)?.caminho;
    const { arquivos } = await lerProjetoWeb();
    const arquivo = daPagina && endereco !== '' && arquivos.find((a) => enderecoDe(a, daPagina, endereco.startsWith('/')) === endereco.replace(/^\.\//, ''));
    if (!arquivo || !/\.(php|tphp|html?|css|m?js|svg)$/i.test(arquivo)) {
        return null;
    }
    const caminho = juntar(projeto.pasta, arquivo.replaceAll('/', '\\'));
    return { caminho, texto: abertos.get(caminho)?.modelo.getValue() ?? await ponte.ler(caminho), lugar: 0, tamanho: 0 };
}

function intervaloEm({ texto, lugar, tamanho }) {
    const em = (ate) => {
        const antes = texto.slice(0, ate).split(/\r\n|\r|\n/);
        return { linha: antes.length, coluna: antes.at(-1).length + 1 };
    };
    const [de, ate] = [em(lugar), em(lugar + tamanho)];
    return { startLineNumber: de.linha, startColumn: de.coluna, endLineNumber: ate.linha, endColumn: ate.coluna };
}

// ---------- Renomear ----------

function ligarRenomearWeb() {
    const lugarDe = (modelo, posicao) => (ehPagina(modelo) ? lugarWeb(modelo, posicao) : { tipo: 'js', modelo, servico: servicos.js });
    monaco.languages.registerRenameProvider([...PAGINAS_WEB, 'javascript'], {
        resolveRenameLocation: async (modelo, posicao) => {
            const lugar = lugarDe(modelo, posicao);
            const palavra = lugar?.modelo.getWordAtPosition(posicao);
            if (!palavra) {
                return null; // é do PHP, ou do Monaco
            }
            if (lugar.tipo === 'js') {
                const { canRename } = await (await servicos.js.pedir(lugar.modelo.uri)).getRenameInfo(lugar.modelo.uri.toString(), lugar.modelo.getOffsetAt(posicao), {});
                if (!canRename) {
                    return { range: monaco.Range.fromPositions(posicao), text: '', rejectReason: 'Este nome não pode mudar aqui.' };
                }
            }
            return { range: new monaco.Range(posicao.lineNumber, palavra.startColumn, posicao.lineNumber, palavra.endColumn), text: palavra.word };
        },
        provideRenameEdits: async (modelo, posicao, novo, cancelado) => {
            const lugar = lugarDe(modelo, posicao);
            if (lugar?.tipo === 'js') {
                return renomearNoJs(modelo, lugar.modelo, posicao, novo.trim());
            }
            const { edits = [] } = await lugar?.servico.renomear.provideRenameEdits(lugar.modelo, posicao, novo, cancelado) ?? {};
            return { edits: edits.map((e) => ({ ...e, resource: modelo.uri })) };
        },
    });
}

/** Só neste arquivo, é uma mudança comum. Em vários, vale para o projeto e já fica salva, como nas classes do PHP. */
async function renomearNoJs(modelo, doJs, posicao, novo) {
    if (!/^[\p{L}_$][\p{L}\d_$]*$/u.test(novo)) {
        return { edits: [], rejectReason: 'Use letras, números, _ ou $, sem começar por número.' };
    }
    doProjetoWeb = null; // os textos têm que ser os do disco
    const { soDaqui, dePaginas } = await declaracoesDoJs(doJs, posicao);
    const servico = await servicos.js.pedir(doJs.uri);
    const usos = await servico.findRenameLocations(doJs.uri.toString(), doJs.getOffsetAt(posicao), false, false, false);
    const lugares = lugaresReais(usos ?? []);
    if (lugares.includes(null)) {
        return { edits: [], rejectReason: 'Este nome é do próprio navegador.' };
    }
    const todas = lugares.map((l, i) => ({ ...l, range: intervaloEm(l), text: (usos[i].prefixText ?? '') + novo + (usos[i].suffixText ?? '') }));
    const daqui = [...abertos.values()].find((a) => a.modelo === modelo).caminho;
    // Uma página que declara o mesmo nome usa o dela.
    const trocas = todas.filter((t) => (soDaqui ? t.caminho === daqui : !dePaginas.includes(t.caminho)));
    if (trocas.every((t) => t.caminho === daqui)) {
        return { edits: trocas.map(({ range, text }) => ({ resource: modelo.uri, versionId: undefined, textEdit: { range, text } })) };
    }
    const porArquivo = [...Map.groupBy(trocas, (t) => t.caminho)].map(([caminho, lista]) => ({
        caminho, trocas: lista.map(({ range, text }) => ({ range: { start: { line: range.startLineNumber - 1, character: range.startColumn - 1 }, end: { line: range.endLineNumber - 1, character: range.endColumn - 1 } }, newText: text })),
    }));
    setTimeout(() => tentar(async () => {
        await aplicarTrocas(porArquivo, null, 'O nome mudou');
        recado(`${novo}: ${trocas.length} lugares em ${porArquivo.length} arquivos.`);
    }));
    return { edits: [] };
}

// ---------- Problemas ----------

/** Os erros dos modelos escondidos passam para a página, e todos ficam em português. */
function mudaramOsMarcadores(uris) {
    let mudou = false;
    for (const uri of uris) {
        const pagina = uri.scheme === 'escondido' ? paginaDoEscondido(uri.toString()) : null;
        if (pagina) {
            passarParaPagina(pagina, monaco.editor.getModel(uri));
        } else if (monaco.editor.getModel(uri) && uri.scheme === 'file') {
            mudou = true;
            traduzirMarcadores(monaco.editor.getModel(uri));
        }
    }
    mudou && mostrarProblemas();
}

function passarParaPagina(pagina, modelo) {
    const { php, regioes } = partesDe(pagina).partes;
    const tipo = modelo.getLanguageId();
    const dele = regioes.filter((r) => r.tipo === (tipo === 'css' ? 'css' : 'js'));
    const marcadores = monaco.editor.getModelMarkers({ resource: modelo.uri }).flatMap((m) => {
        let de = pagina.getOffsetAt({ lineNumber: m.startLineNumber, column: m.startColumn });
        let ate = pagina.getOffsetAt({ lineNumber: m.endLineNumber, column: m.endColumn });
        const regiao = dele.findLast(({ inicio }) => inicio <= de);
        if (regiao && de > regiao.fim) { // o que falta em um pedaço só é notado no seguinte
            [de, ate] = [Math.max(regiao.inicio, regiao.fim - 1), regiao.fim];
        }
        // Junto de um "<?= … ?>", o erro pode ser só do nome que entrou no lugar dele.
        if (!regiao || php.some(({ inicio, fim }) => de <= fim + 1 && ate >= inicio - 1)) {
            return [];
        }
        const lugar = monaco.Range.fromPositions(pagina.getPositionAt(de), pagina.getPositionAt(ate));
        return [{ ...m, ...lugar, message: emPortugues(m.message) }];
    });
    monaco.editor.setModelMarkers(pagina, `pagina-${tipo}`, marcadores);
}

function traduzirMarcadores(modelo) {
    for (const [dono, marcadores] of Map.groupBy(monaco.editor.getModelMarkers({ resource: modelo.uri }), (m) => m.owner)) {
        if (dono !== 'tphp' && marcadores.some((m) => emPortugues(m.message) !== m.message)) {
            monaco.editor.setModelMarkers(modelo, dono, marcadores.map((m) => ({ ...m, message: emPortugues(m.message) })));
        }
    }
}

const MENSAGENS = [
    [/^'(.+)' expected\.$/, 'Falta $1'],
    [/^semi-colon expected$/, 'Falta ;'],
    [/^colon expected$/, 'Falta :'],
    [/^comma expected$/i, 'Falta uma vírgula'],
    [/^Expected comma( or closing brace| or closing bracket)?$/i, 'Falta uma vírgula, ou fechar'],
    [/^Colon expected$/i, 'Falta :'],
    [/^([{}()[\]]) expected$/, 'Falta $1'],
    [/^property value expected$/, 'Falta o valor da propriedade'],
    [/^Value expected$/, 'Falta o valor'],
    [/^Property expected$/, 'Falta o nome da propriedade'],
    [/^Trailing comma$/, 'Vírgula sobrando no fim'],
    [/^(identifier|Identifier) expected\.?$/, 'Falta um nome'],
    [/^(Expression|expression) expected\.?$/, 'Falta uma expressão'],
    [/^(Declaration or statement|at-rule or selector|selector) expected\.?$/, 'Este trecho não era esperado aqui'],
    [/^Unterminated string literal\.$/, 'O texto não foi fechado com aspas'],
    [/^Unterminated template literal\.$/, 'O texto não foi fechado com `'],
    [/^Unexpected end of (file|string)\.?$/i, 'O arquivo acabou antes do esperado'],
    [/^Invalid character\.$/, 'Caractere inválido'],
    [/^Unknown property: '(.+)'$/, 'O CSS não tem a propriedade $1'],
    [/^Unknown at rule (.+)$/i, 'O CSS não tem a regra $1'],
    [/^Unexpected keyword or identifier\.$/, 'Este nome não era esperado aqui'],
    [/^Variable declaration expected\.$/, 'Falta o nome da variável'],
    [/^Property assignment expected\.$/, 'Falta uma propriedade'],
    [/^Argument expression expected\.$/, 'Falta um argumento'],
    [/^Also define the standard property '(.+)' for compatibility$/, 'Escreva também $1, sem o prefixo'],
];
function emPortugues(mensagem) {
    const regra = MENSAGENS.find(([ingles]) => ingles.test(mensagem));
    return regra ? mensagem.replace(...regra) : mensagem;
}
