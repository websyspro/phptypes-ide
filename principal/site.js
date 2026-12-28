'use strict';

const fs = require('fs');
const path = require('path');
const { lerComposer } = require('./composer-json');
const { NOME, lerEnv, escreverEnv, ignorarEnv } = require('./env');
const { gravarActions } = require('./actions');
const { gerarChaves } = require('./chaves');
const { lerConfiguracao } = require('./execucao');
const { PACOTE_DOS_TIPOS, temTipos } = require('./projeto');

const HOSPEDAGENS = { hostinger: 65002, hostgator: 2222, outra: 22 };
const PHPS = ['8.5', '8.4', '8.3', '8.2', '8.1'];
/** A chave só serve para o GitHub publicar. No .env, ela iria parar no site. */
const CHAVE = 'SSH_PRIVATE_KEY';
const ENVS = ['.env.production', '.env', '.env.example'];

/** Como cada projeto vai para a hospedagem. Fica fora do projeto e cifrado, porque tem senhas. */
class Sites {
    /**
     * @param {() => string} caminho
     * @param {{ encryptString: (texto: string) => Buffer, decryptString: (dados: Buffer) => string, isEncryptionAvailable: () => boolean }} cofre o safeStorage
     */
    constructor(caminho, cofre) {
        Object.assign(this, { caminho, cofre });
    }

    get guardados() {
        return fs.existsSync(this.caminho()) ? JSON.parse(fs.readFileSync(this.caminho(), 'utf8')) : {};
    }

    /** @returns {?object} null se o projeto ainda não tem nada guardado */
    abrir(pasta) {
        const cifrado = this.guardados[pasta];
        if (cifrado === undefined) {
            return null;
        }
        try {
            return JSON.parse(this.cofre.decryptString(Buffer.from(cifrado, 'base64')));
        } catch {
            throw new Error('Não consegui abrir os dados guardados deste site. Eles só abrem no usuário do Windows que os salvou.');
        }
    }

    guardar(pasta, dados) {
        if (!this.cofre.isEncryptionAvailable()) {
            throw new Error('O Windows não deixou cifrar os dados. Nada foi salvo.');
        }
        const todos = { ...this.guardados, [pasta]: this.cofre.encryptString(JSON.stringify(dados)).toString('base64') };
        fs.writeFileSync(`${this.caminho()}.novo`, JSON.stringify(todos, null, 2));
        fs.renameSync(`${this.caminho()}.novo`, this.caminho());
    }

    /** O que a tela mostra. A chave privada não vai para ela. */
    ler(pasta) {
        const { privada, publica, enviouEnv, ...dados } = { ...this.comeco(pasta), ...this.abrir(pasta) };
        return { ...dados, phps: PHPS, temChave: privada !== undefined };
    }

    comeco(pasta) {
        const env = ENVS.find((nome) => fs.existsSync(path.join(pasta, nome)));
        return {
            hospedagem: 'hostinger', servidor: '', porta: HOSPEDAGENS.hostinger, usuario: '', pasta: '', endereco: '', php: '8.3',
            variaveis: env ? lerEnv(fs.readFileSync(path.join(pasta, env), 'utf8')) : [],
            veioDe: env ?? null,
            pronto: false,
        };
    }

    /** O par novo troca o antigo, que deixa de valer quando a chave pública sai do painel. */
    gerarChaves(pasta) {
        this.guardar(pasta, { ...this.comeco(pasta), ...this.abrir(pasta), ...gerarChaves(`phptypes-${path.basename(pasta).replace(/[^\w.-]+/g, '-')}`) });
    }

    /**
     * Guarda os dados e grava o arquivo do GitHub Actions.
     * @param {string} ramo o que, ao ser enviado, publica o site
     * @returns {Promise<string>} o arquivo gravado
     */
    async salvar(pasta, pedido, ramo) {
        const dados = conferir(pedido);
        const comTipos = await temTipos(pasta);
        const { dados: composer } = lerComposer(pasta);
        if (comTipos && !composer.require?.[PACOTE_DOS_TIPOS] && !composer['require-dev']?.[PACOTE_DOS_TIPOS]) {
            throw new Error(`O GitHub precisa do ${PACOTE_DOS_TIPOS} para gerar os .php. Instale em Pacotes do Composer, marcando "Só para desenvolvimento".`);
        }
        const publica = path.relative(pasta, lerConfiguracao(pasta).raiz).replaceAll('\\', '/');
        if (!/^[\w./-]*$/.test(publica) || !/^[\w./-]+$/.test(ramo)) {
            throw new Error('O nome da pasta pública e o do ramo do Git só podem ter letras sem acento, números, ponto, hífen e barra.');
        }
        const arquivo = gravarActions(pasta, { ramo, php: dados.php, site: dados.endereco, publica, comTipos });
        ignorarEnv(pasta);
        const { publica: chavePublica, privada, enviouEnv } = this.abrir(pasta) ?? {};
        this.guardar(pasta, { ...dados, ...(privada && { publica: chavePublica, privada }), enviouEnv, veioDe: null, pronto: true });
        return arquivo;
    }

