'use strict';
/* global ponte, $, criar, tentar, recado, projeto, projetos, variosProjetos, usarProjeto, voltarAoArquivo, adicionarPasta, ativo, editor, abertos, estaSujo, salvar, nomeDe, juntar, abrirPasta, abrirArquivo, deixarSo,
   desenharAbas, usarPhp */

/** A aba de Novo projeto ou de Configurações do projeto: { novo, pasta, antes }. pasta: a do projeto; antes: os valores que ela trouxe ao abrir. */
let ficha = null;
let criando = false;
/** Os campos que a IDE preenche sozinha até a pessoa mexer neles. */
let mexidos = new Set();

const CAMPOS = ['tipo', 'modelo', 'onde', 'nome', 'descricao', 'tipoComposer', 'namespace', 'autor', 'licenca', 'alvo', 'php', 'porta', 'repositorio'];
const LICENCAS = { MIT: 'MIT (aberta)', 'Apache-2.0': 'Apache 2.0 (aberta)', 'GPL-3.0-or-later': 'GPL 3 (aberta)', proprietary: 'Código fechado' };
const campoDe = (nome) => $('ficha').querySelector('form').elements[nome];
const fichaNaFrente = () => !$('ficha').hidden;
const nomeDaFicha = () => (ficha.novo ? 'Novo projeto' : `Configurações ${variosProjetos() ? `de ${projetos.get(ficha.pasta)?.nome}` : 'do projeto'}`);

function valoresDaFicha() {
    const valores = Object.fromEntries(CAMPOS.map((nome) => [nome, campoDe(nome).value.trim()]));
    return { ...valores, porta: Number(valores.porta) };
}

function mudancasDaFicha() {
    return Object.fromEntries(Object.entries(valoresDaFicha()).filter(([nome, valor]) => valor !== ficha.antes[nome]));
}

async function abrirNovo() {
    if (ficha?.novo) {
        return mostrarFicha(true);
    }
    const { onde, phps, php, autor, empresa, temGit, porta, node } = await ponte.opcoesDoNovo();
    const abriu = await abrirFicha(true, {
        tipo: 'types', modelo: 'site', onde, nome: empresa && `${empresa}/`, descricao: '', tipoComposer: 'project', namespace: '', autor, licenca: 'proprietary', alvo: 'ui', phps, php, porta,
    });
    if (!abriu) {
        return;
    }
    campoDe('repositorio').disabled = !temGit;
    $('ficha-git').textContent = temGit ? 'Faz o git init e o git remote add origin. Nada é enviado. No GitHub, crie o repositório vazio, sem README.' : 'O Git não está instalado nesta máquina.';
    Object.assign(ficha, { empresa, semPhp: phps.length === 0, semNode: !node });
    conferirPrograma();
    completarFicha();
    campoDe('nome').focus();
}

async function abrirConfiguracoes() {
    if (ficha && ficha.pasta === projeto.pasta) {
        return mostrarFicha(true);
    }
    await salvarArquivosDaFicha(projeto.pasta);
    if (await abrirFicha(false, await ponte.lerProjeto())) {
        avisarFicha('');
        conferirMudancas();
        campoDe('nome').focus();
    }
}

/** @returns {Promise<boolean>} false se a outra ficha ficou aberta */
async function abrirFicha(novo, valores) {
    if (!await podeFecharFicha()) {
        return false;
    }
    ficha = { novo, pasta: novo ? null : projeto.pasta };
    mexidos = new Set();
    $('ficha').querySelector('form').reset();
    $('ficha-titulo').textContent = nomeDaFicha();
    $('ficha').querySelectorAll('[data-so]').forEach((e) => { e.hidden = (e.dataset.so === 'novo') !== novo; });
    $('ficha').querySelectorAll('[data-alvo], [data-php]').forEach((e) => { e.hidden = false; });
    $('ficha').querySelectorAll('[data-ts]').forEach((e) => { e.hidden = true; });
    $('ficha-pacote').textContent = 'Composer';
    $('ficha-tipo').textContent = valores.tipo === 'types' ? 'PHP Types, com tipos conferidos' : 'PHP Padrão';
    $('ficha-enviar').textContent = novo ? 'Criar projeto' : 'Salvar';
    campoDe('php').replaceChildren(...valores.phps.map((p) => new Option(`PHP ${p.versao}`, p.caminho)));
    const licencas = { ...(novo ? {} : { '': 'Não informada' }), ...LICENCAS };
    if (!(valores.licenca in licencas)) {
        licencas[valores.licenca] = valores.licenca;
    }
    campoDe('licenca').replaceChildren(...Object.entries(licencas).map(([id, nome]) => new Option(nome, id)));
    campoDe('nome').required = campoDe('onde').required = novo;
    campoDe('namespace').readOnly = !novo;
    for (const nome of CAMPOS.filter((c) => c in valores)) {
        campoDe(nome).value = valores[nome] ?? '';
    }
    ficha.antes = valoresDaFicha();
    mostrarFicha(true);
    $('ficha').scrollTop = 0;
    return true;
}

