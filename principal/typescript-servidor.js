'use strict';

/**
 * O motor do TypeScript, em um processo só dele: conferir um projeto grande não pode travar a janela.
 * Recebe { id, metodo, params } e responde { id, valor } ou { id, erro }. Sem id, é só um aviso. As posições começam em zero.
 */
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const ts = require('typescript');

const CONFIGS = 30; // de um repositório com vários projetos dentro
const ARQUIVOS = 2000; // acima disso, só os abertos são conferidos
const DIGITANDO = 300;
const SALVOU = 500;
const FATIA = 200; // ms contando referências antes de responder o que já tem
const DE_CODIGO = /\.[cm]?[jt]sx?$/i;
const IGNORADAS = ['**/node_modules', '**/.git', '**/dist', '**/build', '**/.next'];

/** Tipos de sugestão do TypeScript => os do Language Server Protocol, que a tela conhece. */
const ESPECIES = {
    method: 2, function: 3, 'local function': 3, constructor: 4, property: 5, getter: 5, setter: 5, var: 6, let: 6, const: 21, 'local var': 6, parameter: 6,
    class: 7, 'local class': 7, interface: 8, type: 8, alias: 6, module: 10, 'external module name': 17, enum: 13, 'enum member': 20, keyword: 14, 'primitive type': 14, script: 17, directory: 19, string: 21,
};
/** O que ganha a conta de referências em cima. */
const CONTADOS = new Set(['class', 'interface', 'type', 'enum', 'function', 'method']);
const PREFERENCIAS = { includeCompletionsForModuleExports: true, includeCompletionsWithInsertText: true, providePrefixAndSuffixTextForRename: true, allowIncompleteCompletions: false };
const FORMATO = { ...ts.getDefaultFormatCodeSettings('\n'), indentSize: 4, tabSize: 4 };

const avisar = (metodo, params) => process.parentPort.postMessage({ metodo, params });
const chaveDe = (arquivo) => arquivo.replaceAll('\\', '/').toLowerCase();
const comBarra = (arquivo) => arquivo.replaceAll('\\', '/');
const textoDo = (mensagem) => ts.flattenDiagnosticMessageText(mensagem, '\n');

let pasta = '';
let projetos = [];
let avulso = null; // os arquivos que nenhum tsconfig cita
let geracao = 0; // muda a cada edição: o que estava sendo conferido para
/** chave => { arquivo, uri, texto, versao } */
const abertos = new Map();
/** chave => quantas vezes mudou no disco */
const versoes = new Map();

/** Um tsconfig.json, ou os arquivos avulsos, com o serviço do TypeScript que responde sobre ele. */
class Projeto {
    constructor(config, registro) {
        this.config = config;
        this.dentro = config ? path.dirname(config) : pasta;
        this.ler();
        const sys = ts.sys;
        const abertoOu = (arquivo, doDisco) => abertos.get(chaveDe(arquivo))?.texto ?? doDisco(arquivo);
        this.servico = ts.createLanguageService({
            getCompilationSettings: () => this.opcoes,
            getProjectVersion: () => String(geracao),
            getScriptFileNames: () => this.raizes,
            getScriptVersion: (arquivo) => {
                const chave = chaveDe(arquivo);
                return abertos.has(chave) ? `a${abertos.get(chave).versao}` : `d${versoes.get(chave) ?? 0}`;
            },
            getScriptSnapshot: (arquivo) => {
                const texto = abertoOu(arquivo, (a) => sys.readFile(a));
                return texto === undefined ? undefined : ts.ScriptSnapshot.fromString(texto);
            },
            getCurrentDirectory: () => comBarra(this.dentro),
            getDefaultLibFileName: ts.getDefaultLibFilePath,
            getNewLine: () => '\n',
            useCaseSensitiveFileNames: () => false,
            fileExists: (arquivo) => abertos.has(chaveDe(arquivo)) || sys.fileExists(arquivo),
            readFile: (arquivo) => abertoOu(arquivo, (a) => sys.readFile(a)),
            readDirectory: sys.readDirectory,
            directoryExists: sys.directoryExists,
            getDirectories: sys.getDirectories,
            realpath: sys.realpath,
        }, registro);
    }

