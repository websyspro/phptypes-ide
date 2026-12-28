'use strict';

const { generateKeyPairSync, randomBytes } = require('crypto');

const TIPO = 'ssh-ed25519';

/**
 * Um par de chaves SSH, igual ao do "ssh-keygen -t ed25519", sem precisar dele instalado.
 * @returns {{ publica: string, privada: string }}
 */
function gerarChaves(comentario) {
    const { d, x } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    const [semente, ponto] = [d, x].map((t) => Buffer.from(t, 'base64url'));
    const publica = Buffer.concat([texto(TIPO), texto(ponto)]);
    return {
        publica: `${TIPO} ${publica.toString('base64')} ${comentario}`,
        privada: emLinhas(arquivoDaPrivada(publica, semente, ponto, comentario)),
    };
}

/** O formato "openssh-key-v1", sem senha: quem usa é o GitHub, sem ninguém para digitar. */
function arquivoDaPrivada(publica, semente, ponto, comentario) {
    const conferencia = randomBytes(4);
    const segredo = Buffer.concat([conferencia, conferencia, texto(TIPO), texto(ponto), texto(Buffer.concat([semente, ponto])), texto(comentario)]);
    const sobra = Buffer.from(Array.from({ length: (8 - segredo.length % 8) % 8 }, (_, i) => i + 1));
    return Buffer.concat([
        Buffer.from('openssh-key-v1\0'), texto('none'), texto('none'), texto(''), numero(1), texto(publica), texto(Buffer.concat([segredo, sobra])),
    ]);
}

function numero(n) {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
}

function texto(t) {
    const b = Buffer.from(t);
    return Buffer.concat([numero(b.length), b]);
}

const emLinhas = (dados) => ['-----BEGIN OPENSSH PRIVATE KEY-----', ...dados.toString('base64').match(/.{1,70}/g), '-----END OPENSSH PRIVATE KEY-----', ''].join('\n');

module.exports = { gerarChaves };
