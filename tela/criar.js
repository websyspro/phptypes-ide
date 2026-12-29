'use strict';
/* global ponte, $, tentar, recado, deixarSo, desenharAbas, voltarAoArquivo, containers, consultarContainers, abrirGrupo, selecionarContainer */
/* exported abrirCriar, abasDoCriar, ligarCriar */

// A aba "Criar container": os campos já vêm preenchidos para as imagens mais comuns.

/** nome da imagem => o que ela precisa */
const MODELOS = {
    mysql: { porta: '3306', interna: '3306', senha: 'MYSQL_ROOT_PASSWORD', banco: 'MYSQL_DATABASE', pasta: '/var/lib/mysql' },
    mariadb: { porta: '3306', interna: '3306', senha: 'MARIADB_ROOT_PASSWORD', banco: 'MARIADB_DATABASE', pasta: '/var/lib/mysql' },
    postgres: { porta: '5432', interna: '5432', senha: 'POSTGRES_PASSWORD', banco: 'POSTGRES_DB', pasta: '/var/lib/postgresql/data' },
    redis: { porta: '6379', interna: '6379', pasta: '/data' },
    nginx: { porta: '8080', interna: '80' },
    php: { porta: '8080', interna: '80' },
};

let criacao = null; // { imagem, modelo, criando }

const gerarSenha = () => {
    const letras = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from(crypto.getRandomValues(new Uint32Array(16)), (n) => letras[n % letras.length]).join('');
};

/** "mysql:8.4" => "mysql-84", ou "mysql-84-2" se o nome já estiver em uso */
function nomeLivre(imagem) {
    const [repositorio, versao] = imagem.split(':');
    const base = `${repositorio.split('/').pop()}-${versao === 'latest' ? 'local' : versao.replace(/[^\w-]/g, '')}`;
    const usados = new Set(containers.containers.map((c) => c.nome));
    let nome = base;
    for (let n = 2; usados.has(nome); n++) {
        nome = `${base}-${n}`;
    }
    return nome;
}

async function abrirCriar(imagem) {
    if (criacao?.criando) {
        return mostrarCriar();
    }
    const [repositorio, versao] = imagem.split(':');
    const modelo = { ...MODELOS[repositorio] };
    if (repositorio === 'postgres' && Number.parseInt(versao, 10) >= 18) {
        modelo.pasta = '/var/lib/postgresql'; // a partir do 18, o volume fica um nível acima
    }
    criacao = { imagem, modelo, criando: false };
    $('criar-titulo').textContent = `Criar container de ${imagem}`;
    $('criar-nome').value = nomeLivre(imagem);
    $('criar-interna').value = modelo.interna ?? '';
    $('criar-porta').value = modelo.porta ? await ponte.portaLivre(modelo.porta, containers.containers.map((c) => c.porta)) : '';
    $('criar-senha').value = modelo.senha ? gerarSenha() : '';
    $('criar-banco').value = modelo.banco ? 'app' : '';
    $('criar-variaveis').value = '';
    $('criar-pasta').value = modelo.pasta ?? '';
    for (const campo of $('criar-pagina').querySelectorAll('.com-senha')) {
        campo.hidden = !modelo.senha;
    }
    for (const campo of $('criar-pagina').querySelectorAll('.com-banco')) {
        campo.hidden = !modelo.banco;
    }
    $('criar-aviso').textContent = '';
    avisarDoVolume();
    mostrarCriar();
    $('criar-nome').focus();
}

/** Um volume que sobrou de antes traz os dados dele, e o banco ignora a senha nova. */
function avisarDoVolume() {
    const volume = `${$('criar-nome').value.trim()}-dados`;
    const sobrou = containers?.volumes?.some((v) => v.ref === volume);
    $('criar-volume').textContent = !$('criar-pasta').value.trim() ? 'Sem pasta, os dados somem junto com o container.'
        : sobrou ? `O volume ${volume} já existe: os dados e a senha antigos serão usados.` : `Os dados ficam no volume ${volume}.`;
    $('criar-volume').classList.toggle('atencao', Boolean(sobrou));
}

function mostrarCriar(mostrar = true) {
    mostrar && deixarSo('criar-pagina');
    $('criar-pagina').hidden = !mostrar;
    desenharAbas();
}

function fecharCriar() {
    criacao = null;
    mostrarCriar(false);
    voltarAoArquivo();
}

const abasDoCriar = () => (criacao
    ? [{ id: 'criar-pagina', nome: 'Criar container', desenho: 'docker', mostrar: () => mostrarCriar(), fechar: fecharCriar }] : []);

async function criarContainer() {
    if (criacao.criando) {
        return;
    }
    const { modelo, imagem } = criacao;
    const valor = (id) => $(id).value.trim();
    const variaveis = valor('criar-variaveis').split('\n').map((l) => l.trim()).filter(Boolean);
    modelo.senha && variaveis.unshift(`${modelo.senha}=${valor('criar-senha')}`);
    modelo.banco && valor('criar-banco') && variaveis.unshift(`${modelo.banco}=${valor('criar-banco')}`);
    const nome = valor('criar-nome');
    criacao.criando = $('criar-campos').disabled = $('criar-ok').disabled = true;
    $('criar-ok').textContent = 'Criando…';
    $('criar-aviso').textContent = '';
    try {
        const id = await ponte.criarContainer({ imagem, nome, porta: valor('criar-porta'), portaInterna: valor('criar-interna'), variaveis, pasta: valor('criar-pasta') });
        fecharCriar();
        await consultarContainers();
        abrirGrupo('containers');
        selecionarContainer(id);
        recado(`Container ${nome} criado e iniciado.`);
    } catch (e) {
        $('criar-aviso').textContent = e.message;
    } finally {
        criacao && (criacao.criando = false);
        $('criar-campos').disabled = $('criar-ok').disabled = false;
        $('criar-ok').textContent = 'Criar e iniciar';
    }
}

function ligarCriar() {
    $('criar-pagina').querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        tentar(criarContainer);
    };
    $('criar-cancelar').onclick = fecharCriar;
    $('criar-copiar').onclick = () => tentar(async () => {
        await navigator.clipboard.writeText($('criar-senha').value);
        recado('Senha copiada.');
    });
    $('criar-nome').oninput = $('criar-pasta').oninput = avisarDoVolume;
}