    /** As opções e a lista de arquivos, que mudam quando um arquivo nasce ou o tsconfig é editado. */
    ler() {
        this.erroDoConfig = null;
        if (this.config === null) {
            this.referencias = [];
            this.doDisco = [];
            this.opcoes = acertar({
                allowJs: true, strict: true, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
                moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true, resolveJsonModule: true, types: ['*'],
            }, this.dentro);
            return;
        }
        const { config, error } = ts.readConfigFile(this.config, ts.sys.readFile);
        this.erroDoConfig = error ?? null;
        const lido = ts.parseJsonConfigFileContent(config ?? {}, ts.sys, this.dentro, undefined, this.config);
        this.referencias = (lido.projectReferences ?? []).map((r) => ts.resolveProjectReferencePath(r));
        this.doDisco = lido.fileNames;
        this.opcoes = acertar(lido.options, this.dentro);
    }

    get raizes() {
        return this.config === null ? [...abertos.values()].filter((a) => !projetos.some((p) => p.tem(a.arquivo))).map((a) => a.arquivo) : this.doDisco;
    }

    /** O arquivo é deste projeto, ou é usado por ele. */
    tem(arquivo) {
        return Boolean(this.servico.getProgram()?.getSourceFile(arquivo));
    }
}

/** O 6 mudou alguns valores padrão. Um projeto com o TypeScript 5 continua com os de lá, para não ter erros que o build dele não tem. */
function acertar(opcoes, dentro) {
    const antigo = !(versaoDoProjeto(dentro) >= 6);
    return {
        ...(antigo ? { types: ['*'], strict: false, noUncheckedSideEffectImports: false } : {}),
        ...opcoes, noEmit: true, composite: false, incremental: false, declaration: false, tsBuildInfoFile: undefined,
    };
}

/** @returns {?number} a parte principal do TypeScript instalado no projeto */
function versaoDoProjeto(dentro) {
    for (let onde = dentro; ; onde = path.dirname(onde)) {
        try {
            return Number.parseInt(JSON.parse(fs.readFileSync(path.join(onde, 'node_modules', 'typescript', 'package.json'), 'utf8')).version, 10);
        } catch { /* pode estar em uma pasta acima */ }
        if (chaveDe(onde) === chaveDe(pasta) || path.dirname(onde) === onde) {
            return null;
        }
    }
}

/** Todos os tsconfig.json da pasta e os que eles citam, como o tsconfig.app.json do Vite. */
function acharProjetos() {
    projetos.forEach((p) => p.servico.dispose());
    const registro = ts.createDocumentRegistry(false, comBarra(pasta));
    const fila = ts.sys.readDirectory(pasta, ['.json'], IGNORADAS, ['**/tsconfig.json', '**/jsconfig.json'], 4);
    const vistos = new Set();
    projetos = [];
    while (fila.length > 0 && vistos.size < CONFIGS) {
        const config = comBarra(fila.shift());
        if (!vistos.has(chaveDe(config)) && ts.sys.fileExists(config)) {
            vistos.add(chaveDe(config));
            const p = new Projeto(config, registro);
            fila.push(...p.referencias);
            projetos.push(p);
        }
    }
    avulso?.servico.dispose();
    avulso = new Projeto(null, registro);
}

function projetoDe(arquivo) {
    const chave = chaveDe(arquivo);
    return projetos.find((p) => p.doDisco.some((r) => chaveDe(r) === chave)) ?? projetos.find((p) => p.tem(arquivo)) ?? avulso;
}

// ---------- Lugares ----------

