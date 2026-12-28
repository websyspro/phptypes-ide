'use strict';
/* global ponte, $, monaco, tentar, recado, abertos, estaSujo, salvarTudo, donoDe, desenharArvore, paraPosicao, paraIntervalo, ESPECIES, trocarNosArquivos, aplicarTrocas, trocarNome, juntar, nomeDe, guardarErros, mostrarProblemas */

/**
 * As linguagens dos projetos TypeScript. São outras para o Monaco não responder também:
 * ele só conhece os arquivos abertos, e aqui quem responde vê o projeto inteiro e os pacotes.
 */
const DO_PROJETO = { typescript: 'projeto-ts', javascript: 'projeto-js' };
const LINGUAS_TS = Object.values(DO_PROJETO);
const nomeDaLinguagem = (id = '') => Object.keys(DO_PROJETO).find((n) => DO_PROJETO[n] === id) ?? id;
const ehTs = (a) => LINGUAS_TS.includes(a.modelo.getLanguageId());
const ehArquivoTs = (caminho) => /\.[cm]?[jt]sx?$/i.test(caminho);

function ligarTypescript({ typescript, javascript }) {
    for (const [id, { conf, language }] of [[DO_PROJETO.typescript, typescript], [DO_PROJETO.javascript, javascript]]) {
        monaco.languages.register({ id });
        monaco.languages.setMonarchTokensProvider(id, language);
        monaco.languages.setLanguageConfiguration(id, conf);
    }
    ligarSugestoesTs();
    ligarRenomearTs();
    monaco.languages.registerSignatureHelpProvider(LINGUAS_TS, {
        signatureHelpTriggerCharacters: ['(', ',', '<'],
        signatureHelpRetriggerCharacters: [')'],
        provideSignatureHelp: async (modelo, posicao) => {
            const ajuda = await ponte.parametrosNoCursor(modelo.uri.toString(), paraPosicao(posicao));
            return ajuda && { value: ajuda, dispose() {} };
        },
    });
    monaco.languages.registerDocumentFormattingEditProvider(LINGUAS_TS, {
        provideDocumentFormattingEdits: async (modelo, { tabSize, insertSpaces }) => (await ponte.formatarNoServidor(modelo.uri.toString(), tabSize, !insertSpaces))
            .map((t) => ({ range: paraIntervalo(t.range), text: t.newText })),
    });
}

function ligarSugestoesTs() {
    monaco.languages.registerCompletionItemProvider(LINGUAS_TS, {
        triggerCharacters: ['.', '"', "'", '`', '/', '@', '<', '#'],
        provideCompletionItems: async (modelo, posicao, { triggerCharacter }) => {
            const itens = await ponte.completar(modelo.uri.toString(), paraPosicao(posicao), triggerCharacter);
            return { suggestions: itens.map((i) => ({
                label: { label: i.label, description: i.detail },
                kind: monaco.languages.CompletionItemKind[ESPECIES[i.kind] ?? 'Variable'],
                insertText: i.textEdit.newText,
                insertTextRules: i.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : 0,
                filterText: i.filterText,
                sortText: i.sortText,
                range: paraIntervalo(i.textEdit.range),
                tags: i.tags,
                pedido: [modelo.uri.toString(), paraPosicao(posicao), i.data],
            })) };
        },
        /** Só a que está em destaque: a assinatura e o import que falta. */
        resolveCompletionItem: async (item) => {
            const d = await ponte.detalharSugestao(...item.pedido);
            return d ? {
                ...item, detail: d.detail, documentation: { value: d.documentation },
                additionalTextEdits: d.additionalTextEdits.map((e) => ({ range: paraIntervalo(e.range), text: e.newText })),
            } : item;
        },
    });
}

function ligarRenomearTs() {
    monaco.languages.registerRenameProvider(LINGUAS_TS, {
        resolveRenameLocation: async (modelo, posicao) => {
            try {
                const { intervalo, nome } = await ponte.classeNoCursor(modelo.uri.toString(), paraPosicao(posicao));
                return { range: paraIntervalo(intervalo), text: nome };
            } catch (e) {
                return { range: monaco.Range.fromPositions(posicao), text: '', rejectReason: e.message };
            }
        },
        provideRenameEdits: (modelo, posicao, novo) => {
            if (!/^[#@]?[\p{L}_$][\p{L}\d_$]*$/u.test(novo.trim())) {
                return { edits: [], rejectReason: 'Use letras, números, _ ou $, sem começar por número.' };
            }
            // O Monaco só edita arquivos abertos; aqui a mudança pega o projeto todo.
            setTimeout(() => tentar(() => renomearNoTs(modelo.uri.toString(), paraPosicao(posicao), novo.trim())));
            return { edits: [] };
        },
    });
}

async function renomearNoTs(uri, position, nome) {
    await salvarTudo();
    const { textos } = await ponte.trocasDaClasse({ uri, position, nome });
    textos.length > 0 && await trocarNosArquivos(textos);
}

/** O arquivo muda de nome, e os imports dele em todo o projeto vão junto. */
async function trocarNomeDoTs(caminho, para) {
    if ([...abertos.values()].some(estaSujo)) {
        await salvarTudo();
    }
    const { textos } = await ponte.trocasDaClasse({ de: caminho, para });
    await aplicarTrocas(textos, { de: caminho, para }, 'O arquivo mudou de nome');
    if (textos.length > 0) {
        recado(`${nomeDe(caminho)} agora é ${nomeDe(para)}. ${textos.length === 1 ? 'Os imports de 1 arquivo foram acertados' : `Os imports de ${textos.length} arquivos foram acertados`}.`,
            [{ nome: 'Desfazer', fazer: async () => { await trocarNome(para, nomeDe(caminho)); await desenharArvore(); } }]);
    }
}

/** Os erros dos arquivos fechados. Os dos abertos chegam a cada letra, por outro caminho. */
function receberErrosDoProjeto({ pasta, erros }) {
    guardarErros(pasta, erros);
    mostrarProblemas();
}
