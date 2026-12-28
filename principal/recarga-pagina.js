// Posto pela PHPTypes nas páginas do servidor local. Não faz parte do projeto.
(() => {
    'use strict';

    const { versao: inicial, formulario, falha } = document.currentScript.dataset;
    let versao = Number(inicial);
    let avisos = null;
    let quadro = null;

    /** Com o DOM à parte e estilos por código: nem o CSS da página nem a política de segurança dela interferem. */
    function mostrar(titulo, linhas, botao) {
        quadro?.remove();
        quadro = document.createElement('div');
        quadro.id = 'phptypes-aviso';
        quadro.style.cssText = 'all: initial; position: fixed; left: 16px; right: 16px; bottom: 16px; z-index: 2147483647';
        const criar = (tag, texto, estilo) => {
            const e = document.createElement(tag);
            e.textContent = texto;
            e.style.cssText = estilo;
            return e;
        };
        const caixa = criar('div', '', `box-sizing: border-box; max-width: 720px; max-height: 60vh; overflow: auto; margin: 0 auto; padding: 16px 20px;
            border-radius: 12px; background: #1b1e25; color: #e4e7ee; font: 14px/1.5 "Segoe UI", system-ui, sans-serif;
            box-shadow: 0 0 0 1px #ffffff1a, 0 12px 40px #0008`);
        caixa.setAttribute('role', 'alert');
        caixa.append(criar('div', titulo, 'font-weight: 600'));
        for (const [onde, texto] of linhas) {
            const linha = criar('div', '', 'margin-top: 10px; overflow-wrap: anywhere');
            linha.append(criar('div', onde, 'color: #9aa3b2; font-size: 13px'), criar('div', texto, 'color: #ff9b9b'));
            caixa.append(linha);
        }
        if (botao) {
            const b = criar('button', botao, `margin-top: 12px; padding: 8px 14px; border: 0; border-radius: 8px;
                background: #58c98f; color: #0d1a13; font: inherit; font-weight: 600; cursor: pointer`);
            b.onclick = () => location.reload();
            caixa.append(b);
        }
        quadro.attachShadow({ mode: 'open' }).append(caixa);
        document.documentElement.append(quadro);
    }

    function recarregar() {
        parar();
        if (formulario === undefined) {
            location.reload();
        } else {
            // Recarregar enviaria o formulário de novo.
            mostrar('O código mudou. Esta página é a resposta de um formulário, então não foi atualizada sozinha.', [], 'Enviar de novo');
        }
    }

    /** @returns {boolean} se a página usa todos eles */
    function trocarEstilos(nomes) {
        const links = [...document.querySelectorAll('link[rel~="stylesheet"][href]')];
        const dela = nomes.map((nome) => links.filter((l) => {
            const url = new URL(l.href);
            return url.origin === location.origin && decodeURIComponent(url.pathname).toLowerCase().endsWith(`/${nome.toLowerCase()}`);
        }));
        if (dela.some((l) => l.length === 0)) {
            return false;
        }
        for (const link of dela.flat()) {
            const url = new URL(link.href);
            url.searchParams.set('phptypes', versao);
            const novo = link.cloneNode();
            novo.href = url.href;
            // O antigo só sai com o novo pronto: a página não pisca sem estilo.
            novo.onload = novo.onerror = () => link.remove();
            link.after(novo);
        }
        return true;
    }

    function aoAvisar({ data }) {
        const { versao: nova, erros = [], estilos = [], desligada } = JSON.parse(data);
        if (desligada) {
            quadro?.remove();
            return;
        }
        if (erros.length > 0) {
            const total = erros.length === 1 ? '1 erro' : `${erros.length} erros`;
            mostrar(`${total} no código. A página continua com a versão anterior.`, erros.map((e) => [`${e.arquivo}, linha ${e.linha}`, e.mensagem]));
            return;
        }
        if (nova !== versao) {
            const seguida = nova === versao + 1;
            versao = nova;
            if (!seguida || estilos.length === 0 || !trocarEstilos(estilos)) {
                recarregar();
                return;
            }
        }
        if (falha === undefined) {
            quadro?.remove();
        }
    }

    function parar() {
        avisos?.close();
        avisos = null;
    }

    /** Só a aba à vista espera avisos: o navegador limita as conexões por site. As outras se atualizam ao voltar. */
    function ligar() {
        if (document.visibilityState === 'hidden') {
            parar();
        } else if (avisos === null) {
            avisos = new EventSource('/__phptypes/avisos');
            avisos.onmessage = aoAvisar;
        }
    }

    if (falha !== undefined) {
        mostrar(`O PHP parou com o erro ${falha} e não mostrou nada. Veja os detalhes em Saída, na IDE.`, []);
    }
    document.addEventListener('visibilitychange', ligar);
    addEventListener('pagehide', parar);
    addEventListener('pageshow', ligar);
    ligar();
})();
