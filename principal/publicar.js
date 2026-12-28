'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { NOME, lerComposer, mudarComposer } = require('./composer-json');
const { gerarDist, arquivosDoPacote } = require('./dist');
const { DIST } = require('./espelho');

const VERSAO = /^(\d+)\.(\d+)\.(\d+)(?:-(?:alpha|beta|RC)\d*)?$/;
const REPOSITORIO = /^(?:https:\/\/[\w.-]+\/|git@[\w.-]+:)[\w.-]+(?:\/[\w.-]+)+$/;
/** Arquivos que costumam guardar senhas: nunca saem desta máquina pela IDE. */
const SEGREDO = /^(?:\.env(?!\.(?:example|dist|sample)$)(?:\..+)?|auth\.json|id_(?:rsa|dsa|ecdsa|ed25519)|.+\.(?:pem|key|pfx|p12))$/i;
const LIMITE = 5 * 60_000; // dá tempo de entrar na conta do GitHub

/** Publica o projeto aberto como pacote do Composer. */
class Publicador {
    /**
     * @param {import('./composer').Composer} composer
     * @param {typeof fetch} buscar
     * @param {(texto: string) => void} escrever
     * @param {(texto: string) => void} etapa
     */
    constructor(composer, buscar, escrever, etapa) {
        Object.assign(this, { composer, buscar, escrever, etapa });
    }

    /** O que a tela mostra antes de publicar. Não muda nada nem usa a internet. */
    async situacao(pasta, pastaDeZips) {
        const { dados } = lerComposer(pasta);
        const git = await this.situacaoDoGit(pasta);
        const nome = typeof dados.name === 'string' ? dados.name : '';
        const zips = versoesEmZip(pastaDeZips, nome);
        return {
            nome,
            descricao: dados.description ?? '',
            git: { ...git, ultima: maior(git.tags), proxima: proxima(maior(git.tags)) },
            zip: { pasta: pastaDeZips, ultima: maior(zips), proxima: proxima(maior(zips)) },
            avisos: Object.keys(dados.autoload?.['psr-4'] ?? {}).includes('App\\')
                ? ['As classes estão no namespace App\\, que quase todo projeto usa, e podem se misturar com as de quem instalar. Prefira um nome seu, como Minha\\Biblioteca\\.']
                : [],
        };
    }

    async situacaoDoGit(pasta) {
        const vazio = { instalado: acharGit() !== null, repositorio: false, origem: null, mudancas: [], tags: [] };
        if (!vazio.instalado) {
            return vazio;
        }
        const prefixo = await this.git(pasta, ['rev-parse', '--show-prefix'], true);
        if (prefixo.codigo !== 0) {
            if (/dubious ownership/.test(prefixo.texto)) {
                throw new Error(explicarGit(prefixo.texto));
            }
            return vazio;
        }
        if (prefixo.saida.trim() !== '') {
            return { ...vazio, dentroDeOutro: true };
        }
        const [origem, mudancas, tags] = await Promise.all([
            this.git(pasta, ['config', '--get', 'remote.origin.url'], true),
            this.mudancas(pasta),
            this.git(pasta, ['tag', '--list'], true),
        ]);
        return {
            ...vazio, repositorio: true, origem: origem.codigo === 0 ? semSenha(origem.saida.trim()) : null, mudancas, tags: tags.saida.split('\n').filter(Boolean),
        };
    }

    /** O ramo em que a pessoa está. Sem Git ou fora de um ramo, main. */
    async ramo(pasta) {
        const { codigo, saida } = acharGit() ? await this.git(pasta, ['symbolic-ref', '--short', 'HEAD'], true) : {};
        return codigo === 0 ? saida.trim() : 'main';
    }

