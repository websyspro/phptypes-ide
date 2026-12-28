'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const readline = require('readline');
const { execFile, spawn } = require('child_process');
const { createHash } = require('crypto');
const { shell } = require('electron');
const { espelhoDe, geradoDe, temTphp, sincronizar, comOriginais } = require('./espelho');
const { Recarga, DO_SITE } = require('./recarga');
const { PASTA_TPHP } = require('./tphp');

const ROTEADOR = path.join(__dirname, 'roteador.php'); // executa o PHP dos .html
const PORTA_PADRAO = 8000;
const MUITOS = 10; // a partir daqui, compilar a pasta toda é mais rápido
const CONEXAO = /^\[[^\]]+\] \S+:\d+ (Accepted|Closing|Closed without sending a request.*)$/;

/** O F5: compila os .tphp, sobe o "php -S" e mostra a página, que se atualiza quando os arquivos mudam. */
class Execucao {
    /** @param {(porta: number) => ?string} quemUsa o outro projeto da janela que usa a porta */
    constructor(avisar, quemUsa) {
        this.quemUsa = quemUsa;
        this.avisar = avisar;
        this.processo = null;
        this.endereco = null;
        this.recarga = new Recarga();
        this.salvos = new Set(); // gravados pela IDE, ainda não avisados pelo disco
        this.errosDaRecarga = new Map(); // .tphp => erros
        this.fila = Promise.resolve();
    }

    /**
     * @param {{ doTphp: object, daPagina: object }} phps podem ser diferentes: a página pode usar um PHP antigo
     * @param {{ ativo?: string, ignorarTipos?: boolean }} opcoes ativo: arquivo aberto na tela
     * @returns {Promise<{ ok: boolean, erros?: object[], semPhp?: boolean, mensagem?: string }>}
     */
    async rodar({ doTphp, daPagina }, pasta, { ativo, ignorarTipos = false } = {}) {
        const { porta, raiz: doProjeto, ehApi } = lerConfiguracao(pasta);

        this.escrever('Compilando…\n');
        const compilacao = await preparar(doTphp.caminho, pasta, ignorarTipos);
        if (compilacao.semPhp) {
            return { ok: false, semPhp: true };
        }
        this.escrever(compilacao.texto.replaceAll(pasta + path.sep, ''));
        if (compilacao.codigo !== 0) {
            return { ok: false, erros: compilacao.erros, mensagem: compilacao.texto.trim() };
        }

        const { onde } = compilacao;
        const raiz = path.join(onde, path.relative(pasta, doProjeto));
        if (this.processo && this.raiz !== raiz) {
            await this.parar(); // o projeto ganhou ou perdeu os .tphp
        }
        if (this.processo === null) {
            if (await responde(porta)) {
                const outro = this.quemUsa(porta);
                return {
                    ok: false,
                    mensagem: `A porta ${porta} já está em uso${outro ? ` pelo projeto ${outro}. Pare o servidor dele` : '. Feche o outro programa'} ou mude a porta em Configurações do projeto.`,
                };
            }
            await this.subir(daPagina.caminho, raiz, porta, pasta);
        }
        this.sessao = { php: doTphp.caminho, pasta, ignorarTipos, comEspelho: onde !== pasta, ehApi };
        this.recarga.comPagina = !ehApi;
        this.mostrarGerados(pasta, compilacao.gerados);
        this.errosDaRecarga.clear();
        this.recarga.recarregar(); // as páginas já abertas
        this.pagina = paginaDe(raiz, doProjeto, ativo);
        if (ehApi) {
            this.escrever(`A API está em ${this.endereco}\n`);
        } else {
            this.mostrarPagina();
        }
        return { ok: true };
    }

    salvou(caminho) {
        if (this.processo) {
            this.salvos.add(caminho.toLowerCase());
        }
    }

    ligarRecarga(ligada) {
        this.errosDaRecarga.clear();
        this.recarga.ligar(ligada);
    }

