'use strict';

const fs = require('fs');
const path = require('path');
const { execFile, spawnSync } = require('child_process');

const DO_NODE = ['tsconfig.json', 'package.json'];
const DO_PHP = ['composer.json', 'phptypes.json', 'tphp.json'];
const EXECUTAVEL = process.platform === 'win32' ? 'node.exe' : 'node';
/** A partir destas, o Node.js roda .ts sozinho. */
const RODAM_TS = [[22, 18], [23, 6]];

/** É um projeto TypeScript (ou JavaScript)? Tendo algo de PHP, é PHP: muitos sites têm um package.json só para os estilos. */
function ehNode(pasta) {
    const tem = (nome) => fs.existsSync(path.join(pasta, nome));
    return DO_NODE.some(tem) && !DO_PHP.some(tem) && !fs.readdirSync(pasta).some((n) => /\.t?php$/i.test(n));
}

/** @returns {?string} o Node.js do PATH ou o do instalador do Windows */
function acharNode() {
    return [
        ...(process.env.PATH ?? '').split(path.delimiter).map((p) => p.replace(/^"|"$/g, '')),
        path.join(process.env.ProgramFiles ?? '', 'nodejs'),
    ].filter((p) => path.isAbsolute(p)).map((p) => path.join(p, EXECUTAVEL)).find((c) => fs.existsSync(c)) ?? null;
}

/** @returns {string} */
function nodeOuErro() {
    const node = acharNode();
    if (node === null) {
        throw new Error('Este projeto precisa do Node.js. Instale pelo site nodejs.org e abra a IDE de novo.');
    }
    return node;
}

/** @returns {Promise<?string>} como 24.12.0, ou null se não funciona */
function versaoDoNode(node) {
    return new Promise((resolve) => {
        execFile(node, ['--version'], { windowsHide: true, timeout: 5000 }, (erro, saida) => resolve(erro ? null : saida.trim().replace(/^v/, '')));
    });
}

function rodaTs(versao) {
    const [maior, menor] = versao.split('.').map(Number);
    return maior > 23 || RODAM_TS.some(([m, n]) => maior === m && menor >= n);
}

/** @returns {?object} o package.json, ou null se não existe */
function lerPacote(pasta) {
    const arquivo = path.join(pasta, 'package.json');
    if (!fs.existsSync(arquivo)) {
        return null;
    }
    try {
        return JSON.parse(fs.readFileSync(arquivo, 'utf8').replace(/^\ufeff/, '')) ?? {};
    } catch (e) {
        throw new Error(`O package.json tem um erro: ${e.message}`);
    }
}

/** O "node" e os programas que ele abre são sempre os mesmos do projeto, sem cores na saída. */
function ambiente(node) {
    const env = { ...process.env, NO_COLOR: '1', BROWSER: 'none' };
    Object.keys(env).filter((n) => /^(path|force_color|electron_run_as_node|node_options)$/i.test(n)).forEach((n) => delete env[n]);
    return { ...env, PATH: path.dirname(node) + path.delimiter + (process.env.PATH ?? '') };
}

/** O npm abre outros programas; parar só ele deixaria um servidor ligado. */
const matar = (processo) => ['/PID', String(processo.pid), '/T', '/F'];
const encerrar = (processo) => execFile('taskkill', matar(processo), { windowsHide: true }, (erro) => erro && processo.kill());
/** Ao fechar a IDE não dá para esperar. */
const encerrarAgora = (processo) => spawnSync('taskkill', matar(processo), { windowsHide: true });

module.exports = { ehNode, acharNode, nodeOuErro, versaoDoNode, rodaTs, lerPacote, ambiente, encerrar, encerrarAgora };