/** Mostra a ficha por cima do editor, ou volta para ele. A aba dela continua. */
function mostrarFicha(mostrar) {
    if (mostrar) {
        deixarSo('ficha');
        ficha.novo || usarProjeto(projetos.get(ficha.pasta));
    }
    $('ficha').hidden = !mostrar;
    mostrarAreaDeTrabalho();
    desenharAbas();
}

let soFerramentas = false; // o Docker, as rotas e os bancos, abertos sem uma pasta

/** A tela inicial, ou a área de trabalho com o que há para mostrar. */
function mostrarAreaDeTrabalho() {
    const semNada = projeto === null && ficha === null && !soFerramentas;
    $('inicio').hidden = !semNada;
    $('trabalho').hidden = semNada;
    $('trabalho').classList.toggle('sem-projeto', projeto === null);
    $('trabalho').classList.toggle('so-ferramentas', projeto === null && ficha === null && soFerramentas);
}

/** Um card da tela inicial. */
function abrirFerramentaSemProjeto(qual) {
    soFerramentas = true;
    mostrarAreaDeTrabalho();
    ({ docker: abrirDocker, rotas: abrirRotas, bancos: abrirBancos })[qual]();
}

function voltarAoInicio() {
    soFerramentas = false;
    mostrarAreaDeTrabalho();
}

/** @returns {Promise<boolean>} false se a pessoa quis continuar nela */
async function podeFecharFicha() {
    if (ficha === null) {
        return true;
    }
    if (criando) {
        recado('Espere o projeto terminar de ser criado, ou cancele.');
        return false;
    }
    if (ficha.novo || Object.keys(mudancasDaFicha()).length === 0) {
        return true;
    }
    const resposta = await ponte.perguntarSalvar([nomeDaFicha()]);
    return resposta === 'salvar' ? salvarFicha() : resposta === 'descartar';
}

async function fecharFicha() {
    if (await podeFecharFicha()) {
        tirarFicha();
    }
}

function tirarFicha() {
    ficha = null;
    mostrarFicha(false);
    voltarAoArquivo();
}

function avisarFicha(texto, erro = false) {
    $('ficha-aviso').textContent = texto;
    $('ficha-aviso').classList.toggle('erro', erro);
}

/** Preenche o que dá para saber pelo nome e pelo tipo. */
function completarFicha() {
    const { nome, onde, tipoComposer } = valoresDaFicha();
    const emTs = ehDeTs();
    const pasta = emTs ? nome : nome.split('/')[1] ?? '';
    if (!mexidos.has('namespace')) {
        campoDe('namespace').value = pasta === '' ? '' : nome.split('/').map(paraClasse).join('\\');
    }
    if (!mexidos.has('licenca')) {
        campoDe('licenca').value = tipoComposer === 'library' && !emTs ? 'MIT' : 'proprietary';
    }
    // Uma library não roda sozinha.
    $('ficha').querySelectorAll('[data-alvo]').forEach((e) => { e.hidden = emTs || tipoComposer === 'library'; });
    $('ficha').querySelectorAll('[data-php]').forEach((e) => { e.hidden = emTs; });
    $('ficha').querySelectorAll('[data-ts]').forEach((e) => { e.hidden = !emTs; });
    $('ficha-pacote').textContent = emTs ? 'Dados do projeto' : 'Composer';
    campoDe('nome').placeholder = emTs ? 'minha-loja' : 'empresa/minha-loja';
    $('ficha-pasta').textContent = pasta === '' || onde === '' ? '' : `Será criado em ${juntar(onde, pasta)}`;
}

const ehDeTs = () => campoDe('tipo').value === 'typescript';

/** O nome de um projeto PHP leva a empresa na frente; o de um TypeScript, não. */
function trocouTipo() {
    const nome = campoDe('nome').value;
    campoDe('nome').value = ehDeTs() ? nome.split('/').pop() : nome.includes('/') || !ficha.empresa ? nome : `${ficha.empresa}/${nome}`;
    conferirPrograma();
}

/** Sem o PHP ou o Node.js, não dá para criar. */
function conferirPrograma() {
    const falta = ehDeTs() ? ficha.semNode : ficha.semPhp;
    $('ficha-enviar').disabled = falta;
    avisarFicha(!falta ? '' : ehDeTs() ? 'O Node.js não está nesta máquina. Instale pelo site nodejs.org e abra a IDE de novo.'
        : 'Não encontrei nenhum PHP. Abra uma pasta e baixe um, ao lado do botão Rodar.', falta);
}

/** minha-loja => MinhaLoja; uma classe não pode começar com número. */
const paraClasse = (texto) => texto.split(/[^a-z0-9]+/i).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('').replace(/^(?=\d)/, '_');

function conferirMudancas() {
    $('ficha-enviar').disabled = Object.keys(mudancasDaFicha()).length === 0;
    desenharAbas();
}