    /** Com o servidor ligado: compila os .tphp que mudaram e atualiza o navegador. Uma leva por vez. */
    mudou(mudancas) {
        if (this.processo && this.sessao && (this.recarga.ligada || this.sessao.comEspelho)) {
            this.fila = this.fila.then(() => this.atualizar(mudancas)).catch((e) => this.escrever(`Hot reload: ${e.message}\n`));
        }
    }

    /** O Composer mexeu no vendor, que o vigia não acompanha. */
    async mudouVendor() {
        if (this.sessao?.comEspelho) {
            await sincronizar(this.sessao.pasta);
        }
    }

    async atualizar(mudancas) {
        const { sessao } = this;
        if (!sessao) {
            return; // parou enquanto esperava a vez
        }
        const semGerado = sessao.comEspelho ? await sincronizar(sessao.pasta, { comVendor: false }) : [];
        if (!this.recarga.ligada) {
            return;
        }
        const doTphp = mudancas.filter((m) => /\.tphp$/i.test(m.caminho));
        const doSite = mudancas.map((m) => m.caminho).filter((c) => {
            const daIde = this.salvos.delete(c.toLowerCase());
            const gerado = /\.php$/i.test(c) && fs.existsSync(c.replace(/php$/i, 'tphp'));
            return DO_SITE.test(c) && !gerado && (daIde || !this.recarga.foiOSite(c));
        });
        if (doTphp.length === 0 && doSite.length === 0 && semGerado.length === 0) {
            return;
        }
        if (doTphp.length > 0 && !sessao.comEspelho) {
            this.escrever('O projeto agora tem .tphp. Aperte F5 para ele rodar com os .php gerados.\n');
            return;
        }

        const compilar = [...new Set([...doTphp.filter((m) => m.existe).map((m) => m.caminho), ...semGerado])];
        doTphp.forEach((m) => this.errosDaRecarga.delete(m.caminho));
        for (const arquivo of compilar.length > MUITOS ? [null] : compilar) {
            await this.recompilar(sessao, arquivo);
        }
        if (this.sessao !== sessao || !this.processo || !this.recarga.ligada) {
            return; // parou, ou outro F5 já cuidou de tudo
        }
        const erros = [...this.errosDaRecarga.values()].flat();
        if (sessao.ehApi) {
            this.escrever(`${new Date().toLocaleTimeString('pt-BR')} ${erros.length > 0
                ? 'Há erros: a API continua com a versão anterior.' : 'A API já usa as mudanças.'}\n`);
        }
        if (erros.length > 0) {
            this.recarga.mostrarErros(erros);
        } else {
            const soEstilos = compilar.length === 0 && doTphp.length === 0 && doSite.every((c) => /\.css$/i.test(c));
            this.recarga.recarregar(soEstilos ? doSite.map((c) => path.basename(c)) : []);
        }
    }

    /** @param {?string} arquivo null para a pasta toda */
    async recompilar({ php, pasta, ignorarTipos }, arquivo) {
        const { codigo, texto, erros, gerados } = await compilar(php, pasta, ignorarTipos, { arquivo, saida: espelhoDe(pasta) });
        this.escrever(texto.replaceAll(pasta + path.sep, ''));
        if (arquivo === null) {
            this.errosDaRecarga.clear();
        }
        this.mostrarGerados(pasta, gerados);
        if (codigo !== 0) {
            const relativo = (c) => path.relative(pasta, c).replaceAll('\\', '/');
            this.errosDaRecarga.set(arquivo ?? pasta, erros.length > 0
                ? erros.map((e) => ({ ...e, arquivo: relativo(e.arquivo) }))
                : [{ arquivo: relativo(arquivo ?? pasta), linha: 1, mensagem: texto.trim() || 'O tphp não respondeu.' }]);
        }
    }

    /** Se algum estiver aberto em uma aba, ela se atualiza. */
    mostrarGerados(pasta, tphps) {
        this.avisar('mudou-no-disco', tphps.map((c) => ({ caminho: geradoDe(pasta, path.resolve(c)), estrutura: false, existe: true })));
    }