    /** @returns {Promise<string[]>} arquivos que entrariam em um commit agora, sem os .php gerados */
    async mudancas(pasta) {
        const { saida } = await this.git(pasta, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']);
        return saida.split('\0').filter(Boolean).map((l) => l.slice(3)).filter((nome) => !ehGerado(pasta, nome));
    }

    /**
     * @param {{ destino: 'packagist'|'zip', nome: string, descricao: string, versao: string, repositorio?: string, pastaDeZips?: string }} pedido
     * @returns {Promise<{ erros?: object[], versao?: string, [chave: string]: any }>} erros: os que o tphp achou; nada foi publicado
     */
    async publicar(php, phpDoComposer, pasta, pedido) {
        const { destino, nome, versao } = pedido;
        const descricao = pedido.descricao.trim();
        if (!NOME.test(nome)) {
            throw new Error('O nome precisa ser como "empresa/pacote", em minúsculas e sem acentos.');
        }
        if (!VERSAO.test(versao)) {
            throw new Error('A versão precisa ter três números, como 1.0.0.');
        }
        if (descricao === '') {
            throw new Error('Escreva uma descrição curta do pacote.');
        }
        const { dados } = lerComposer(pasta);
        if (Object.keys(dados.autoload ?? {}).length === 0 && !dados.bin) {
            throw new Error('O composer.json não diz onde estão as classes. Acrescente, por exemplo: "autoload": { "psr-4": { "Minha\\\\Biblioteca\\\\": "src/" } }');
        }
        const conferido = destino === 'packagist'
            ? await this.conferirGit(pasta, pedido)
            : this.conferirZip(pasta, pedido);

        this.etapa('Compilando…');
        const { erros, mensagem, texto, pasta: dist } = await gerarDist(php, pasta);
        if (erros?.length > 0) {
            return { erros };
        }
        if (mensagem) {
            throw new Error(mensagem);
        }
        this.escrever(`\nPublicando ${nome} ${versao}\n${texto.replaceAll(pasta + path.sep, '')}`);
        [pasta, dist].forEach((p) => mudarComposer(p, { name: nome, description: descricao }));
        return destino === 'packagist'
            ? this.enviar(pasta, pedido, conferido)
            : this.empacotar(phpDoComposer, pasta, pedido, conferido);
    }

    // Packagist: ele lê as versões das tags do repositório.

    async conferirGit(pasta, { nome, versao, repositorio }) {
        const git = await this.situacaoDoGit(pasta);
        if (!git.instalado) {
            throw new Error('O Git não está instalado nesta máquina. Baixe em git-scm.com e abra a IDE de novo.');
        }
        if (git.dentroDeOutro) {
            throw new Error('Este projeto é uma subpasta de outro repositório. O Packagist precisa do composer.json na raiz do repositório.');
        }
        const novo = git.origem === null;
        if (novo && !REPOSITORIO.test(repositorio ?? '')) {
            throw new Error('Informe o endereço do repositório, como https://github.com/empresa/pacote.');
        }
        const origem = novo ? repositorio : git.origem;

        this.etapa('Conferindo o repositório e o Packagist…');
        const noPackagist = await this.noPackagist(nome);
        if (noPackagist?.fonte && mesmoRepositorio(noPackagist.fonte) !== mesmoRepositorio(origem)) {
            throw new Error(`Já existe um ${nome} no Packagist, em ${noPackagist.fonte}. Use outro nome.`);
        }
        const remoto = await this.git(novo ? os.tmpdir() : pasta, ['ls-remote', '--', novo ? repositorio : 'origin']);
        const refs = remoto.saida.split('\n').map((l) => l.split('\t')[1]).filter(Boolean);
        const tags = [...git.tags, ...refs.filter((r) => r.startsWith('refs/tags/') && !r.endsWith('^{}')).map((r) => r.slice(10))];
        if (tags.some((t) => semV(t) === versao)) {
            throw new Error(`A versão ${versao} já existe. A última é a ${maior(tags)}.`);
        }
        if (novo && refs.length > 0) {
            throw new Error('Esse repositório já tem arquivos. Crie um vazio, sem README, ou clone o que já existe e abra na IDE.');
        }
        if (!git.repositorio) {
            await this.git(pasta, ['init', '--quiet', '--initial-branch=main']);
        }
        const ramo = await this.git(pasta, ['symbolic-ref', '--quiet', '--short', 'HEAD'], true);
        if (ramo.codigo !== 0) {
            throw new Error('O repositório não está em nenhum ramo. No terminal: git switch main');
        }
        // Segue o jeito das versões que já existem: v1.0.0 ou 1.0.0.
        const ultima = tags.filter((t) => semV(t) === maior(tags))[0];
        return { novo, ramo: ramo.saida.trim(), tag: (ultima && !ultima.startsWith('v') ? '' : 'v') + versao, noPackagist };
    }

    async enviar(pasta, { nome, versao, repositorio }, { novo, ramo, tag, noPackagist }) {
        await this.ignorarVendor(pasta);
        const mudancas = await this.mudancas(pasta);
        const segredo = mudancas.find((m) => SEGREDO.test(path.posix.basename(m)) && fs.existsSync(path.join(pasta, m)));
        if (segredo) {
            throw new Error(`${segredo} pode ter senhas e iria para o repositório. Coloque no .gitignore e tente de novo.`);
        }

        if (novo) {
            await this.git(pasta, ['remote', 'add', 'origin', repositorio]);
        }
        this.etapa('Guardando as mudanças…');
        await this.guardar(pasta, `Versão ${versao}`);
        await this.git(pasta, ['tag', '-a', tag, '-m', `Versão ${versao}`, await this.commitDaDist(pasta, versao)]);
        this.etapa('Enviando para o repositório…');
        try {
            // Tudo ou nada: a versão não chega sem o código dela.
            await this.git(pasta, ['push', '--atomic', '--set-upstream', 'origin', `HEAD:refs/heads/${ramo}`, `refs/tags/${tag}`]);
        } catch (e) {
            await this.git(pasta, ['tag', '-d', tag], true); // senão a nova tentativa diria que a versão já existe
            throw e;
        }
        this.escrever(`Enviado: ${tag}\n`);
        return { destino: 'packagist', nome, versao, cadastrado: noPackagist === undefined ? null : noPackagist !== null };
    }

    /** Se o vendor já está no Git, foi a pessoa que quis. */
    async ignorarVendor(pasta) {
        const vendor = await this.git(pasta, ['check-ignore', '--quiet', 'vendor/x'], true);
        const vendorGuardado = await this.git(pasta, ['ls-files', '--', 'vendor']);
        if (vendor.codigo !== 0 && vendorGuardado.saida === '') {
            const caminho = path.join(pasta, '.gitignore');
            const antes = fs.existsSync(caminho) ? fs.readFileSync(caminho, 'utf8') : '';
            fs.writeFileSync(caminho, `${antes}${antes === '' || antes.endsWith('\n') ? '' : '\n'}/vendor/\n`);
        }
    }

    // O projeto, para o GitHub Actions mandar à hospedagem.

    /** Para antes de enviar de fora de um ramo, ou um arquivo com senhas, novo ou que já estava no Git. */
    async conferirProjeto(pasta) {
        if ((await this.git(pasta, ['symbolic-ref', '--quiet', 'HEAD'], true)).codigo !== 0) {
            throw new Error('O repositório não está em nenhum ramo. No terminal: git switch main');
        }
        const nomes = async (qual) => (await this.git(pasta, ['ls-files', '-z', ...qual])).saida.split('\0')
            .filter((nome) => SEGREDO.test(path.posix.basename(nome)) && fs.existsSync(path.join(pasta, nome)));
        const guardado = (await nomes(['--cached'])).find((nome) => path.posix.basename(nome).toLowerCase().startsWith('.env'));
        if (guardado) {
            throw new Error(`${guardado} já está no Git, e nada foi enviado. No terminal: git rm --cached "${guardado}". Se ele já foi para o GitHub, troque as senhas: elas continuam no histórico.`);
        }
        const [novo] = await nomes(['--others', '--exclude-standard']);
        if (novo) {
            throw new Error(`${novo} pode ter senhas e iria para o repositório. Coloque no .gitignore e tente de novo.`);
        }
    }

    /** @returns {Promise<boolean>} false se o GitHub já tinha tudo */
    async enviarProjeto(pasta, ramo) {
        this.etapa('Guardando as mudanças…');
        await this.guardar(pasta, 'Publica o projeto');
        const atual = (await this.git(pasta, ['rev-parse', 'HEAD'])).saida.trim();
        const noGitHub = (await this.git(pasta, ['ls-remote', 'origin', `refs/heads/${ramo}`])).saida.split('\t')[0];
        if (atual === noGitHub) {
            return false;
        }
        this.etapa('Enviando para o GitHub…');
        await this.git(pasta, ['push', '--set-upstream', 'origin', `HEAD:refs/heads/${ramo}`]);
        return true;
    }

    /** O ramo leva só o que a pessoa escreveu: os .php gerados saem do Git, mas continuam na pasta. */
    async guardar(pasta, mensagem) {
        await this.git(pasta, ['add', '--all']);
        const { saida } = await this.git(pasta, ['ls-files', '-z']);
        const gerados = saida.split('\0').filter((nome) => ehGerado(pasta, nome));
        for (let i = 0; i < gerados.length; i += 100) { // o Windows limita o tamanho do comando
            await this.git(pasta, ['--literal-pathspecs', 'rm', '--cached', '--quiet', '--', ...gerados.slice(i, i + 100)]);
        }
        const igual = await this.git(pasta, ['diff', '--cached', '--quiet'], true);
        if (igual.codigo !== 0) {
            await this.git(pasta, ['commit', '--quiet', '-m', mensagem]);
        }
    }

    /**
     * O commit que a tag marca: tem só a dist, porque é dele que o Composer instala. Fica fora do ramo.
     * @returns {Promise<string>}
     */
    async commitDaDist(pasta, versao) {
        const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'phptypes-tag-'));
        try {
            const copia = path.join(temporaria, 'pacote');
            copiarDist(pasta, copia);
            const repositorio = (await this.git(pasta, ['rev-parse', '--absolute-git-dir'])).saida.trim();
            // Um índice só para isto: o da pessoa não muda.
            const naCopia = async (...argumentos) => (await this.git(copia, [`--git-dir=${repositorio}`, '--work-tree=.', ...argumentos], false,
                { GIT_INDEX_FILE: path.join(temporaria, 'indice') })).saida.trim();
            await naCopia('add', '--all', '--force');
            return await naCopia('commit-tree', await naCopia('write-tree'), '-p', 'HEAD', '-m', `Versão ${versao}, pronta para instalar`);
        } finally {
            await fs.promises.rm(temporaria, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        }
    }

