'use strict';
/* global abrirPaleta, ponte, $, criar, tentar, recado, editor, projeto, projetos, donoDe, noProjeto, tirarProjeto, adicionarPasta, variosProjetos, reverter, abrirConteudo, mostrarFerramenta, ativo, abertos, salvar, estaSujo, fecharArquivo, abrirPasta, novoItem,
   abrirNovo, rodar, abrirPesquisa, abrirComposer, nomeDosPacotes, abrirVersoes, mostrarPainel, recolherPainel, esconderLateral, mudarLetra, nomeDe, abrirPublicar, abrirPublicarSite, medidas, mostrarGerados, mostrarMinimapa,
   renomear, excluir, ehDaCopia, gerarPhp, gerarDist, abrirArquivo, abrirConfiguracoes, abaNaFrente, comentarLinha, abrirGit, abrirDocker, abrirRotas, abrirBancos, fecharFicha, rodarScript, comandoDoComposer, icone, mostrarNaArvore, monaco, ehTphp */

const comProjeto = () => projeto !== null;
/** O que grava ou publica arquivos do PHP não serve a um projeto TypeScript. */
const comNode = () => comProjeto() && projeto.node;
const FORMATA = /\.(html?|css|scss|less|[cm]?[jt]s|[jt]sx|json)$/i;
/** Com PHP no meio, formatar o HTML estragaria o código. */
const podeFormatar = () => FORMATA.test(ativo) && !ehTphp(abertos.get(ativo));
const RENOMEIA = /\.(t?php|html?|css|scss|less|[cm]?[jt]s|[jt]sx)$/i;
const podeRenomear = () => RENOMEIA.test(ativo) && !ehDaCopia(ativo);
const nomeDoRenomear = () => (/\.t?php$/i.test(ativo ?? '') ? 'Renomear classe' : 'Renomear nome');
const comArquivo = () => ativo !== null && abaNaFrente() === ativo;
const noEditor = (acao) => () => {
    editor.focus();
    editor.trigger('menu', acao);
};
const naJanela = (acao) => () => {
    editor.focus();
    return ponte.editar(acao);
};

