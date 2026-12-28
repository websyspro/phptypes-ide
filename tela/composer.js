'use strict';
/* global comandoRodando:writable, desenharRodando, salvar, estaSujo, ponte, $, criar, tentar, recado, abertos, projeto, donoDe, variosProjetos, reabrirNoTphp, voltarAoArquivo, mostrarSaida, desenharArvore, deixarSo, desenharAbas */

let achados = null; // resultado da busca, ou null
let novidades = null; // { novas, falhas }, ou null enquanto consulta
let trabalhando = false;
/** Consultas demoram; só a mais nova pode mudar a tela. */
let consulta = 0;

/** Os pacotes têm uma aba aberta? Ela continua quando outra fica na frente. */
let abaDosPacotes = false;

/** Um projeto TypeScript usa o npm nesta mesma aba. */
const gerente = () => (projeto?.node ? 'npm' : 'Composer');
const nomeDosPacotes = () => `Pacotes do ${gerente()}`;

function nomearPacotes() {
    $('abrir-composer').lastChild.textContent = gerente();
    $('abrir-composer').title = nomeDosPacotes();
    $('composer').setAttribute('aria-label', nomeDosPacotes());
    $('busca').placeholder = `Procurar pacotes, como ${projeto?.node ? 'zod' : 'monolog'}`;
    $('abrir-publicar').hidden = Boolean(projeto?.node);
    abaDosPacotes && desenharAbas();
}

function abrirComposer(abrir) {
    if (abrir === !$('composer').hidden) {
        return;
    }
    if (abrir) {
        deixarSo('composer');
    }
    $('composer').hidden = !abrir;
    abaDosPacotes ||= abrir;
    desenharAbas();
    $('abrir-composer').setAttribute('aria-pressed', abrir);
    if (abrir) {
        achados = null;
        $('busca').value = '';
        $('busca').focus();
        tentar(atualizarPainel);
    }
}

function fecharComposer() {
    abaDosPacotes = false;
    abrirComposer(false);
    desenharAbas();
    voltarAoArquivo();
}

async function atualizarPainel() {
    const esta = ++consulta;
    novidades = null;
    await desenharPacotes();
    const { temComposer, pacotes } = await ponte.pacotes();
    if (!temComposer || !pacotes.some((p) => p.versao)) {
        return;
    }
    try {
        const novas = await ponte.novidadesDosPacotes();
        if (esta === consulta) {
            novidades = novas;
            await desenharPacotes();
        }
    } catch (e) {
        if (esta === consulta) {
            $('pacotes').querySelector('h2 small').textContent = 'não consegui consultar as atualizações';
            throw e;
        }
    }
}

const botaoDe = (nome, fazer, principal = false) => criar('button', {
    className: `botao${principal ? ' principal' : ''}`, textContent: nome, disabled: trabalhando, onclick: () => tentar(fazer),
});
const aviso = (texto) => criar('p', { className: 'aviso', textContent: texto });

async function desenharPacotes() {
    const area = $('pacotes');
    let dados;
    try {
        dados = await ponte.pacotes();
    } catch (e) {
        area.replaceChildren(aviso(e.message)); // composer.json com erro
        return;
    }
    const { temComposer, usa, pacotes } = dados;
    $('procura').hidden = !temComposer;
    desenharAchados(pacotes);
    if (!temComposer && projeto.node) {
        area.replaceChildren(
            criar('h2', { textContent: 'O Node.js não está nesta máquina' }),
            aviso('O npm vem junto com ele. Depois de instalar, abra a IDE de novo.'),
            botaoDe('Abrir nodejs.org', () => window.open('https://nodejs.org/pt'), true),
        );
        return;
    }
    if (!temComposer) {
        area.replaceChildren(
            criar('h2', { textContent: 'O Composer não está nesta máquina' }),
            aviso('A IDE pode baixar do site oficial, só para uso dela.'),
            botaoDe('Baixar o Composer', () => trabalhar('Baixando o Composer…', ponte.baixarComposer), true),
        );
        return;
    }
    if (pacotes.length === 0) {
        area.replaceChildren(aviso(usa
            ? 'O projeto ainda não tem pacotes. Procure um acima.'
            : `O projeto ainda não usa o ${gerente()}. Ao instalar o primeiro pacote, o ${projeto.node ? 'package' : 'composer'}.json é criado.`));
        return;
    }

    const faltam = pacotes.filter((p) => !p.versao).length;
    const titulo = criar('h2', {}, variosProjetos() ? `Pacotes de ${projeto.nome}` : 'Pacotes do projeto', criar('small', { textContent: resumo(pacotes, faltam) }));
    if (faltam > 0) {
        titulo.append(botaoDe('Instalar tudo', () => trabalhar('Instalando os pacotes…', () => ponte.instalarPacotes()), true));
    }
    area.replaceChildren(titulo, ...pacotes.map(linhaDoPacote));
}

function resumo(pacotes, faltam) {
    if (faltam > 0) {
        return faltam === 1 ? 'falta instalar 1' : `falta instalar ${faltam}`;
    }
    if (novidades === null) {
        return 'procurando atualizações…';
    }
    const novas = pacotes.filter((p) => novidades.novas[p.nome]).length;
    return novas === 0 ? 'tudo atualizado' : (novas === 1 ? '1 atualização' : `${novas} atualizações`);
}

