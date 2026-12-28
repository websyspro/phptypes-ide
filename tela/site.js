'use strict';
/* global ponte, $, criar, tentar, recado, icone, projeto, projetos, variosProjetos, usarProjeto, voltarAoArquivo, deixarSo, desenharAbas, abrirSite, salvarTudo */

/** A aba de Publicar projeto: { pasta, antes, temChave, pronto, git }. antes: o que está guardado, em texto. */
let site = null;
let publicandoSite = false;

const CAMPOS_DO_SITE = ['hospedagem', 'servidor', 'porta', 'usuario', 'pasta', 'endereco', 'php'];
const SECRETS = ['SSH_PRIVATE_KEY', 'SSH_HOST', 'SSH_PORT', 'SSH_USER', 'DEPLOY_PATH', 'ENV_FILE'];
const COM_SENHA = /SENHA|PASS|PWD|SECRET|TOKEN|KEY|CHAVE/i;
/** Onde cada hospedagem guarda os sites, e a porta que ela costuma usar. */
const HOSPEDAGENS = {
    hostinger: { porta: 65002, comando: 'ls -d ~/domains/*/public_html', painel: 'No hPanel: Avançado > Acesso SSH. A chave pública entra em Chaves SSH.' },
    hostgator: { porta: 2222, comando: 'ls -d ~/public_html ~/public_html/*/', painel: 'No cPanel: Acesso SSH > Gerenciar chaves SSH. Importe a chave pública e clique em Autorizar.' },
    outra: { porta: 22, comando: 'cd pasta-do-site && pwd', painel: 'Procure Acesso SSH no painel. Sem painel, a chave pública entra no arquivo ~/.ssh/authorized_keys.' },
};
const campoDoSite = (nome) => $('site').querySelector('form').elements[nome];
const siteNaFrente = () => !$('site').hidden;
const nomeDoSite = () => `Publicar projeto${variosProjetos() ? ` de ${projetos.get(site.pasta)?.nome}` : ''}`;
const linhasDoEnv = () => [...$('site-variaveis').querySelectorAll('.variavel:not(.fixa)')];

function valoresDoSite() {
    const valores = Object.fromEntries(CAMPOS_DO_SITE.map((nome) => [nome, campoDoSite(nome).value.trim()]));
    const variaveis = linhasDoEnv().map((linha) => {
        const [nome, valor] = linha.querySelectorAll('input');
        return { nome: nome.value.trim(), valor: valor.value };
    });
    return { ...valores, porta: Number(valores.porta), variaveis };
}

const siteMudou = () => JSON.stringify(valoresDoSite()) !== site.antes;

async function abrirPublicarSite() {
    if (site?.pasta === projeto.pasta) {
        return mostrarSite(true);
    }
    if (!await podeFecharSite()) {
        return;
    }
    const { pasta } = projeto;
    const { variaveis, phps, veioDe, temChave, pronto, git, ...valores } = await ponte.lerSite(pasta);
    campoDoSite('php').replaceChildren(...phps.map((v) => new Option(`PHP ${v}`, v)));
    for (const nome of CAMPOS_DO_SITE) {
        campoDoSite(nome).value = valores[nome];
    }
    $('site-variaveis').replaceChildren(...variaveis.map(linhaDoEnv));
    site = { pasta, temChave, pronto, git };
    site.antes = JSON.stringify(valoresDoSite());
    explicarHospedagem();
    conferirSite();
    avisarSite(avisoDoGit() || (veioDe && variaveis.length > 0 ? `As variáveis vieram do ${veioDe}. Troque pelos valores da hospedagem.` : ''));
    mostrarSite(true);
    $('site').scrollTop = 0;
    campoDoSite(valores.servidor === '' ? 'servidor' : 'endereco').focus();
}

function avisoDoGit() {
    const { repositorio, dentroDeOutro, origem } = site.git;
    if (dentroDeOutro) {
        return 'Este projeto está dentro de outro repositório do Git. O GitHub só lê o arquivo do Actions na pasta principal do repositório.';
    }
    return !repositorio || !origem ? 'Este projeto ainda não tem um repositório no GitHub. Você pode preencher e salvar agora, e criar depois.' : '';
}

/** Mostra a aba por cima do editor, ou volta para ele. A aba continua. */
function mostrarSite(mostrar) {
    if (mostrar) {
        deixarSo('site');
        usarProjeto(projetos.get(site.pasta));
    }
    $('site').hidden = !mostrar;
    desenharAbas();
}

