'use strict';

// Instala o Docker sem abrir o navegador. No Windows: o cliente oficial aqui e o motor em um Ubuntu do WSL 2.
// No Linux: o motor direto na máquina. Cada etapa é pulada quando já está feita, então dá para tentar de novo.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const CLIENTES = 'https://download.docker.com/win/static/stable/x86_64/';
/** O instalador oficial da Docker para Linux, o mesmo da documentação deles. */
const INSTALADOR = 'https://get.docker.com';
const DISTRO = 'Ubuntu';
/** Baixa o instalador inteiro antes de rodar: um download pela metade não é executado. */
const INSTALAR_MOTOR = `set -e; arquivo=$(mktemp); if command -v curl >/dev/null; then curl -fsSL ${INSTALADOR} -o "$arquivo"; else wget -qO "$arquivo" ${INSTALADOR}; fi; sh "$arquivo"; rm -f "$arquivo"`;

class Instalador {
    /**
     * @param {string} pasta onde o cliente do Windows fica
     * @param {(passo: { etapa: 'cliente'|'ubuntu'|'motor', texto: string }) => void} avisar o que está sendo feito
     */
    constructor(pasta, avisar, { rodar = executar, buscar = (url) => fetch(url), extrair = abrirZip, plataforma = process.platform, usuario = () => os.userInfo().username } = {}) {
        Object.assign(this, { pasta, avisar, rodar, buscar, extrair, plataforma, usuario });
    }

    /**
     * @param {boolean} temCliente já há um docker nesta máquina
     * @returns {Promise<'pronto'|'reiniciar'|'sair'>} "reiniciar" o Windows ou "sair" da sessão do Linux antes de usar
     */
    instalar(temCliente) {
        if (this.plataforma === 'win32') {
            return this.noWindows(temCliente);
        }
        if (this.plataforma === 'linux') {
            return this.noLinux();
        }
        throw new Error('A IDE instala o Docker só no Windows e no Linux.');
    }

    async noWindows(temCliente) {
        if (!temCliente) {
            await this.baixarCliente();
        }
        this.avisar({ etapa: 'ubuntu', texto: 'Verificando o WSL…' });
        if ((await this.rodar('wsl.exe', ['--status'])).codigo !== 0) {
            this.avisar({ etapa: 'ubuntu', texto: 'Instalando o WSL. Aceite o pedido do Windows…' });
            const { codigo } = await this.rodar('powershell.exe', ['-NoProfile', '-Command',
                "exit (Start-Process wsl.exe -ArgumentList '--install','--no-distribution' -Verb RunAs -Wait -PassThru).ExitCode"]);
            if (codigo !== 0) {
                throw new Error('O WSL não foi instalado. É preciso aceitar o pedido de administrador.');
            }
            return 'reiniciar'; // o WSL só funciona depois
        }
        if (!await this.temDistro()) {
            this.avisar({ etapa: 'ubuntu', texto: 'Instalando o Ubuntu no WSL…' });
            const feito = await this.rodar('wsl.exe', ['--install', '-d', DISTRO, '--no-launch']);
            if (!await this.temDistro()) { // as versões antigas só registram na primeira abertura
                await this.rodar('ubuntu.exe', ['install', '--root']);
            }
            if (!await this.temDistro()) {
                if (feito.codigo === 0) {
                    return 'reiniciar';
                }
                throw new Error(`O Ubuntu não foi instalado. ${ultimaLinha(feito.texto)}`);
            }
        }
        const noUbuntu = (comando) => this.rodar('wsl.exe', ['-d', DISTRO, '-u', 'root', '--exec', 'sh', '-c', comando]);
        if ((await noUbuntu('command -v dockerd')).codigo !== 0) {
            this.avisar({ etapa: 'motor', texto: 'Instalando o motor. Leva alguns minutos…' });
            const feito = await noUbuntu(INSTALAR_MOTOR);
            if (feito.codigo !== 0) {
                throw new Error(`O motor do Docker não foi instalado. ${ultimaLinha(feito.texto)}`);
            }
        }
        return 'pronto';
    }

