'use strict';

const fs = require('fs');
const path = require('path');

/** { "tipos": true, "servidor": { "porta": 8000, "pasta": "public", "tipo": "api" } }. Com "tipos", é um projeto PHP Types. */
const NOME = 'phptypes.json';
/** O nome de antes: vale enquanto o projeto não tiver o novo. */
const ANTIGO = 'tphp.json';

const nomeEm = (pasta) => (!fs.existsSync(path.join(pasta, NOME)) && fs.existsSync(path.join(pasta, ANTIGO)) ? ANTIGO : NOME);

function lerConfig(pasta) {
    const nome = nomeEm(pasta);
    const caminho = path.join(pasta, nome);
    if (!fs.existsSync(caminho)) {
        return {};
    }
    try {
        return JSON.parse(fs.readFileSync(caminho, 'utf8').replace(/^\ufeff/, '')) ?? {};
    } catch (e) {
        throw new Error(`O ${nome} tem um erro: ${e.message}`);
    }
}

const gravarConfig = (pasta, dados) => fs.writeFileSync(path.join(pasta, nomeEm(pasta)), JSON.stringify(dados, null, 2) + '\n');

/** Os .php deste projeto têm tipos? A mesma regra do src/Fonte.php, da biblioteca. */
function comTipos(pasta) {
    try {
        return nomeEm(pasta) === NOME && lerConfig(pasta).tipos === true;
    } catch {
        return false; // o arquivo tem um erro
    }
}

module.exports = { nomeEm, lerConfig, gravarConfig, comTipos };
