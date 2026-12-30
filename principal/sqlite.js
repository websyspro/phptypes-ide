'use strict';
// Roda separado da IDE: o SQLite só responde quando termina.

const { parentPort, workerData: { arquivo, linhas: LINHAS, resultados: RESULTADOS, parar } } = require('worker_threads');
const { DatabaseSync } = require('node:sqlite');

let banco = null;

/** O SQLite prepara um comando por vez, e diz até onde leu. */
function rodar(sql) {
    const lista = [];
    let resto = sql;
    while (semComentarios(resto) !== '') {
        const comando = banco.prepare(resto);
        resto = resto.slice(resto.indexOf(comando.sourceSQL) + comando.sourceSQL.length);
        comando.setReadBigInts(true);
        comando.setReturnArrays(true);
        const colunas = comando.columns().map((c) => c.name);
        const resultado = colunas.length > 0 ? ler(comando, colunas) : { afetadas: Number(comando.run().changes) };
        lista.length < RESULTADOS && lista.push(resultado);
    }
    return lista;
}

function ler(comando, colunas) {
    const linhas = [];
    let total = 0;
    for (const linha of comando.iterate()) {
        total++;
        if (parar && total % 500 === 0 && Atomics.load(parar, 0)) { // o pedido de cancelar; uma IDE aberta antes dele não manda o sinal
            break;
        }
        total <= LINHAS && linhas.push(linha);
    }
    return { colunas, linhas, total };
}

const semComentarios = (sql) => sql.replace(/^(?:\s|;|--[^\n]*(?:\n|$)|\/\*[^]*?(?:\*\/|$))+/, '');

parentPort.on('message', (sql) => {
    try {
        banco ??= new DatabaseSync(arquivo, { timeout: 5000 });
        parentPort.postMessage({ valor: rodar(sql) });
    } catch (e) {
        parentPort.postMessage({ erro: e.message });
    }
});
