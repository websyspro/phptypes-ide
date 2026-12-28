'use strict';

const fs = require('fs');
const path = require('path');
const { PASTA, DIST, ehSaida } = require('./espelho');

/** Mudam aos milhares de uma vez, e só por ferramentas. */
const SEM_VIGIA = new Set(['node_modules', 'vendor']);
const OCULTAS = new Set([PASTA, '.git', '.svn', '.idea', '.DS_Store']);
const TAMANHO_MAXIMO = 5_000_000;
const MAXIMO_NA_PESQUISA = 30_000;
/** Na pesquisa dentro dos arquivos */
const MAXIMO_DE_ACHADOS = 2000;
const MAIOR_NA_PESQUISA = 1_000_000;
const JUNTOS = 32; // lidos ao mesmo tempo
const ANTES = 30; // letras mostradas em volta do achado
const DEPOIS = 200;
const ESPERA = 150; // ms: junta as várias mudanças de uma mesma gravação

/** Lê e grava arquivos, só dentro da pasta do projeto. */
class Arquivos {
    constructor(pasta, aoMudar) {
        this.pasta = pasta;
        /** Arquivos que não estão em UTF-8 e precisam continuar assim ao salvar. */
        this.codificacoes = new Map();
        this.mudancas = new Map();
        this.vigia = fs.watch(pasta, { recursive: true }, (tipo, nome) => {
            const partes = nome?.split(/[\\/]/) ?? [];
            if (nome === null || partes.some((p) => OCULTAS.has(p)) || partes.slice(0, -1).some((p) => SEM_VIGIA.has(p))
                || (partes.length > 1 && partes[0] === DIST && ehSaida(path.join(pasta, DIST)))) {
                return;
            }
            const caminho = path.join(pasta, nome);
            this.mudancas.set(caminho, this.mudancas.get(caminho) || tipo === 'rename');
            clearTimeout(this.espera);
            this.espera = setTimeout(() => {
                const lista = [...this.mudancas].map(([c, estrutura]) => ({ caminho: c, estrutura, existe: fs.existsSync(c) }));
                this.mudancas.clear();
                aoMudar(lista);
            }, ESPERA);
        });
        this.vigia.on('error', () => {}); // a pasta foi apagada
    }

    parar() {
        clearTimeout(this.espera);
        this.vigia.close();
    }