    /** @returns {string} o valor de uma chave ou de um secret, para a área de transferência */
    valorDe(pasta, nome) {
        const dados = this.abrir(pasta) ?? {};
        const valores = { publica: dados.publica, ...secretsDe(dados) };
        if (!Object.hasOwn(valores, nome) || !valores[nome]) {
            throw new Error('Ainda não há o que copiar.');
        }
        return valores[nome];
    }

    /** @returns {Record<string, string>} o que o GitHub precisa saber para publicar */
    secrets(pasta) {
        const dados = this.abrir(pasta) ?? {};
        if (!dados.privada) {
            throw new Error('Falta gerar o certificado e pôr a chave pública no painel da hospedagem.');
        }
        const { ENV_FILE, ...outros } = secretsDe(dados);
        if (ENV_FILE === '' && !dados.enviouEnv) {
            return outros;
        }
        // Um secret não pode ficar vazio, e o antigo ainda valeria.
        return { ...outros, ENV_FILE: ENV_FILE || '# Sem variáveis\n' };
    }

    /** O GitHub já tem um ENV_FILE. */
    lembrarEnvio(pasta) {
        this.guardar(pasta, { ...this.abrir(pasta), enviouEnv: true });
    }
}

function secretsDe(dados) {
    return {
        [CHAVE]: dados.privada,
        SSH_HOST: dados.servidor,
        SSH_PORT: dados.porta && String(dados.porta),
        SSH_USER: dados.usuario,
        DEPLOY_PATH: dados.pasta,
        ENV_FILE: escreverEnv(dados.variaveis ?? []),
    };
}

/** @returns {object} os campos conferidos, sem espaços sobrando */
function conferir({ hospedagem, servidor, porta, usuario, pasta, endereco, php, variaveis }) {
    const regras = [
        [Object.hasOwn(HOSPEDAGENS, hospedagem), 'Escolha a hospedagem.'],
        [/^[a-z0-9][a-z0-9.:-]*$/i.test(servidor), 'O servidor é o IP ou o nome que aparece em Acesso SSH, sem ssh:// e sem a porta.'],
        [Number.isInteger(porta) && porta >= 1 && porta <= 65535, 'A porta precisa ser um número de 1 a 65535.'],
        [/^[a-z0-9_][\w.-]*$/i.test(usuario), 'Escreva o usuário do SSH, como u123456789.'],
        [PHPS.includes(php), 'Escolha a versão do PHP.'],
        [/^(https?:\/\/[\w-]+(\.[\w-]+)+(:\d+)?(\/[\w./-]*)?)?$/.test(endereco), 'Escreva o endereço do site como https://meusite.com.br'],
    ];
    const erro = regras.find(([certo]) => !certo)?.[1];
    if (erro) {
        throw new Error(erro);
    }
    return { hospedagem, servidor, porta, usuario, php, pasta: conferirPasta(pasta), endereco: endereco.replace(/\/+$/, ''), variaveis: conferirVariaveis(variaveis) };
}

/** A publicação apaga desta pasta o que não é do projeto: ela nunca pode ser a da conta inteira. */
function conferirPasta(texto) {
    const pasta = texto.replace(/^~\//, '').replace(/\/+$/, '');
    if (!/^\/?[\w.][\w.-]*(\/[\w.][\w.-]*)*$/.test(pasta) || pasta.split('/').some((p) => /^\.+$/.test(p)) || /^\/home\d*(\/[^/]+)?$/.test(pasta)) {
        throw new Error('Escreva a pasta do site como a hospedagem mostra, por exemplo: /home/u123456789/domains/meusite.com.br/public_html');
    }
    return pasta;
}

function conferirVariaveis(variaveis) {
    const nomes = new Set();
    return variaveis.filter(({ nome, valor }) => nome !== '' || valor !== '').map(({ nome, valor }) => {
        if (!NOME.test(nome)) {
            throw new Error(`O nome "${nome}" não serve no .env. Use letras sem acento, números e _, como DB_HOST.`);
        }
        if (nome === CHAVE) {
            throw new Error(`${CHAVE} é só do GitHub e não pode ir no .env do site.`);
        }
        if (nomes.has(nome)) {
            throw new Error(`${nome} aparece duas vezes na lista.`);
        }
        nomes.add(nome);
        return { nome, valor };
    });
}

module.exports = { Sites };