/** Cada item: [nome, o que faz ou a lista de um submenu, atalho mostrado, quando pode, dica, desenho]. null separa grupos. */
const MENUS = {
    Arquivo: async () => {
        const recentes = (await ponte.inicio()).recentes.filter((r) => !projetos.has(r));
        return [
            ['Novo arquivo', () => novoItem(false), 'Ctrl+N', comProjeto],
            ['Nova pasta', () => novoItem(true), '', comProjeto],
            ['Novo projeto…', abrirNovo, 'Ctrl+Shift+N'],
            null,
            ['Abrir pasta…', () => abrirPasta(), 'Ctrl+O'],
            ['Abrir recente', recentes.map((r) => [nomeDe(r), () => abrirPasta(r), '', undefined, r]), '', () => recentes.length > 0],
            null,
            ['Adicionar pasta à janela…', () => adicionarPasta(), '', comProjeto, 'Abre mais um projeto, junto com os que já estão aqui'],
            ['Adicionar recente', recentes.map((r) => [nomeDe(r), () => adicionarPasta(r), '', undefined, r]), '', () => comProjeto() && recentes.length > 0],
            null,
            ['Salvar', () => salvar(abertos.get(ativo)), 'Ctrl+S', comArquivo],
            ['Salvar tudo', salvarTudo, 'Ctrl+Shift+S', () => [...abertos.values()].some(estaSujo)],
            null,
            ...(comNode() ? [] : [['Configurações do projeto…', abrirConfiguracoes, '', comProjeto], null]),
            ['Reverter arquivo', () => reverter(abertos.get(ativo)), '', () => comArquivo() && estaSujo(abertos.get(ativo)), 'Volta ao que está salvo no disco. O Ctrl+Z desfaz'],
            ['Fechar arquivo', () => fecharArquivo(ativo), 'Ctrl+W', comArquivo],
            [variosProjetos() ? `Fechar projeto ${projeto.nome}` : 'Fechar projeto', () => tirarProjeto(projeto), '', comProjeto, 'Só sai da janela. Nada é apagado'],
            ['Sair', () => window.close(), 'Alt+F4'],
        ];
    },
    Editar: () => [
        ['Desfazer', noEditor('undo'), 'Ctrl+Z', comArquivo],
        ['Refazer', noEditor('redo'), 'Ctrl+Y', comArquivo],
        null,
        ['Recortar', naJanela('cut'), 'Ctrl+X', comArquivo],
        ['Copiar', naJanela('copy'), 'Ctrl+C', comArquivo],
        ['Colar', naJanela('paste'), 'Ctrl+V', comArquivo],
        null,
        ['Localizar', noEditor('actions.find'), 'Ctrl+F', comArquivo],
        ['Substituir', noEditor('editor.action.startFindReplaceAction'), 'Ctrl+H', comArquivo],
        null,
        ['Comentar linha', comentarLinha, 'Ctrl+/', comArquivo],
        ['Formatar documento', noEditor('editor.action.formatDocument'), 'Shift+Alt+F', () => comArquivo() && podeFormatar(), 'HTML, CSS, JavaScript, TypeScript e JSON'],
        [nomeDoRenomear(), noEditor('editor.action.rename'), 'F2', () => comArquivo() && podeRenomear()],
        ['Selecionar tudo', noEditor('editor.action.selectAll'), 'Ctrl+A', comArquivo],
    ],
    Exibir: () => [
        ['Ir para arquivo', abrirPesquisa, 'Ctrl+P', comProjeto],
        ['Pesquisar nos arquivos', () => abrirConteudo(), 'Ctrl+Shift+F', comProjeto],
        ['Substituir nos arquivos', () => abrirConteudo(true), 'Ctrl+Shift+H', comProjeto],
        [nomeDosPacotes(), () => abrirComposer(true), '', comProjeto],
        null,
        ['Arquivos', () => mostrarFerramenta('arquivos'), 'Ctrl+Shift+E', comProjeto],
        ['Git', () => abrirGit(), 'Ctrl+Shift+G', comProjeto],
        ['Docker', () => abrirDocker(), 'Ctrl+Shift+D', comProjeto],
        ['Rotas', () => abrirRotas(), 'Ctrl+Shift+R', comProjeto],
        ['Bancos de dados', () => abrirBancos(), 'Ctrl+Shift+B', comProjeto],
        ['Problemas', () => mostrarPainel('problemas'), '', comProjeto],
        ['Saída', () => mostrarPainel('saida'), '', comProjeto],
        null,
        ['Mostrar ou esconder lateral', () => esconderLateral(), 'Ctrl+B', comProjeto],
        ['Mostrar ou esconder painel', () => recolherPainel(), 'Ctrl+J', comProjeto],
        [medidas.minimapa === false ? 'Mostrar minimapa' : 'Esconder minimapa', mostrarMinimapa],
        [medidas.gerados ? 'Esconder .php gerados' : 'Mostrar .php gerados', mostrarGerados, '', comProjeto],
        null,
        ['Aumentar letra', () => mudarLetra(1), 'Ctrl+='],
        ['Diminuir letra', () => mudarLetra(-1), 'Ctrl+-'],
        ['Letra normal', () => mudarLetra(0), 'Ctrl+0'],
    ],
    Executar: async () => {
        const comTipos = comProjeto() && !comNode() && await ponte.temTipos();
        return [
            [comNode() ? 'Rodar' : 'Compilar e rodar', () => rodar(), 'F5', comProjeto],
            ['Parar servidor', () => ponte.parar(projeto.pasta), 'Shift+F5', () => comProjeto() && projeto.ligado],
            ['Abrir no navegador', () => ponte.abrirNoNavegador(), '', () => comProjeto() && projeto.servidor !== null],
            ...(comNode() ? [] : [await itemDoHotReload()]), // quem cuida é o servidor do projeto
            null,
            ...(comProjeto() ? await itemDosScripts(`${projeto.pasta}\\${arquivoDosScripts(projeto)}`) : []),
            ...(comNode() ? [] : [
                ['Gerar dist', gerarDist, '', () => comTipos, comTipos || !comProjeto() ? 'Monta a pasta dist, pronta para enviar' : 'Só em projetos PHP Types: no PHP Padrão não há o que gerar'],
                ['Publicar projeto', abrirPublicarSite, '', comProjeto, 'Prepara o GitHub para mandar o site à hospedagem a cada envio'],
                ['Publicar pacote', abrirPublicar, '', comProjeto],
                ['Versão do PHP', () => abrirVersoes(true), '', comProjeto],
            ]),
        ];
    },
    'Configurações': () => [
        ['Paleta de cores…', abrirPaleta],
    ],
    Ajuda: () => [
        ['Sobre o PHPTypes', async () => {
            const { ide, tphp, electron } = await ponte.sobre();
            recado(`PHPTypes ${ide}\ntphp ${tphp}\nElectron ${electron}`);
        }],
    ],
};

