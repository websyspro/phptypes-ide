'use strict';
/* global ponte, $, criar, tentar, recado, projeto, guardarErros, mostrarProblemas, mostrarPainel, salvarTudo, desenharArvore  */

let publicando = false;
let pacote = null; // o que ponte.situacaoDoPacote() respondeu

async function abrirPublicar() {
    await salvarTudo();
    pacote = await ponte.situacaoDoPacote();
    $('pub-nome').value = pacote.nome;
    $('pub-descricao').value = pacote.descricao;
    $('pub-pasta').value = pacote.zip.pasta;
    $('pub-repositorio').value = '';
    // Sem GitHub no projeto, o caminho mais curto é a pasta.
    $('publicar').querySelector(`[value=${pacote.git.origem ? 'packagist' : 'zip'}]`).checked = true;
    $('pub-versao').value = '';
    mudarDestino();
    avisarPublicar(pacote.avisos.join('\n'));
    $('publicar').showModal();
    ponte.escurecerBotoes(true);
    $(pacote.nome === '' ? 'pub-nome' : 'pub-versao').focus();
}

const destinoEscolhido = () => $('publicar').querySelector('[name=destino]:checked').value;

function mudarDestino() {
    const packagist = destinoEscolhido() === 'packagist';
    const { ultima, proxima } = packagist ? pacote.git : pacote.zip;
    const sugestoes = [pacote.git.proxima, pacote.zip.proxima, ''];
    if (sugestoes.includes($('pub-versao').value)) { // não troca o que a pessoa digitou
        $('pub-versao').value = proxima;
    }
    $('pub-ultima').textContent = ultima ? `A última é a ${ultima}` : 'Primeira versão';
    for (const linha of $('publicar').querySelectorAll('[data-destino]')) {
        linha.hidden = linha.dataset.destino !== destinoEscolhido();
    }
    const { origem, mudancas } = pacote.git;
    $('pub-repositorio').hidden = !packagist || origem !== null;
    $('pub-repositorio').required = packagist && origem === null;
    $('pub-origem').hidden = !packagist;
    $('pub-origem').textContent = origem ?? 'Crie um repositório vazio e público no GitHub e cole o endereço acima.';
    $('pub-mudancas').hidden = !packagist || mudancas.length === 0;
    $('pub-mudancas').querySelector('summary').textContent = mudancas.length === 1
        ? '1 arquivo mudou e vai junto' : `${mudancas.length} arquivos mudaram e vão junto`;
    $('pub-mudancas').querySelector('ul').replaceChildren(...mudancas.slice(0, 200).map((m) => criar('li', { textContent: m })),
        ...(mudancas.length > 200 ? [criar('li', { textContent: `e mais ${mudancas.length - 200}` })] : []));
}

function avisarPublicar(texto, erro = false) {
    $('pub-aviso').textContent = texto;
    $('pub-aviso').classList.toggle('erro', erro);
}

function ocuparPublicar(ocupado) {
    publicando = ocupado;
    $('publicar').querySelector('fieldset').disabled = $('pub-enviar').disabled = $('pub-cancelar').disabled = ocupado;
}

async function publicar() {
    ocuparPublicar(true);
    avisarPublicar('Conferindo…');
    try {
        const r = await ponte.publicarPacote({
            destino: destinoEscolhido(),
            nome: $('pub-nome').value.trim(),
            descricao: $('pub-descricao').value,
            versao: $('pub-versao').value.trim().replace(/^v(?=\d)/, ''),
            repositorio: $('pub-repositorio').value.trim(),
            pastaDeZips: $('pub-pasta').value.trim(),
        });
        $('publicar').close();
        guardarErros(projeto.pasta, r.erros ?? []);
        mostrarProblemas();
        if (r.erros) {
            mostrarPainel('problemas');
            recado(r.erros.length === 1 ? 'O projeto tem 1 erro. Nada foi publicado.' : `O projeto tem ${r.erros.length} erros. Nada foi publicado.`);
        } else {
            contarPublicado(r);
        }
    } catch (e) {
        avisarPublicar(e.message, true);
    } finally {
        ocuparPublicar(false);
        tentar(desenharArvore);
    }
}

function contarPublicado({ destino, nome, versao, cadastrado, pastaDeZips }) {
    if (destino === 'zip') {
        const comandos = `composer config repositories.meus-pacotes artifact "${pastaDeZips.replace(/\\/g, '/')}"\ncomposer require ${nome}`;
        recado(`${nome} ${versao} está pronto.\n\nPara usar em outro projeto, no terminal dele:\n\n${comandos}`,
            [{ nome: 'Copiar comandos', fazer: () => navigator.clipboard.writeText(comandos) }]);
    } else if (cadastrado) {
        recado(`${nome} ${versao} foi enviado. O Packagist costuma mostrar a versão nova em poucos minutos.`,
            [{ nome: 'Ver no Packagist', fazer: () => abrirSite(`https://packagist.org/packages/${nome}`) }]);
    } else {
        recado(`${nome} ${versao} foi enviado ao repositório.\n\n${cadastrado === null
            ? 'Não consegui consultar o Packagist. Se o pacote ainda não estiver lá, cadastre.'
            : 'Falta cadastrar no Packagist. É só na primeira vez: entre com o GitHub e cole o endereço do repositório.'}`,
        [{ nome: 'Cadastrar no Packagist', fazer: () => abrirSite('https://packagist.org/packages/submit') }]);
    }
}

/** A janela principal manda para o navegador. */
const abrirSite = (endereco) => { window.open(endereco); };

function ligarPublicar() {
    $('abrir-publicar').onclick = () => tentar(abrirPublicar);
    $('pub-destinos').onchange = () => {
        mudarDestino();
        avisarPublicar(pacote.avisos.join('\n')); // o erro era do outro destino
    };
    $('pub-escolher').onclick = () => tentar(async () => {
        const pasta = await ponte.escolherOnde($('pub-pasta').value, 'Onde guardar os pacotes?');
        if (pasta) {
            $('pub-pasta').value = pasta;
        }
    });
    $('publicar').querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        if (!publicando) {
            publicar();
        }
    };
    $('publicar').addEventListener('close', () => ponte.escurecerBotoes(false));
    $('publicar').addEventListener('cancel', (e) => publicando && e.preventDefault());
    $('publicar').addEventListener('keydown', (e) => e.key === 'Escape' && publicando && e.preventDefault());
    $('pub-cancelar').onclick = () => $('publicar').close();
    ponte.ao('etapa', (texto) => publicando && avisarPublicar(texto));
}
