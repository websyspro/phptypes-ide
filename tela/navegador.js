'use strict';
/* global ponte, $, criar, tentar, medidas, medir, entre, arrastar, projetos, abrirSite, ATALHOS, medirAparelho, emular, ligarAparelho */

const MAXIMO_DO_NAVEGADOR = 1024;
const MINIMO_DO_NAVEGADOR = 320;
/** O que sobra para os arquivos e o editor com o painel no tamanho cheio. */
const ESPACO_DA_IDE = 860;

/** O painel com a página do projeto: { pasta, inicio, pagina }. inicio: a página do último F5; pagina: o <webview>. */
let navegador = null;

/** O F5 terminou: mostra a página, ou atualiza a que já está ali. */
function mostrarPagina({ pasta, endereco }) {
    if (navegador?.pasta === pasta) {
        const mesma = navegador.inicio === endereco;
        navegador.inicio = endereco;
        navegador.pronta && (mesma ? navegador.pagina.reload() : irPara(endereco));
        return;
    }
    navegador?.pagina.remove();
    const pagina = criar('webview', { className: 'pagina' });
    pagina.setAttribute('partition', 'persist:navegador');
    pagina.setAttribute('allowpopups', ''); // as outras janelas abrem no navegador da pessoa: principal/navegador.js
    pagina.setAttribute('src', endereco);
    navegador = { pasta, inicio: endereco, pagina, pronta: false };
    ligarPagina(navegador);
    $('nav-tela').append(pagina);
    $('navegador').hidden = $('divisor-navegador').hidden = false;
    $('navegador').setAttribute('aria-label', `Página de ${projetos.get(pasta)?.nome}`);
    $('nav-endereco').value = endereco;
    atualizarBarra();
    medirNavegador();
}

function ligarPagina(este) {
    const { pagina } = este;
    const seAtual = (fazer) => (e) => navegador === este && fazer(e);
    pagina.addEventListener('dom-ready', seAtual(() => {
        este.pronta = true;
        atualizarBarra();
        tentar(emular);
    }));
    const andou = seAtual((e) => {
        if (e.isMainFrame !== false) {
            $('nav-falha').hidden = true;
            $('nav-endereco').value = e.url;
            atualizarBarra();
        }
    });
    pagina.addEventListener('did-navigate', andou);
    pagina.addEventListener('did-navigate-in-page', andou); // âncoras e history.pushState
    pagina.addEventListener('did-fail-load', seAtual((e) => {
        if (e.isMainFrame && e.errorCode !== -3) { // -3: a pessoa foi para outra página antes
            $('nav-endereco').value = e.validatedURL;
            $('nav-falha').textContent = `Não consegui abrir ${e.validatedURL}`;
            $('nav-falha').hidden = false;
        }
    }));
}

function atualizarBarra() {
    const { pagina, pronta } = navegador;
    $('nav-voltar').disabled = !pronta || !pagina.canGoBack();
    $('nav-avancar').disabled = !pronta || !pagina.canGoForward();
}

/** /contato vai para a página do projeto; sem o http, ele entra sozinho. */
function irPara(texto) {
    const base = new URL(navegador.inicio).origin;
    const endereco = texto.startsWith('/') ? base + texto : (/^https?:\/\//i.test(texto) ? texto : `http://${texto}`);
    if (!URL.canParse(endereco)) {
        throw new Error('Escreva um endereço como /contato ou http://localhost:8000/contato');
    }
    navegador.pagina.loadURL(endereco).catch(() => {}); // o did-fail-load avisa
}

/** O servidor parou, ou o projeto saiu da janela. */
function tirarNavegador(pasta) {
    if (navegador?.pasta !== pasta) {
        return;
    }
    navegador.pagina.remove();
    navegador = null;
    $('navegador').hidden = $('divisor-navegador').hidden = $('nav-falha').hidden = true;
}

/** Fechar o painel para o servidor: os dois são uma coisa só. */
async function fecharNavegador() {
    const { pasta } = navegador;
    tirarNavegador(pasta);
    await ponte.parar(pasta);
}

/** Até 1024 px, se ainda sobra espaço para o editor. Senão, 40% da janela. */
function medirNavegador() {
    const padrao = innerWidth - MAXIMO_DO_NAVEGADOR >= ESPACO_DA_IDE ? MAXIMO_DO_NAVEGADOR : innerWidth * 0.4;
    const maximo = Math.min(MAXIMO_DO_NAVEGADOR, innerWidth * 0.6);
    $('navegador').style.width = `${entre(MINIMO_DO_NAVEGADOR, medidas.navegador ?? padrao, maximo)}px`;
    medirAparelho();
}

function ligarNavegador() {
    $('nav-voltar').onclick = () => navegador.pagina.goBack();
    $('nav-avancar').onclick = () => navegador.pagina.goForward();
    $('nav-recarregar').onclick = () => navegador.pronta && navegador.pagina.reload();
    $('nav-fechar').onclick = () => tentar(fecharNavegador);
    $('nav-externo').onclick = () => abrirSite(navegador.pronta ? navegador.pagina.getURL() : navegador.inicio);
    $('nav-endereco').onfocus = () => $('nav-endereco').select();
    $('nav-endereco').onkeydown = (e) => {
        if (e.key === 'Escape') {
            $('nav-endereco').value = navegador.pronta ? navegador.pagina.getURL() : navegador.inicio;
        }
    };
    $('nav-barra').onsubmit = (e) => {
        e.preventDefault();
        const texto = $('nav-endereco').value.trim();
        texto !== '' && navegador.pronta && tentar(() => irPara(texto));
    };
    arrastar($('divisor-navegador'), (e) => medir('navegador', entre(MINIMO_DO_NAVEGADOR, innerWidth - e.clientX, MAXIMO_DO_NAVEGADOR)));
    $('divisor-navegador').ondblclick = () => medir('navegador', undefined); // volta ao tamanho de costume
    window.addEventListener('resize', medirNavegador);
    ligarAparelho();
    ponte.ao('pagina', mostrarPagina);
    ponte.ao('tecla', (tecla) => tentar(ATALHOS[tecla]));
}
