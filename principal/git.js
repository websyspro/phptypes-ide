'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { acharGit, explicarGit, semSenha, SEGREDO } = require('./publicar');
const { ehGerado } = require('./espelho');
const { decodificar } = require('./arquivos');
const { repositorioDe, rodar } = require('./github');

const DO_GITHUB = 'credential.https://github.com';
const CONFLITO = /^(?:DD|AA|.U|U.)/;

/** O Git da barra de ferramentas: o que mudou, commit, enviar e a conta de cada projeto. */
class Git {
    /**
     * @param {import('./publicar').Publicador} publicador é quem roda o git.exe
     * @param {(pasta: string, texto: string) => void} escrever
     */
    constructor(publicador, escrever) {
        Object.assign(this, { publicador, escrever });
    }

    /** O que a tela mostra. Não muda nada nem usa a internet. */
    async estado(pasta) {
        const { instalado, repositorio, dentroDeOutro = false, origem } = await this.publicador.situacaoDoGit(pasta);
        if (!repositorio) {
            return { instalado, repositorio, dentroDeOutro };
        }
        const [ramo, arquivos] = await Promise.all([this.ramo(pasta), this.arquivos(pasta)]);
        return { instalado, repositorio, origem, noGitHub: repositorioDe(origem), ramo, arquivos, paraEnviar: await this.paraEnviar(pasta, ramo) };
    }

    /** @returns {Promise<?string>} null fora de um ramo */
    async ramo(pasta) {
        const { codigo, saida } = await this.git(pasta, ['symbolic-ref', '--quiet', '--short', 'HEAD'], true);
        return codigo === 0 ? saida.trim() : null;
    }

    /** @returns {Promise<{ nome: string, tipo: 'novo'|'mudou'|'apagado'|'conflito' }[]>} sem os .php gerados */
    async arquivos(pasta) {
        const { saida } = await this.git(pasta, ['--no-optional-locks', 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']);
        return saida.split('\0').filter(Boolean)
            .map((l) => ({ nome: l.slice(3), tipo: tipoDe(l.slice(0, 2)) }))
            .filter(({ nome }) => !nome.endsWith('/') && !ehGerado(path.join(pasta, nome))); // com "/", é outro repositório
    }

    /** @returns {Promise<number>} commits que a origem ainda não tem, pelo que se sabe sem internet; um ramo novo conta ao menos 1 */
    async paraEnviar(pasta, ramo) {
        if (ramo === null || (await this.git(pasta, ['rev-parse', '--quiet', '--verify', 'HEAD'], true)).codigo !== 0) {
            return 0;
        }
        const la = `refs/remotes/origin/${ramo}`;
        const conhecido = (await this.git(pasta, ['rev-parse', '--quiet', '--verify', la], true)).codigo === 0;
        const { saida } = await this.git(pasta, ['rev-list', '--count', 'HEAD', '--not', ...(conhecido ? [la] : ['--remotes=origin'])]);
        return Math.max(Number(saida), conhecido ? 0 : 1);
    }

    /** O texto do último commit e o de agora. */
    async comparar(pasta, nome, ler) {
        const { tipo } = await this.conferido(pasta, nome);
        const caminho = path.join(pasta, nome);
        const agora = fs.existsSync(caminho) ? ler(caminho) : '';
        const { codigo, saida } = await this.git(pasta, ['show', `HEAD:${nome}`], true, 'latin1');
        const antes = Buffer.from(codigo === 0 ? saida : '', 'latin1');
        if (antes.includes(0)) {
            throw new Error('Este não é um arquivo de texto.');
        }
        return { tipo, antes: decodificar(antes).texto, agora };
    }

    /** Guarda só os arquivos escolhidos. */
    async commit(pasta, mensagem, nomes) {
        if (mensagem.trim() === '') {
            throw new Error('Escreva o que mudou.');
        }
        const mudaram = new Map((await this.arquivos(pasta)).map((a) => [a.nome, a]));
        const escolhidos = nomes.filter((nome) => mudaram.has(nome));
        if (escolhidos.length === 0) {
            throw new Error('Escolha ao menos um arquivo.');
        }
        if ([...mudaram.values()].some((a) => a.tipo === 'conflito') || await this.juntando(pasta)) {
            throw new Error('O Git está no meio de uma junção (merge). Termine pelo terminal e volte aqui.');
        }
        if (await this.ramo(pasta) === null) {
            throw new Error('O repositório não está em nenhum ramo. No terminal: git switch main');
        }
        const segredo = escolhidos.find((nome) => mudaram.get(nome).tipo !== 'apagado' && SEGREDO.test(path.posix.basename(nome)));
        if (segredo) {
            throw new Error(`${segredo} pode ter senhas e iria para o repositório. Desmarque o arquivo ou coloque no .gitignore.`);
        }
        const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'phptypes-commit-'));
        try {
            const lista = path.join(temporaria, 'arquivos'); // o Windows limita o tamanho do comando
            fs.writeFileSync(lista, escolhidos.join('\0'));
            const so = [`--pathspec-from-file=${lista}`, '--pathspec-file-nul'];
            await this.git(pasta, ['--literal-pathspecs', 'add', '--all', ...so]);
            await this.git(pasta, ['--literal-pathspecs', 'commit', '--quiet', '--only', '-m', mensagem.trim(), ...so]);
        } finally {
            fs.rmSync(temporaria, { recursive: true, force: true });
        }
    }