/** O serviço, o arquivo e a posição em caracteres de um pedido. */
function lugarDe({ uri, position }) {
    const arquivo = comBarra(fileURLToPath(uri));
    const { servico } = projetoDe(arquivo);
    const fonte = servico.getProgram().getSourceFile(arquivo);
    if (!fonte) {
        throw new Error('O TypeScript não conhece este arquivo.');
    }
    return { servico, arquivo: fonte.fileName, fonte, lugar: position ? ts.getPositionOfLineAndCharacter(fonte, position.line, position.character) : 0 };
}

const intervalo = (fonte, { start, length }) => ({ start: fonte.getLineAndCharacterOfPosition(start), end: fonte.getLineAndCharacterOfPosition(start + length) });
const fonteDe = (servico, arquivo) => servico.getProgram().getSourceFile(arquivo);

/** Do jeito que a IDE escreve os caminhos, ou null se está fora do projeto. */
function daIde(arquivo) {
    const relativo = path.relative(pasta, path.resolve(arquivo));
    return relativo.startsWith('..') || path.isAbsolute(relativo) ? null : path.join(pasta, relativo);
}

const ehDePacote = (arquivo) => /[\\/]node_modules[\\/]/i.test(arquivo);
const documentacao = (partes, etiquetas = []) => [
    ts.displayPartsToString(partes),
    ...etiquetas.map((t) => `*@${t.name}* ${ts.displayPartsToString(t.text)}`),
].filter(Boolean).join('\n\n');

/** @param {readonly ts.FileTextChanges[]} mudancas */
const textosDe = (servico, mudancas) => mudancas.map(({ fileName, textChanges }) => ({
    caminho: daIde(fileName), trocas: textChanges.map((t) => ({ range: intervalo(fonteDe(servico, fileName), t.span), newText: t.newText })),
})).filter((t) => t.caminho !== null && !ehDePacote(t.caminho));

// ---------- O que a tela pede ----------

