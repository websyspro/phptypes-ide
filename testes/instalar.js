'use strict';

// A instalação do Docker e o canal até o motor, sem instalar nada: os comandos e os downloads são de mentira.

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Instalador } = require('../principal/instalar');
const { Motor } = require('../principal/motor');

const pasta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'phptypes-instalar-')), 'docker');

/** Uma máquina de mentira: o que já existe nela e o que cada comando muda. */
function maquina({ wsl = true, distro = false, motor = false, plataforma = 'win32', falha = null } = {}) {
    const feitos = [];
    const avisos = [];
    const rodar = async (programa, argumentos) => {
        const linha = `${programa} ${argumentos.join(' ')}`;
        feitos.push(linha);
        const resposta = (codigo, texto = '') => ({ codigo, texto });
        if (falha && linha.includes(falha)) {
            return resposta(1, 'algo deu errado');
        }
        if (linha === 'wsl.exe --status') {
            return resposta(wsl ? 0 : 1);
        }
        if (linha === 'wsl.exe -l -q') {
            return resposta(0, distro ? 'Ubuntu\r\n' : '');
        }
        if (linha.startsWith('wsl.exe --install -d Ubuntu')) {
            distro = true;
        }
        return resposta(linha.endsWith('command -v dockerd') && !motor ? 1 : 0);
    };
    const buscar = async (url) => (url.endsWith('/')
        ? { ok: true, text: async () => '<a>docker-9.0.0.zip</a><a>docker-29.10.2.zip</a><a>docker-29.9.0.zip</a>' }
        : { ok: true, headers: new Map([['content-length', '4']]), body: [Buffer.from('zi'), Buffer.from('p!')], url });
    const extrair = async (zip, destino) => {
        assert.strictEqual(fs.readFileSync(zip, 'utf8'), 'zip!');
        fs.mkdirSync(path.join(destino, 'docker'));
        fs.writeFileSync(path.join(destino, 'docker', 'docker.exe'), 'cliente');
    };
    const instalador = new Instalador(pasta, (t) => avisos.push(t), { rodar, buscar, extrair, plataforma, usuario: () => 'ana' });
    return { instalador, feitos, avisos };
}

async function canal() {
    // o "motor" é um programa que responde HTTP pela entrada e pela saída, como o dial-stdio
    const eco = "process.stdin.once('data', (d) => process.stdout.write('HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\nConnection: close\\r\\n\\r\\nOK', () => process.exit()))";
    const motor = new Motor({ abrir: () => spawn(process.execPath, ['-e', eco]), preparar: async () => ({ kill() {} }), nome: `phptypes-teste-${process.pid}` });
    const antes = process.env.DOCKER_HOST;
    await motor.ligar();
    assert.strictEqual(process.env.DOCKER_HOST, `npipe:////./pipe/phptypes-teste-${process.pid}`);
    for (let vez = 0; vez < 2; vez++) {
        const texto = await new Promise((resolve, reject) => http.get({ socketPath: `\\\\.\\pipe\\phptypes-teste-${process.pid}`, path: '/_ping' }, (r) => {
            let corpo = '';
            r.on('data', (d) => { corpo += d; }).on('end', () => resolve(corpo));
        }).on('error', reject));
        assert.strictEqual(texto, 'OK');
    }
    motor.fechar();
    process.env.DOCKER_HOST = antes ?? '';
    console.log('ok o canal leva o pedido ao motor e traz a resposta');
}

(async () => {
    let m = maquina();
    assert.strictEqual(await m.instalador.instalar(false), 'pronto');
    assert.strictEqual(fs.readFileSync(path.join(pasta, 'docker.exe'), 'utf8'), 'cliente');
    assert(m.avisos.some((a) => a.etapa === 'cliente' && a.texto === 'Baixando o Docker 29.10.2… 100%'), JSON.stringify(m.avisos));
    assert(m.feitos.some((f) => f.includes('get.docker.com')));
    assert(!m.feitos.some((f) => f.includes('RunAs')), 'com o WSL, não pede administrador');
    console.log('ok baixa o cliente mais novo e instala o Ubuntu e o motor');

    m = maquina({ distro: true, motor: true });
    assert.strictEqual(await m.instalador.instalar(true), 'pronto');
    assert(!m.feitos.some((f) => f.includes('get.docker.com') || f.includes('--install')), m.feitos.join('\n'));
    console.log('ok o que já está instalado é pulado');

    m = maquina({ wsl: false });
    assert.strictEqual(await m.instalador.instalar(true), 'reiniciar');
    assert(m.feitos.at(-1).includes('-Verb RunAs'));
    console.log('ok sem o WSL, instala com permissão e pede para reiniciar');

    await assert.rejects(maquina({ wsl: false, falha: 'RunAs' }).instalador.instalar(true), /administrador/);
    await assert.rejects(maquina({ distro: true, falha: 'get.docker.com' }).instalador.instalar(true), /motor do Docker não foi instalado. algo deu errado/);
    console.log('ok as falhas são explicadas');

    m = maquina({ plataforma: 'linux' });
    assert.strictEqual(await m.instalador.instalar(false), 'sair');
    assert(m.feitos[0].startsWith('pkexec sh -c set -e;') && m.feitos[0].endsWith('usermod -aG docker "$1" sh ana'), m.feitos[0]);
    console.log('ok no Linux, instala o motor e põe a pessoa no grupo');

    process.platform === 'win32' && await canal();
    console.log('TUDO CERTO');
})().catch((e) => {
    console.log('FALHOU:', e);
    process.exitCode = 1;
});