    listar(pasta = this.pasta) {
        const itens = fs.readdirSync(this.dentro(pasta), { withFileTypes: true })
            .filter((i) => !OCULTAS.has(i.name))
            .map((i) => ({ nome: i.name, caminho: path.join(pasta, i.name), pasta: i.isDirectory() }));
        const nomes = new Set(itens.map((i) => i.nome.toLowerCase()));
        for (const item of itens) {
            // O .php ao lado de um .tphp foi gerado por ele.
            item.gerado = /\.php$/i.test(item.nome) && nomes.has(item.nome.toLowerCase().replace(/php$/, 'tphp'));
        }
        return itens.sort((a, b) => b.pasta - a.pasta || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    }

    /**
     * Todos os arquivos para a pesquisa, sem dependências.
     * @returns {Promise<{ arquivos: { relativo: string, gerado: boolean }[], faltaram: boolean }>}
     */
    async todos() {
        const achados = [];
        const pastas = [''];
        while (pastas.length > 0 && achados.length < MAXIMO_NA_PESQUISA) {
            const pasta = pastas.shift(); // as mais rasas primeiro
            const itens = await fs.promises.readdir(path.join(this.pasta, pasta), { withFileTypes: true }).catch(() => []);
            for (const item of itens) {
                const relativo = pasta === '' ? item.name : `${pasta}/${item.name}`;
                if (item.isFile()) {
                    achados.push(relativo);
                } else if (item.isDirectory() && !OCULTAS.has(item.name) && !SEM_VIGIA.has(item.name)
                    && !(relativo === DIST && ehSaida(path.join(this.pasta, DIST)))) {
                    pastas.push(relativo);
                }
            }
        }
        const nomes = new Set(achados.map((a) => a.toLowerCase()));
        return {
            arquivos: achados.map((a) => ({ relativo: a, gerado: /\.php$/i.test(a) && nomes.has(a.toLowerCase().replace(/php$/, 'tphp')) })),
            faltaram: pastas.length > 0,
        };
    }

    ler(arquivo) {
        this.dentro(arquivo);
        if (fs.statSync(arquivo).size > TAMANHO_MAXIMO) {
            throw new Error('O arquivo é grande demais para abrir aqui (mais de 5 MB).');
        }
        const bytes = fs.readFileSync(arquivo);
        if (bytes.includes(0)) {
            throw new Error('Este não é um arquivo de texto.');
        }
        const { texto, codificacao } = decodificar(bytes);
        this.codificacoes.delete(arquivo);
        if (codificacao !== null) {
            this.codificacoes.set(arquivo, codificacao);
        }
        return texto;
    }

    /**
     * Procura um texto dentro dos arquivos.
     * @param {{ texto: string, maiusculas: boolean, palavra: boolean, gerados: boolean, sujos: Object<string, string> }} pedido sujos: o que está no editor, por salvar
     * @param {() => boolean} desistiu já há uma busca mais nova
     * @returns {Promise<{ arquivos: { caminho: string, relativo: string, achados: object[] }[], total: number, faltaram: boolean }>}
     */
    async procurar({ texto, maiusculas, palavra, gerados, sujos }, desistiu) {
        const { arquivos, faltaram } = await this.todos();
        const busca = expressaoDe(texto, maiusculas, palavra);
        const lista = arquivos.filter((a) => gerados || !a.gerado).sort((a, b) => a.relativo.localeCompare(b.relativo));
        const com = [];
        let total = 0;
        for (let i = 0; i < lista.length && total < MAXIMO_DE_ACHADOS && !desistiu(); i += JUNTOS) {
            const lidos = await Promise.all(lista.slice(i, i + JUNTOS).map(async ({ relativo }) => {
                const caminho = path.join(this.pasta, relativo);
                return { caminho, relativo, conteudo: sujos[caminho] ?? await lerParaPesquisa(caminho) };
            }));
            for (const { caminho, relativo, conteudo } of lidos) {
                const achados = conteudo === null ? [] : acharNoTexto(conteudo, busca, MAXIMO_DE_ACHADOS - total);
                if (achados.length > 0) {
                    total += achados.length;
                    com.push({ caminho, relativo, achados });
                }
            }
        }
        return { arquivos: com, total, faltaram: faltaram || total >= MAXIMO_DE_ACHADOS };
    }

    gravar(arquivo, texto) {
        this.dentro(arquivo);
        const codificacao = this.codificacoes.get(arquivo);
        if (codificacao === 'latin1' && /[^\u0000-\u00ff]/.test(texto)) {
            throw new Error('Este arquivo está em Latin-1, que não tem um dos caracteres digitados. Nada foi salvo.');
        }
        fs.writeFileSync(
            arquivo,
            codificacao === 'latin1' ? Buffer.from(texto, 'latin1') : (codificacao === 'bom' ? '\ufeff' : '') + texto,
        );
    }

    criar(caminho, ehPasta) {
        this.dentro(caminho);
        conferirNome(path.basename(caminho));
        if (fs.existsSync(caminho)) {
            throw new Error(`Já existe: ${path.basename(caminho)}`);
        }
        if (ehPasta) {
            fs.mkdirSync(caminho, { recursive: true });
        } else {
            fs.mkdirSync(path.dirname(caminho), { recursive: true });
            fs.writeFileSync(caminho, /\.t?php$/i.test(caminho) ? '<?php\n\n' : '', { flag: 'wx' });
        }
    }

    /**
     * O que sai junto com este item: um .tphp leva o .php que ele gerou.
     * @returns {string[]} o gerado vem antes: se algo falhar no meio, o .tphp ainda está lá
     */
    comOGerado(caminho) {
        this.dentro(caminho);
        const [pasta, nome] = [path.dirname(caminho), path.basename(caminho)];
        if (path.relative(this.pasta, caminho) === '') {
            throw new Error('A pasta do projeto não pode ser mudada por aqui.');
        }
        if (!/\.tphp$/i.test(nome) || !fs.statSync(caminho).isFile()) {
            return [caminho];
        }
        const gerado = fs.readdirSync(pasta).find((n) => n.toLowerCase() === nome.toLowerCase().replace(/tphp$/, 'php'));
        return gerado ? [path.join(pasta, gerado), caminho] : [caminho];
    }

    /**
     * Um .tphp leva junto o .php que ele gerou.
     * @returns {{ de: string, para: string }[]} o que mudou de nome
     */
    renomear(caminho, nome) {
        const [gerado, item = gerado] = this.comOGerado(caminho);
        if (/[\\/]/.test(nome) || ['', '.', '..'].includes(nome) || /[ .]$/.test(nome)) {
            throw new Error('Esse nome não serve. Use só o nome, sem barras nem ponto no fim.');
        }
        conferirNome(nome);
        const novo = (n) => path.join(path.dirname(caminho), n);
        const trocas = [{ de: item, para: novo(nome) }];
        if (gerado !== item && /\.tphp$/i.test(nome)) {
            trocas.push({ de: gerado, para: novo(nome.replace(/tphp$/i, 'php')) });
        }
        for (const { de, para } of trocas) {
            // Trocar só maiúsculas é o mesmo arquivo no Windows.
            if (fs.existsSync(para) && de.toLowerCase() !== para.toLowerCase()) {
                throw new Error(`Já existe: ${path.basename(para)}`);
            }
        }
        const feitas = [];
        try {
            for (const troca of trocas) {
                fs.renameSync(troca.de, troca.para);
                feitas.push(troca);
            }
        } catch {
            feitas.forEach(({ de, para }) => fs.renameSync(para, de)); // os dois, ou nenhum
            throw new Error(`O Windows não deixou renomear ${path.basename(caminho)}. Veja se outro programa está usando.`);
        }
        return trocas;
    }

    dentro(caminho) {
        const relativo = path.relative(this.pasta, path.resolve(caminho));
        if (relativo === '..' || relativo.startsWith('..' + path.sep) || path.isAbsolute(relativo)) {
            throw new Error('O caminho está fora do projeto.');
        }
        return caminho;
    }
}

/** @returns {{ texto: string, codificacao: ?string }} codificacao: null é UTF-8 */
function decodificar(bytes) {
    try {
        const texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        return texto.startsWith('\ufeff') ? { texto: texto.slice(1), codificacao: 'bom' } : { texto, codificacao: null };
    } catch {
        return { texto: bytes.toString('latin1'), codificacao: 'latin1' };
    }
}

/** @returns {Promise<?string>} null se não é texto, é grande demais ou não deu para ler */
async function lerParaPesquisa(caminho) {
    try {
        if ((await fs.promises.stat(caminho)).size > MAIOR_NA_PESQUISA) {
            return null;
        }
        const bytes = await fs.promises.readFile(caminho);
        return bytes.includes(0) ? null : decodificar(bytes).texto;
    } catch {
        return null; // foi apagado, ou outro programa está usando
    }
}

function expressaoDe(texto, maiusculas, palavra) {
    const literal = texto.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
    const letra = '[\\p{L}\\p{N}_]';
    return new RegExp(palavra ? `(?<!${letra})${literal}(?!${letra})` : literal, maiusculas ? 'gu' : 'giu');
}

/** Linha e coluna começam em 1, como no editor. */
function acharNoTexto(conteudo, busca, maximo) {
    const achados = [];
    for (const [i, linha] of conteudo.split(/\r\n|\r|\n/).entries()) {
        for (const { 0: achado, index } of linha.matchAll(busca)) {
            if (achados.length === maximo) {
                return achados;
            }
            const inicio = linha.slice(0, index).trimStart();
            const fim = index + achado.length;
            achados.push({
                linha: i + 1, coluna: index + 1, tamanho: achado.length,
                antes: inicio.length > ANTES ? `…${inicio.slice(-ANTES)}` : inicio,
                achado: achado.slice(0, DEPOIS), depois: linha.slice(fim, fim + DEPOIS),
            });
        }
    }
    return achados;
}

function conferirNome(nome) {
    if (/[<>:"|?*\u0000-\u001f]/.test(nome)) {
        throw new Error('O nome tem um caractere que o Windows não aceita.');
    }
}

module.exports = { Arquivos, decodificar };