    async subir(php, raiz, porta, pasta) {
        const interna = await portaLivre();
        // Duas cópias da mesma versão do PHP, em pastas diferentes, não podem dividir a memória do opcache no Windows.
        const memoria = createHash('sha256').update(php.toLowerCase()).digest('hex').slice(0, 16);
        const processo = spawn(php, ['-d', `opcache.cache_id=${memoria}`, '-S', `localhost:${interna}`, '-t', raiz, ROTEADOR], { cwd: PASTA_TPHP, windowsHide: true });
        this.processo = processo;
        this.raiz = raiz;
        this.endereco = `http://localhost:${porta}`;
        const escrever = (d) => this.escrever(comOriginais(d.toString(), pasta).replaceAll(`localhost:${interna}`, `localhost:${porta}`));
        processo.stdout.on('data', escrever);
        // O php -S registra os acessos por aqui, com linhas de conexão que não interessam.
        readline.createInterface({ input: processo.stderr }).on('line', (linha) => {
            if (!CONEXAO.test(linha)) {
                escrever(linha + '\n');
            }
        });
        let caiu = false;
        processo.on('error', () => { // não chegou a iniciar: não haverá 'exit'
            caiu = true;
            this.processo = this.endereco = null;
        });
        processo.on('exit', () => {
            caiu = true;
            if (this.processo === processo) {
                this.processo = this.endereco = this.sessao = null;
                this.salvos.clear();
                this.recarga.fechar();
                this.avisar('servidor', { endereco: null });
                this.escrever('Servidor parado.\n');
            }
        });

        for (let i = 0; i < 50 && !caiu; i++) {
            if (await responde(interna)) {
                await this.recarga.abrir(porta, interna).catch(async (e) => {
                    await this.parar();
                    throw new Error(`Não consegui usar a porta ${porta}: ${e.message}`);
                });
                this.avisar('servidor', { endereco: this.endereco });
                return;
            }
            await new Promise((r) => setTimeout(r, 100));
        }
        await this.parar();
        throw new Error('O servidor do PHP não iniciou. Veja os detalhes em Saída.');
    }

    /** Termina só depois que o servidor saiu, para a porta já estar livre. */
    async parar() {
        const processo = this.processo;
        if (processo) {
            await new Promise((resolve) => {
                processo.once('exit', resolve);
                processo.kill();
            });
        }
        await this.recarga.fechar();
    }

    /** No painel ao lado do editor. */
    mostrarPagina() {
        if (this.endereco && !process.env.PHPTYPES_SEM_NAVEGADOR) {
            this.avisar('pagina', { endereco: this.endereco + (this.pagina ?? '/') });
        }
    }

    /** No navegador da pessoa. */
    abrirNavegador() {
        if (this.endereco && !process.env.PHPTYPES_SEM_NAVEGADOR) {
            shell.openExternal(this.endereco + (this.pagina ?? '/'));
        }
    }

    escrever(texto) {
        this.avisar('saida', texto);
    }
}

/** tphp.json: { "servidor": { "porta": 8000, "pasta": "public", "tipo": "api" } }. Sem o tipo, é um site. */
function lerConfiguracao(pasta) {
    const caminho = path.join(pasta, 'tphp.json');
    let servidor = {};
    if (fs.existsSync(caminho)) {
        try {
            servidor = JSON.parse(fs.readFileSync(caminho, 'utf8')).servidor ?? {};
        } catch (e) {
            throw new Error(`O tphp.json tem um erro: ${e.message}`);
        }
    }

    const porta = servidor.porta ?? PORTA_PADRAO;
    if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
        throw new Error('No tphp.json, "porta" precisa ser um número de 1 a 65535.');
    }
    const publica = path.join(pasta, 'public');
    const raiz = servidor.pasta !== undefined
        ? path.resolve(pasta, String(servidor.pasta))
        : (fs.existsSync(publica) ? publica : pasta);
    if (!dentroDe(pasta, raiz) || !fs.existsSync(raiz)) {
        throw new Error(`No tphp.json, a pasta "${servidor.pasta}" não existe no projeto.`);
    }
    return { porta, raiz, ehApi: servidor.tipo === 'api' };
}

