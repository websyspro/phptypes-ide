'use strict';
// Um resultado de SQL em CSV ou em Excel (.xlsx), sem bibliotecas.

const zlib = require('zlib');

/** Sem zeros à esquerda e até 15 algarismos: CPF, telefone e códigos longos continuam texto. */
const NUMERO = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const ehNumero = (v) => NUMERO.test(v) && v.replace(/\D/g, '').length <= 15;

const SEPARADORES = [';', ',', '\t', '|'];

/**
 * Com BOM, para o Excel abrir com os acentos no lugar. Sem escolha, o que o Excel em português espera:
 * ponto e vírgula entre as colunas e vírgula no decimal.
 * @param {{ separador?: string, decimal?: string, aspas?: string }} opcoes
 */
function csv({ colunas, linhas }, opcoes = {}) {
    const separador = SEPARADORES.includes(opcoes.separador) ? opcoes.separador : ';';
    const decimal = opcoes.decimal === '.' ? '.' : ',';
    const aspas = opcoes.aspas === "'" ? "'" : '"';
    // só a coluna toda numérica e com casas troca o ponto: um texto com "1.5" no meio fica como está
    const decimais = colunas.map((_, c) => linhas.some((l) => l[c]?.includes('.')) && linhas.every((l) => l[c] === null || ehNumero(l[c])));
    const campo = (v, c) => {
        const texto = v ?? '';
        // o Excel executaria como fórmula o que começa assim
        const seguro = /^[=+@\t\r]|^-/.test(texto) && !ehNumero(texto) ? `'${texto}` : texto;
        const escrito = decimais[c] ? seguro.replace('.', decimal) : seguro;
        return [separador, aspas, '\r', '\n'].some((s) => escrito.includes(s)) ? `${aspas}${escrito.replaceAll(aspas, aspas + aspas)}${aspas}` : escrito;
    };
    return `\uFEFF${[colunas.map((nome) => campo(nome)), ...linhas.map((l) => l.map(campo))].map((l) => l.join(separador)).join('\r\n')}\r\n`;
}

const xml = (texto) => texto.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const celula = (v, estilo = '') => (v === null ? '<c/>' : estilo === '' && ehNumero(v) ? `<c><v>${v}</v></c>`
    : `<c t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(v.slice(0, 32_767))}</t></is></c>`);

function xlsx({ colunas, linhas }) {
    const folha = [`<row>${colunas.map((c) => celula(c, ' s="1"')).join('')}</row>`, ...linhas.map((l) => `<row>${l.map((v) => celula(v)).join('')}</row>`)];
    const cabeca = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const pacote = 'http://schemas.openxmlformats.org';
    const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    return zip({
        '[Content_Types].xml': `${cabeca}<Types xmlns="${pacote}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${tipo}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/></Types>`,
        '_rels/.rels': `${cabeca}<Relationships xmlns="${pacote}/package/2006/relationships"><Relationship Id="rId1" Type="${pacote}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
        'xl/workbook.xml': `${cabeca}<workbook xmlns="${pacote}/spreadsheetml/2006/main" xmlns:r="${pacote}/officeDocument/2006/relationships"><sheets><sheet name="Resultado" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `${cabeca}<Relationships xmlns="${pacote}/package/2006/relationships"><Relationship Id="rId1" Type="${pacote}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${pacote}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
        // o estilo 1 é o negrito do cabeçalho
        'xl/styles.xml': `${cabeca}<styleSheet xmlns="${pacote}/spreadsheetml/2006/main"><fonts count="2"><font/><font><b/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
        'xl/worksheets/sheet1.xml': `${cabeca}<worksheet xmlns="${pacote}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><sheetData>${folha.join('')}</sheetData></worksheet>`,
    });
}

/** @param {Record<string, string>} arquivos @returns {Buffer} o .zip que o Excel abre */
function zip(arquivos) {
    const partes = [];
    const indice = [];
    let posicao = 0;
    for (const [nome, texto] of Object.entries(arquivos)) {
        const dados = Buffer.from(texto);
        const curto = zlib.deflateRawSync(dados);
        const rotulo = Buffer.from(nome);
        const comum = Buffer.alloc(26); // versão, opções, método, data, hora, CRC, tamanhos e nome
        comum.writeUInt16LE(20, 0);
        comum.writeUInt16LE(8, 4);
        comum.writeUInt16LE(0x21, 8); // 1/1/1980
        comum.writeUInt32LE(zlib.crc32(dados), 10);
        comum.writeUInt32LE(curto.length, 14);
        comum.writeUInt32LE(dados.length, 18);
        comum.writeUInt16LE(rotulo.length, 22);
        const local = Buffer.concat([Buffer.from('PK\x03\x04'), comum, rotulo, curto]);
        const onde = Buffer.alloc(14); // comentário, disco, atributos e onde começa
        onde.writeUInt32LE(posicao, 10);
        indice.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), comum, onde, rotulo]));
        partes.push(local);
        posicao += local.length;
    }
    const central = Buffer.concat(indice);
    const fim = Buffer.alloc(22);
    fim.write('PK\x05\x06', 0);
    fim.writeUInt16LE(indice.length, 8);
    fim.writeUInt16LE(indice.length, 10);
    fim.writeUInt32LE(central.length, 12);
    fim.writeUInt32LE(posicao, 16);
    return Buffer.concat([...partes, central, fim]);
}

module.exports = { csv, xlsx };