    /** @returns {Promise<?{ fonte: ?string }|undefined>} null: não existe; undefined: não deu para saber */
    async noPackagist(nome) {
        const resposta = await this.buscar(`https://repo.packagist.org/p2/${nome}.json`).catch(() => null);
        if (resposta?.status === 404) {
            return null;
        }
        const dados = resposta?.ok ? await resposta.json().catch(() => null) : null;
        return dados ? { fonte: dados.packages?.[nome]?.[0]?.source?.url ?? null } : undefined;
    }

    async git(pasta, argumentos, aceitarErro = false, ambiente = {}) {
        const resultado = await new Promise((resolve) => {
            // Caminho completo e -C: um git.exe posto dentro do projeto nunca é executado.
            execFile(acharGit(), ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-C', pasta, ...argumentos], {
                cwd: os.tmpdir(), windowsHide: true, timeout: LIMITE, maxBuffer: 50_000_000,
                env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', LANGUAGE: 'en', ...ambiente },
            }, (erro, saida, erros) => resolve({ codigo: erro ? 1 : 0, saida, texto: saida + erros }));
        });
        if (resultado.codigo !== 0 && !aceitarErro) {
            this.escrever(semSenha(resultado.texto));
            throw new Error(explicarGit(resultado.texto));
        }
        return resultado;
    }

    // Pasta de pacotes: um zip por versão, que o Composer lê como repositório "artifact".

    conferirZip(pasta, { nome, versao, pastaDeZips }) {
        if (!path.isAbsolute(pastaDeZips ?? '')) {
            throw new Error('Escolha a pasta dos pacotes.');
        }
        const relativo = path.relative(pasta, pastaDeZips);
        if (relativo === '' || (!relativo.startsWith('..') && !path.isAbsolute(relativo))) {
            throw new Error('Escolha uma pasta de pacotes fora do projeto.');
        }
        const arquivo = path.join(pastaDeZips, `${nome.replace('/', '-')}-${versao}.zip`);
        if (fs.existsSync(arquivo)) {
            throw new Error(`A versão ${versao} já existe nessa pasta. A última é a ${maior(versoesEmZip(pastaDeZips, nome))}.`);
        }
        return arquivo;
    }

    async empacotar(php, pasta, { nome, versao, pastaDeZips }, arquivo) {
        this.etapa('Criando o zip…');
        const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'phptypes-pacote-'));
        try {
            // Em uma cópia: aqui o composer.json precisa ter a versão; no projeto, ela atrapalharia o Packagist.
            const copia = path.join(temporaria, 'pacote');
            copiarDist(pasta, copia);
            mudarComposer(copia, { version: versao });
            const { codigo, texto } = await this.composer.executar(php, copia, [
                '--no-plugins', '--no-scripts', 'archive', '--format=zip', `--dir=${temporaria}`, '--file=pronto',
            ], false);
            const pronto = path.join(temporaria, 'pronto.zip');
            if (codigo !== 0 || !fs.existsSync(pronto)) {
                this.escrever(texto);
                throw new Error('O Composer não conseguiu criar o zip. Veja os detalhes em Saída.');
            }
            fs.mkdirSync(pastaDeZips, { recursive: true });
            fs.copyFileSync(pronto, arquivo, fs.constants.COPYFILE_EXCL);
        } finally {
            await fs.promises.rm(temporaria, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        }
        this.escrever(`Criado: ${arquivo}\n`);
        return { destino: 'zip', nome, versao, arquivo, pastaDeZips };
    }
}