/**
 * Deixa o projeto pronto para rodar. Com .tphp, ele roda da cópia, que tem os .php gerados.
 * @param {?string} php null se não há um que sirva para o tphp
 * @returns {Promise<{ semPhp: boolean, codigo: number, texto: string, erros: object[], gerados: string[], onde: string }>}
 */
async function preparar(php, pasta, ignorarTipos) {
    if (!await temTphp(pasta)) {
        return { semPhp: false, codigo: 0, texto: '', erros: [], gerados: [], onde: pasta };
    }
    const onde = espelhoDe(pasta);
    const compilacao = php ? await compilar(php, pasta, ignorarTipos, { saida: onde }) : { semPhp: true };
    if (!compilacao.semPhp && compilacao.codigo === 0) {
        await sincronizar(pasta);
    }
    return { ...compilacao, onde };
}

/**
 * @param {{ arquivo?: ?string, saida?: string, build?: boolean }} opcoes arquivo: um .tphp só; sem ele, compila a pasta toda.
 *     saida: onde ficam os .php; sem ela, ao lado de cada .tphp. build: monta a dist
 */
function compilar(php, pasta, ignorarTipos, { arquivo = null, saida, build = false } = {}) {
    // Avisos de extensões do php.ini não são problemas do projeto.
    const argumentos = ['-d', 'display_startup_errors=0', path.join(PASTA_TPHP, 'php-type'),
        ...(arquivo ? [arquivo, `--projeto=${pasta}`] : [pasta]), ...(build ? ['--build'] : []), ...(saida ? [`--saida=${saida}`] : []), ...(ignorarTipos ? ['--ignorar-tipos'] : [])];
    return new Promise((resolve) => {
        execFile(php, argumentos, { cwd: PASTA_TPHP, windowsHide: true, maxBuffer: 20_000_000 }, (erro, saida, erros) => {
            resolve({
                semPhp: erro?.code === 'ENOENT',
                codigo: erro ? 1 : 0,
                texto: saida + erros,
                gerados: [...saida.matchAll(/^(.+?\.tphp) -> /gm)].map((m) => m[1]),
                erros: [...erros.matchAll(/^(.+?\.tphp):(\d+): (.*?)\r?$/gm)]
                    .map(([, arquivo, linha, mensagem]) => ({ arquivo, linha: Number(linha), mensagem })),
            });
        });
    });
}

/** Sem um index, abre o arquivo que está na tela, se o servidor o alcança. */
function paginaDe(raiz, doProjeto, ativo) {
    const temIndex = ['index.php', 'index.html'].some((n) => fs.existsSync(path.join(raiz, n)));
    if (temIndex || !ativo || !/\.(t?php|html?)$/i.test(ativo) || !dentroDe(doProjeto, ativo)) {
        return '/';
    }
    const relativo = path.relative(doProjeto, ativo).replace(/\.tphp$/i, '.php');
    return '/' + relativo.split(path.sep).map(encodeURIComponent).join('/');
}

function dentroDe(pasta, caminho) {
    const relativo = path.relative(pasta, caminho);
    return relativo !== '..' && !relativo.startsWith('..' + path.sep) && !path.isAbsolute(relativo);
}

/** Uma porta qualquer que ninguém usa. */
function portaLivre() {
    return new Promise((resolve, reject) => {
        const servidor = net.createServer().on('error', reject).listen(0, 'localhost', () => {
            const { port } = servidor.address();
            servidor.close(() => resolve(port));
        });
    });
}

function responde(porta) {
    return new Promise((resolve) => {
        const conexao = net.connect({ port: porta, host: 'localhost', timeout: 1000 });
        const fim = (valor) => {
            conexao.destroy();
            resolve(valor);
        };
        conexao.on('connect', () => fim(true));
        conexao.on('error', () => fim(false));
        conexao.on('timeout', () => fim(false));
    });
}

module.exports = { lerConfiguracao, Execucao, compilar, preparar, responde };
