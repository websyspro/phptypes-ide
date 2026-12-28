'use strict';

const { session, shell, webContents } = require('electron');

/** Separa os cookies e as permissões do site dos da IDE. */
const PARTICAO = 'persist:navegador';
/** Com a página em foco, estes atalhos continuam sendo da IDE. */
const DA_IDE = new Set(['F5', 'shift+F5', 'ctrl+p', 'ctrl+b', 'ctrl+j', 'ctrl+shift+f', 'ctrl+shift+g', 'ctrl+shift+d', 'ctrl+shift+r', 'ctrl+shift+b', 'ctrl+shift+s']);
const ehSite = (url) => /^https?:/.test(url);
const ehDaqui = (url) => /^http:\/\/localhost(:\d+)?(\/|$)/.test(url);

/** O painel mostra páginas como um navegador: elas nunca alcançam a IDE. */
function protegerNavegador(janela, avisarTecla) {
    const sessao = session.fromPartition(PARTICAO);
    // Câmera, avisos e o resto, só para o site que a pessoa está fazendo.
    sessao.setPermissionRequestHandler((_, permissao, responder, { requestingUrl }) => responder(permissao !== 'openExternal' && ehDaqui(requestingUrl ?? '')));

    janela.webContents.on('will-attach-webview', (evento, preferencias, parametros) => {
        delete preferencias.preload;
        Object.assign(preferencias, { nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false });
        if (parametros.partition !== PARTICAO || !ehDaqui(parametros.src)) {
            evento.preventDefault();
        }
    });
    janela.webContents.on('did-attach-webview', (_, pagina) => {
        pagina.setWindowOpenHandler(({ url }) => {
            ehSite(url) && shell.openExternal(url);
            return { action: 'deny' };
        });
        pagina.on('will-navigate', (evento) => ehSite(evento.url) || evento.preventDefault());
        pagina.on('before-input-event', (evento, tecla) => usarTecla(pagina, evento, tecla, avisarTecla));
    });
}

function usarTecla(pagina, evento, { type, control, shift, alt, key }, avisarTecla) {
    if (type !== 'keyDown') {
        return;
    }
    const nome = (control ? 'ctrl+' : '') + (alt ? 'alt+' : '') + (shift ? 'shift+' : '') + (key.length === 1 ? key.toLowerCase() : key);
    const historico = pagina.navigationHistory;
    const daPagina = {
        'alt+ArrowLeft': () => historico.canGoBack() && historico.goBack(),
        'alt+ArrowRight': () => historico.canGoForward() && historico.goForward(),
        'ctrl+r': () => pagina.reload(),
        F12: () => pagina.toggleDevTools(),
    };
    if (DA_IDE.has(nome)) {
        evento.preventDefault();
        avisarTecla(nome);
    } else if (Object.hasOwn(daPagina, nome)) {
        evento.preventDefault();
        daPagina[nome]();
    }
}

/** Como cada sistema se apresenta aos sites. */
const SISTEMAS = {
    android: (chrome) => ({
        userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Mobile Safari/537.36`,
        platform: 'Linux armv81',
        userAgentMetadata: {
            brands: [{ brand: 'Chromium', version: chrome }, { brand: 'Google Chrome', version: chrome }],
            platform: 'Android', platformVersion: '15.0.0', architecture: '', model: '', mobile: true,
        },
    }),
    iphone: () => ({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
    }),
    ipad: () => ({
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
        platform: 'iPad',
    }),
};

/**
 * A página do painel passa a se ver em um celular, como no modo aparelho do Chrome: tamanho, toque e identificação.
 * @param {number} id a página, um <webview> da janela
 * @param {?{ largura: number, altura: number, escala: number, sistema: string }} aparelho null volta ao computador
 */
async function emularAparelho(janela, id, aparelho) {
    const pagina = webContents.fromId(id);
    if (pagina?.getType() !== 'webview' || pagina.hostWebContents !== janela.webContents) {
        throw new Error('A página do painel já fechou.');
    }
    const depurador = pagina.debugger;
    if (aparelho === null) {
        depurador.isAttached() && depurador.detach(); // desfaz tudo
        return;
    }
    const { largura, altura, escala, sistema } = aparelho;
    if (![largura, altura, escala].every((n) => Number.isFinite(n) && n > 0) || !Object.hasOwn(SISTEMAS, sistema)) {
        throw new Error('Este aparelho não existe.');
    }
    depurador.isAttached() || depurador.attach('1.3');
    const mudar = (comando, dados) => depurador.sendCommand(`Emulation.${comando}`, dados);
    await Promise.all([
        mudar('setDeviceMetricsOverride', { width: largura, height: altura, screenWidth: largura, screenHeight: altura, deviceScaleFactor: 0, mobile: true, scale: escala }),
        mudar('setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }),
        mudar('setUserAgentOverride', SISTEMAS[sistema](process.versions.chrome.split('.')[0])),
    ]);
}

module.exports = { protegerNavegador, emularAparelho };
