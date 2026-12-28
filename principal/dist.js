'use strict';

const path = require('path');
const { compilar } = require('./execucao');
const { DIST, lerRegistro } = require('./espelho');

/**
 * Monta a pasta dist com o "php-type --build", o mesmo comando do terminal.
 * @param {?string} php null se não há um que sirva para o tphp
 * @returns {Promise<{ semPhp?: boolean, erros?: object[], mensagem?: string, texto?: string, pasta?: string }>}
 */
async function gerarDist(php, pasta) {
    const r = php ? await compilar(php, pasta, false, { build: true }) : { semPhp: true };
    if (r.semPhp) {
        return { semPhp: true };
    }
    return r.codigo === 0
        ? { texto: r.texto, pasta: path.join(pasta, DIST) }
        : { erros: r.erros, mensagem: r.texto.trim() || 'O projeto não compilou.' };
}

/** O que o tphp pôs na dist. */
const arquivosDoPacote = (pasta) => Object.keys(lerRegistro(path.join(pasta, DIST)));

module.exports = { gerarDist, arquivosDoPacote };