const METODOS = {
    iniciar: (params) => {
        ({ pasta } = params);
        ts.validateLocaleAndSetLanguage('pt-br', ts.sys);
        acharProjetos();
        conferirTudo();
    },
    didOpen: ({ textDocument: { uri, version, text } }) => {
        const arquivo = comBarra(fileURLToPath(uri));
        abertos.set(chaveDe(arquivo), { arquivo, uri, texto: text, versao: version });
        conferirAbertos(0);
    },
    didChange: ({ textDocument: { uri, version }, contentChanges: [{ text }] }) => {
        Object.assign(abertos.get(chaveDe(fileURLToPath(uri))) ?? {}, { texto: text, versao: version });
        conferirAbertos();
    },
    didClose: ({ textDocument: { uri } }) => {
        const chave = chaveDe(fileURLToPath(uri));
        abertos.delete(chave);
        versoes.set(chave, (versoes.get(chave) ?? 0) + 1);
        conferirTudo();
    },
    mudouNoDisco: ({ mudancas }) => {
        for (const { caminho } of mudancas) {
            versoes.set(chaveDe(caminho), (versoes.get(chaveDe(caminho)) ?? 0) + 1);
        }
        const nomes = mudancas.map((m) => path.basename(m.caminho).toLowerCase());
        if (nomes.some((n) => /^(ts|js)config.*\.json$/.test(n))) {
            acharProjetos();
        } else if (mudancas.some((m) => m.estrutura)) {
            projetos.forEach((p) => p.ler());
        } else if (!nomes.some((n) => DE_CODIGO.test(n) || n.endsWith('.json'))) {
            return;
        }
        conferirTudo();
    },

    completar: (pedido) => {
        const { servico, arquivo, fonte, lugar } = lugarDe(pedido);
        const achado = servico.getCompletionsAtPosition(arquivo, lugar, { ...PREFERENCIAS, triggerCharacter: pedido.gatilho }, FORMATO);
        const antes = /[\w$]*$/.exec(fonte.text.slice(0, lugar))[0].length;
        const daPalavra = intervalo(fonte, achado?.optionalReplacementSpan && achado.optionalReplacementSpan.start + achado.optionalReplacementSpan.length <= lugar
            ? achado.optionalReplacementSpan : { start: lugar - antes, length: antes });
        return (achado?.entries ?? []).map((e) => ({
            label: e.name,
            detail: e.source ? ts.displayPartsToString(e.sourceDisplay) || e.source : undefined,
            kind: ESPECIES[e.kind] ?? 6,
            sortText: e.sortText,
            filterText: e.filterText,
            insertTextFormat: e.isSnippet ? 2 : 1,
            textEdit: { range: e.replacementSpan ? intervalo(fonte, e.replacementSpan) : daPalavra, newText: e.insertText ?? e.name },
            tags: /\bdeprecated\b/.test(e.kindModifiers) ? [1] : undefined,
            data: { nome: e.name, origem: e.source, dados: e.data },
        }));
    },
    /** A assinatura e, se o nome vem de outro arquivo, o import que falta. */
    detalhar: (pedido) => {
        const { servico, arquivo, fonte, lugar } = lugarDe(pedido);
        const { nome, origem, dados } = pedido.data;
        const d = servico.getCompletionEntryDetails(arquivo, lugar, nome, FORMATO, origem, PREFERENCIAS, dados);
        return d && {
            detail: ts.displayPartsToString(d.displayParts),
            documentation: documentacao(d.documentation, d.tags),
            additionalTextEdits: (d.codeActions ?? []).flatMap((a) => a.changes).filter((c) => chaveDe(c.fileName) === chaveDe(arquivo))
                .flatMap((c) => c.textChanges).map((t) => ({ range: intervalo(fonte, t.span), newText: t.newText })),
        };
    },
    explicar: (pedido) => {
        const { servico, arquivo, fonte, lugar } = lugarDe(pedido);
        const dica = servico.getQuickInfoAtPosition(arquivo, lugar);
        return dica ? {
            range: intervalo(fonte, dica.textSpan),
            contents: { value: [`\`\`\`typescript\n${ts.displayPartsToString(dica.displayParts)}\n\`\`\``, documentacao(dica.documentation, dica.tags)].filter(Boolean).join('\n\n') },
        } : null;
    },
    parametros: (pedido) => {
        const { servico, arquivo, lugar } = lugarDe(pedido);
        const ajuda = servico.getSignatureHelpItems(arquivo, lugar, {});
        return ajuda ? {
            activeSignature: ajuda.selectedItemIndex,
            activeParameter: ajuda.argumentIndex,
            signatures: ajuda.items.map((i) => {
                const parametros = i.parameters.map((p) => ({ label: ts.displayPartsToString(p.displayParts), documentation: ts.displayPartsToString(p.documentation) }));
                return {
                    label: ts.displayPartsToString(i.prefixDisplayParts) + parametros.map((p) => p.label).join(ts.displayPartsToString(i.separatorDisplayParts)) + ts.displayPartsToString(i.suffixDisplayParts),
                    documentation: ts.displayPartsToString(i.documentation),
                    parameters: parametros,
                };
            }),
        } : null;
    },
    declaracao: (pedido) => {
        const { servico, arquivo, lugar } = lugarDe(pedido);
        const achadas = servico.getDefinitionAtPosition(arquivo, lugar) ?? [];
        const daqui = achadas.find((d) => daIde(d.fileName) !== null); // as do próprio JavaScript ficam fora do projeto
        return daqui ? { caminho: daIde(daqui.fileName), range: intervalo(fonteDe(servico, daqui.fileName), daqui.textSpan) } : null;
    },
    referencias: (pedido) => {
        const { servico, arquivo, lugar } = lugarDe(pedido);
        return usosDe(servico, arquivo, lugar).map(({ fileName, textSpan }) => {
            const fonte = fonteDe(servico, fileName);
            const { line, character } = fonte.getLineAndCharacterOfPosition(textSpan.start);
            return { caminho: daIde(fileName), linha: line + 1, coluna: character + 1, trecho: fonte.text.split(/\r\n|\r|\n/, line + 1)[line].trim(), possivel: false };
        });
    },
    contarUsos: (pedido) => {
        const { servico, arquivo, fonte } = lugarDe(pedido);
        const chave = chaveDe(arquivo);
        if (contagem?.chave !== chave || contagem.geracao !== geracao) {
            const nomes = [];
            const andar = (no) => {
                CONTADOS.has(no.kind) && no.nameSpan && nomes.push(no.nameSpan);
                no.childItems?.forEach(andar);
            };
            andar(servico.getNavigationTree(arquivo));
            contagem = { chave, geracao, nomes, itens: [] };
        }
        const { nomes, itens } = contagem;
        for (const fim = Date.now() + FATIA; itens.length < nomes.length && Date.now() < fim;) {
            const nome = nomes[itens.length];
            itens.push({ range: intervalo(fonte, nome), total: usosDe(servico, arquivo, nome.start).length, possiveis: 0 });
        }
        return { itens, completo: itens.length === nomes.length };
    },
    classeNoCursor: (pedido) => {
        const { servico, arquivo, fonte, lugar } = lugarDe(pedido);
        const r = servico.getRenameInfo(arquivo, lugar, PREFERENCIAS);
        if (!r.canRename) {
            throw new Error(r.localizedErrorMessage ?? 'Este nome não pode mudar aqui.');
        }
        return { intervalo: intervalo(fonte, r.triggerSpan), nome: fonte.text.substr(r.triggerSpan.start, r.triggerSpan.length) };
    },
    /** Um nome do código, ou um arquivo que muda de lugar e leva junto os imports. */
    trocas: ({ de, para, nome, ...pedido }) => {
        if (de) {
            const { servico } = projetoDe(de);
            return { textos: textosDe(servico, servico.getEditsForFileRename(comBarra(de), comBarra(para), FORMATO, PREFERENCIAS)), arquivo: null };
        }
        const { servico, ...daqui } = lugarDe(pedido);
        const { arquivo, lugar } = naDeclaracao(servico, daqui);
        const lugares = servico.findRenameLocations(arquivo, lugar, false, false, PREFERENCIAS) ?? [];
        if (lugares.some((l) => daIde(l.fileName) === null || ehDePacote(l.fileName))) {
            throw new Error('Este nome é de um pacote, e não do projeto.');
        }
        const mudancas = [...Map.groupBy(lugares, (l) => l.fileName)].map(([fileName, lista]) => ({
            fileName, textChanges: lista.map((l) => ({ span: l.textSpan, newText: (l.prefixText ?? '') + nome + (l.suffixText ?? '') })),
        }));
        return { textos: textosDe(servico, mudancas), arquivo: null };
    },
    formatar: ({ espacos, comTab, ...pedido }) => {
        const { servico, arquivo, fonte } = lugarDe(pedido);
        return servico.getFormattingEditsForDocument(arquivo, { ...FORMATO, indentSize: espacos, tabSize: espacos, convertTabsToSpaces: !comTab })
            .map((t) => ({ range: intervalo(fonte, t.span), newText: t.newText }));
    },
};