async function criarNovo() {
    criando = true;
    $('ficha').querySelector('fieldset').disabled = $('ficha-enviar').disabled = true;
    avisarFicha('Começando…');
    try {
        const criado = await ponte.criarProjeto(valoresDaFicha());
        criando = false;
        if (criado === null) {
            avisarFicha('Cancelado. Nada ficou na pasta.');
            return;
        }
        await tentar(async () => {
            tirarFicha();
            await adicionarPasta(criado.pasta);
            await abrirArquivo(criado.abrir);
        });
    } catch (e) {
        avisarFicha(e.message.replace(' Veja os detalhes em Saída.', ultima ? ` O ${ehDeTs() ? 'npm' : 'Composer'} disse: ${ultima}` : ''), true);
    } finally {
        criando = false;
        $('ficha').querySelector('fieldset').disabled = false;
        if (ficha?.novo) {
            $('ficha-enviar').disabled = false;
        }
    }
}

/** A ficha muda estes arquivos no disco; o que está no editor vai antes. */
async function salvarArquivosDaFicha(pasta) {
    for (const nome of ['composer.json', 'phptypes.json', 'tphp.json']) {
        const aberto = abertos.get(juntar(pasta, nome));
        if (aberto && estaSujo(aberto)) {
            await salvar(aberto);
        }
    }
}

/** @returns {Promise<boolean>} */
async function salvarFicha() {
    const { php, ...mudancas } = mudancasDaFicha();
    $('ficha-enviar').disabled = true;
    avisarFicha('Salvando…');
    try {
        await salvarArquivosDaFicha(ficha.pasta);
        const { lockAntigo } = Object.keys(mudancas).length > 0 ? await ponte.gravarProjeto(mudancas, ficha.pasta) : {};
        ficha.antes = { ...ficha.antes, ...mudancas };
        if (php !== undefined) {
            await usarPhp(php, projetos.get(ficha.pasta));
            ficha.antes.php = php;
        }
        avisarFicha(['Salvo.', (mudancas.porta || mudancas.alvo) && 'O servidor muda no próximo F5.',
            lockAntigo && 'O composer.lock ficou com o nome antigo: rode composer update quando puder.'].filter(Boolean).join(' '));
        return true;
    } catch (e) {
        avisarFicha(e.message, true);
        return false;
    } finally {
        conferirMudancas();
    }
}

/** O composer.json mudou por fora: sem nada por salvar, a ficha acompanha. */
async function atualizarFicha() {
    if (ficha === null || ficha.novo || Object.keys(mudancasDaFicha()).length > 0) {
        return;
    }
    const valores = await ponte.lerProjeto(ficha.pasta).catch(() => null); // pela metade, com erro
    if (valores === null || ficha === null || ficha.novo || Object.keys(mudancasDaFicha()).length > 0) {
        return;
    }
    if (valores.licenca !== '' && ![...campoDe('licenca').options].some((o) => o.value === valores.licenca)) {
        campoDe('licenca').append(new Option(valores.licenca, valores.licenca));
    }
    for (const nome of CAMPOS.filter((c) => c in valores)) {
        campoDe(nome).value = valores[nome] ?? '';
    }
    ficha.antes = valoresDaFicha();
    conferirMudancas();
}

/** Mostra a última linha do Composer, para a pessoa ver que está andando. */
let etapa = '';
let ultima = '';
function mostrarEtapa({ texto }) {
    ultima = texto.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('>')).pop() ?? ultima;
    if (criando) {
        avisarFicha(`${etapa} ${ultima}`.trim());
    }
}

function ligarNovo() {
    $('novo-inicio').onclick = () => tentar(abrirNovo);
    for (const card of document.querySelectorAll('[data-abrir-ferramenta]')) {
        card.onclick = () => abrirFerramentaSemProjeto(card.dataset.abrirFerramenta);
    }
    $('ir-ao-inicio').onclick = voltarAoInicio;
    $('ficha-escolher').onclick = () => tentar(async () => {
        campoDe('onde').value = await ponte.escolherOnde(campoDe('onde').value) ?? campoDe('onde').value;
        completarFicha();
    });
    const form = $('ficha').querySelector('form');
    form.oninput = (e) => {
        mexidos.add(e.target.name);
        if (ficha.novo) {
            e.target.name === 'tipo' && trocouTipo();
            completarFicha();
        } else {
            avisarFicha('');
            conferirMudancas();
        }
    };
    form.onsubmit = (e) => {
        e.preventDefault();
        if (!criando) {
            ficha.novo ? criarNovo() : salvarFicha();
        }
    };
    $('ficha-cancelar').onclick = () => {
        if (criando) {
            avisarFicha('Cancelando…');
            tentar(ponte.cancelarPacotes);
        } else {
            tentar(fecharFicha);
        }
    };
    ponte.ao('etapa', (texto) => { etapa = texto; ultima = ''; mostrarEtapa({ texto: '' }); });
    ponte.ao('saida', mostrarEtapa);
}