    /** O cliente oficial, na versão mais nova publicada. */
    async baixarCliente() {
        this.avisar({ etapa: 'cliente', texto: 'Procurando a versão mais nova…' });
        const lista = await (await this.pedir(CLIENTES)).text();
        const versoes = [...lista.matchAll(/docker-(\d+\.\d+\.\d+)\.zip/g)].map(([, v]) => v);
        if (versoes.length === 0) {
            throw new Error('Não achei o Docker para baixar em download.docker.com.');
        }
        const versao = versoes.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
        const resposta = await this.pedir(`${CLIENTES}docker-${versao}.zip`);
        const total = Number(resposta.headers.get('content-length')) || 0;
        const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'phptypes-docker-cliente-'));
        try {
            const zip = path.join(temporaria, 'docker.zip');
            const arquivo = await fs.promises.open(zip, 'w');
            let feito = 0;
            let antes = -1;
            try {
                for await (const pedaco of resposta.body) {
                    await arquivo.write(pedaco);
                    feito += pedaco.length;
                    const parte = total > 0 ? Math.floor((feito / total) * 100) : 0;
                    parte !== antes && this.avisar({ etapa: 'cliente', texto: `Baixando o Docker ${versao}… ${(antes = parte)}%` });
                }
            } finally {
                await arquivo.close();
            }
            await this.extrair(zip, temporaria);
            fs.mkdirSync(this.pasta, { recursive: true });
            fs.copyFileSync(path.join(temporaria, 'docker', 'docker.exe'), path.join(this.pasta, 'docker.exe'));
        } finally {
            fs.rmSync(temporaria, { recursive: true, force: true });
        }
    }

    async pedir(url) {
        const resposta = await this.buscar(url).catch(() => null);
        if (!resposta?.ok) {
            throw new Error('Não consegui baixar o Docker. Confira a internet.');
        }
        return resposta;
    }

    async temDistro() {
        const { texto } = await this.rodar('wsl.exe', ['-l', '-q']);
        return texto.split(/\r?\n/).some((linha) => linha.trim() === DISTRO);
    }

    async noLinux() {
        this.avisar({ etapa: 'motor', texto: 'Instalando o Docker. Digite a sua senha…' });
        // o nome vai como argumento, e não dentro do comando
        const { codigo, texto } = await this.rodar('pkexec', ['sh', '-c', `${INSTALAR_MOTOR}; usermod -aG docker "$1"`, 'sh', this.usuario()]);
        if (codigo !== 0) {
            throw new Error(`O Docker não foi instalado. ${ultimaLinha(texto)}`);
        }
        return 'sair'; // o grupo "docker" só vale na próxima sessão
    }
}

const ultimaLinha = (texto) => texto.trim().split(/\r?\n/).at(-1) ?? '';

/** @returns {Promise<{ codigo: number, texto: string }>} */
function executar(programa, argumentos) {
    return new Promise((resolve) => {
        // sem WSL_UTF8 o wsl.exe responde em UTF-16
        execFile(programa, argumentos, { windowsHide: true, maxBuffer: 20 * 1024 * 1024, timeout: 30 * 60_000, env: { ...process.env, WSL_UTF8: '1' } },
            (erro, saida, erros) => resolve({ codigo: erro ? (Number(erro.code) || 1) : 0, texto: `${saida}${erros}`.replaceAll('\0', '') }));
    });
}

function abrirZip(zip, pasta) {
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    return new Promise((resolve, reject) => execFile(tar, ['-xf', zip, '-C', pasta], { windowsHide: true },
        (erro) => (erro ? reject(new Error('Não consegui abrir o arquivo baixado.')) : resolve())));
}

module.exports = { Instalador, DISTRO };
