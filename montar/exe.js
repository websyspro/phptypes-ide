'use strict';
// Monta o instalador do Windows em instalador/. Uso: npm run exe
// Trabalha em uma cópia fora do projeto: aqui, node_modules/tphp pode ser um link para a biblioteca em desenvolvimento.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const RAIZ = path.join(__dirname, '..');
const DESTINO = path.join(RAIZ, 'instalador');
const DA_IDE = ['principal', 'tela', 'modelos', 'montar', 'LICENSE', 'package.json', 'package-lock.json'];
const MONTADOR = 'electron-builder@26.18.0';

const copia = path.join(os.tmpdir(), 'phptypes-montagem');
const rodar = (comando) => execSync(comando, { cwd: copia, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });

fs.rmSync(copia, { recursive: true, force: true });
fs.mkdirSync(copia);
DA_IDE.forEach((nome) => fs.cpSync(path.join(RAIZ, nome), path.join(copia, nome), { recursive: true }));
rodar('npm ci --omit=dev --ignore-scripts --no-audit --no-fund');

const { version } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
fs.writeFileSync(path.join(copia, 'montagem.json'), JSON.stringify({
    appId: 'br.com.websyspro.phptypes',
    productName: 'PHPTypes',
    copyright: 'websyspro',
    electronVersion: require('electron/package.json').version,
    electronDist: path.join(RAIZ, 'node_modules', 'electron', 'dist'),
    electronLanguages: ['pt-BR', 'en-US'],
    npmRebuild: false,
    asar: false, // o PHP lê os arquivos da biblioteca, e não entende o pacote do Electron
    directories: { output: 'pronto', buildResources: 'montar' },
    files: ['principal/**', 'tela/**', 'modelos/**', 'LICENSE', 'package.json', '!node_modules/monaco-editor/{dev,esm,min-maps}/**', '!node_modules/tphp/testes/**'],
    win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'montar/icone.png' },
    nsis: {
        oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false,
        createDesktopShortcut: false, include: 'montar/instalador.nsh', // quem cria é a última tela, se a pessoa quiser
        installerLanguages: ['pt_BR'], language: '1046', artifactName: 'PHPTypes-Instalador-${version}.${ext}',
    },
}, null, 2));
rodar(`npx --yes ${MONTADOR} --win --publish never --config montagem.json`);

const nome = `PHPTypes-Instalador-${version}.exe`;
fs.mkdirSync(DESTINO, { recursive: true });
fs.copyFileSync(path.join(copia, 'pronto', nome), path.join(DESTINO, nome));
console.log(`Pronto: ${path.join(DESTINO, nome)}`);