/** @returns {Promise<boolean>} false se a pessoa quis continuar nela */
async function podeFecharSite() {
    if (publicandoSite) {
        recado('Espere a publicação terminar.');
        return false;
    }
    if (site === null || !siteMudou()) {
        return true;
    }
    const resposta = await ponte.perguntarSalvar([nomeDoSite()]);
    return resposta === 'salvar' ? salvarSite() : resposta === 'descartar';
}

async function fecharSite() {
    if (await podeFecharSite()) {
        tirarSite();
    }
}

function tirarSite() {
    site = null;
    $('site-variaveis').replaceChildren(); // os valores não ficam na página
    mostrarSite(false);
    voltarAoArquivo();
}

function avisarSite(texto, erro = false) {
    $('site-aviso').textContent = texto;
    $('site-aviso').classList.toggle('erro', erro);
}

function explicarHospedagem() {
    const { comando, painel } = HOSPEDAGENS[campoDoSite('hospedagem').value];
    $('site-comando').textContent = comando;
    $('site-painel').textContent = painel;
}

/** A porta acompanha a hospedagem, se ainda é a de costume de outra. */
function trocarHospedagem() {
    const portas = Object.values(HOSPEDAGENS).map(({ porta }) => String(porta));
    if (portas.includes(campoDoSite('porta').value)) {
        campoDoSite('porta').value = HOSPEDAGENS[campoDoSite('hospedagem').value].porta;
    }
    explicarHospedagem();
}

/** Liga e desliga o que depende do que já foi feito. */
function conferirSite() {
    const mudou = siteMudou();
    $('site-gerar').textContent = site.temChave ? 'Gerar outro' : 'Gerar certificado';
    $('site-publica').disabled = $('site-privada').disabled = !site.temChave;
    $('site-variaveis').querySelector('.fixa')?.remove();
    site.temChave && $('site-variaveis').prepend(linhaDaChave());
    $('site-sem-variaveis').hidden = $('site-variaveis').children.length > 0;
    $('site-enviar').disabled = !mudou && site.pronto;
    const temEnv = linhasDoEnv().length > 0;
    $('site-secrets').replaceChildren(...SECRETS.filter((nome) => nome !== 'ENV_FILE' || temEnv).map((nome) => {
        const pode = nome === 'SSH_PRIVATE_KEY' ? site.temChave : site.pronto && !mudou;
        return criar('button', { type: 'button', className: 'botao link', disabled: !pode, onclick: () => tentar(() => copiarDoSite(nome)) }, icone('copiar'), nome);
    }));
    $('site-abrir-github').disabled = enderecoDosSecrets() === null;
    desenharAbas();
}

/** @returns {?string} a página do GitHub onde os secrets são colados */
function enderecoDosSecrets() {
    const [, repositorio] = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(site.git.origem ?? '') ?? [];
    return repositorio ? `https://github.com/${repositorio}/settings/secrets/actions` : null;
}

const COPIAS = {
    publica: 'Chave pública copiada. Cole no painel da hospedagem.',
    SSH_PRIVATE_KEY: 'Chave privada copiada. Cole só no GitHub, no secret SSH_PRIVATE_KEY. Em um minuto ela sai da área de transferência.',
    ENV_FILE: 'O .env inteiro foi copiado. Cole no secret ENV_FILE. Em um minuto ele sai da área de transferência.',
};

async function copiarDoSite(nome) {
    await ponte.copiarDoSite(nome, site.pasta);
    avisarSite(COPIAS[nome] ?? `Valor copiado. No GitHub, crie o secret ${nome} e cole.`);
}

function linhaDoEnv({ nome, valor } = { nome: '', valor: '' }) {
    const campoNome = criar('input', { value: nome, placeholder: 'DB_HOST', spellcheck: false, autocomplete: 'off' });
    const campoValor = criar('input', { value: valor, type: COM_SENHA.test(nome) ? 'password' : 'text', spellcheck: false, autocomplete: 'off' });
    campoNome.setAttribute('aria-label', 'Nome da variável');
    campoValor.setAttribute('aria-label', 'Valor da variável');
    const olho = botaoDaLinha('olho', 'Mostrar ou esconder o valor', () => { campoValor.type = campoValor.type === 'password' ? 'text' : 'password'; });
    const linha = criar('div', { className: 'variavel' }, campoNome, campoValor, olho,
        botaoDaLinha('fechar', 'Tirar da lista', () => { linha.remove(); conferirSite(); }));
    campoNome.onchange = () => { campoValor.type = COM_SENHA.test(campoNome.value) ? 'password' : campoValor.type; };
    return linha;
}

