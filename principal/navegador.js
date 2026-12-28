'use strict';

const { session, shell } = require('electron');

/** Separa os cookies e as permissões do site dos da IDE. */
const PARTICAO = 'persist:navegador';
/** Com a página em foco, estes atalhos continuam sendo da IDE. */
const DA_IDE = new Set(['F5', 'shift+F5', 'ctrl+p', 'ctrl+b', 'ctrl+j', 'ctrl+shift+f', 'ctrl+shift+s']);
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

module.exports = { protegerNavegador };
