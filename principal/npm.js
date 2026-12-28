'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Gerente } = require('./gerente');
const { acharNode, lerPacote, ambiente, encerrar, encerrarAgora } = require('./node');

const NOME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9_][a-z0-9._~-]*$/i;
/** Misturar dois gerentes no mesmo projeto deixa os pacotes diferentes do que o outro anotou. */
const OUTROS = { 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun' };
const ACHADOS = 20;

/** Os pacotes de um projeto TypeScript, com os mesmos métodos do Composer. */
class Npm extends Gerente {
    constructor(escrever) {
        super('npm', escrever, explicar);
    }

    /** O que o package.json pede e o que está em node_modules. */
    pacotes(pasta) {
        const temComposer = acharNode() !== null;
        const projeto = lerPacote(pasta);
        const de = (lista, dev) => Object.entries(lista ?? {}).map(([nome, pedido]) => {
            const p = NOME.test(nome) ? instalado(pasta, nome) : null;
            return { nome, pedido, dev, versao: p?.version ?? null, descricao: p?.description ?? '' };
        });
        return { temComposer, usa: projeto !== null, pacotes: [...de(projeto?.dependencies, false), ...de(projeto?.devDependencies, true)] };
    }

    /** @returns {boolean} o projeto pede pacotes, e nenhum foi instalado ainda */
    faltaInstalar(pasta) {
        return this.pacotes(pasta).pacotes.length > 0 && !fs.existsSync(path.join(pasta, 'node_modules'));
    }

    async novidades(node, pasta) {
        const [desatualizados, auditoria] = await Promise.all([
            this.consultar(node, pasta, ['outdated', '--json']),
            fs.existsSync(path.join(pasta, 'package-lock.json')) ? this.consultar(node, pasta, ['audit', '--json']) : {},
        ]);
        const novas = {};
        for (const [nome, { current, latest }] of Object.entries(desatualizados)) {
            if (current && /^\d+\.\d+/.test(latest) && current !== latest) {
                novas[nome] = { versao: latest, maior: current.split('.')[0] !== latest.split('.')[0] };
            }
        }
        const falhas = {};
        for (const [nome, { via = [], severity }] of Object.entries(auditoria.vulnerabilities ?? {})) {
            falhas[nome] = via.map((v) => (typeof v === 'string' ? { titulo: `Vem do pacote ${v}`, gravidade: severity, link: '' } : { titulo: v.title, gravidade: v.severity, link: v.url }));
        }
        return { novas, falhas };
    }

    async procurar(node, pasta, texto) {
        const achados = await this.consultar(node, pasta, ['search', '--json', `--searchlimit=${ACHADOS}`, '--', ...texto.trim().split(/\s+/)]);
        return (Array.isArray(achados) ? achados : []).filter((p) => NOME.test(p.name))
            .map((p) => ({ nome: p.name, descricao: p.description ?? '', downloads: 0, abandonado: false }));
    }

    instalarTudo(node, pasta) {
        return this.mudar(node, pasta, ['install']);
    }

    adicionar(node, pasta, nome, dev) {
        return this.mudar(node, pasta, ['install', dev ? '--save-dev' : '--save-prod', '--', conferir(nome)]);
    }

    remover(node, pasta, nome) {
        return this.mudar(node, pasta, ['uninstall', '--', conferir(nome)]);
    }

    async atualizar(node, pasta, nome, versao) {
        const antes = this.pacotes(pasta).pacotes.find((p) => p.nome === nome);
        if (!antes || !/^\d+\.\d+\.\d+[\w.+-]*$/.test(versao)) {
            throw new Error(`Não dá para atualizar ${nome} para ${versao}.`);
        }
        return this.mudar(node, pasta, ['install', antes.dev ? '--save-dev' : '--save-prod', '--', `${conferir(nome)}@^${versao}`]);
    }

    async mudar(node, pasta, argumentos) {
        const outro = Object.keys(OUTROS).find((arquivo) => fs.existsSync(path.join(pasta, arquivo)));
        if (outro) {
            throw new Error(`Este projeto usa o ${OUTROS[outro]}, e não o npm. Mude os pacotes pelo terminal, como em: ${OUTROS[outro]} install`);
        }
        return super.mudar(node, pasta, argumentos);
    }

    /** O "outdated" e o "audit" saem com erro quando acham algo; por isso vale o JSON, e não o código de saída. */
    async consultar(node, pasta, argumentos) {
        const { saida, texto } = await this.executar(node, pasta, argumentos, false);
        let dados;
        try {
            dados = JSON.parse(saida.trim() || '{}');
        } catch {
            throw new Error(explicar(texto));
        }
        if (dados.error) {
            throw new Error(explicar(`${dados.error.code} ${dados.error.summary} ${texto}`));
        }
        return dados;
    }

    argumentosDoScript(nome) {
        return ['run', '--', nome];
    }

    /** O npm vem junto com o Node.js. */
    abrir(node, pasta, argumentos) {
        const npm = path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js');
        if (!fs.existsSync(npm)) {
            throw new Error('O npm não foi encontrado junto do Node.js. Instale o Node.js de novo pelo site nodejs.org.');
        }
        const env = { ...ambiente(node), npm_config_update_notifier: 'false', npm_config_fund: 'false' };
        // A entrada fica aberta: alguns servidores param quando ela fecha.
        return spawn(node, [npm, ...argumentos], { cwd: pasta, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    }

    encerrar(processo) {
        encerrar(processo);
    }

    cancelarAgora() {
        if (this.mudanca) {
            this.mudanca.cancelado = true;
            encerrarAgora(this.mudanca);
        }
    }
}

function instalado(pasta, nome) {
    try {
        return lerPacote(path.join(pasta, 'node_modules', nome));
    } catch {
        return null; // ficou pela metade
    }
}

function conferir(nome) {
    if (!NOME.test(nome)) {
        throw new Error(`Nome de pacote inválido: ${nome}`);
    }
    return nome;
}

/** Os erros mais comuns do npm em uma frase; o texto completo fica em Saída. */
function explicar(texto) {
    const casos = [
        [/\bE404\b/, 'O npm não encontrou um dos pacotes.'],
        [/\bERESOLVE\b/, 'Esse pacote não combina com as versões dos outros. Veja os detalhes em Saída.'],
        [/\bETARGET\b/, 'Essa versão do pacote não existe. Veja os detalhes em Saída.'],
        [/\bEBADENGINE\b.*not compatible/i, 'Um pacote precisa de outra versão do Node.js. Veja os detalhes em Saída.'],
        [/\b(ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET)\b/, 'O npm não conseguiu acessar a internet.'],
        [/\b(EPERM|EBUSY)\b/, 'Um arquivo de node_modules está em uso. Pare o servidor do projeto e tente de novo.'],
    ];
    return casos.find(([padrao]) => padrao.test(texto))?.[1] ?? 'O npm não conseguiu terminar. Veja os detalhes em Saída.';
}

module.exports = { Npm };
