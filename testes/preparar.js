'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

/** Cria a pasta temporária do teste e apaga as anteriores, que o Windows segurava quando a IDE fechou. */
module.exports = (prefixo) => {
    for (const nome of fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(prefixo))) {
        try {
            fs.rmSync(path.join(os.tmpdir(), nome), { recursive: true, force: true });
        } catch { /* outro teste em andamento */ }
    }
    return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefixo)));
};

// A janela do teste fica fora da tela: não atrapalha a pessoa nem recebe cliques dela.
const { app } = require('electron');
const focos = [];
process.on('exit', (codigo) => codigo !== 0 && console.log('Foco da janela:', focos.join(', ') || 'nenhuma mudança'));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.on('browser-window-created', (_, janela) => {
    janela.setSkipTaskbar(true);
    janela.setPosition(-6000, 100);
    janela.webContents.setBackgroundThrottling(false);
    // A página se comporta como se tivesse o foco, mesmo com a pessoa usando outro programa.
    janela.webContents.debugger.attach();
    janela.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    const inicio = Date.now();
    for (const evento of ['focus', 'blur']) {
        janela.on(evento, () => focos.push(`${evento} aos ${Date.now() - inicio} ms`));
    }
});