function copiarDist(pasta, copia) {
    for (const nome of arquivosDoPacote(pasta)) {
        fs.mkdirSync(path.dirname(path.join(copia, nome)), { recursive: true });
        fs.copyFileSync(path.join(pasta, DIST, nome), path.join(copia, nome));
    }
}

/** Um .php que saiu do .tphp ao lado. */
const ehGerado = (pasta, nome) => /\.php$/i.test(nome) && fs.existsSync(path.join(pasta, nome.replace(/php$/i, 'tphp')));

function acharGit() {
    const nome = process.platform === 'win32' ? 'git.exe' : 'git';
    return (process.env.PATH ?? '').split(path.delimiter).map((p) => p.replace(/^"|"$/g, ''))
        .filter((p) => path.isAbsolute(p)).map((p) => path.join(p, nome)).find((c) => fs.existsSync(c)) ?? null;
}

function versoesEmZip(pasta, nome) {
    const inicio = `${nome.replace('/', '-')}-`;
    return nome === '' || !fs.existsSync(pasta) ? [] : fs.readdirSync(pasta)
        .filter((f) => f.startsWith(inicio) && f.endsWith('.zip')).map((f) => f.slice(inicio.length, -4));
}

const semV = (tag) => tag.replace(/^v(?=\d)/, '');

