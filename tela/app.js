'use strict';
/* global abrirBancos, abasDosBancos, ligarBancos, salvarSql, abrirRotas, abaDasRotas, mostrarRotas, fecharRotas, abasDosWorkspaces, ligarRotas, salvarRotas, abrirDocker, abrirFerramentasDoProjeto, containerAberto, abasDosContainers, ligarContainers, usarAtalhoDoContainer, usarAtalhoDasRotas, abasDosExecs, ligarExec, abasDasImagens, ligarImagens, abasDoCriar, ligarCriar, abaDoDocker, mostrarDocker, fecharDocker, ligarDocker, abrirGit, atualizarGit, ligarGit, mudanca, mostrarMudanca, fecharMudanca, nomeDaMudanca, noEditor, itensDoArquivo, itensDoCaminho, menuDaAba, menuDoEditor, icone, selo, ponte, monaco, require, abrirComposer, ligarComposer, abrirNovo, ligarNovo,
   abrirPesquisa, ligarPesquisa, ligarMenus, salvarTudo, menuAberto, ligarPublicar, abrirMenuEm, ficha, criando, nomeDaFicha, fichaNaFrente, mostrarFicha, podeFecharFicha, fecharFicha, pacote, pacoteNaFrente, nomeDoPacote, mostrarPacote, podeFecharPacote, fecharPacote, site, siteMudou, siteNaFrente, nomeDoSite, mostrarSite, podeFecharSite, fecharSite, ligarSite, ligarNavegador, medirNavegador, ligarWeb, acompanharWeb, mudouWeb,
   mudancasDaFicha, atualizarFicha, abaDosPacotes, nomeDosPacotes, trabalhar, fecharComposer, projetos, projeto, usarProjeto, donoDe, variosProjetos, mostrarServidores, mostrarSaida, guardarErros,
   DO_PROJETO, nomeDaLinguagem, ehTs, ehArquivoTs, ligarTypescript, trocarNomeDoTs, receberErrosDoProjeto, reabrirNoTphp, tirarProjeto, noProjeto, mostrarEscolhaDaSaida, abrirPasta, comecar, ligarProjetos, ligarConteudo, abrirConteudo, mostrarFerramenta, desenharFerramentas, refazerBusca, abrirConfiguracoes, ligarDicas, refazerReferencias */

const $ = (id) => document.getElementById(id);
const LINGUAGENS = {
    tphp: 'tphp', php: 'php', js: 'javascript', mjs: 'javascript', ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript', jsx: 'javascript', json: 'json', css: 'css', scss: 'scss', less: 'less', cjs: 'javascript', svg: 'xml',
    html: 'html', htm: 'html', md: 'markdown', sql: 'sql', xml: 'xml', yml: 'yaml', yaml: 'yaml', ini: 'ini', sh: 'shell',
};
/** Tipos de sugestão do Language Server Protocol => nomes do Monaco. */
const ESPECIES = { 2: 'Method', 3: 'Function', 4: 'Constructor', 5: 'Field', 6: 'Variable', 7: 'Class', 8: 'Interface', 10: 'Property', 13: 'Enum', 14: 'Keyword', 15: 'Snippet', 17: 'File', 19: 'Folder', 20: 'EnumMember', 21: 'Constant' };

let editor;
let ativo = null; // caminho do arquivo na tela
let selecionada = null; // pasta que recebe os arquivos novos
/** caminho => { caminho, nome, modelo, salvo, disco, versao, visao }; disco: o último texto lido ou gravado */
const abertos = new Map();
const expandidas = new Set();
/** Erros que o F5 achou em arquivos fechados; os dos abertos vêm do servidor. */
let errosDoF5 = [];

const nomeDe = (caminho) => caminho.split(/[\\/]/).pop();
const pastaDe = (caminho) => caminho.replace(/[\\/][^\\/]*$/, '');
const juntar = (pasta, nome) => pasta.replace(/[\\/]$/, '') + (pasta.includes('\\') ? '\\' : '/') + nome;
const estaSujo = (a) => a.modelo.getAlternativeVersionId() !== a.salvo;
/** O servidor do tphp conhece este arquivo? Num projeto PHP Padrão, sem as regras dos tipos. */
const ehTphp = (a) => ['tphp', 'php'].includes(a.modelo.getLanguageId());
/** Um servidor acompanha o que é digitado nele? */
const temServidor = (a) => ehTphp(a) || ehTs(a);

/** Fica na cópia que o F5 roda: a IDE escreve por cima a cada mudança. */
const ehDaCopia = (caminho) => /[\\/]\.phptypes[\\/]/.test(caminho);

function criar(tag, propriedades = {}, ...filhos) {
    const e = Object.assign(document.createElement(tag), propriedades);
    e.append(...filhos);
    return e;
}

/** Mostra um recado. Com ações, ele fica até a pessoa responder. */
function recado(texto, acoes = []) {
    const caixa = criar('div', { className: 'recado' }, criar('p', { textContent: texto }));
    const fechar = () => caixa.remove();
    const botoes = [...acoes, { nome: 'Fechar', fazer: () => {} }];
    caixa.append(criar('div', {}, ...botoes.map(({ nome, fazer }) => criar('button', {
        className: 'botao', textContent: nome, onclick: () => { fechar(); tentar(fazer); },
    }))));
    $('recados').append(caixa);
    if (acoes.length === 0) {
        setTimeout(fechar, 9000);
    }
}

async function tentar(funcao) {
    try {
        return await funcao();
    } catch (e) {
        recado(e.message);
    }
}

// ---------- Árvore ----------

let desenho = 0;
async function desenharArvore() {
    const este = ++desenho;
    const linhas = [];
    const percorrer = async (pasta, nivel) => {
        let itens;
        try {
            itens = await ponte.listar(pasta);
        } catch (e) {
            if (nivel === 1 && !variosProjetos()) {
                throw e;
            }
            expandidas.delete(pasta); // foi apagada
            return;
        }
        for (const item of itens) {
            if (item.gerado && !medidas.gerados) {
                continue;
            }
            linhas.push(linhaDe(item, nivel));
            if (item.pasta && expandidas.has(item.caminho)) {
                await percorrer(item.caminho, nivel + 1);
            }
        }
    };
    for (const { nome, pasta } of projetos.values()) {
        linhas.push(linhaDe({ nome, caminho: pasta, pasta: true }, 0));
        if (expandidas.has(pasta)) {
            await percorrer(pasta, 1);
        }
    }
    if (este !== desenho) {
        return; // já começou um desenho mais novo
    }
    const foco = document.activeElement?.dataset?.caminho;
    $('arvore').replaceChildren(...linhas);
    mostrarServidores();
    marcar();
    if (foco) {
        linhas.find((l) => l.dataset.caminho === foco)?.focus();
    }
}