function linhaDoPacote({ nome, pedido, dev, versao, descricao }) {
    const nova = versao && novidades?.novas[nome];
    const falhas = (versao && novidades?.falhas[nome]) || [];
    const acoes = criar('div', { className: 'acoes' });
    if (nova) {
        const atualizar = () => trabalhar(`Atualizando ${nome}…`, () => ponte.atualizarPacote(nome, nova.versao));
        acoes.append(botaoDe(`Atualizar para ${nova.versao}`, () => (nova.maior
            ? recado(`A ${nova.versao} de ${nome} pode mudar coisas que o seu código usa. Você tem a ${versao}.`, [{ nome: 'Atualizar', fazer: atualizar }])
            : atualizar())));
    }
    acoes.append(botaoDe('Remover', () => recado(`Remover ${nome} do projeto?`, [{
        nome: 'Remover', fazer: () => trabalhar(`Removendo ${nome}…`, () => ponte.removerPacote(nome)),
    }])));

    const linha = criar('div', { className: 'pacote' },
        criar('div', {}, criar('b', { textContent: nome }),
            criar('span', { className: 'versao', textContent: (versao ?? `${pedido}, não instalado`) + (dev ? ' · desenvolvimento' : '') })),
        criar('p', { textContent: descricao, title: descricao }), acoes);
    linha.dataset.pacote = nome;
    if (falhas.length > 0) {
        linha.append(criar('details', {},
            criar('summary', { textContent: falhas.length === 1 ? '1 falha de segurança conhecida' : `${falhas.length} falhas de segurança conhecidas` }),
            criar('ul', {}, ...falhas.map((f) => criar('li', {}, /^https:\/\//.test(f.link)
                ? criar('a', { href: f.link, target: '_blank', rel: 'noreferrer', textContent: f.titulo })
                : f.titulo)))));
    }
    return linha;
}

function desenharAchados(pacotes) {
    const doProjeto = new Set(pacotes.map((p) => p.nome));
    const numero = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
    $('achados').replaceChildren(...(achados === null ? [] : [
        criar('h2', { textContent: 'Resultados' }),
        ...(achados.length === 0 ? [aviso('Nenhum pacote encontrado.')] : achados.map((p) => {
            const linha = criar('div', { className: 'pacote' },
                criar('div', {}, criar('b', { textContent: p.nome }), criar('span', {
                    className: 'versao', textContent: p.abandonado ? 'abandonado pelo autor' : (p.downloads ? `${numero.format(p.downloads)} downloads` : ''),
                })),
                criar('p', { textContent: p.descricao, title: p.descricao }),
                criar('div', { className: 'acoes' }, doProjeto.has(p.nome)
                    ? criar('span', { className: 'versao', textContent: 'no projeto' })
                    : botaoDe('Instalar', () => instalar(p.nome))));
            linha.dataset.achado = p.nome;
            return linha;
        })),
    ]));
}

async function instalar(nome) {
    const primeiro = !projeto.node && !(await ponte.pacotes()).pacotes.some((p) => p.versao);
    const dev = $('so-dev').checked;
    if (await trabalhar(`Instalando ${nome}…`, () => ponte.adicionarPacote(nome, dev)) && primeiro) {
        recado("Para usar os pacotes, o seu index precisa ter:\n\nrequire __DIR__ . '/vendor/autoload.php';\n\nSe ele estiver em uma subpasta, como public, use '/../vendor/autoload.php'.");
    }
}

/** Faz uma mudança por vez, com andamento e botão de cancelar. */
async function trabalhar(texto, mudar, p = projeto) {
    if (trabalhando) {
        return false;
    }
    trabalhando = true;
    consulta++;
    $('andamento').hidden = false;
    $('andamento').querySelector('span').textContent = texto;
    await desenharPacotes();
    try {
        return await mudar() !== false;
    } catch (e) {
        mostrarSaida(p);
        throw e;
    } finally {
        trabalhando = false;
        $('andamento').hidden = true;
        reabrirNoTphp(p);
        await desenharArvore();
        $('composer').hidden || tentar(atualizarPainel);
    }
}

/** Um comando do menu do composer.json. O rodapé mostra o que está rodando, com o botão de parar. */
async function comandoDoComposer(caminho, nome) {
    if (trabalhando) {
        return recado('O Composer já está trabalhando. Espere terminar.');
    }
    const aberto = abertos.get(caminho);
    if (aberto && estaSujo(aberto)) {
        await salvar(aberto);
    }
    mostrarSaida(donoDe(caminho));
    let r;
    comandoRodando = `composer ${nome}`;
    desenharRodando();
    try {
        await trabalhar(`composer ${nome}…`, async () => { r = await ponte.comandoDoComposer(caminho, nome); });
    } finally {
        comandoRodando = null;
        desenharRodando();
    }
    if (r.semComposer) {
        abrirComposer(true); // lá dá para baixar
    } else if (r.achou) {
        recado(r.achou);
    }
}

async function procurar() {
    const texto = $('busca').value.trim();
    achados = null;
    if (texto !== '') {
        $('achados').replaceChildren(aviso('Procurando…'));
        const lista = await ponte.procurarPacotes(texto).catch((e) => {
            recado(e.message);
            return null;
        });
        if (texto !== $('busca').value.trim()) {
            return; // já é outra busca
        }
        achados = lista;
    }
    await desenharPacotes();
}

function ligarComposer() {
    $('abrir-composer').onclick = () => abrirComposer(true);
    $('procura').onsubmit = (e) => {
        e.preventDefault();
        tentar(procurar);
    };
    $('busca').oninput = () => $('busca').value === '' && tentar(procurar);
    $('andamento').querySelector('button').onclick = () => tentar(ponte.cancelarPacotes);
}
