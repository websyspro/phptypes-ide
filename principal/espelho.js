'use strict';

const fs = require('fs');
const path = require('path');
const { comTipos } = require('./configuracao');

const PASTA = '.phptypes';
const DIST = 'dist';
/** O que a IDE pôs na cópia. O resto, como uploads, é do site e nunca é apagado. Também diz que a pasta é da IDE. */
const REGISTRO = '.registro.json';
const FORA = new Set([PASTA, '.git', '.svn', '.idea', '.vscode', 'node_modules']);
const GERADO = 'tphp';
const TPHP = /\.tphp$/i;
/** Num projeto PHP Types, estes também são compilados, e continuam com o mesmo nome. */
const COM_TIPOS = /\.(php|html?)$/i;

let fila = Promise.resolve(); // uma cópia por vez

/** Onde o projeto roda durante o desenvolvimento: uma cópia dele, com os .php gerados. */
const espelhoDe = (pasta) => path.join(pasta, PASTA);

/** Esta pasta foi feita pela IDE ou pelo tphp? Uma dist pode ser de outra ferramenta. */
const ehSaida = (pasta) => fs.existsSync(path.join(pasta, REGISTRO));

/** O que a compilação deste arquivo gera na cópia. */
const geradoDe = (pasta, caminho) => path.join(espelhoDe(pasta), path.relative(pasta, caminho).replace(TPHP, '.php'));

/** Um .php que saiu do .tphp ao lado. */
const ehGerado = (caminho) => /\.php$/i.test(caminho) && fs.existsSync(caminho.replace(/php$/i, 'tphp'));

/** Este arquivo do projeto é compilado? Os de vendor já vêm prontos. */
function ehCompilado(pasta, caminho) {
    const partes = path.relative(pasta, caminho).split(path.sep);
    if (oculto(caminho.slice(pasta.length)) || partes.slice(0, -1).some((p) => p === 'vendor' || p === 'node_modules')
        || (partes[0] === DIST && ehSaida(path.join(pasta, DIST)))) {
        return false;
    }
    return TPHP.test(caminho) || (COM_TIPOS.test(caminho) && comTipos(pasta) && !ehGerado(caminho));
}

/** Um projeto PHP Padrão roda direto da pasta dele; os outros, da cópia. */
const temCompilados = async (pasta) => comTipos(pasta) || temTphp(pasta);

async function temTphp(pasta) {
    const itens = await fs.promises.readdir(pasta, { withFileTypes: true }).catch(() => []);
    if (itens.some((i) => i.isFile() && TPHP.test(i.name))) {
        return true;
    }
    for (const i of itens) {
        if (i.isDirectory() && !i.name.startsWith('.') && !FORA.has(i.name) && i.name !== 'vendor' && await temTphp(path.join(pasta, i.name))) {
            return true;
        }
    }
    return false;
}

/**
 * Leva para a cópia o que mudou no projeto e tira o que saiu dele.
 * @param {{ comVendor?: boolean }} opcoes comVendor: false deixa o vendor da cópia como está
 * @returns {Promise<string[]>} os que ainda não foram compilados
 */
function sincronizar(pasta, { comVendor = true } = {}) {
    const resultado = fila.then(() => copiar(pasta, comVendor));
    fila = resultado.catch(() => {});
    return resultado;
}

async function copiar(pasta, comVendor) {
    const espelho = espelhoDe(pasta);
    const antes = lerRegistro(espelho);
    const { pastas, arquivos, compilados } = await percorrer(pasta, comVendor);
    if (!comVendor) {
        Object.entries(antes).filter(([nome]) => emVendor(nome)).forEach(([nome, marca]) => arquivos.set(nome, marca));
    }
    const agora = new Map([...arquivos, ...compilados.map((nome) => [nome.replace(TPHP, '.php'), GERADO])]);

    await fs.promises.mkdir(espelho, { recursive: true });
    fs.writeFileSync(path.join(espelho, '.gitignore'), '*\n'); // o Git não vê esta pasta
    const ficam = new Set([...agora.keys()].map((nome) => nome.toLowerCase()));
    for (const nome of Object.keys(antes).filter((n) => !ficam.has(n.toLowerCase()))) {
        await tirar(espelho, nome);
    }
    for (const nome of pastas) { // também as vazias, onde o site pode gravar
        await fs.promises.mkdir(path.join(espelho, nome), { recursive: true });
    }
    await Promise.all([...arquivos].filter(([nome, marca]) => antes[nome] !== marca)
        .map(([nome]) => fs.promises.copyFile(path.join(pasta, nome), path.join(espelho, nome))));
    fs.writeFileSync(path.join(espelho, REGISTRO), JSON.stringify(Object.fromEntries(agora)));
    return compilados.filter((nome) => !fs.existsSync(path.join(espelho, nome.replace(TPHP, '.php')))).map((nome) => path.join(pasta, nome));
}

