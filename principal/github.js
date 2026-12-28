'use strict';

const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const API = 'https://api.github.com';
const LIMITE = 5 * 60_000; // dá tempo de entrar na conta do GitHub
/** O GitHub só aceita o secret fechado com a chave do repositório; o PHP já traz a libsodium, que faz isso. */
const FECHAR = '$p = json_decode(stream_get_contents(STDIN), true);'
    + 'echo json_encode(array_map(fn ($v) => base64_encode(sodium_crypto_box_seal($v, base64_decode($p["chave"]))), $p["valores"]));';

/** @returns {?string} empresa/projeto, se o endereço é do GitHub */
const repositorioDe = (origem) => /^(?:https:\/\/(?:[^/@]+@)?|git@|ssh:\/\/git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(origem ?? '')?.[1] ?? null;

/** Fala com um repositório do GitHub com o login que o Git já tem. O login não é guardado nem mostrado. */
class GitHub {
    /**
     * @param {typeof fetch} buscar
     * @param {string} git o git.exe
     */
    constructor(buscar, git, repositorio) {
        Object.assign(this, { buscar, git, repositorio });
    }

    /** O Git pode abrir a janela de entrar na conta. */
    async entrar() {
        const texto = await rodar(this.git, ['credential', 'fill'], `protocol=https\nhost=github.com\npath=${this.repositorio}.git\n\n`,
            { GIT_TERMINAL_PROMPT: '0' }).catch(() => '');
        this.senha = /^password=(.+)$/m.exec(texto)?.[1].trim();
        if (!this.senha) {
            throw new Error('O Git desta máquina ainda não entrou no GitHub. Envie o projeto uma vez pelo terminal, ou use os links de copiar.');
        }
    }

    /** @param {Record<string, string>} valores nome do secret => valor */
    async gravarSecrets(php, valores) {
        const { key, key_id: chave } = await (await this.pedir('GET', 'actions/secrets/public-key')).json();
        const fechados = await fechar(php, key, valores);
        for (const [nome, valor] of Object.entries(fechados)) {
            await this.pedir('PUT', `actions/secrets/${nome}`, { encrypted_value: valor, key_id: chave });
        }
    }

    /** Publica de novo sem um envio, quando só os secrets mudaram. */
    async publicarDeNovo(arquivo, ramo) {
        await this.pedir('POST', `actions/workflows/${arquivo}/dispatches`, { ref: ramo });
    }

    async pedir(metodo, caminho, corpo) {
        const resposta = await this.buscar(`${API}/repos/${this.repositorio}/${caminho}`, {
            method: metodo,
            redirect: 'error', // o login não segue para outro endereço
            headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.senha}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'PHPTypes' },
            ...(corpo && { body: JSON.stringify(corpo) }),
        }).catch(() => {
            throw new Error('Não consegui falar com o GitHub. Confira a internet e o endereço do repositório.');
        });
        if (!resposta.ok) {
            throw new Error(explicar(resposta.status, this.repositorio));
        }
        return resposta;
    }
}

function explicar(codigo, repositorio) {
    if (codigo === 401) {
        return 'O GitHub recusou o login do Git. Entre de novo na conta, ou use os links de copiar.';
    }
    return codigo === 403 || codigo === 404
        ? `O login do Git não tem permissão para configurar o Actions em ${repositorio}. Confira se é a conta certa, ou use os links de copiar.`
        : `O GitHub respondeu com o erro ${codigo}. Tente de novo daqui a pouco.`;
}

/** Os valores vão pela entrada do PHP: não aparecem na lista de programas do Windows. */
async function fechar(php, chave, valores) {
    const extensoes = path.join(path.dirname(php), 'ext');
    const saida = await rodar(php, ['-n', '-d', 'display_errors=stderr', '-d', `extension_dir=${extensoes}`, '-d', 'extension=sodium', '-r', FECHAR],
        JSON.stringify({ chave, valores })).catch(() => '');
    try {
        const fechados = JSON.parse(saida);
        if (Object.keys(valores).every((nome) => typeof fechados[nome] === 'string' && fechados[nome] !== '')) {
            return fechados;
        }
    } catch { /* o PHP não tem a sodium */ }
    throw new Error('Este PHP não tem a extensão sodium, que protege os secrets. Escolha outra versão do PHP, ou use os links de copiar.');
}

/** @returns {Promise<string>} o que o programa escreveu; a saída de erro não entra, porque pode ter senhas */
function rodar(programa, argumentos, entrada, ambiente = {}) {
    return new Promise((resolve, reject) => {
        const p = spawn(programa, argumentos, { cwd: os.tmpdir(), windowsHide: true, timeout: LIMITE, env: { ...process.env, ...ambiente }, stdio: ['pipe', 'pipe', 'ignore'] });
        let saida = '';
        p.stdout.setEncoding('utf8').on('data', (d) => { saida += d; });
        p.on('error', reject).on('close', (codigo) => (codigo === 0 ? resolve(saida) : reject(new Error(`código ${codigo}`))));
        p.stdin.on('error', () => {}); // o programa saiu antes de ler
        p.stdin.end(entrada);
    });
}

module.exports = { GitHub, repositorioDe, rodar };