/** @returns {?string} a maior versão, sem o "v" */
function maior(tags) {
    const numeros = (v) => VERSAO.exec(v).slice(1, 4).map(Number);
    return tags.map(semV).filter((v) => VERSAO.test(v)).sort((a, b) => {
        const [x, y] = [numeros(a), numeros(b)];
        // 1.0.0-beta vem antes de 1.0.0
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || b.includes('-') - a.includes('-') || a.localeCompare(b, 'en', { numeric: true });
    }).pop() ?? null;
}

function proxima(ultima) {
    if (ultima === null) {
        return '1.0.0';
    }
    const [, a, b, c] = VERSAO.exec(ultima);
    return ultima.includes('-') ? `${a}.${b}.${c}` : `${a}.${b}.${Number(c) + 1}`;
}

const semSenha = (texto) => texto.replace(/(https?:\/\/)[^/@\s]+@/g, '$1');
const mesmoRepositorio = (url) => semSenha(url).toLowerCase().replace(/^git@([^:]+):/, 'https://$1/').replace(/^ssh:\/\/git@/, 'https://').replace(/(?:\.git)?\/?$/, '');

function explicarGit(texto) {
    const casos = [
        [/Please tell me who you are|unable to auto-detect email/, 'O Git ainda não sabe quem você é. No terminal: git config --global user.name "Seu nome" e git config --global user.email "seu@email"'],
        [/dubious ownership/, 'O Git não confia nesta pasta, porque ela é de outro usuário do Windows. Veja no terminal, com git status, como liberar.'],
        [/non-fast-forward|fetch first|\[rejected\]/, 'O repositório tem mudanças que não estão aqui. No terminal: git pull. Depois publique de novo.'],
        [/Repository not found|does not appear to be a git repository|not found/i, 'O repositório não foi encontrado, ou a sua conta não tem acesso a ele.'],
        [/Authentication failed|could not read Username|Permission denied|403/i, 'O repositório recusou a sua conta. Entre com uma conta que possa enviar para ele.'],
        [/Could not resolve host|unable to access|Connection (?:timed out|refused)/i, 'Não consegui chegar ao repositório. Confira a internet.'],
    ];
    return casos.find(([padrao]) => padrao.test(texto))?.[1] ?? 'O Git não conseguiu terminar. Veja os detalhes em Saída.';
}

module.exports = { Publicador, acharGit, REPOSITORIO };
