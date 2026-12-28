'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const EXECUTAVEL = process.platform === 'win32' ? 'php.exe' : 'php';
const MINIMA_DO_TPHP = '8.1';

/** As versões do PHP desta máquina. A lista fica nas preferências da pessoa, no AppData. */
class Php {
    /** @param {string} baixados pasta das versões baixadas pela IDE */
    constructor(preferencias, baixados) {
        this.preferencias = preferencias;
        this.baixados = baixados;
    }

    /** Procura nos lugares comuns e junta ao que já estava na lista. */
    async procurar() {
        const conhecidos = this.preferencias.phps.map((p) => p.caminho);
        const doPath = noPath();
        const discos = new Set([process.env.SystemDrive, ...[...conhecidos, ...doPath].map((c) => path.parse(c).root.slice(0, 2))]);
        const caminhos = unicos([...conhecidos, ...doPath, ...executaveis(subpastas(this.baixados)), ...[...discos].filter(Boolean).flatMap(noDisco)]);

        const achados = await Promise.all(caminhos.map(async (caminho) => ({ caminho, versao: await versaoDe(caminho) })));
        this.preferencias.phps = achados
            .filter((p) => p.versao !== null)
            .sort((a, b) => comparar(b.versao, a.versao));
        return this.preferencias.phps;
    }

    async adicionar(caminho) {
        const versao = await versaoDe(caminho);
        if (versao === null) {
            throw new Error(`Este arquivo não é um PHP que funcione: ${caminho}`);
        }
        this.preferencias.phps = [...this.preferencias.phps.filter((p) => !mesmo(p.caminho, caminho)), { caminho, versao }]
            .sort((a, b) => comparar(b.versao, a.versao));
    }

    /** O PHP do projeto: o escolhido para ele; senão, o do PATH; senão, o mais novo. */
    doProjeto(pasta) {
        const lista = this.preferencias.phps;
        const com = (caminho) => caminho && lista.find((p) => mesmo(p.caminho, caminho));
        return com(this.preferencias.phpDe(pasta)) ?? com(noPath()[0]) ?? lista[0] ?? null;
    }

    /** O PHP que roda o tphp: o do projeto ou, se ele for antigo demais, o mais novo da lista. */
    doTphp(pasta) {
        const serve = (p) => p && comparar(p.versao, MINIMA_DO_TPHP) >= 0;
        return [this.doProjeto(pasta), this.preferencias.phps[0]].find(serve) ?? null;
    }
}

function noPath() {
    return (process.env.PATH ?? '').split(path.delimiter)
        .map((p) => p.replace(/^"|"$/g, ''))
        .filter((p) => path.isAbsolute(p))
        .map((p) => path.join(p, EXECUTAVEL))
        .filter((c) => fs.existsSync(c));
}

/** D:\php-8.4, C:\php\8.4, XAMPP, WampServer e Laragon. */
function noDisco(disco) {
    const raiz = disco + path.sep;
    return executaveis([
        ...subpastas(raiz, /^php/i),
        ...subpastas(path.join(raiz, 'php')),
        path.join(raiz, 'xampp', 'php'),
        ...subpastas(path.join(raiz, 'wamp64', 'bin', 'php')),
        ...subpastas(path.join(raiz, 'laragon', 'bin', 'php')),
    ]);
}

function subpastas(pasta, filtro = /^[^.]/) {
    try {
        return fs.readdirSync(pasta, { withFileTypes: true })
            .filter((i) => i.isDirectory() && filtro.test(i.name))
            .map((i) => path.join(pasta, i.name));
    } catch {
        return []; // não existe ou não pode ser lida
    }
}

const executaveis = (pastas) => pastas.map((p) => path.join(p, EXECUTAVEL)).filter((c) => fs.existsSync(c));

/** @returns {Promise<?string>} null se não for um PHP que funcione */
function versaoDe(caminho) {
    return new Promise((resolve) => {
        // -n: sem php.ini, para avisos de extensão não se misturarem à versão.
        execFile(caminho, ['-n', '-r', 'echo PHP_VERSION;'], { cwd: path.dirname(caminho), windowsHide: true, timeout: 5000 }, (erro, saida) => {
            resolve(!erro && /^\d+\.\d+\.\d+/.test(saida) ? saida.trim() : null);
        });
    });
}

const mesmo = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const unicos = (caminhos) => caminhos.filter((c, i) => caminhos.findIndex((o) => mesmo(o, c)) === i);
const comparar = (a, b) => a.localeCompare(b, 'en', { numeric: true });

module.exports = { Php, versaoDe };