/** Quem importa um nome do projeto quer mudar o original, e não criar um apelido no import. O de um pacote ganha o apelido. */
function naDeclaracao(servico, { arquivo, fonte, lugar }) {
    const [achada, ...outras] = servico.getDefinitionAtPosition(arquivo, lugar) ?? [];
    const { triggerSpan } = servico.getRenameInfo(arquivo, lugar, PREFERENCIAS);
    const nomeEm = (f, { start, length }) => f.text.substr(start, length);
    const doProjeto = achada && outras.length === 0 && daIde(achada.fileName) !== null && !ehDePacote(achada.fileName);
    return doProjeto && triggerSpan && achada.fileName !== arquivo && nomeEm(fonteDe(servico, achada.fileName), achada.textSpan) === nomeEm(fonte, triggerSpan)
        ? { arquivo: achada.fileName, lugar: achada.textSpan.start } : { arquivo, lugar };
}

let contagem = null; // a do último arquivo mostrado, que é feita em partes

/** Onde o projeto usa o nome, fora a própria declaração. */
const usosDe = (servico, arquivo, lugar) => (servico.findReferences(arquivo, lugar) ?? []).flatMap((r) => r.references)
    .filter((r) => !r.isDefinition && daIde(r.fileName) !== null && !ehDePacote(r.fileName));