function linhaDe(item, nivel) {
    const doProjeto = nivel === 0 ? projetos.get(item.caminho) : null;
    // A do projeto tem botões dentro, e um botão não pode ter outro.
    const linha = criar(doProjeto ? 'div' : 'button', { className: doProjeto ? 'item raiz' : 'item', title: item.caminho, tabIndex: 0 },
        item.pasta ? icone(expandidas.has(item.caminho) ? 'pastaAberta' : 'pasta') : selo(item.nome),
        criar('span', { textContent: item.nome }));
    linha.style.setProperty('--nivel', nivel);
    linha.dataset.caminho = item.caminho;
    linha.setAttribute('role', 'treeitem');
    linha.setAttribute('aria-level', nivel + 1);
    linha.classList.toggle('pasta', item.pasta);
    if (item.gerado) {
        linha.classList.add('gerado');
        linha.append(criar('small', { textContent: 'gerado' }));
    }
    if (item.pasta) {
        linha.setAttribute('aria-expanded', expandidas.has(item.caminho));
    }
    const criarAqui = (ehPasta) => () => {
        selecionada = item.pasta ? item.caminho : pastaDe(item.caminho);
        return novoItem(ehPasta);
    };
    const podeMudar = () => !doProjeto;
    linha.oncontextmenu = async (e) => {
        e.preventDefault();
        linha.focus();
        const doArquivo = item.pasta ? [] : await itensDoArquivo(item.caminho, true);
        const novos = [['Novo arquivo', criarAqui(false)], ['Nova pasta', criarAqui(true)]];
        abrirMenuEm(e.clientX, e.clientY, item.pasta ? [
            ...(doProjeto ? itensDoProjeto(doProjeto) : []),
            ...novos,
            null,
            ['Renomear', () => renomear(item), 'F2', podeMudar],
            ['Excluir', () => excluir(item), 'Delete', podeMudar],
            null,
            ...itensDoCaminho(item.caminho),
        ] : [...doArquivo, null, ...novos]);
    };
    linha.onkeydown = (e) => {
        const fazer = { Delete: excluir, F2: renomear }[e.key];
        if (fazer && podeMudar()) {
            e.preventDefault();
            tentar(() => fazer(item));
        } else if (doProjeto && e.target === linha && ['Enter', ' '].includes(e.key)) {
            e.preventDefault();
            linha.click();
        }
    };
    linha.onclick = () => tentar(async () => {
        if (!item.pasta) {
            selecionada = pastaDe(item.caminho);
            return abrirArquivo(item.caminho);
        }
        selecionada = item.caminho;
        if (abaNaFrente() === null) {
            usarProjeto(donoDe(item.caminho));
        }
        if (!expandidas.delete(item.caminho)) {
            expandidas.add(item.caminho);
        }
        return desenharArvore();
    });
    return linha;
}

/** O que só a linha de um projeto tem. */
const itensDoProjeto = (p) => [
    !p.ligado
        ? [p.node ? 'Rodar' : 'Compilar e rodar', () => rodar(false, p), p === projeto ? 'F5' : '', () => !p.rodando]
        : ['Parar servidor', () => ponte.parar(p.pasta), p === projeto ? 'Shift+F5' : ''],
    ...(p.node ? [] : [['Configurações do projeto…', noProjeto(p, abrirConfiguracoes)]]),
    ['Fechar projeto', () => tirarProjeto(p), '', undefined, 'Só sai da janela. Nada é apagado'],
    null,
];

/** Abre as pastas em volta, para o item aparecer na lista. */
async function mostrarNaArvore(caminho) {
    mostrarFerramenta('arquivos');
    const { pasta: raiz } = donoDe(caminho);
    for (let p = pastaDe(caminho); dentroDe(p, raiz); p = pastaDe(p)) {
        expandidas.add(p);
        if (p === raiz) {
            break;
        }
    }
    await desenharArvore();
}

/** Roda um script do composer.json, depois de salvar e compilar. A saída vai para o painel. */
async function rodarScript(caminho, nome, ignorarTipos = false) {
    await salvarTudo();
    const { erros = [], semPhp: faltaPhp, mensagem } = await ponte.rodarScript(caminho, nome, ignorarTipos);
    if (faltaPhp) {
        return semPhp();
    }
    const p = donoDe(caminho);
    p.node || guardarErros(p.pasta, erros);
    mostrarProblemas();
    erros.length > 0 ? mostrarPainel('problemas') : mostrarSaida(p);
    if (mensagem === undefined) {
        return undefined;
    }
    return recado(erros.length > 0 ? `O projeto tem ${erros.length === 1 ? '1 erro' : `${erros.length} erros`}, e o script ${nome} não rodou.` : mensagem,
        [{ nome: 'Rodar mesmo assim', fazer: () => rodarScript(caminho, nome, true) }]);
}

async function gerarDist() {
    const p = projeto;
    await salvarTudo();
    const { erros = [], semPhp: faltaPhp, mensagem, pasta } = await ponte.gerarDist(p.pasta);
    if (faltaPhp) {
        return semPhp();
    }
    guardarErros(p.pasta, erros);
    mostrarProblemas();
    if (mensagem !== undefined) {
        erros.length > 0 ? mostrarPainel('problemas') : mostrarSaida(p);
        return recado(erros.length > 0 ? `O projeto tem ${erros.length === 1 ? '1 erro' : `${erros.length} erros`}, e a dist não foi gerada.` : mensagem);
    }
    await desenharArvore();
    return recado('A pasta dist está pronta. O vendor fica de fora: quem o monta é o composer install.', [{ nome: 'Mostrar no Explorador', fazer: () => ponte.mostrarNoExplorador(pasta) }]);
}

let comandoRodando = null; // "composer update"

/** Compila só este arquivo. @returns {Promise<?string>} o .php gerado, ou null se há erros */
async function gerarPhp(caminho) {
    const aberto = abertos.get(caminho);
    if (aberto && estaSujo(aberto)) {
        await salvar(aberto);
    }
    const { gerado, erros = [], semPhp: faltaPhp, mensagem } = await ponte.compilarArquivo(caminho);
    if (faltaPhp) {
        semPhp();
        return null;
    }
    // Os erros antigos dos arquivos que acabaram de ser conferidos não valem mais.
    errosDoF5 = [...errosDoF5.filter((e) => e.arquivo !== caminho && !erros.some((n) => n.arquivo === e.arquivo)), ...erros];
    mostrarProblemas();
    if (!gerado) {
        mostrarPainel('problemas');
        recado(erros.length > 0 ? `${nomeDe(caminho)} tem erro, e o PHP não foi gerado.` : mensagem);
        return null;
    }
    return gerado;
}

const dentroDe = (caminho, base) => caminho === base || caminho.startsWith(juntar(base, ''));

/** Troca o nome na própria árvore. Um .tphp leva junto o .php que ele gerou. */
function renomear({ caminho, nome, pasta }) {
    const linha = [...$('arvore').children].find((l) => l.dataset.caminho === caminho);
    const campo = criar('input', { value: nome, spellcheck: false });
    const caixa = criar('div', { className: 'item' }, campo);
    caixa.style.setProperty('--nivel', linha.style.getPropertyValue('--nivel'));
    linha.replaceWith(caixa);
    campo.focus();
    campo.setSelectionRange(0, pasta || nome.lastIndexOf('.') < 1 ? nome.length : nome.lastIndexOf('.'));
    pedirNome(campo, async (novo) => {
        caixa.remove();
        try {
            if (novo !== null && novo !== nome) {
                await trocarNome(caminho, novo, pasta);
            }
        } finally {
            await desenharArvore();
        }
    });
}

/** Troca o nome do arquivo e, se ele tem o nome da classe que declara, o da classe em todo o projeto. */
async function trocarNome(caminho, novo, ehPasta = false) {
    const para = juntar(pastaDe(caminho), novo);
    const ehPhp = (c) => /\.t?php$/i.test(c);
    if (!ehPasta && donoDe(caminho).node && ehArquivoTs(caminho) && ehArquivoTs(para)) {
        return trocarNomeDoTs(caminho, para);
    }
    let classe = { textos: [] };
    if (!ehPasta && ehPhp(caminho) && ehPhp(para)) {
        const pedido = { de: caminho, para };
        classe = await ponte.trocasDaClasse(pedido);
        if (classe.textos.length > 0 && [...abertos.values()].some(estaSujo)) {
            await salvarTudo(); // o projeto muda inteiro: metade salva não funcionaria
            classe = await ponte.trocasDaClasse(pedido);
        }
    }
    await aplicarTrocas(classe.textos, { de: caminho, para, ehPasta });
    if (classe.textos.length > 0) {
        const semExtensao = (c) => nomeDe(c).replace(/\.\w+$/, '');
        contarTroca(semExtensao(caminho), semExtensao(para), classe.textos.length, () => trocarNome(para, nomeDe(caminho)));
    }
}

/**
 * @param {{ caminho: string, trocas: object[] }[]} textos
 * @param {?{ de: string, para: string, ehPasta?: boolean }} arquivo o que muda de nome junto
 * @param {string} feito para contar o que aconteceu, se um arquivo falhar
 */
