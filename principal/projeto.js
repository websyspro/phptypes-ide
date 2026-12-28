'use strict';

const fs = require('fs');
const path = require('path');
const { NOME, lerComposer, mudarComposer } = require('./composer-json');
const { temTphp } = require('./espelho');

const PACOTE_DOS_TIPOS = 'websyspro/phptypes';
const PORTA_PADRAO = 8000;
/** O que o F5 faz: ui abre o navegador; api mostra tudo na Saída. */
const ALVOS = ['ui', 'api'];
const TIPOS_DO_COMPOSER = ['project', 'library'];

/** É um projeto PHP Types? Os outros são PHP padrão. */
async function temTipos(pasta) {
    let dados = {};
    try {
        ({ dados } = lerComposer(pasta));
    } catch { /* o composer.json tem um erro */ }
    return Boolean(dados.require?.[PACOTE_DOS_TIPOS] ?? dados['require-dev']?.[PACOTE_DOS_TIPOS]) || temTphp(pasta);
}

/** O que a aba de configurações mostra. */
async function lerProjeto(pasta) {
    const { dados } = lerComposer(pasta);
    const { servidor = {} } = lerTphpJson(pasta);
    const { name, email } = dados.authors?.[0] ?? {};
    return {
        tipo: await temTipos(pasta) ? 'types' : 'php',
        nome: dados.name ?? '',
        descricao: dados.description ?? '',
        tipoComposer: dados.type ?? 'library', // o que o Composer entende sem o "type"
        namespace: Object.keys(dados.autoload?.['psr-4'] ?? {}).join(', '),
        autor: [name, email && `<${email}>`].filter(Boolean).join(' '),
        licenca: [dados.license ?? []].flat().join(' ou '),
        alvo: servidor.tipo ?? 'ui',
        porta: servidor.porta ?? PORTA_PADRAO,
    };
}

/**
 * Grava só os campos que vieram; o resto dos arquivos fica como está.
 * @param {{ nome?: string, descricao?: string, tipoComposer?: string, autor?: string, licenca?: string, alvo?: string, porta?: number }} mudancas
 */
function gravarProjeto(pasta, mudancas) {
    const noComposer = camposDoComposer(mudancas);
    if ('authors' in noComposer) {
        const [primeiro, ...outros] = lerComposer(pasta).dados.authors ?? [];
        const [novo] = noComposer.authors ?? [];
        const autores = [...(novo ? [{ ...primeiro, email: undefined, ...novo }] : []), ...outros];
        noComposer.authors = autores.length > 0 ? autores : undefined;
    }
    const dados = lerTphpJson(pasta);
    const servidor = camposDoServidor(mudancas);
    if (Object.keys(noComposer).length > 0) {
        mudarComposer(pasta, noComposer);
    }
    if (Object.keys(servidor).length > 0) {
        gravarTphpJson(pasta, { ...dados, servidor: { ...dados.servidor, ...servidor } });
    }
}

/** Confere os campos e dá a eles os nomes do composer.json. Um campo vazio vira undefined, que o tira do arquivo. */
function camposDoComposer({ nome, descricao, tipoComposer, autor, licenca }) {
    if (nome && !NOME.test(nome)) {
        throw new Error('Use no nome empresa/projeto, com letras minúsculas sem acento, números e hífen. Exemplo: websyspro/minha-loja');
    }
    if (tipoComposer !== undefined && !TIPOS_DO_COMPOSER.includes(tipoComposer)) {
        throw new Error('Escolha Project ou Library.');
    }
    return {
        ...(nome !== undefined && { name: nome || undefined }),
        ...(descricao !== undefined && { description: descricao || undefined }),
        ...(tipoComposer !== undefined && { type: tipoComposer }),
        ...(licenca !== undefined && { license: licenca || undefined }),
        ...(autor !== undefined && { authors: autor ? [lerAutor(autor)] : undefined }),
    };
}

/** "Ana Lima <ana@exemplo.com>", como o Composer escreve. O e-mail é opcional. */
function lerAutor(texto) {
    const [, name, email] = /^([^<>]+?)(?:\s*<([^<>\s]+@[^<>\s]+)>)?$/.exec(texto) ?? [];
    if (!name) {
        throw new Error('Escreva o autor como: Ana Lima <ana@exemplo.com>');
    }
    return { name, ...(email && { email }) };
}

/** @returns {?number} null se o projeto não existe mais */
function portaDe(pasta) {
    try {
        return fs.existsSync(pasta) ? lerTphpJson(pasta).servidor?.porta ?? PORTA_PADRAO : null;
    } catch {
        return null; // o tphp.json tem um erro
    }
}

/** Confere os campos e dá a eles os nomes do "servidor", no tphp.json. */
function camposDoServidor({ porta, alvo }) {
    if (porta !== undefined && (!Number.isInteger(porta) || porta < 1 || porta > 65535)) {
        throw new Error('A porta precisa ser um número de 1 a 65535.');
    }
    if (alvo !== undefined && !ALVOS.includes(alvo)) {
        throw new Error('Escolha UI ou API.');
    }
    return { ...(porta !== undefined && { porta }), ...(alvo !== undefined && { tipo: alvo }) };
}

function lerTphpJson(pasta) {
    const caminho = path.join(pasta, 'tphp.json');
    if (!fs.existsSync(caminho)) {
        return {};
    }
    try {
        return JSON.parse(fs.readFileSync(caminho, 'utf8').replace(/^\ufeff/, '')) ?? {};
    } catch (e) {
        throw new Error(`O tphp.json tem um erro: ${e.message}`);
    }
}

const gravarTphpJson = (pasta, dados) => fs.writeFileSync(path.join(pasta, 'tphp.json'), JSON.stringify(dados, null, 2) + '\n');

module.exports = { PACOTE_DOS_TIPOS, temTipos, lerProjeto, gravarProjeto, camposDoComposer, camposDoServidor, gravarTphpJson, portaDe };
