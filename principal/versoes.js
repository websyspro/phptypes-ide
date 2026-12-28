'use strict';

const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { execFile } = require('child_process');
const { versaoDe } = require('./php');

const SITE = 'https://downloads.php.net/~windows/releases/';
/** Sem "thread safe": é a indicada para o php -S e para a linha de comando. */
const PACOTE = /^nts-v[cs]\d+-x64$/;
const ARQUIVO = /^php-\d+\.\d+\.\d+-nts-Win32-v[cs]\d+-x64\.zip$/;
const TAMANHO_MAXIMO = 300_000_000;
/** gd2 é o nome da gd até o PHP 7.4. */
const EXTENSOES = [
    'curl', 'fileinfo', 'gd', 'gd2', 'intl', 'mbstring', 'exif', 'mysqli', 'openssl', 'pdo_mysql', 'pdo_sqlite', 'sqlite3', 'zip',
];
const PROVISORIA = '.baixando-';

/** Baixa versões do PHP do site oficial, só no Windows. */
class Versoes {
    /**
     * @param {string} pasta onde cada versão ganha a sua pasta
     * @param {typeof fetch} buscar
     */
    constructor(pasta, buscar) {
        this.pasta = pasta;
        this.buscar = buscar;
        this.cancelador = null;
    }

    /** @returns {Promise<{ versao: string, tamanho: string }[]>} a mais nova de cada linha, da maior para a menor */
    async disponiveis() {
        const resposta = await this.pedir(SITE + 'releases.json');
        this.pacotes = new Map();
        for (const linha of Object.values(await resposta.json())) {
            const zip = Object.entries(linha).find(([nome]) => PACOTE.test(nome))?.[1].zip;
            if (zip && ARQUIVO.test(zip.path) && /^[0-9a-f]{64}$/i.test(zip.sha256) && /^\d+\.\d+\.\d+$/.test(linha.version)) {
                this.pacotes.set(linha.version, zip);
            }
        }
        return [...this.pacotes]
            .map(([versao, zip]) => ({ versao, tamanho: zip.size }))
            .sort((a, b) => b.versao.localeCompare(a.versao, 'en', { numeric: true }));
    }

    /**
     * @param {string} versao uma das disponíveis
     * @param {(porcentagem: number) => void} aoAvancar
     * @returns {Promise<?string>} o php.exe, ou null se a pessoa cancelou
     */
    async baixar(versao, aoAvancar) {
        const pacote = this.pacotes?.get(versao);
        if (!pacote) {
            throw new Error(`O PHP ${versao} não está na lista do site.`);
        }
        if (this.cancelador) {
            throw new Error('Já há um download em andamento.');
        }
        const destino = path.join(this.pasta, versao);
        if (fs.existsSync(destino)) {
            throw new Error(`A pasta já existe: ${destino}`);
        }

        this.cancelador = new AbortController();
        const { signal } = this.cancelador;
        fs.mkdirSync(this.pasta, { recursive: true });
        this.limpar();
        const provisoria = fs.mkdtempSync(path.join(this.pasta, PROVISORIA));
        try {
            const zip = path.join(provisoria, 'php.zip');
            const soma = await this.gravar(SITE + pacote.path, zip, signal, aoAvancar);
            if (soma !== pacote.sha256.toLowerCase()) {
                throw new Error('O arquivo baixado não confere com o do site oficial. Nada foi instalado; tente de novo.');
            }

            const pronta = path.join(provisoria, 'php');
            fs.mkdirSync(pronta);
            await extrair(zip, pronta);
            configurar(pronta);
            if (await versaoDe(path.join(pronta, 'php.exe')) !== versao) {
                throw new Error(
                    `O PHP ${versao} foi baixado, mas não abre nesta máquina. Instale o "Visual C++ Redistributable" x64, da Microsoft, e tente de novo.`,
                );
            }
            if (signal.aborted) {
                return null;
            }
            await renomear(pronta, destino);
            return path.join(destino, 'php.exe');
        } catch (e) {
            if (signal.aborted) {
                return null;
            }
            throw e;
        } finally {
            this.cancelador = null;
            this.limpar();
        }
    }