async function aplicarTrocas(textos, arquivo, feito = 'A classe mudou de nome') {
    // Lê e calcula tudo antes: se algo falhar aqui, nada mudou.
    const fechados = [];
    for (const { caminho, trocas } of textos.filter((t) => !abertos.has(t.caminho))) {
        fechados.push({ caminho, texto: trocarTrechos(await ponte.ler(caminho), trocas) });
    }
    let nomeNovo = (c) => c;
    if (arquivo) {
        const nomes = await ponte.renomear(arquivo.de, nomeDe(arquivo.para));
        await seguirNomes(nomes, arquivo.ehPasta);
        nomeNovo = (c) => nomes.find(({ de }) => de === c)?.para ?? c;
    }
    const falharam = [];
    const tentarGravar = async (caminho, gravar) => {
        try {
            await gravar();
        } catch {
            falharam.push(nomeDe(caminho));
        }
    };
    for (const { caminho, trocas } of textos) {
        const aberto = abertos.get(nomeNovo(caminho));
        const fechado = fechados.find((f) => f.caminho === caminho);
        if (fechado) {
            await tentarGravar(caminho, () => ponte.gravar(nomeNovo(caminho), fechado.texto));
        } else if (aberto) {
            aberto.modelo.pushStackElement();
            aberto.modelo.pushEditOperations([], trocas.map((t) => ({ range: paraIntervalo(t.range), text: t.newText })), () => null);
            aberto.modelo.pushStackElement();
            await tentarGravar(caminho, () => salvar(aberto));
        }
    }
    if (falharam.length > 0) {
        throw new Error(`${feito}, mas não consegui gravar: ${falharam.join(', ')}. Faça a troca nesses arquivos.`);
    }
}

/** @param {{ range: object, newText: string }[]} trocas em linha e coluna, sem se sobrepor */
function trocarTrechos(texto, trocas) {
    const inicios = [0, ...[...texto.matchAll(/\r\n|\r|\n/g)].map((m) => m.index + m[0].length)];
    const posicao = ({ line, character }) => inicios[line] + character;
    return [...trocas].sort((a, b) => posicao(b.range.start) - posicao(a.range.start))
        .reduce((t, { range, newText }) => t.slice(0, posicao(range.start)) + newText + t.slice(posicao(range.end)), texto);
}

function contarTroca(antigo, novo, total, desfazer) {
    recado(`A classe ${antigo} agora é ${novo}, em ${total === 1 ? '1 arquivo' : `${total} arquivos`}.${
        projeto.servidor === null ? '' : ' Aperte F5 para a página usar o nome novo.'}`, [{ nome: 'Desfazer', fazer: desfazer }]);
}

/** F2 no código. */
async function renomearNoCursor(modelo, posicao, novo) {
    const pedido = { uri: modelo.uri.toString(), position: posicao, nome: novo };
    const { nome: antigo } = await ponte.classeNoCursor(pedido.uri, posicao);
    if (novo === antigo) {
        return;
    }
    await salvarTudo();
    const { textos, arquivo } = await ponte.trocasDaClasse(pedido);
    await aplicarTrocas(textos, arquivo);
    await desenharArvore();
    contarTroca(antigo, novo, textos.length, async () => {
        // O mesmo lugar, agora com o nome novo; a aba pode ter mudado de arquivo.
        const volta = arquivo
            ? { de: arquivo.para, para: arquivo.de }
            : { ...pedido, nome: antigo };
        const r = await ponte.trocasDaClasse(volta);
        await aplicarTrocas(r.textos, arquivo ? volta : null);
        await desenharArvore();
    });
}

/** As abas abertas passam para o nome novo, com o que ainda não foi salvo. */
async function seguirNomes(trocas, ehPasta) {
    const novoDe = (c) => {
        const troca = trocas.find(({ de }) => dentroDe(c, de));
        return troca ? troca.para + c.slice(troca.de.length) : c;
    };
    const ordem = [...abertos.keys()].map(novoDe);
    const [eraAtivo, vista] = [ativo && novoDe(ativo), editor.saveViewState()];
    const movidos = [...abertos].filter(([c]) => novoDe(c) !== c).map(([c, a]) => ({ c, texto: estaSujo(a) ? a.modelo.getValue() : null }));
    for (const p of [...expandidas].filter((p) => novoDe(p) !== p)) {
        expandidas.delete(p);
        expandidas.add(novoDe(p));
    }
    selecionada = novoDe(selecionada);
    errosDoF5 = errosDoF5.map((e) => ({ ...e, arquivo: novoDe(e.arquivo) }));
    if (ehPasta) {
        const p = donoDe(trocas[0].para);
        [...abertos].filter(([c, a]) => novoDe(c) === c && temServidor(a) && dentroDe(c, p.pasta)).forEach(([, a]) => avisarAbertura(a)); // o tphp é novo
    }
    const noComposer = !$('composer').hidden;
    for (const { c, texto } of movidos) {
        descartar(c);
        await abrirArquivo(novoDe(c));
        if (texto !== null) {
            const { modelo } = abertos.get(novoDe(c));
            modelo.pushEditOperations([], [{ range: modelo.getFullModelRange(), text: texto }], () => null);
        }
    }
    if (movidos.length > 0) {
        const novos = new Map(abertos);
        abertos.clear();
        ordem.forEach((c) => abertos.set(c, novos.get(c)));
        ativar(eraAtivo);
        if (movidos.some(({ c }) => novoDe(c) === eraAtivo)) {
            editor.restoreViewState(vista);
        }
        if (noComposer) {
            abrirComposer(true);
        }
    }
    mostrarProblemas();
}

/** @param {(nome: ?string) => Promise<void>} responder null se a pessoa desistiu */
function pedirNome(campo, responder) {
    let terminou = false;
    const terminar = (nome) => tentar(async () => {
        if (!terminou) {
            terminou = true;
            await responder(nome || null);
        }
    });
    campo.onblur = () => terminar(null);
    campo.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') {
            terminar(e.key === 'Enter' ? campo.value.trim() : null);
        }
    };
}

/** Um .tphp leva junto o .php que ele gerou. */
async function excluir({ caminho, pasta }) {
    const temSujos = [...abertos].some(([c, a]) => dentroDe(c, caminho) && estaSujo(a));
    const sairam = await ponte.excluir(caminho, temSujos);
    if (sairam === null) {
        return;
    }
    const saiu = (c) => sairam.some((s) => dentroDe(c, s));
    const ordem = [...abertos.keys()];
    const i = ordem.indexOf(ativo);
    ordem.filter(saiu).forEach(descartar);
    if (ativo !== null && saiu(ativo)) {
        ativar(ordem.slice(i + 1).find((c) => !saiu(c)) ?? ordem.slice(0, i).findLast((c) => !saiu(c)) ?? null);
    } else {
        desenharAbas();
    }
    [...expandidas].filter(saiu).forEach((p) => expandidas.delete(p));
    if (saiu(selecionada)) {
        selecionada = donoDe(caminho).pasta;
    }
    errosDoF5 = errosDoF5.filter((e) => !saiu(e.arquivo));
    if (pasta) {
        reabrirNoTphp(donoDe(caminho));
    }
    mostrarProblemas();
    await desenharArvore();
}