async function itemDoHotReload() {
    const ligado = await ponte.recargaLigada();
    return [ligado ? 'Desligar hot reload' : 'Ligar hot reload', async () => {
        await ponte.ligarRecarga(!ligado);
        recado(ligado
            ? 'Hot reload desligado. Para ver as mudanças, aperte F5 aqui.'
            : 'Hot reload ligado. Com o servidor rodando, o navegador se atualiza quando você salva. As páginas que já estavam abertas podem precisar ser atualizadas uma vez.');
    }, '', undefined, 'Ao salvar, compila o que mudou e atualiza o navegador'];
}

const itensDoCaminho = (caminho) => {
    const relativo = caminho.slice(donoDe(caminho).pasta.length).replace(/\\/g, '/').replace(/^\//, ''); // como o PHP escreve
    return [
        ['Copiar caminho', () => navigator.clipboard.writeText(caminho)],
        ['Copiar caminho relativo', () => navigator.clipboard.writeText(relativo), '', () => relativo !== ''],
        ['Mostrar no Explorador', () => ponte.mostrarNoExplorador(caminho)],
    ];
};

const arquivoDosScripts = (p) => (p?.node ? 'package.json' : 'composer.json');

/** O item "Scripts" de um composer.json ou package.json, com o submenu. Vazio se o arquivo não existe. */
async function itemDosScripts(caminho) {
    const p = donoDe(caminho);
    const texto = abertos.get(caminho)?.modelo.getValue() ?? await ponte.ler(caminho).catch(() => null);
    if (texto === null) {
        return [];
    }
    let dados;
    try {
        dados = JSON.parse(texto.replace(/^\ufeff/, '')) ?? {};
    } catch {
        return [['Scripts', [], '', () => false, `O ${nomeDe(caminho)} tem um erro. Corrija para ver os scripts.`]];
    }
    const scripts = Object.entries(dados.scripts ?? {});
    if (scripts.length === 0) {
        return [['Scripts', [], '', () => false, `Este ${nomeDe(caminho)} ainda não tem "scripts".`]];
    }
    return [['Scripts', scripts.map(([nome, comando]) => {
        const rodando = p.scripts.includes(nome);
        const dica = dados['scripts-descriptions']?.[nome] ?? [comando].flat().join('\n');
        return [rodando ? `Parar ${nome}` : nome, () => (rodando ? ponte.pararScript(nome, p.pasta) : rodarScript(caminho, nome)), '', undefined, dica];
    })]];
}

/** Os comandos mais usados do Composer, com o que cada um faz. */
function itemDosComandos(caminho, daRaiz) {
    const comando = (nome, faz) => [nome, () => comandoDoComposer(caminho, nome), faz];
    return ['Composer', [
        comando('install', 'instala os pacotes'),
        comando('update', 'atualiza os pacotes'),
        ...(daRaiz ? [['require…', noProjeto(donoDe(caminho), () => abrirComposer(true)), 'adiciona um pacote']] : []),
        comando('dump-autoload', 'du: refaz o autoload'),
        null,
        comando('show', 'lista os instalados'),
        comando('outdated', 'mostra os desatualizados'),
        comando('audit', 'procura falhas de segurança'),
        comando('validate', 'confere o composer.json'),
    ]];
}

/** O que só o composer.json tem. */
async function itensDoComposer(caminho) {
    const p = donoDe(caminho);
    if (p.node && caminho.toLowerCase() === `${p.pasta}\\package.json`.toLowerCase()) {
        return [...await itemDosScripts(caminho), ['Pacotes do npm', noProjeto(p, () => abrirComposer(true))], null];
    }
    if (nomeDe(caminho).toLowerCase() !== 'composer.json' || /[\\/]vendor[\\/]/i.test(caminho.slice(p.pasta.length))) {
        return [];
    }
    const daRaiz = caminho.toLowerCase() === `${p.pasta}\\composer.json`.toLowerCase();
    return [
        ...await itemDosScripts(caminho),
        itemDosComandos(caminho, daRaiz),
        ...(daRaiz ? [
            ['Pacotes do Composer', noProjeto(p, () => abrirComposer(true))],
            ['Configurações do projeto…', noProjeto(p, abrirConfiguracoes)],
            ['Publicar pacote', noProjeto(p, abrirPublicar)],
        ] : []),
        null,
    ];
}

/** As ações de um arquivo só: na lista, na aba e dentro dele. */
async function itensDoArquivo(caminho, naLista = false) {
    const item = { caminho, nome: nomeDe(caminho), pasta: false };
    return [
        ...await itensDoComposer(caminho),
        ...(await ponte.ehCompilado(caminho) ? [
            ['Gerar o PHP deste arquivo', async () => {
                const gerado = await gerarPhp(caminho);
                gerado && recado(`${nomeDe(gerado)} gerado.`, []);
            }],
            ['Ver o PHP gerado', async () => {
                const gerado = await gerarPhp(caminho); // sempre o de agora
                gerado && await abrirArquivo(gerado);
            }],
            null,
        ] : []),
        ...(ehDaCopia(caminho) ? [] : [
            ['Renomear arquivo', async () => {
                await mostrarNaArvore(caminho);
                renomear(item);
            }, naLista ? 'F2' : ''],
            ['Excluir arquivo', () => excluir(item), naLista ? 'Delete' : ''],
            null,
        ]),
        ...itensDoCaminho(caminho),
    ];
}

async function menuDaAba(e, caminho) {
    e.preventDefault();
    const doArquivo = await itensDoArquivo(caminho);
    abrirMenuEm(e.clientX, e.clientY, [
        ['Salvar', () => salvar(abertos.get(caminho)), caminho === ativo ? 'Ctrl+S' : '', () => estaSujo(abertos.get(caminho))],
        ['Fechar', () => fecharArquivo(caminho), caminho === ativo ? 'Ctrl+W' : ''],
        ['Fechar os outros', async () => {
            for (const c of [...abertos.keys()].filter((c) => c !== caminho)) {
                await fecharArquivo(c);
                if (abertos.has(c)) {
                    return; // a pessoa cancelou
                }
            }
        }, '', () => abertos.size > 1],
        null,
        ...doArquivo,
    ]);
}

/** Botão direito, tecla de menu ou Shift+F10 dentro do arquivo. */
async function menuDoEditor(e) {
    e.preventDefault();
    e.stopPropagation();
    if (ativo === null) {
        return;
    }
    let { clientX: x, clientY: y } = e;
    const alvo = e.button === 2 ? editor.getTargetAtClientPoint(x, y)?.position : null;
    if (alvo && !editor.getSelection().containsPosition(alvo)) {
        editor.setPosition(alvo);
    } else if (e.button !== 2) {
        editor.revealPositionInCenterIfOutsideViewport(editor.getPosition(), monaco.editor.ScrollType.Immediate);
        const [aqui, caixa] = [editor.getScrolledVisiblePosition(editor.getPosition()), $('editor').getBoundingClientRect()];
        [x, y] = [caixa.left + aqui.left, caixa.top + aqui.top + aqui.height];
    }
    editor.focus();
    const doArquivo = await itensDoArquivo(ativo);
    const temSelecao = () => !editor.getSelection().isEmpty();
    const ehComposer = nomeDe(ativo).toLowerCase() === arquivoDosScripts(donoDe(ativo));
    abrirMenuEm(x, y, [
        ...(ehComposer ? [...doArquivo.splice(0, doArquivo.indexOf(null) + 1)] : []), // o que é só dele vem primeiro
        ['Recortar', naJanela('cut'), 'Ctrl+X', temSelecao],
        ['Copiar', naJanela('copy'), 'Ctrl+C', temSelecao],
        ['Colar', naJanela('paste'), 'Ctrl+V'],
        ['Selecionar tudo', noEditor('editor.action.selectAll'), 'Ctrl+A'],
        null,
        ...(/\.(json|lock)$/i.test(ativo) ? [] : [['Comentar linha', comentarLinha, 'Ctrl+/']]), // JSON não tem comentário
        ...(podeFormatar() ? [['Formatar documento', noEditor('editor.action.formatDocument'), 'Shift+Alt+F']] : []),
        ...(podeRenomear() ? [[nomeDoRenomear(), noEditor('editor.action.rename'), 'F2']] : []),
        null,
        ...doArquivo,
    ].filter((item, i, todos) => item !== null || todos[i - 1] !== null));
}

async function salvarTudo() {
    for (const a of [...abertos.values()].filter(estaSujo)) {
        await salvar(a);
    }
}

let menuAberto = null; // o botão do menu na tela
let focoAnterior = null;

async function abrirMenu(botao, pelaTecla = false) {
    if (menuAberto === null) {
        focoAnterior = document.activeElement;
    }
    marcarMenu(false);
    menuAberto = botao;
    marcarMenu(true);
    const itens = await MENUS[botao.textContent]();
    if (menuAberto !== botao) {
        return; // já passou para outro menu
    }
    desenharMenu(itens);
    $('menu').style.top = '';
    $('menu').style.left = `${botao.getBoundingClientRect().left}px`;
    pelaTecla ? $('menu').querySelector('button:enabled')?.focus() : botao.focus();
}

/** O menu do botão direito. */
function abrirMenuEm(x, y, itens) {
    fecharMenu(false);
    focoAnterior = document.activeElement;
    menuAberto = focoAnterior;
    desenharMenu(itens);
    const { offsetWidth, offsetHeight, style } = $('menu');
    style.left = `${Math.max(4, Math.min(x, innerWidth - offsetWidth - 4))}px`;
    style.top = `${Math.max(4, Math.min(y, innerHeight - offsetHeight - 4))}px`;
    $('menu').querySelector('button:enabled')?.focus();
}

/** Só os botões da barra dizem se estão abertos; em uma pasta, isso quer dizer outra coisa. */
function marcarMenu(aberto) {
    if (menuAberto?.parentElement === $('menus')) {
        menuAberto.setAttribute('aria-expanded', aberto);
    }
}

function desenharMenu(itens, menu = $('menu')) {
    fecharSubmenu();
    menu.hidden = false;
    menu.scrollTop = 0;
    menu.replaceChildren(...itens.map((item) => {
        if (item === null) {
            return criar('hr');
        }
        const [nome, fazer, atalho = '', pode = () => true, dica = '', desenho = ''] = item;
        const temSubmenu = Array.isArray(fazer);
        const antes = desenho ? [icone(desenho)] : [];
        antes[0]?.classList.add('do-item');
        const linha = criar('button', { disabled: !pode(), title: dica }, ...antes,
            criar('span', { textContent: nome }), temSubmenu ? icone('lado') : criar('kbd', { textContent: atalho }));
        linha.setAttribute('role', 'menuitem');
        if (temSubmenu) {
            linha.setAttribute('aria-haspopup', true);
            linha.setAttribute('aria-expanded', false);
            linha.abrirSubmenu = () => abrirSubmenu(linha, fazer);
            linha.onclick = () => {
                linha.abrirSubmenu();
                $('submenu').querySelector('button')?.focus();
            };
            linha.onpointerenter = () => { linha.focus(); linha.abrirSubmenu(); };
        } else {
            linha.onclick = () => { fecharMenu(); tentar(fazer); };
            linha.onpointerenter = () => {
                linha.focus();
                menu.id === 'menu' && fecharSubmenu();
            };
        }
        return linha;
    }));
}

function abrirSubmenu(linha, itens) {
    if (linha.getAttribute('aria-expanded') === 'true') {
        return;
    }
    desenharMenu(itens, $('submenu'));
    linha.setAttribute('aria-expanded', true);
    const [{ left, right }, { offsetWidth, offsetHeight, style }] = [$('menu').getBoundingClientRect(), $('submenu')];
    style.left = `${Math.max(4, right + offsetWidth + 6 <= innerWidth ? right + 2 : left - offsetWidth - 2)}px`;
    style.top = `${Math.max(4, Math.min(linha.getBoundingClientRect().top - 5, innerHeight - offsetHeight - 4))}px`;
}

function fecharSubmenu() {
    $('submenu').hidden = true;
    $('menu').querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', false);
}

function fecharMenu(devolverFoco = true) {
    if (menuAberto === null) {
        return;
    }
    marcarMenu(false);
    fecharSubmenu();
    menuAberto = null;
    $('menu').hidden = true;
    if (devolverFoco && focoAnterior?.isConnected) {
        focoAnterior.focus();
    }
}

function andarNoMenu(e) {
    if (menuAberto === null) {
        return;
    }
    const botoes = [...$('menus').children];
    const noSubmenu = $('submenu').contains(document.activeElement);
    const itens = [...$(noSubmenu ? 'submenu' : 'menu').querySelectorAll('button:enabled')];
    const lado = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (noSubmenu && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
        $('menu').querySelector('[aria-expanded="true"]').focus();
        fecharSubmenu();
    } else if (e.key === 'ArrowRight' && document.activeElement.abrirSubmenu) {
        document.activeElement.click();
    } else if (noSubmenu && lado) {
        // não há outro nível
    } else if (lado && !botoes.includes(menuAberto)) {
        // o menu do botão direito não tem vizinhos
    } else if (lado) {
        abrirMenu(botoes[(botoes.indexOf(menuAberto) + lado + botoes.length) % botoes.length], true);
    } else if (passo) {
        const i = itens.indexOf(document.activeElement);
        noSubmenu || fecharSubmenu();
        itens[i < 0 ? (passo > 0 ? 0 : itens.length - 1) : (i + passo + itens.length) % itens.length]?.focus();
    } else if (e.key === 'Escape') {
        fecharMenu();
    } else {
        return;
    }
    e.preventDefault();
    e.stopPropagation();
}

function ligarMenus() {
    $('menus').replaceChildren(...Object.keys(MENUS).map((nome) => {
        const botao = criar('button', { textContent: nome });
        botao.setAttribute('role', 'menuitem');
        botao.setAttribute('aria-haspopup', true);
        botao.setAttribute('aria-expanded', false);
        // Sem tirar o foco do editor antes de guardar onde ele estava.
        botao.onpointerdown = (e) => {
            e.preventDefault();
            menuAberto === botao ? fecharMenu() : tentar(() => abrirMenu(botao));
        };
        botao.onclick = (e) => e.detail === 0 && tentar(() => abrirMenu(botao, true)); // Enter ou espaço
        botao.onpointerenter = () => menuAberto?.parentElement === $('menus') && menuAberto !== botao && tentar(() => abrirMenu(botao));
        return botao;
    }));
    window.addEventListener('keydown', andarNoMenu, true);
    window.addEventListener('pointerdown', (e) => {
        if (!$('menu').contains(e.target) && !$('submenu').contains(e.target) && !$('menus').contains(e.target)) {
            fecharMenu(false);
        }
    }, true);
    window.addEventListener('blur', () => fecharMenu());

    // Alt sozinho abre o primeiro menu. Alt+Tab e AltGr não.
    let soAlt = false;
    window.addEventListener('keydown', (e) => { soAlt = e.key === 'Alt' && !e.ctrlKey && !e.repeat; }, true);
    window.addEventListener('blur', () => { soAlt = false; });
    window.addEventListener('keyup', (e) => {
        if (e.key === 'Alt' && soAlt) {
            e.preventDefault();
            menuAberto ? fecharMenu() : tentar(() => abrirMenu($('menus').firstChild, true));
        }
        soAlt = false;
    }, true);
}
