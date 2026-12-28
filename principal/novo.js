'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { REPOSITORIO } = require('./publicar');
const { PACOTE_DOS_TIPOS, camposDoComposer, camposDoServidor, gravarTphpJson } = require('./projeto');

/** Cada tipo tem em modelos/ um começo para site, para API e para library, escritos no namespace App. */
const TIPOS = {
    php: { minima: '7.4', extensao: 'php', composer: {} },
    types: {
        minima: '8.1',
        extensao: 'tphp',
        composer: {
            'require-dev': { [PACOTE_DOS_TIPOS]: '^1.0' },
            scripts: { build: '@php vendor/bin/php-type --build' },
        },
    },
};
const COMECO = { project: 'public/index', api: 'public/index', library: 'src/Saudacao' };
const PASTA_MODELOS = path.join(__dirname, '..', 'modelos');
const RESERVADOS = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * @param {{ onde: string, tipo: 'php'|'types', nome: string, descricao: string, tipoComposer: 'project'|'library',
 *     namespace: string, autor: string, licenca: string, alvo: 'ui'|'api', porta: number, repositorio: string }} pedido repositorio: vazio para não usar o Git
 * @param {{ composer: import('./composer').Composer, php: { caminho: string, versao: string }, git: ?string, etapa: (texto: string) => void }} meios
 * @returns {Promise<?{ pasta: string, abrir: string }>} null se a pessoa cancelou
 */
async function criarProjeto(pedido, { composer, php, git, etapa }) {
    const { onde, tipo, nome, tipoComposer, repositorio } = pedido;
    const escolhido = Object.hasOwn(TIPOS, tipo) ? TIPOS[tipo] : null;
    if (!escolhido) {
        throw new Error('Escolha PHP Padrão ou PHP Types.');
    }
    const campos = camposDoComposer({ ...pedido, nome: nome || '?' });
    const nomeDaPasta = nome.split('/')[1];
    if (RESERVADOS.test(nomeDaPasta)) {
        throw new Error(`O Windows não aceita uma pasta com o nome ${nomeDaPasta}. Use outro.`);
    }
    const namespace = pedido.namespace.replace(/^\\+|\\+$/g, '');
    if (!/^[\p{L}_][\p{L}\p{N}_]*(\\[\p{L}_][\p{L}\p{N}_]*)*$/u.test(namespace)) {
        throw new Error('Escreva o namespace como: Websyspro\\MinhaLoja');
    }
    const ehSite = tipoComposer === 'project';
    const modelo = ehSite && pedido.alvo === 'api' ? 'api' : tipoComposer;
    const servidor = camposDoServidor({ porta: pedido.porta, ...(ehSite && { alvo: pedido.alvo }) });
    if (php.versao.localeCompare(escolhido.minima, 'en', { numeric: true }) < 0) {
        throw new Error(`Este tipo de projeto precisa do PHP ${escolhido.minima} ou mais novo.`);
    }
    if (repositorio && !REPOSITORIO.test(repositorio)) {
        throw new Error('Escreva o endereço do repositório como https://github.com/empresa/projeto.git, sem usuário nem senha.');
    }
    if (repositorio && !git) {
        throw new Error('O Git não está instalado nesta máquina. Deixe o repositório vazio ou baixe em git-scm.com.');
    }
    if (!path.isAbsolute(onde) || !fs.existsSync(onde)) {
        throw new Error(`A pasta não existe: ${onde}`);
    }
    const pasta = path.join(onde, nomeDaPasta);
    if (fs.existsSync(pasta)) {
        throw new Error(`Já existe uma pasta com esse nome: ${pasta}`);
    }

    if (composer.phar() === null) {
        etapa('Baixando o Composer…');
        await composer.baixar();
    }
    let terminou = false;
    try {
        copiarModelo(path.join(PASTA_MODELOS, `${tipo}-${modelo}`), pasta, namespace);
        gravarJson(path.join(pasta, 'composer.json'), {
            ...campos,
            require: { php: `>=${escolhido.minima}` },
            ...escolhido.composer,
            autoload: { 'psr-4': { [`${namespace}\\`]: 'src/' } },
        });
        fs.writeFileSync(path.join(pasta, '.gitignore'), '/vendor/\n.env\n.env.*\n!.env.example\n');
        gravarTphpJson(pasta, { servidor: { ...servidor, ...(ehSite && { pasta: 'public' }) } });
        etapa('Preparando o Composer…');
        terminou = await composer.mudar(php.caminho, pasta, ['install']);
        if (terminou && repositorio) {
            await rodarGit(git, pasta, ['init', '--quiet', '--initial-branch=main']);
            await rodarGit(git, pasta, ['remote', 'add', 'origin', repositorio]);
        }
    } catch (e) {
        terminou = false;
        throw e;
    } finally {
        if (!terminou) {
            // A pasta não existia antes: tudo nela é desta tentativa.
            await fs.promises.rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        }
    }
    return terminou ? { pasta, abrir: path.join(pasta, `${COMECO[modelo]}.${escolhido.extensao}`) } : null;
}

function copiarModelo(modelo, pasta, namespace) {
    fs.cpSync(modelo, pasta, { recursive: true, errorOnExist: true });
    for (const nome of fs.readdirSync(pasta, { recursive: true }).filter((n) => /\.t?php$/.test(n))) {
        const caminho = path.join(pasta, nome);
        fs.writeFileSync(caminho, fs.readFileSync(caminho, 'utf8').replace(/(?<=^(?:namespace|use) )App(?=[\\;])/gm, () => namespace));
    }
}

const gravarJson = (caminho, dados) => fs.writeFileSync(caminho, JSON.stringify(dados, null, 4) + '\n');

function rodarGit(git, pasta, argumentos) {
    return new Promise((resolve, reject) => {
        execFile(git, argumentos, { cwd: pasta, windowsHide: true, timeout: 20_000 }, (erro) => {
            erro ? reject(new Error('O Git não conseguiu preparar o repositório. O projeto não foi criado.')) : resolve();
        });
    });
}

module.exports = { criarProjeto };