    async juntando(pasta) {
        return (await this.git(pasta, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'], true)).codigo === 0;
    }

    async enviar(pasta) {
        const ramo = await this.ramo(pasta);
        if (ramo === null) {
            throw new Error('O repositório não está em nenhum ramo. No terminal: git switch main');
        }
        await this.git(pasta, ['push', '--set-upstream', 'origin', `HEAD:refs/heads/${ramo}`]);
    }

    /** Volta o arquivo ao último commit. Um arquivo novo não tem para onde voltar: quem chama o manda para a Lixeira. */
    async desfazer(pasta, nome) {
        const { tipo } = await this.conferido(pasta, nome);
        const alvo = ['--', nome];
        await this.git(pasta, ['--literal-pathspecs', ...(tipo === 'novo' ? ['rm', '--cached', '--quiet', '--ignore-unmatch'] : ['restore', '--source=HEAD', '--staged', '--worktree']), ...alvo]);
    }

    /** Só vale um arquivo da lista de mudanças. */
    async conferido(pasta, nome) {
        const arquivo = (await this.arquivos(pasta)).find((a) => a.nome === nome);
        if (!arquivo) {
            throw new Error(`${nome} não tem mais mudanças.`);
        }
        return arquivo;
    }

    // A conta do GitHub. A senha nunca sai daqui: só o nome vai para a tela.

    /** @returns {Promise<?string>} a que o Git usaria para enviar; não abre a janela de entrar */
    async conta(pasta) {
        const { origem } = await this.publicador.situacaoDoGit(pasta);
        const repositorio = repositorioDe(origem);
        if (!repositorio || !origem.startsWith('https:')) {
            return null;
        }
        const texto = await rodar(acharGit(), ['-C', pasta, 'credential', 'fill'], `protocol=https\nhost=github.com\npath=${repositorio}.git\n\n`,
            { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }).catch(() => '');
        return /^username=(.+)$/m.exec(texto)?.[1].trim() ?? null;
    }

    /** As contas guardadas no Windows pelo Git, e se este projeto já escolheu uma. */
    async contas(pasta) {
        const texto = await rodar(acharGit(), ['credential-manager', 'github', 'list'], '').catch(() => '');
        return { contas: texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), escolhida: await this.contaEscolhida(pasta) };
    }

    async contaEscolhida(pasta) {
        const { codigo, saida } = await this.git(pasta, ['config', '--local', '--get', `${DO_GITHUB}.username`], true);
        return codigo === 0 ? saida.trim() : null;
    }

    /** Vale só para este projeto. @param {?string} conta null: volta à conta padrão do Git */
    async usarConta(pasta, conta) {
        if (conta !== null && !(await this.contas(pasta)).contas.includes(conta)) {
            throw new Error(`A conta ${conta} não está mais guardada no Windows. Entre nela de novo.`);
        }
        const daPessoa = (await this.git(pasta, ['config', '--local', '--get-all', `${DO_GITHUB}.helper`], true)).saida.split('\n').filter(Boolean);
        if (daPessoa.some((h) => h !== 'manager')) {
            throw new Error('Este projeto tem um login próprio no .git/config, e a IDE não mexe nele.');
        }
        for (const chave of ['helper', 'username']) {
            await this.git(pasta, ['config', '--local', '--unset-all', `${DO_GITHUB}.${chave}`], true);
        }
        if (conta !== null) {
            await this.git(pasta, ['config', '--local', '--add', `${DO_GITHUB}.helper`, '']); // esquece o login geral, como o do gh
            await this.git(pasta, ['config', '--local', '--add', `${DO_GITHUB}.helper`, 'manager']);
            await this.git(pasta, ['config', '--local', `${DO_GITHUB}.username`, conta]);
        }
    }

    /** A pessoa entra pelo navegador, na página do GitHub. */
    async entrar() {
        await rodar(acharGit(), ['credential-manager', 'github', 'login', '--browser'], '').catch(() => {
            throw new Error('A conta não foi adicionada. Tente de novo e termine de entrar no navegador.');
        });
    }

    async git(pasta, argumentos, aceitarErro = false, codificacao = 'utf8') {
        const r = await this.publicador.git(pasta, argumentos, true, {}, codificacao);
        if (r.codigo !== 0 && !aceitarErro) {
            this.escrever(pasta, semSenha(r.texto));
            throw new Error(explicarGit(r.texto));
        }
        return r;
    }
}

function tipoDe(sinais) {
    if (CONFLITO.test(sinais)) {
        return 'conflito';
    }
    return sinais.includes('D') ? 'apagado' : sinais === '??' || sinais[0] === 'A' ? 'novo' : 'mudou';
}

module.exports = { Git };