    cancelar() {
        this.cancelador?.abort();
    }

    async gravar(endereco, arquivo, signal, aoAvancar) {
        const resposta = await this.pedir(endereco, signal);
        const total = Number(resposta.headers.get('content-length'));
        const soma = createHash('sha256');
        const saida = await fs.promises.open(arquivo, 'wx');
        let recebido = 0;
        let ultima = -1;
        try {
            for await (const parte of resposta.body) {
                signal.throwIfAborted();
                recebido += parte.length;
                if (recebido > TAMANHO_MAXIMO) {
                    throw new Error('O arquivo do site é maior do que o esperado.');
                }
                soma.update(parte);
                await saida.write(parte);
                const porcentagem = total ? Math.floor(recebido / total * 100) : 0;
                if (porcentagem !== ultima) {
                    aoAvancar(ultima = porcentagem);
                }
            }
        } catch (e) {
            throw /net::|terminated|network/i.test(e.message) ? new Error('A conexão caiu durante o download. Tente de novo.') : e;
        } finally {
            await saida.close();
        }
        return soma.digest('hex');
    }

    async pedir(endereco, signal) {
        let resposta;
        try {
            resposta = await this.buscar(endereco, { signal });
        } catch (e) {
            throw signal?.aborted ? e : new Error('Não consegui acessar o site do PHP. Confira a internet.');
        }
        if (!resposta.ok) {
            throw new Error(`O site do PHP respondeu com erro ${resposta.status}.`);
        }
        return resposta;
    }

    /** Apaga downloads que ficaram pela metade. */
    limpar() {
        for (const nome of fs.readdirSync(this.pasta).filter((n) => n.startsWith(PROVISORIA))) {
            try {
                fs.rmSync(path.join(this.pasta, nome), { recursive: true, force: true, maxRetries: 3 });
            } catch { /* em uso: fica para a próxima vez */ }
        }
    }
}

/** O tar do Windows 10 em diante abre .zip; o caminho completo evita outro "tar" do PATH. */
function extrair(zip, pasta) {
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    return new Promise((resolve, reject) => {
        execFile(tar, ['-xf', zip, '-C', pasta], { windowsHide: true }, (erro) => {
            erro ? reject(new Error(`Não consegui abrir o arquivo baixado: ${erro.message}`)) : resolve();
        });
    });
}

/** Cria o php.ini de desenvolvimento, já com as extensões mais usadas. */
function configurar(pasta) {
    let ini = fs.readFileSync(path.join(pasta, 'php.ini-development'), 'latin1');
    const ligadas = EXTENSOES.filter((e) => fs.existsSync(path.join(pasta, 'ext', `php_${e}.dll`)));
    ini = ini.replace(/^;extension=(\w+)/gm, (linha, nome) => (ligadas.includes(nome) ? `extension=${nome}` : linha));
    // Relativo ao php.exe: com o caminho completo, o PHP não acha as extensões se houver acento na pasta do usuário.
    const cabecalho = '; Criado pela IDE PHPTypes a partir do php.ini-development.\r\nextension_dir = "ext"\r\n\r\n';
    fs.writeFileSync(path.join(pasta, 'php.ini'), cabecalho + ini, 'latin1');
}

/** O antivírus pode segurar os arquivos recém-extraídos por alguns instantes. */
async function renomear(de, para) {
    for (let tentativa = 1; ; tentativa++) {
        try {
            return fs.renameSync(de, para);
        } catch (e) {
            if (tentativa === 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) {
                throw e;
            }
            await new Promise((r) => setTimeout(r, 250));
        }
    }
}

module.exports = { Versoes };