/** @returns {Promise<{ pastas: string[], arquivos: Map<string, string>, compilados: string[] }>} arquivos: nome => marca, que muda com o arquivo */
async function percorrer(pasta, comVendor) {
    const achados = { pastas: [], arquivos: new Map(), compilados: [] };
    const tipos = comTipos(pasta);
    // O php-type não entra nos atalhos: o que está lá vai como está.
    const ler = async (dentro, atalho = false) => {
        const itens = await fs.promises.readdir(path.join(pasta, dentro), { withFileTypes: true });
        const nomes = new Set(itens.map((i) => i.name.toLowerCase()));
        await Promise.all(itens.map(async (i) => {
            const nome = path.join(dentro, i.name);
            if (nome === DIST && ehSaida(path.join(pasta, DIST))) {
                return;
            }
            const dados = await fs.promises.stat(path.join(pasta, nome)).catch(() => null); // segue os atalhos, como os de pacotes locais
            if (dados?.isDirectory()) {
                if (!FORA.has(i.name) && (comVendor || i.name !== 'vendor') && !(i.isSymbolicLink() && await daVolta(pasta, nome))) {
                    achados.pastas.push(nome);
                    await ler(nome, atalho || i.isSymbolicLink());
                }
            } else if (dados?.isFile() && nome !== '.gitignore') {
                const doVendor = emVendor(nome); // lá os .php já vêm prontos
                const gerado = !doVendor && /\.php$/i.test(nome) && nomes.has(i.name.toLowerCase().replace(/php$/, 'tphp'));
                if (!doVendor && !gerado && !atalho && !oculto(nome) && (TPHP.test(nome) || (tipos && COM_TIPOS.test(nome)))) {
                    achados.compilados.push(nome);
                } else if (!gerado) {
                    achados.arquivos.set(nome, `${dados.mtimeMs} ${dados.size}`);
                }
            }
        }));
    };
    await ler('');
    achados.pastas.sort();
    return achados;
}

/** O php-type não olha o que começa com ponto, que é de ferramentas. */
const oculto = (nome) => nome.split(path.sep).some((p) => p.startsWith('.'));

const emVendor = (nome) => nome.split(path.sep).slice(0, -1).includes('vendor');

/** Um atalho para uma pasta em que ele mesmo está não teria fim. */
async function daVolta(pasta, nome) {
    const alvo = await fs.promises.realpath(path.join(pasta, nome));
    const aqui = await fs.promises.realpath(path.join(pasta, path.dirname(nome)));
    return (aqui + path.sep).startsWith(alvo + path.sep);
}

function lerRegistro(espelho) {
    try {
        return JSON.parse(fs.readFileSync(path.join(espelho, REGISTRO), 'utf8'));
    } catch {
        return {}; // primeira vez
    }
}

async function tirar(espelho, nome) {
    const caminho = path.resolve(espelho, nome);
    if (!caminho.startsWith(espelho + path.sep)) {
        return; // o registro pode ter vindo de fora, com o projeto
    }
    await fs.promises.rm(caminho, { force: true });
    for (let p = path.dirname(caminho); p !== espelho; p = path.dirname(p)) {
        try {
            fs.rmdirSync(p); // só sai se estiver vazia
        } catch {
            return;
        }
    }
}

/** Nas mensagens do PHP, troca os caminhos da cópia pelos dos arquivos que a pessoa edita. */
function comOriginais(texto, pasta) {
    const [comeco, ...partes] = texto.split(espelhoDe(pasta) + path.sep);
    return comeco + partes.map((parte) => {
        const nome = /^[^:*?"<>|\r\n]+?\.php/i.exec(parte)?.[0];
        const tphp = nome?.replace(/php$/i, 'tphp');
        return pasta + path.sep + (tphp && fs.existsSync(path.join(pasta, tphp)) ? tphp + parte.slice(nome.length) : parte);
    }).join('');
}

module.exports = { PASTA, DIST, ehSaida, lerRegistro, espelhoDe, geradoDe, ehGerado, ehCompilado, temTphp, temCompilados, sincronizar, comOriginais };
