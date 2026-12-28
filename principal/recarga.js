'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

/** Endereços da IDE no site aberto: o script da página e os avisos para ela. */
const PREFIXO = '/__phptypes/';
const SCRIPT = path.join(__dirname, 'recarga-pagina.js');
/** O que muda uma página. Bancos de dados e registros ficam de fora: mudam a cada acesso. */
const DO_SITE = /\.(php|phtml|html?|css|js|mjs|json|xml|twig|latte|md|ya?ml|ini|env|svg|png|jpe?g|gif|webp|avif|ico|woff2?)$/i;
const COMPLEMENTOS = new Set(['style', 'script', 'image', 'font', 'audio', 'video', 'track', 'manifest']);
const FOLGA = 100; // ms: diferença entre a hora do acesso e a que o disco registra
const LEMBRANCA = 10_000;

/**
 * Fica entre o navegador e o "php -S". Põe um script nas páginas, sem mexer no projeto, e avisa quando algo muda.
 * Tem que ser fora do PHP: ele atende um acesso por vez, e a espera por avisos o prenderia.
 */
class Recarga {
    constructor() {
        this.ligada = true;
        this.comPagina = true; // uma API não tem: o script não entra nas respostas
        this.paginas = new Set();
        this.acessos = new Set(); // { inicio, fim }
        /** Começa pela hora: uma página de antes de o servidor reiniciar também se atualiza. */
        this.versao = Date.now();
        this.erros = [];
    }

    /** @param {number} destino a porta do php -S */
    async abrir(porta, destino) {
        this.destino = destino;
        this.erros = [];
        this.versao = Math.max(Date.now(), this.versao + 1);
        this.servidor = http.createServer((pedido, resposta) => this.atender(pedido, resposta));
        this.servidor.requestTimeout = 0; // envios grandes podem demorar, como no php -S
        await new Promise((resolve, reject) => {
            this.servidor.once('error', reject);
            this.servidor.listen(porta, 'localhost', resolve);
        });
    }

    /** Termina só com a porta livre. */
    async fechar() {
        const { servidor } = this;
        if (servidor) {
            this.servidor = null;
            this.paginas.clear();
            this.acessos.clear();
            await new Promise((resolve) => {
                servidor.close(resolve);
                servidor.closeAllConnections();
            });
        }
    }

    atender(pedido, resposta) {
        if (pedido.url.startsWith(PREFIXO)) {
            return this.atenderIde(pedido, resposta);
        }
        const papel = pedido.headers['sec-fetch-dest'];
        // Só a página que a pessoa abriu: pedaços de HTML pedidos por script chegam como o PHP mandou.
        const pagina = this.ligada && this.comPagina && papel === 'document' && pedido.method !== 'HEAD';
        const acesso = { inicio: Date.now(), fim: Infinity };
        if (!COMPLEMENTOS.has(papel)) {
            this.acessos.add(acesso);
        }
        const terminar = () => {
            if (acesso.fim === Infinity) {
                acesso.fim = Date.now();
                setTimeout(() => this.acessos.delete(acesso), LEMBRANCA).unref();
            }
        };

        const { versao } = this;
        const repasse = http.request({
            host: 'localhost', port: this.destino, method: pedido.method, path: pedido.url, agent: false,
            // O script não pode ser posto em uma resposta comprimida.
            headers: semCabecalhos(pedido.rawHeaders, pagina ? ['connection', 'accept-encoding'] : ['connection']),
        }, (doPhp) => {
            const { 'content-type': tipo = '', 'content-encoding': compressao, 'content-disposition': anexo = '' } = doPhp.headers;
            const comScript = pagina && /^text\/html/i.test(tipo) && !compressao && !/^attachment/i.test(anexo)
                && doPhp.statusCode >= 200 && ![204, 304].includes(doPhp.statusCode);
            resposta.writeHead(doPhp.statusCode, doPhp.statusMessage, semCabecalhos(
                doPhp.rawHeaders, ['connection', 'transfer-encoding', ...(comScript ? ['content-length'] : [])],
            ));
            let vazia = true;
            doPhp.on('data', () => { vazia = false; });
            doPhp.on('aborted', () => resposta.destroy());
            doPhp.on('close', terminar);
            // No fim, sem guardar a página: o que o PHP manda aos poucos continua chegando aos poucos.
            doPhp.on('end', () => resposta.end(comScript ? `\n<script src="${PREFIXO}recarga.js" data-versao="${versao}"${
                pedido.method === 'GET' ? '' : ' data-formulario'}${vazia && doPhp.statusCode >= 500 ? ` data-falha="${doPhp.statusCode}"` : ''}></script>` : undefined));
            doPhp.pipe(resposta, { end: false });
        });
        repasse.on('error', () => {
            terminar();
            if (resposta.headersSent) {
                resposta.destroy();
            } else {
                resposta.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
                resposta.end('O servidor do PHP não respondeu. Veja os detalhes em Saída, na IDE.');
            }
        });
        resposta.on('close', () => repasse.destroy());
        pedido.pipe(repasse);
    }

    atenderIde(pedido, resposta) {
        const nome = pedido.url.slice(PREFIXO.length).split('?')[0];
        if (nome === 'recarga.js') {
            resposta.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
            resposta.end(fs.readFileSync(SCRIPT));
        } else if (nome === 'avisos') {
            resposta.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
            resposta.write('retry: 1000\n\n');
            this.paginas.add(resposta);
            resposta.on('close', () => this.paginas.delete(resposta));
            this.enviar(this.estado(), [resposta]);
        } else {
            resposta.writeHead(404).end();
        }
    }

    estado() {
        return this.ligada ? { versao: this.versao, erros: this.erros } : { desligada: true };
    }

    enviar(dados, paginas = this.paginas) {
        for (const pagina of paginas) {
            pagina.write(`data: ${JSON.stringify(dados)}\n\n`);
        }
    }

    ligar(ligada) {
        this.ligada = ligada;
        this.erros = [];
        this.enviar(this.estado());
    }

    /** @param {string[]} estilos os .css que mudaram, quando só eles mudaram */
    recarregar(estilos = []) {
        this.versao++;
        this.erros = [];
        this.enviar({ ...this.estado(), estilos });
    }

    /** A página fica como está, com os erros por cima. */
    mostrarErros(erros) {
        this.erros = erros;
        this.enviar(this.estado());
    }

    /** Se o próprio site gravou o arquivo ao atender um acesso. Atualizar por isso não teria fim. */
    foiOSite(caminho) {
        const quando = fs.statSync(caminho, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
        return [...this.acessos].some(({ inicio, fim }) => quando >= inicio - FOLGA && quando <= fim + FOLGA * (fs.existsSync(caminho) ? 1 : 10));
    }
}

/** @param {string[]} lista nome, valor, nome, valor…, como chegou */
function semCabecalhos(lista, fora) {
    return lista.filter((_, i) => !fora.includes(lista[i - (i % 2)].toLowerCase()));
}

module.exports = { Recarga, DO_SITE };