/** A chave privada aparece com as outras, mas nunca vai no .env do site. */
function linhaDaChave() {
    return criar('div', { className: 'variavel fixa', title: 'Fica só no GitHub, para publicar. Não vai no .env do site.' },
        criar('span', {}, icone('cadeado'), 'SSH_PRIVATE_KEY'), criar('span', {}, '••••••••••••', criar('small', { textContent: 'só no GitHub' })),
        botaoDaLinha('copiar', 'Copiar a chave privada', () => tentar(() => copiarDoSite('SSH_PRIVATE_KEY'))));
}

function botaoDaLinha(desenho, nome, fazer) {
    const botao = criar('button', { type: 'button', className: 'icone', title: nome, onclick: fazer }, icone(desenho));
    botao.setAttribute('aria-label', nome);
    return botao;
}

async function gerarCertificado() {
    if (!await ponte.gerarChaves(site.pasta)) {
        return;
    }
    site.temChave = true;
    conferirSite();
    avisarSite('Certificado gerado. Copie a chave pública e cole no painel da hospedagem.');
}

/** @returns {Promise<boolean>} */
async function salvarSite() {
    const { pasta } = site;
    $('site-enviar').disabled = true;
    avisarSite('Salvando…');
    try {
        const valores = valoresDoSite();
        await ponte.salvarSite(valores, pasta);
        site.antes = JSON.stringify(valores);
        site.pronto = true;
        avisarSite(site.temChave
            ? 'Salvo em .github/workflows/publicar.yml. Falta publicar.'
            : 'Salvo em .github/workflows/publicar.yml. Falta gerar o certificado.');
        return true;
    } catch (e) {
        avisarSite(e.message, true);
        return false;
    } finally {
        conferirSite();
    }
}

/** Grava os secrets e envia o projeto. O GitHub Actions leva o site à hospedagem. */
async function publicarSite() {
    ocuparSite(true);
    avisarSite('Conferindo…');
    try {
        await salvarTudo();
        const valores = valoresDoSite();
        const { cancelado, repositorio } = await ponte.publicarSite(valores, site.pasta);
        site.antes = JSON.stringify(valores);
        site.pronto = true;
        avisarSite(cancelado ? 'Salvo. Nada foi enviado.' : 'Enviado. O GitHub está publicando o site: costuma levar poucos minutos.');
        cancelado || recado(`${repositorio} foi enviado.\n\nO GitHub está publicando o site. Se algo falhar, o motivo aparece lá.`,
            [{ nome: 'Acompanhar no GitHub', fazer: () => abrirSite(`https://github.com/${repositorio}/actions`) }]);
    } catch (e) {
        avisarSite(e.message, true);
    } finally {
        ocuparSite(false);
        conferirSite();
    }
}

function ocuparSite(ocupado) {
    publicandoSite = ocupado;
    $('site').querySelector('fieldset').disabled = $('site-enviar').disabled = $('site-publicar').disabled = $('site-fechar').disabled = ocupado;
}

function ligarSite() {
    const form = $('site').querySelector('form');
    form.oninput = (e) => {
        e.target.name === 'hospedagem' && trocarHospedagem();
        avisarSite('');
        conferirSite();
    };
    form.onsubmit = (e) => {
        e.preventDefault();
        publicandoSite || salvarSite();
    };
    $('site-gerar').onclick = () => tentar(gerarCertificado);
    $('site-publica').onclick = () => tentar(() => copiarDoSite('publica'));
    $('site-privada').onclick = () => tentar(() => copiarDoSite('SSH_PRIVATE_KEY'));
    $('site-copiar-comando').onclick = () => tentar(() => navigator.clipboard.writeText($('site-comando').textContent));
    $('site-abrir-github').onclick = () => abrirSite(enderecoDosSecrets());
    $('site-adicionar').onclick = () => {
        const linha = linhaDoEnv();
        $('site-variaveis').append(linha);
        conferirSite();
        linha.querySelector('input').focus();
    };
    $('site-publicar').onclick = () => tentar(publicarSite);
    ponte.ao('etapa', (texto) => publicandoSite && avisarSite(texto));
    $('site-fechar').onclick = () => tentar(fecharSite);
}
