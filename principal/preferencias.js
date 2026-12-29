'use strict';

const fs = require('fs');

const MAXIMO_RECENTES = 8;
const IMAGENS_COMUNS = ['mysql:8.4', 'postgres:17', 'redis:7', 'nginx:alpine', 'php:8.4-apache'];

/** Preferências da pessoa, guardadas fora dos projetos. */
class Preferencias {
    constructor(caminho) {
        this.caminho = caminho;
    }

    get dados() {
        if (!this.lidos) {
            try {
                this.lidos = JSON.parse(fs.readFileSync(this.caminho(), 'utf8'));
            } catch {
                this.lidos = {}; // primeira vez, ou arquivo estragado
            }
        }
        return this.lidos;
    }

    /**
     * Versões do PHP: { caminho, versao }. Ficam aqui, e não no projeto, para que abrir
     * uma pasta baixada da internet não possa escolher o que será executado.
     */
    get phps() {
        return Array.isArray(this.dados.phps) ? this.dados.phps : [];
    }

    set phps(lista) {
        this.dados.phps = lista;
        this.gravar();
    }

    phpDe(pasta) {
        return this.dados.phpDoProjeto?.[pasta];
    }

    escolherPhp(pasta, caminho) {
        this.dados.phpDoProjeto = { ...this.dados.phpDoProjeto, [pasta]: caminho };
        this.gravar();
    }

    /** As imagens do Docker que a pessoa quer à mão; até ela mexer, as mais comuns. */
    get imagensFavoritas() {
        return Array.isArray(this.dados.imagensFavoritas) ? this.dados.imagensFavoritas : IMAGENS_COMUNS;
    }

    set imagensFavoritas(lista) {
        this.dados.imagensFavoritas = lista;
        this.gravar();
    }

    /** A IDE instalou o motor do Docker no WSL, e é ela que o liga. */
    get motorNoWsl() {
        return this.dados.motorNoWsl === true;
    }

    set motorNoWsl(sim) {
        this.dados.motorNoWsl = sim;
        this.gravar();
    }

    get recentes() {
        return Array.isArray(this.dados.recentes) ? this.dados.recentes : [];
    }

    /** As pastas na janela, para abrir de novo da próxima vez. */
    get abertas() {
        return Array.isArray(this.dados.abertas) ? this.dados.abertas : [];
    }

    set abertas(pastas) {
        this.dados.abertas = pastas;
        this.gravar();
    }

    /** Atualizar o navegador quando os arquivos mudam. */
    get recarga() {
        return this.dados.recarga !== false;
    }

    set recarga(ligada) {
        this.dados.recarga = ligada;
        this.gravar();
    }

    /** Onde os projetos novos são criados. */
    get pastaDosProjetos() {
        return this.dados.pastaDosProjetos;
    }

    set pastaDosProjetos(pasta) {
        this.dados.pastaDosProjetos = pasta;
        this.gravar();
    }

    /** O autor e a empresa (o começo do nome) do último projeto criado, para sugerir no próximo. */
    get autor() {
        return this.dados.autor ?? '';
    }

    get empresa() {
        return this.dados.empresa ?? '';
    }

    lembrarAutoria(autor, empresa) {
        Object.assign(this.dados, { autor, empresa });
        this.gravar();
    }

    /** Onde ficam os zips dos pacotes publicados sem Git. */
    get pastaDeZips() {
        return this.dados.pastaDeZips;
    }

    set pastaDeZips(pasta) {
        this.dados.pastaDeZips = pasta;
        this.gravar();
    }

    lembrarPasta(pasta) {
        this.dados.recentes = [pasta, ...this.recentes.filter((r) => r !== pasta)].slice(0, MAXIMO_RECENTES);
        this.gravar();
    }

    gravar() {
        fs.writeFileSync(this.caminho(), JSON.stringify(this.dados, null, 2));
    }
}

module.exports = { Preferencias };