// ---------- Erros ----------

const errosDe = (servico, arquivo) => [...servico.getSyntacticDiagnostics(arquivo), ...servico.getSemanticDiagnostics(arquivo)];
const respirar = () => new Promise((r) => setImmediate(r));
let espera = null;
let esperaDeTudo = null;

function conferirAbertos(ms = DIGITANDO) {
    geracao++;
    clearTimeout(espera);
    espera = setTimeout(() => errosDosAbertos(geracao).catch(contarFalha), ms);
}

function conferirTudo() {
    conferirAbertos(0);
    clearTimeout(esperaDeTudo);
    esperaDeTudo = setTimeout(() => errosDosFechados().catch(contarFalha), SALVOU);
}

const contarFalha = (e) => console.error(e); // aparece no terminal de quem desenvolve a IDE

async function errosDosAbertos(esta) {
    for (const { arquivo, uri } of [...abertos.values()]) {
        await respirar();
        if (esta !== geracao) {
            return;
        }
        const { servico } = projetoDe(arquivo);
        const fonte = fonteDe(servico, arquivo);
        avisar('diagnosticos', { uri, diagnostics: fonte ? errosDe(servico, arquivo).map((d) => ({ range: intervalo(fonte, d), message: textoDo(d.messageText) })) : [] });
    }
}

/** Entre um arquivo e outro, atende o que a tela pediu. Se algo mudou no meio, começa de novo. */
async function errosDosFechados() {
    const esta = geracao;
    const erros = [];
    const vistos = new Set();
    for (const p of projetos) {
        if (p.erroDoConfig) {
            const { file, start = 0, messageText } = p.erroDoConfig;
            erros.push({ arquivo: daIde(p.config), linha: file ? file.getLineAndCharacterOfPosition(start).line + 1 : 1, mensagem: textoDo(messageText) });
        }
        for (const arquivo of p.doDisco.length > ARQUIVOS ? [] : p.doDisco) {
            const [chave, caminho] = [chaveDe(arquivo), daIde(arquivo)];
            if (vistos.has(chave) || caminho === null) {
                continue;
            }
            vistos.add(chave);
            await respirar();
            if (esta !== geracao) {
                clearTimeout(esperaDeTudo);
                esperaDeTudo = setTimeout(() => errosDosFechados().catch(contarFalha), SALVOU);
                return;
            }
            for (const d of fonteDe(p.servico, arquivo) ? errosDe(p.servico, arquivo) : []) {
                erros.push({ arquivo: caminho, linha: (d.file?.getLineAndCharacterOfPosition(d.start).line ?? 0) + 1, mensagem: textoDo(d.messageText) });
            }
        }
    }
    avisar('erros', { erros });
}

process.parentPort.on('message', ({ data: { id, metodo, params } }) => {
    try {
        const valor = METODOS[metodo](params);
        id !== undefined && process.parentPort.postMessage({ id, valor });
    } catch (e) {
        id === undefined ? contarFalha(e) : process.parentPort.postMessage({ id, erro: e.message });
    }
});