/** Pede o nome na própria árvore. Aceita "pasta/arquivo.php". */
async function novoItem(ehPasta) {
    if (!projeto) {
        return;
    }
    const pasta = selecionada;
    const { pasta: raiz } = donoDe(pasta);
    mostrarFerramenta('arquivos');
    for (let p = pasta; p.length >= raiz.length; p = pastaDe(p)) {
        expandidas.add(p); // inclusive as de cima, se estavam fechadas
        if (p === raiz) {
            break;
        }
    }
    await desenharArvore();
    const mae = [...$('arvore').children].find((l) => l.dataset.caminho === pasta);
    const campo = criar('input', { placeholder: ehPasta ? 'nome da pasta' : `arquivo.${projeto.node ? 'ts' : 'php'}`, spellcheck: false });
    const linha = criar('div', { className: 'item' }, campo);
    linha.style.setProperty('--nivel', mae ? Number(mae.style.getPropertyValue('--nivel')) + 1 : 0);
    mae ? mae.after(linha) : $('arvore').prepend(linha);
    campo.focus();

    pedirNome(campo, async (nome) => {
        linha.remove();
        if (nome !== null) {
            const caminho = juntar(pasta, pasta.includes('\\') ? nome.replace(/\//g, '\\') : nome);
            await ponte.criar(caminho, ehPasta);
            for (let p = pastaDe(caminho); p.length > raiz.length; p = pastaDe(p)) {
                expandidas.add(p);
            }
            await desenharArvore();
            if (!ehPasta) {
                await abrirArquivo(caminho);
            }
        }
    });
}

// ---------- Arquivos abertos ----------

async function abrirArquivo(caminho, linha, coluna = 1) {
    if (!abertos.has(caminho)) {
        const texto = await ponte.ler(caminho);
        if (!abertos.has(caminho)) { // dois cliques rápidos
            abertos.set(caminho, novoAberto(caminho, texto));
        }
    }
    ativar(caminho);
    if (linha) {
        editor.setPosition({ lineNumber: linha, column: coluna });
        editor.revealLineInCenterIfOutsideViewport(linha);
    }
    editor.focus();
}

/** Um .html com PHP dentro é tratado como um .php. */
function linguagemDe(caminho, texto) {
    const linguagem = LINGUAGENS[nomeDe(caminho).split('.').pop().toLowerCase()] ?? 'plaintext';
    if (DO_PROJETO[linguagem] && donoDe(caminho)?.node) {
        return DO_PROJETO[linguagem];
    }
    return linguagem === 'html' && /<\?(php\b|=)/i.test(texto) ? 'php' : linguagem;
}

/** O PHP entrou no .html, ou saiu dele. */
function acertarLinguagem(aberto) {
    const { modelo, caminho } = aberto;
    if (modelo.isDisposed() || modelo.getLanguageId() === linguagemDe(caminho, modelo.getValue())) {
        return;
    }
    if (temServidor(aberto)) {
        ponte.documento('didClose', { textDocument: { uri: modelo.uri.toString() } });
        monaco.editor.setModelMarkers(modelo, 'tphp', []);
    }
    monaco.editor.setModelLanguage(modelo, linguagemDe(caminho, modelo.getValue()));
    temServidor(aberto) && avisarAbertura(aberto);
    if (caminho === ativo) {
        $('linguagem').textContent = nomeDaLinguagem(modelo.getLanguageId());
    }
}

function novoAberto(caminho, texto) {
    const modelo = monaco.editor.createModel(texto, linguagemDe(caminho, texto), monaco.Uri.file(caminho));
    const aberto = { caminho, nome: nomeDe(caminho), modelo, salvo: modelo.getAlternativeVersionId(), disco: modelo.getValue(), versao: 1, visao: null };
    if (temServidor(aberto)) {
        avisarAbertura(aberto);
    }
    acompanharWeb(aberto);
    modelo.onDidChangeContent(() => {
        if (temServidor(aberto)) {
            ponte.documento('didChange', {
                textDocument: { uri: modelo.uri.toString(), version: ++aberto.versao },
                contentChanges: [{ text: modelo.getValue() }],
            });
        }
        setTimeout(() => acertarLinguagem(aberto)); // depois que todos souberem da mudança
        desenharAbas();
    });
    return aberto;
}

function avisarAbertura({ modelo, versao }) {
    ponte.documento('didOpen', {
        textDocument: { uri: modelo.uri.toString(), languageId: 'tphp', version: versao, text: modelo.getValue() },
    });
}

function ativar(caminho) {
    if (ativo && abertos.has(ativo)) {
        abertos.get(ativo).visao = editor.saveViewState();
    }
    ativo = caminho;
    if (caminho) {
        usarProjeto(donoDe(caminho));
        deixarSo(null);
    }
    const aberto = abertos.get(caminho);
    editor.setModel(aberto?.modelo ?? null);
    editor.updateOptions({ readOnly: caminho !== null && ehDaCopia(caminho), readOnlyMessage: { value: 'Este arquivo é gerado. Mude o original.' } });
    if (aberto?.visao) {
        editor.restoreViewState(aberto.visao);
    }
    $('vazio').hidden = Boolean(aberto);
    $('linguagem').textContent = nomeDaLinguagem(aberto?.modelo.getLanguageId());
    mostrarPosicao();
    desenharAbas();
    document.querySelector('.aba.ativa')?.scrollIntoView({ inline: 'nearest' });
}

function desenharAbas() {
    const naFrente = abaNaFrente();
    const nomes = [...abertos.values()].map((a) => a.nome);
    const abas = [...abertos.values()].map((a) => {
        const repetido = variosProjetos() && nomes.indexOf(a.nome) !== nomes.lastIndexOf(a.nome);
        const titulo = criar('button', { title: a.caminho, onclick: () => { ativar(a.caminho); editor.focus(); } }, selo(a.nome), a.nome,
            ...(repetido ? [criar('small', { textContent: donoDe(a.caminho)?.nome ?? '' })] : []));
        titulo.setAttribute('role', 'tab');
        titulo.setAttribute('aria-selected', a.caminho === naFrente);
        const fechar = criar('button', { className: 'fechar', title: 'Fechar (Ctrl+W)', onclick: () => tentar(() => fecharArquivo(a.caminho)) });
        fechar.setAttribute('aria-label', `Fechar ${a.nome}`);
        const aba = criar('div', { className: 'aba', onauxclick: (e) => e.button === 1 && fechar.click(), oncontextmenu: (e) => menuDaAba(e, a.caminho) }, titulo, fechar);
        aba.classList.toggle('ativa', a.caminho === naFrente);
        aba.classList.toggle('suja', estaSujo(a));
        return aba;
    });
    $('abas').replaceChildren(...abas, ...abasDaIde().map(desenharAbaDaIde));
    marcar();
}

/** As que não são arquivos: o antes e agora do Git, o Docker, as rotas, os bancos, os pacotes do Composer, Novo projeto ou Configurações do projeto, Publicar projeto e Publicar pacote. Ficam depois dos arquivos. */
const abasDaIde = () => [
    ...(mudanca ? [{ id: 'mudanca', nome: nomeDaMudanca(), desenho: 'git', mostrar: () => mostrarMudanca(true), fechar: fecharMudanca }] : []),
    ...(abaDoDocker ? [{ id: 'docker-pagina', nome: 'Ferramentas do projeto', desenho: 'docker', mostrar: abrirFerramentasDoProjeto, fechar: fecharDocker }] : []),
    ...abasDosContainers(),
    ...abasDosExecs(),
    ...abasDasImagens(),
    ...abasDoCriar(),
    ...abasDosWorkspaces(),
    ...(abaDasRotas ? [{ id: 'rota-pagina', nome: 'Rotas', desenho: 'rotas', mostrar: abrirRotas, fechar: fecharRotas }] : []),
    ...abasDosBancos(),
    ...(abaDosPacotes ? [{ id: 'composer', nome: nomeDosPacotes(), desenho: 'pacote', mostrar: () => abrirComposer(true), fechar: fecharComposer }] : []),
    ...(ficha ? [{ id: 'ficha', nome: nomeDaFicha(), desenho: ficha.novo ? 'mais' : 'ajustes', mostrar: () => mostrarFicha(true), fechar: fecharFicha,
        suja: !ficha.novo && ficha.antes !== undefined && Object.keys(mudancasDaFicha()).length > 0 }] : []),
    ...(site ? [{ id: 'site', nome: nomeDoSite(), desenho: 'nuvem', mostrar: () => mostrarSite(true), fechar: fecharSite, suja: site.antes !== undefined && siteMudou() }] : []),
    ...(pacote ? [{ id: 'publicar', nome: nomeDoPacote(), desenho: 'publicar', mostrar: () => mostrarPacote(true), fechar: fecharPacote }] : []),
];

const PAGINAS = ['mudanca', 'docker-pagina', 'container-pagina', 'envio-pagina', 'files-pagina', 'exec-pagina', 'imagens-pagina', 'criar-pagina', 'workspaces-pagina', 'rota-pagina', 'conexao-pagina', 'tabela-pagina', 'sql-pagina', 'salvos-pagina', 'composer', 'ficha', 'site', 'publicar'];

/** @returns {?string} o id de uma aba da IDE, o caminho de um arquivo ou null */
const abaNaFrente = () => PAGINAS.find((id) => !$(id).hidden) ?? ativo;

/** Tira da frente do editor as outras abas da IDE. Elas continuam abertas. */
function deixarSo(id) {
    PAGINAS.filter((p) => p !== id).forEach((p) => { $(p).hidden = true; });
    $('abrir-composer').setAttribute('aria-pressed', id === 'composer');
}

function desenharAbaDaIde({ id, nome, desenho, mostrar, fechar, suja = false }) {
    const titulo = criar('button', { onclick: mostrar }, icone(desenho), nome);
    titulo.setAttribute('role', 'tab');
    titulo.setAttribute('aria-selected', id === abaNaFrente());
    const botao = criar('button', { className: 'fechar', title: 'Fechar (Ctrl+W)', onclick: () => tentar(fechar) });
    botao.setAttribute('aria-label', `Fechar ${nome}`);
    const aba = criar('div', { className: 'aba', onauxclick: (e) => e.button === 1 && botao.click() }, titulo, botao);
    aba.classList.toggle('ativa', id === abaNaFrente());
    aba.classList.toggle('suja', suja);
    return aba;
}

async function salvar(aberto) {
    const versao = aberto.modelo.getAlternativeVersionId();
    const texto = aberto.modelo.getValue();
    await ponte.gravar(aberto.caminho, texto);
    aberto.disco = texto;
    aberto.salvo = versao; // o que foi digitado durante a gravação continua por salvar
    desenharAbas();
}

/** @returns {Promise<boolean>} se pode continuar: salvos, ou descartados pela pessoa */
async function resolverSujos(lista) {
    const sujos = lista.filter(estaSujo);
    if (sujos.length === 0) {
        return true;
    }
    const resposta = await ponte.perguntarSalvar(sujos.map((a) => a.nome));
    if (resposta === 'salvar') {
        for (const a of sujos) {
            await salvar(a);
        }
    }
    return resposta !== 'cancelar';
}

async function fecharArquivo(caminho) {
    if (!await resolverSujos([abertos.get(caminho)])) {
        return;
    }
    const ordem = [...abertos.keys()];
    const i = ordem.indexOf(caminho);
    descartar(caminho);
    if (caminho === ativo) {
        ativar(ordem[i + 1] ?? ordem[i - 1] ?? null);
    } else {
        desenharAbas();
    }
    mostrarProblemas();
}

function descartar(caminho) {
    const aberto = abertos.get(caminho);
    abertos.delete(caminho);
    if (temServidor(aberto)) {
        ponte.documento('didClose', { textDocument: { uri: aberto.modelo.uri.toString() } });
    }
    aberto.modelo.dispose();
    if (abertos.size === 0) {
        ativar(null);
    }
}

/** O Ctrl+Z traz de volta o que estava no editor. */
function usarDoDisco(aberto, texto) {
    aberto.modelo.pushEditOperations([], [{ range: aberto.modelo.getFullModelRange(), text: texto }], () => null);
    aberto.disco = texto;
    aberto.salvo = aberto.modelo.getAlternativeVersionId();
    desenharAbas();
}

const reverter = async (aberto) => usarDoDisco(aberto, await ponte.ler(aberto.caminho));

async function mudouNoDisco(mudancas) {
    refazerBusca();
    atualizarGit();
    refazerReferencias();
    mudouWeb(mudancas);
    if (mudancas.some((m) => m.estrutura) && !$('arvore').querySelector('input')) {
        await desenharArvore();
    }
    if (mudancas.some((m) => ['composer.json', 'phptypes.json', 'tphp.json'].some((n) => ficha?.pasta && m.caminho === juntar(ficha.pasta, n)))) {
        await atualizarFicha();
    }
    for (const { caminho, existe } of mudancas) {
        const aberto = abertos.get(caminho);
        if (!aberto || !existe) {
            continue;
        }
        const texto = await ponte.ler(caminho);
        if (texto === aberto.disco || texto === aberto.modelo.getValue() || !abertos.has(caminho)) {
            continue; // o aviso é da própria IDE, que criou ou salvou
        }
        aberto.disco = texto;
        const trocar = () => usarDoDisco(aberto, texto);
        if (!estaSujo(aberto)) {
            trocar();
        } else {
            recado(`${aberto.nome} mudou fora da IDE, e aqui há mudanças não salvas.`, [{ nome: 'Usar a versão do disco', fazer: trocar }]);
        }
    }
}

// ---------- Problemas ----------

function listaDeProblemas() {
    const dosAbertos = [...abertos.values()].flatMap((a) => monaco.editor.getModelMarkers({ resource: a.modelo.uri })
        .filter((m) => m.severity >= monaco.MarkerSeverity.Warning)
        .map((m) => ({ arquivo: a.caminho, linha: m.startLineNumber, coluna: m.startColumn, mensagem: m.message, aviso: m.severity === monaco.MarkerSeverity.Warning })));
    return [...dosAbertos, ...errosDoF5.filter((e) => !abertos.has(e.arquivo))];
}

function mostrarProblemas() {
    const problemas = listaDeProblemas();
    $('total').textContent = problemas.length;
    $('total').classList.toggle('tem', problemas.length > 0);
    $('problemas').replaceChildren(...(problemas.length === 0
        ? [criar('p', { textContent: 'Nenhum problema.' })]
        : problemas.map((p) => criar('button', {
            className: p.aviso ? 'problema aviso' : 'problema',
            onclick: () => tentar(() => abrirArquivo(p.arquivo, p.linha, p.coluna)),
        }, selo(p.arquivo), criar('span', { textContent: p.mensagem }), criar('small', { textContent: `${variosProjetos() ? `${donoDe(p.arquivo)?.nome} · ` : ''}${nomeDe(p.arquivo)}:${p.linha}` })))));
    $('resumo').hidden = false;
    $('resumo').classList.toggle('tem', problemas.length > 0);
    $('resumo').textContent = problemas.length === 0 ? 'Sem problemas' : (problemas.length === 1 ? '1 problema' : `${problemas.length} problemas`);
    marcar(problemas);
}

/** Destaca na árvore e nas abas o arquivo ativo e os que têm erro. */
function marcar(problemas = listaDeProblemas()) {
    const comErro = new Set(problemas.filter((p) => !p.aviso).map((p) => p.arquivo));
    for (const linha of $('arvore').children) {
        linha.classList.toggle('ativo', linha.dataset.caminho === ativo);
        linha.classList.toggle('com-erro', comErro.has(linha.dataset.caminho));
    }
    [...abertos.keys()].forEach((c, i) => $('abas').children[i]?.classList.toggle('com-erro', comErro.has(c)));
}

function receberDiagnosticos({ uri, diagnostics }) {
    const modelo = monaco.editor.getModel(monaco.Uri.parse(uri));
    if (modelo) {
        monaco.editor.setModelMarkers(modelo, 'tphp', diagnostics.map((d) => ({
            ...paraIntervalo(d.range), message: d.message, severity: monaco.MarkerSeverity.Error,
        })));
        mostrarProblemas();
    }
}

const paraIntervalo = ({ start, end }) => ({
    startLineNumber: start.line + 1, startColumn: start.character + 1, endLineNumber: end.line + 1, endColumn: end.character + 1,
});

function mostrarPainel(nome) {
    recolherPainel(false);
    for (const botao of document.querySelectorAll('[data-painel]')) {
        const este = botao.dataset.painel === nome;
        botao.setAttribute('aria-selected', este);
        $(botao.dataset.painel).hidden = !este;
    }
    mostrarEscolhaDaSaida();
}

const LETRA = 14;
/** Tamanhos que a pessoa escolheu, lembrados nesta máquina. */
const medidas = JSON.parse(localStorage.getItem('medidas') ?? '{}');
function medir(nome, valor) {
    medidas[nome] = valor;
    localStorage.setItem('medidas', JSON.stringify(medidas));
    aplicarMedidas();
}

function aplicarMedidas() {
    const { lateral = 250, painel = 180, recolhido = false, semLateral = false, letra = LETRA, minimapa = true } = medidas;
    $('lateral').hidden = $('divisor').hidden = semLateral;
    desenharFerramentas();
    editor?.updateOptions({ fontSize: letra, lineHeight: Math.round(letra * 1.57), minimap: { enabled: minimapa } });
    $('lateral').style.width = `${lateral}px`;
    $('painel').style.height = recolhido ? '' : `${painel}px`;
    $('painel').classList.toggle('recolhido', recolhido);
    $('divisor-painel').hidden = recolhido;
    $('recolher').setAttribute('aria-expanded', !recolhido);
    medirNavegador();
}

function esconderLateral(semLateral = !medidas.semLateral) {
    if (semLateral !== Boolean(medidas.semLateral)) {
        medir('semLateral', semLateral);
    }
}

function mostrarMinimapa() {
    medir('minimapa', medidas.minimapa === false);
}

/** O .php que o tphp gera só aparece se a pessoa quiser. */
async function mostrarGerados() {
    medir('gerados', !medidas.gerados);
    refazerBusca(0);
    await desenharArvore();
}

/** @param {number} passo 0 volta ao normal */
function mudarLetra(passo) {
    medir('letra', passo === 0 ? LETRA : entre(9, (medidas.letra ?? LETRA) + passo, 32));
}

function recolherPainel(recolhido = !medidas.recolhido) {
    if (recolhido !== Boolean(medidas.recolhido)) {
        medir('recolhido', recolhido);
    }
}

function arrastar(divisor, aoMover) {
    divisor.onpointerdown = (e) => {
        divisor.setPointerCapture(e.pointerId);
        document.body.classList.add('arrastando'); // a página do painel não fica com o mouse
        divisor.onpointermove = aoMover;
        divisor.onpointerup = divisor.onpointercancel = () => {
            divisor.onpointermove = null;
            document.body.classList.remove('arrastando');
        };
    };
}
const entre = (minimo, valor, maximo) => Math.round(Math.max(minimo, Math.min(valor, maximo)));

// ---------- F5 ----------

async function rodar(ignorarTipos = false, p = projeto) {
    if (!p || p.rodando) {
        return;
    }
    p.rodando = true;
    mostrarServidores();
    try {
        for (const a of [...abertos.values()].filter((x) => estaSujo(x) && dentroDe(x.caminho, p.pasta))) {
            await salvar(a);
        }
        const r = await ponte.rodar({ pasta: p.pasta, ativo, ignorarTipos });
        const erros = r.erros ?? [];
        p.node || guardarErros(p.pasta, erros); // os do TypeScript não dependem do F5
        mostrarProblemas();
        if (r.semPhp) {
            semPhp();
        } else if (r.semPacotes) {
            recado(`Os pacotes de ${p.nome} ainda não foram instalados.`, [{ nome: 'Instalar e rodar', fazer: () => instalarERodar(p) }]);
        } else if (erros.length > 0) {
            mostrarPainel('problemas');
            const total = erros.length === 1 ? '1 erro' : `${erros.length} erros`;
            recado(`O projeto${variosProjetos() ? ` ${p.nome}` : ''} tem ${total} e não foi iniciado.`, [{ nome: 'Rodar mesmo assim', fazer: () => rodar(true, p) }]);
        } else {
            mostrarSaida(p);
            r.ok || recado(r.mensagem);
        }
    } catch (e) {
        mostrarSaida(p);
        recado(e.message);
    } finally {
        p.rodando = false;
        mostrarServidores();
    }
}

async function instalarERodar(p) {
    mostrarSaida(p);
    if (await trabalhar('Instalando os pacotes…', () => ponte.instalarPacotes(p.pasta), p)) {
        await rodar(false, p);
    }
}

function semPhp() {
    recado('O tphp precisa do PHP 8.1 ou mais novo, e não encontrei nenhum. Mostre onde está o php.exe.', [{
        nome: 'Escolher', fazer: adicionarPhp,
    }]);
}

// ---------- Versões do PHP ----------

/** @param {boolean} avisar se nenhum PHP serve para o tphp */
async function mostrarPhp(avisar = false) {
    const p = projeto;
    if (p.node) {
        return mostrarNode(p);
    }
    const { lista, atual, temTphp } = await ponte.phps();
    if (p !== projeto) {
        return; // já passou para outro
    }
    $('versao').hidden = false;
    $('versao').title = 'Versão do PHP deste projeto';
    $('versao').setAttribute('aria-haspopup', 'true');
    $('versao').textContent = atual ? `PHP ${atual.versao}` : 'Sem PHP';
    $('instaladas').replaceChildren(...lista.map((p) => {
        const botao = criar('button', { title: p.caminho, onclick: () => tentar(() => usarPhp(p.caminho)) },
            `PHP ${p.versao}`, criar('small', { textContent: p.caminho }));
        botao.setAttribute('role', 'menuitemradio');
        botao.setAttribute('aria-checked', p.caminho === atual?.caminho);
        return botao;
    }));
    if (avisar && !temTphp) {
        semPhp();
    }
}

/** O Node.js é um só na máquina: não há o que escolher. */
async function mostrarNode(p) {
    const { versao, caminho } = await ponte.versaoDoNode();
    if (p === projeto) {
        abrirVersoes(false);
        $('versao').hidden = false;
        $('versao').textContent = versao ? `Node.js ${versao}` : 'Sem Node.js';
        $('versao').setAttribute('aria-haspopup', 'false');
        $('versao').title = caminho ?? 'Este projeto precisa do Node.js';
    }
}

const falarDoNode = () => recado($('versao').textContent === 'Sem Node.js'
    ? 'Este projeto precisa do Node.js. Depois de instalar, abra a IDE de novo.'
    : `O projeto usa o Node.js instalado em ${$('versao').title}.`, [{ nome: 'Abrir nodejs.org', fazer: () => window.open('https://nodejs.org/pt') }]);

async function usarPhp(caminho, p = projeto) {
    abrirVersoes(false);
    const estavaRodando = p.ligado;
    await ponte.usarPhp(caminho, p.pasta);
    reabrirNoTphp(p);
    await mostrarPhp(true);
    if (estavaRodando) {
        await rodar(false, p);
    }
}

async function adicionarPhp() {
    abrirVersoes(false);
    const caminho = await ponte.adicionarPhp();
    if (caminho) {
        await usarPhp(caminho);
    }
}

/** Mostra as versões do site oficial dentro do menu. */
async function listarParaBaixar() {
    const area = $('disponiveis');
    area.hidden = false;
    if (baixando) {
        return; // a lista já está ali, com o andamento
    }
    area.replaceChildren(criar('p', { textContent: 'Consultando o site do PHP…' }));
    try {
        const lista = await ponte.phpsParaBaixar();
        area.replaceChildren(...(lista.length === 0
            ? [criar('p', { textContent: 'Você já tem todas as versões mais novas.' })]
            : lista.map(({ versao, tamanho }) => {
                const botao = criar('button', { onclick: () => tentar(() => baixarPhp(versao)) },
                    `PHP ${versao}`, criar('small', { textContent: tamanho.replace('.', ',').replace('MB', ' MB') }));
                botao.dataset.versao = versao;
                return botao;
            })));
    } catch (e) {
        area.replaceChildren(criar('p', { textContent: e.message }));
    }
}

let baixando = null;
async function baixarPhp(versao) {
    if (baixando === versao) {
        return ponte.cancelarPhp();
    }
    baixando = versao;
    for (const botao of $('disponiveis').children) {
        botao.disabled = botao.dataset.versao !== versao;
    }
    mostrarAndamento({ versao, porcentagem: 0 });
    try {
        const caminho = await ponte.baixarPhp(versao);
        if (caminho) {
            await mostrarPhp();
            recado(`O PHP ${versao} está pronto.`, [{ nome: 'Usar neste projeto', fazer: () => usarPhp(caminho) }]);
        }
    } finally {
        baixando = null;
        await listarParaBaixar();
    }
}

function mostrarAndamento({ versao, porcentagem }) {
    const texto = porcentagem < 100 ? `${porcentagem}% · Cancelar` : 'Instalando…';
    const linha = [...$('disponiveis').children].find((b) => b.dataset.versao === versao)?.querySelector('small');
    if (linha) {
        linha.textContent = texto;
    }
}

function abrirVersoes(abrir) {
    if (abrir && !baixando) {
        $('disponiveis').hidden = true;
    }
    $('versoes').hidden = !abrir;
    $('versao').setAttribute('aria-expanded', abrir);
}

// ---------- Editor ----------

/** O Monaco pinta só palavras-chave e variáveis; aqui entram tipos, classes, funções e membros. */
function colorirPhp({ tokenizer, phpKeywords }) {
    phpKeywords.push('enum', 'match', 'readonly', 'fn', 'yield', 'from');
    tokenizer.phpRoot.unshift(
        [/(\??->|::)(\s*)([a-zA-Z_]\w*)(?=\s*\()/, ['delimiter.php', '', 'function.php']],
        [/(\??->)(\s*)([a-zA-Z_]\w*)/, ['delimiter.php', '', 'property.php']],
        [/(?:string|int|float|bool|array|mixed|void|never|iterable|object|callable|self|static|parent)\b(?!\s*(?:\(|::|fn\b|function\b|\$))/, 'type.php'],
        [/(?:string|int|float|bool|array|mixed|iterable|object|callable|self)(?=\s+\$)/, 'type.php'],
        [/(?:true|false|null)\b/, 'constant.php'],
        [/[A-Z][A-Z0-9_]+\b(?!\s*\()/, 'constant.php'],
        [/[A-Z]\w*/, 'type.php'],
        [/[a-z_]\w*(?=\s*\()/, { cases: { '@phpKeywords': 'keyword.php', '@default': 'function.php' } }],
    );
    // As variáveis dentro de um texto entre aspas duplas: "$nome", "$livro->titulo" e "{$livro->autor()}"
    const marca = 'string.marca.php'; // com "string" no nome, o Monaco não pinta esta chave como as do código
    tokenizer.phpDoubleQuoteString = [
        [/\{(?=\$)|\$\{/, marca, '@phpNoTexto'],
        [/(\$[a-zA-Z_]\w*)(\??->)([a-zA-Z_]\w*)/, ['variable.php', 'delimiter.php', 'property.php']],
        [/\$[a-zA-Z_]\w*/, 'variable.php'],
        [/\\\$/, 'string.escape.php'],
        [/[^\\"${]+|[${]/, 'string.php'],
        ...tokenizer.phpDoubleQuoteString.slice(1),
    ];
    tokenizer.phpNoTexto = [
        [/\}/, marca, '@pop'],
        [/\{/, 'delimiter.bracket.php', '@phpNoTexto'],
        { include: 'phpRoot' },
    ];
}

function prepararEditor(php, html, basico, basicoJs, ...modos) {
    colorirPhp(php.language);
    monaco.languages.register({ id: 'tphp', extensions: ['.tphp'] });
    monaco.languages.setMonarchTokensProvider('tphp', php.language);
    monaco.languages.setLanguageConfiguration('tphp', php.conf);
    monaco.languages.registerRenameProvider(['tphp', 'php'], {
        resolveRenameLocation: async (modelo, posicao) => {
            const inicio = { startLineNumber: posicao.lineNumber, endLineNumber: posicao.lineNumber, startColumn: posicao.column, endColumn: posicao.column };
            try {
                const { intervalo, nome } = await ponte.classeNoCursor(modelo.uri.toString(), { line: posicao.lineNumber - 1, character: posicao.column - 1 });
                return { range: paraIntervalo(intervalo), text: nome };
            } catch (e) {
                return { range: inicio, text: '', rejectReason: e.message };
            }
        },
        provideRenameEdits: (modelo, posicao, novo) => {
            // O Monaco só edita arquivos abertos; aqui a mudança pega o projeto todo.
            setTimeout(() => tentar(() => renomearNoCursor(modelo, { line: posicao.lineNumber - 1, character: posicao.column - 1 }, novo.trim())));
            return { edits: [] };
        },
    });
    monaco.languages.registerCompletionItemProvider(['tphp', 'php'], {
        triggerCharacters: ['$', '>', ':', '\\', '/', "'", '"'],
        provideCompletionItems: async (modelo, posicao, contexto) => {
            const itens = await ponte.completar(
                modelo.uri.toString(),
                { line: posicao.lineNumber - 1, character: posicao.column - 1 },
                contexto.triggerCharacter,
            );
            return { suggestions: (itens?.items ?? itens ?? []).map((i) => ({
                label: i.labelDetails ? { label: i.label, detail: i.labelDetails.detail, description: i.detail } : { label: i.label, description: i.detail },
                kind: monaco.languages.CompletionItemKind[ESPECIES[i.kind] ?? 'Text'],
                insertText: i.textEdit.newText,
                insertTextRules: i.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : 0,
                filterText: i.filterText,
                sortText: i.sortText,
                range: paraIntervalo(i.textEdit.range),
                documentation: i.documentation && { value: `\`\`\`php\n<?php ${i.documentation}\n\`\`\`` },
                additionalTextEdits: i.additionalTextEdits?.map((e) => ({ range: paraIntervalo(e.range), text: e.newText })),
                command: i.command && { id: i.command.command, title: i.command.title },
                tags: i.tags, // 1: em desuso
            })) };
        },
    });
    monaco.editor.defineTheme('phptypes', {
        base: 'vs-dark',
        inherit: true,
        rules: [
            { token: 'comment', foreground: '7d8696' },
            { token: 'keyword', foreground: 'c79bf0' },
            { token: 'type', foreground: '6fd3bd' },
            { token: 'function', foreground: 'f0d28a' },
            { token: 'property', foreground: 'c3d3ee' },
            { token: 'constant', foreground: 'f0a07a' },
            { token: 'metatag.php', foreground: '7d8696' },
            { token: 'delimiter', foreground: '9aa3b2' },
            { token: 'variable', foreground: '8fc7f5' },
            { token: 'string', foreground: 'e5b77d' },
            { token: 'string.marca', foreground: 'ee91b8', fontStyle: 'bold' },
            { token: 'number', foreground: '8fd6a8' },
        ],
        colors: {
            'editor.background': '#15171c',
            'editorLineNumber.foreground': '#565e6d',
            'editorLineNumber.activeForeground': '#c9ced8',
            'editor.lineHighlightBorder': '#00000000',
            'editor.lineHighlightBackground': '#1c1f26',
            'editorSuggestWidget.background': '#1f232b',
            'editorSuggestWidget.border': '#3a404d',
            ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, '#9aa3b2'])),
            'editorError.foreground': '#f0787a',
            'diffEditor.insertedLineBackground': '#5cc99526',
            'diffEditor.insertedTextBackground': '#5cc99540',
            'diffEditor.removedLineBackground': '#f0787a26',
            'diffEditor.removedTextBackground': '#f0787a40',
        },
    });
    editor = monaco.editor.create($('editor'), {
        model: null,
        theme: 'phptypes',
        automaticLayout: true,
        fontFamily: '"Cascadia Code", Consolas, monospace',
        minimap: { maxColumn: 90 }, // liga e desliga em aplicarMedidas
        scrollBeyondLastLine: false,
        fixedOverflowWidgets: true,
        padding: { top: 12 },
        stickyScroll: { enabled: false }, // com a chave na linha de baixo, só repetiria "{"
        cursorBlinking: 'smooth',
        renderLineHighlight: 'all',
        guides: { indentation: true, highlightActiveIndentation: false },
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        overviewRulerBorder: false,
        contextmenu: false, // o nosso, em português: menuDoEditor
        wordBasedSuggestions: 'off',
        acceptSuggestionOnEnter: 'smart', // com a palavra já inteira, Enter só pula a linha
        bracketPairColorization: { enabled: false },
        suggest: { showStatusBar: false, preview: false },
        'semanticHighlighting.enabled': false,
    });
    $('editor').addEventListener('contextmenu', menuDoEditor, true);
    // O Monaco fica com o Shift+F10, e o evento de cima não chega a acontecer.
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F10, () => tentar(() => menuDoEditor(new MouseEvent('contextmenu'))));
    editor.onDidChangeCursorPosition(mostrarPosicao);
    ligarTypescript({ typescript: basico, javascript: basicoJs });
    ligarDicas(php);
    ligarWeb(php, html, modos);
    aplicarMedidas();
}

function mostrarPosicao() {
    const p = editor.getModel() && editor.getPosition();
    $('posicao').textContent = p ? `Linha ${p.lineNumber}, coluna ${p.column}` : '';
}

/** O Monaco vê o arquivo todo como PHP: na parte de HTML, o "//" apareceria na página. */
function comentarLinha() {
    const troca = noHtml() && monaco.languages.setLanguageConfiguration(editor.getModel().getLanguageId(), { comments: { blockComment: ['<!--', '-->'] } });
    noEditor('editor.action.commentLine')();
    troca && troca.dispose();
}

/** A linha do cursor, em um arquivo com PHP, começa fora do <?php ?>? */
function noHtml() {
    const modelo = editor.getModel();
    const lingua = modelo.getLanguageId();
    const { startLineNumber: linha } = editor.getSelection();
    const coluna = modelo.getLineFirstNonWhitespaceColumn(linha);
    if (!['php', 'tphp'].includes(lingua) || !coluna) {
        return false;
    }
    const pedacos = monaco.editor.tokenize(modelo.getValue(), lingua)[linha - 1];
    const { type } = pedacos.findLast(({ offset }) => offset < coluna);
    return type === 'metatag.php' || !type.endsWith('.php');
}

const ATALHOS = {
    'F5': () => rodar(),
    'shift+F5': () => projeto && ponte.parar(projeto.pasta),
    'ctrl+s': () => (siteNaFrente() ? $('site-enviar').click() : fichaNaFrente() ? !ficha.novo && $('ficha-enviar').click() : ativo && salvar(abertos.get(ativo))),
    'ctrl+w': () => {
        const daIde = abasDaIde().find(({ id }) => id === abaNaFrente());
        return daIde ? daIde.fechar() : ativo && fecharArquivo(ativo);
    },
    'ctrl+o': () => abrirPasta(),
    'ctrl+n': () => novoItem(false),
    'ctrl+shift+n': () => abrirNovo(),
    'ctrl+shift+s': () => salvarTudo(),
    'ctrl+p': () => abrirPesquisa(),
    'ctrl+shift+e': () => projeto && mostrarFerramenta('arquivos'),
    'ctrl+shift+f': () => abrirConteudo(),
    'ctrl+shift+h': () => abrirConteudo(true),
    'ctrl+shift+g': () => abrirGit(),
    'ctrl+shift+d': () => abrirDocker(),
    'ctrl+shift+r': () => abrirRotas(),
    'ctrl+shift+b': () => abrirBancos(),
    'ctrl+b': () => projeto && esconderLateral(),
    'ctrl+=': () => mudarLetra(1),
    'ctrl+shift++': () => mudarLetra(1),
    'ctrl++': () => mudarLetra(1), // teclado numérico
    'ctrl+-': () => mudarLetra(-1),
    'ctrl+0': () => mudarLetra(0),
    'ctrl+/': () => editor.hasTextFocus() && comentarLinha(), // o Monaco só conhece a "/" do teclado americano
    'ctrl+j': () => projeto && recolherPainel(),
    'ctrl+Tab': () => trocarAba(1),
    'ctrl+shift+Tab': () => trocarAba(-1),
};

function trocarAba(passo) {
    const daIde = abasDaIde();
    const ordem = [...abertos.keys(), ...daIde.map(({ id }) => id)];
    if (ordem.length > 1) {
        const proxima = ordem[(ordem.indexOf(abaNaFrente()) + passo + ordem.length) % ordem.length];
        const aba = daIde.find(({ id }) => id === proxima);
        if (aba) {
            aba.mostrar();
        } else {
            ativar(proxima);
            editor.focus();
        }
    }
}

function ligarTela() {
    window.addEventListener('keydown', (e) => {
        const tecla = (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey ? 'shift+' : '')
            + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
        // dentro do terminal as teclas são dele: Ctrl+W, Ctrl+P e Ctrl+S fazem parte do shell
        if ($('confirmacao').open) { // com uma pergunta na tela, os atalhos esperam
            return;
        }
        if (e.target.closest?.('.xterm')) {
            return;
        }
        if (usarAtalhoDoContainer(e) || usarAtalhoDasRotas(e)) {
            return;
        }
        if (ATALHOS[tecla]) {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) {
                tentar(ATALHOS[tecla]);
            }
        }
    }, true);

    ligarProjetos();
    ligarConteudo();
    ligarGit();
    ligarDocker();
    ligarContainers();
    ligarExec();
    ligarImagens();
    ligarCriar();
    ligarRotas();
    ligarBancos();
    ligarComposer();
    ligarNovo();
    ligarPublicar();
    ligarSite();
    ligarNavegador();
    ligarPesquisa();
    ligarMenus();
    $('abrir-inicio').onclick = () => tentar(() => abrirPasta());
    $('novo-arquivo').onclick = () => tentar(() => novoItem(false));
    $('nova-pasta').onclick = () => tentar(() => novoItem(true));
    $('versao').onclick = () => (projeto.node ? falarDoNode() : abrirVersoes($('versoes').hidden));
    $('baixar-php').onclick = () => tentar(listarParaBaixar);
    $('adicionar-php').onclick = () => tentar(adicionarPhp);
    ponte.ao('baixando', mostrarAndamento);
    window.addEventListener('pointerdown', (e) => !$('php').contains(e.target) && abrirVersoes(false));
    window.addEventListener('keydown', (e) => e.key === 'Escape' && abrirVersoes(false));
    for (const botao of document.querySelectorAll('[data-painel]')) {
        botao.onclick = () => mostrarPainel(botao.dataset.painel);
    }
    aplicarMedidas();
    arrastar($('divisor'), (e) => medir('lateral', entre(160, e.clientX - $('lateral').getBoundingClientRect().left, innerWidth / 2)));
    arrastar($('divisor-painel'), (e) => {
        const { top, bottom } = $('centro').getBoundingClientRect();
        medir('painel', entre(80, bottom - e.clientY, (bottom - top) * 0.7));
    });
    $('recolher').onclick = () => recolherPainel();
    $('resumo').onclick = () => mostrarPainel('problemas');

    ponte.ao('diagnosticos', receberDiagnosticos);
    ponte.ao('mudou-no-disco', (m) => tentar(() => mudouNoDisco(m)));
    ponte.ao('erros-do-projeto', receberErrosDoProjeto);
    ponte.ao('tphp-caiu', (e) => (e.semPhp ? semPhp() : recado(`O ${e.typescript ? 'TypeScript' : 'tphp'} parou: ${e.mensagem}. Reabra a pasta para reiniciar.`)));
    ponte.ao('quer-fechar', () => tentar(async () => {
        // Um projeto sendo criado é cancelado ao fechar.
        if (await resolverSujos([...abertos.values()]) && (criando || await podeFecharFicha()) && await podeFecharSite() && podeFecharPacote()) {
            await salvarRotas();
            await salvarSql();
            await ponte.fechar();
        }
    }));
}

// Endereço completo: os trabalhadores do Monaco, como o do JSON, não entendem um caminho relativo.
require.config({ paths: { vs: new URL('/monaco/vs', location.href).href } });
// Só com todos os scripts da tela prontos: o Monaco pode carregar antes do menu.js, que o editor usa.
window.addEventListener('DOMContentLoaded', () => {
    ligarTela();
    const doMonaco = ['basic-languages/php/php', 'basic-languages/html/html', 'basic-languages/typescript/typescript', 'basic-languages/javascript/javascript', 'language/html/htmlMode', 'language/css/cssMode', 'language/typescript/tsMode'];
    require(['vs/editor/editor.main'], () => require(doMonaco.map((m) => `vs/${m}`), (...partes) => {
        prepararEditor(...partes);
        tentar(comecar);
    }));
});
