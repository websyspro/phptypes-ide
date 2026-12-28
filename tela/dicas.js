'use strict';
/* global ponte, $, monaco, editor, abertos, tentar, nomeDe, paraIntervalo, abrirArquivo, abrirMenuEm, ehDaCopia, temServidor, LINGUAS_TS, DO_PROJETO, ehArquivoTs, projeto */

const MAXIMO_NO_MENU = 200;
const LINHAS_DA_PREVIA = 8;
const paraPosicao = (p) => ({ line: p.lineNumber - 1, character: p.column - 1 });
/** Pede de novo as referências que estão na tela. */
let refazerReferencias = () => {};

/** A assinatura ao passar o mouse e as referências acima de classes, membros e funções. */
function ligarDicas(php) {
    // O mesmo PHP, só que sem precisar do "<?php" no começo.
    monaco.languages.register({ id: 'assinatura', extensions: ['.assinatura'] });
    monaco.languages.setMonarchTokensProvider('assinatura', { ...php.language, start: 'phpRoot' });
    monaco.languages.registerHoverProvider(['tphp', 'php', ...LINGUAS_TS], {
        provideHover: async (modelo, posicao) => {
            const dica = await ponte.explicar(modelo.uri.toString(), paraPosicao(posicao));
            return dica && {
                range: paraIntervalo(dica.range),
                contents: [{ value: dica.contents.value.replace(/^```php$/gm, '```assinatura') }],
            };
        },
    });

    ligarDeclaracoes();
    const mudou = new monaco.Emitter();
    refazerReferencias = () => mudou.fire();
    const abrir = editor.addCommand(0, (_, uri, posicao) => tentar(() => mostrarReferencias(uri, posicao)));
    monaco.languages.registerCodeLensProvider(['tphp', 'php', ...LINGUAS_TS], {
        onDidChange: mudou.event,
        provideCodeLenses: async (modelo, cancelado) => {
            const aberto = [...abertos.values()].find((a) => a.modelo === modelo);
            if (!aberto || !temServidor(aberto) || ehDaCopia(aberto.caminho)) {
                return { lenses: [], dispose() {} };
            }
            const uri = modelo.uri.toString();
            let usos;
            do { // o servidor conta em partes, para não atrasar as sugestões
                usos = await ponte.contarUsos(uri);
            } while (!usos.completo && !cancelado.isCancellationRequested);
            const naLinha = (linha) => usos.itens.filter((u) => u.range.start.line === linha).length;
            return {
                lenses: usos.itens.map(({ range, total, possiveis }) => {
                    const lugar = paraIntervalo(range);
                    const nome = naLinha(range.start.line) > 1 ? `${modelo.getValueInRange(lugar)}: ` : ''; // elas ficam lado a lado
                    return {
                        range: lugar,
                        command: { id: total + possiveis > 0 ? abrir : '', title: nome + textoDasReferencias(total, possiveis), arguments: [uri, range.start] },
                    };
                }),
                dispose() {},
            };
        },
    });
}

// O Monaco só faz o link se tiver o texto do destino, que costuma estar fechado: vale uma cópia escondida.
let copia = null;
function copiaDe(caminho, texto) {
    const uri = monaco.Uri.file(`${caminho}.assinatura`).with({ scheme: 'declaracao' });
    if (copia?.uri.toString() !== uri.toString()) {
        copia?.dispose();
        copia = monaco.editor.createModel(texto, ehArquivoTs(caminho) ? DO_PROJETO.typescript : 'assinatura', uri);
    } else if (copia.getValue() !== texto) {
        copia.setValue(texto);
    }
    return uri;
}

/** O link do Monaco para um lugar de um arquivo, aberto ou não. */
function linkPara(caminho, texto, nome) {
    const fim = Math.min(nome.startLineNumber + LINHAS_DA_PREVIA - 1, texto.split('\n').length);
    return {
        uri: copiaDe(caminho, texto),
        range: { startLineNumber: nome.startLineNumber, startColumn: 1, endLineNumber: fim, endColumn: 1000 }, // o trecho que aparece na dica
        targetSelectionRange: nome,
    };
}

/** Ctrl + mouse em cima de um nome: vira um link para onde ele é declarado. O F12 também vai. */
function ligarDeclaracoes() {
    monaco.languages.registerDefinitionProvider(['tphp', 'php', ...LINGUAS_TS], {
        provideDefinition: async (modelo, posicao, cancelado) => {
            const achada = await ponte.declaracao(modelo.uri.toString(), paraPosicao(posicao));
            if (!achada) {
                return null;
            }
            const texto = abertos.get(achada.caminho)?.modelo.getValue() ?? await ponte.ler(achada.caminho);
            if (cancelado.isCancellationRequested) {
                return null;
            }
            return [linkPara(achada.caminho, texto, paraIntervalo(achada.range))];
        },
    });
    monaco.editor.registerEditorOpener({
        openCodeEditor: (_, uri, lugar) => {
            if (uri.scheme !== 'declaracao') {
                return false;
            }
            const caminho = uri.with({ scheme: 'file' }).fsPath.replace(/\.assinatura$/, '');
            tentar(() => abrirArquivo(caminhoDaIde(caminho), lugar?.startLineNumber ?? lugar?.lineNumber, lugar?.startColumn ?? lugar?.column));
            return true;
        },
    });
}

/** O Monaco escreve a letra do disco em minúscula. */
const caminhoDaIde = (caminho) => caminho.replace(/^[a-z]:/, (d) => (projeto.pasta.startsWith(d) ? d : d.toUpperCase()));

/** Possíveis: chamadas com o mesmo nome em que não dá para saber a classe. */
const textoDasReferencias = (total, possiveis) => `${total} ${total === 1 ? 'referência' : 'referências'}`
    + (possiveis > 0 ? ` · ${possiveis} ${possiveis === 1 ? 'possível' : 'possíveis'}` : '');

async function mostrarReferencias(uri, posicao) {
    const usos = await ponte.referencias(uri, posicao);
    const ir = ({ caminho, linha, coluna }) => abrirArquivo(caminho, linha, coluna);
    if (usos.length === 1) {
        await ir(usos[0]);
        return;
    }
    const aqui = editor.getScrolledVisiblePosition({ lineNumber: posicao.line + 1, column: posicao.character + 1 });
    const caixa = $('editor').getBoundingClientRect();
    abrirMenuEm(caixa.left + (aqui?.left ?? 0), caixa.top + (aqui ? aqui.top + aqui.height : 0), [
        ...usos.slice(0, MAXIMO_NO_MENU).map((u) => [
            `${nomeDe(u.caminho)}:${u.linha}`, () => ir(u), u.trecho, undefined, `${u.caminho}${u.possivel ? '\nPossível: não dá para saber a classe aqui' : ''}`,
        ]),
        ...(usos.length > MAXIMO_NO_MENU ? [[`e mais ${usos.length - MAXIMO_NO_MENU}`, () => {}, '', () => false]] : []),
    ]);
}
