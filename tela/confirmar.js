'use strict';
/* global $, icone */
/* exported confirmar */

/**
 * Pergunta antes de uma ação sem volta, em um diálogo da própria IDE.
 * @param {{ titulo: string, texto: string, botao: string, desenho?: string }} pergunta
 * @returns {Promise<boolean>} false em Cancelar, em Esc e no clique fora
 */
function confirmar({ titulo, texto, botao, desenho = 'lixeira' }) {
    const dialogo = $('confirmacao');
    if (dialogo.open) { // uma pergunta por vez
        return Promise.resolve(false);
    }
    dialogo.querySelector('form > .desenho').replaceWith(icone(desenho));
    $('confirmacao-titulo').textContent = titulo;
    $('confirmacao-texto').textContent = texto;
    $('confirmacao-ok').textContent = botao;
    dialogo.returnValue = '';
    // o clique fora do quadro cai no próprio <dialog>, porque o formulário ocupa o quadro todo
    dialogo.onclick = (e) => e.target === dialogo && dialogo.close();
    for (const resposta of dialogo.querySelectorAll('button')) {
        resposta.onclick = () => dialogo.close(resposta.value);
    }
    dialogo.showModal();
    return new Promise((resolve) => dialogo.addEventListener('close', () => resolve(dialogo.returnValue === 'ok'), { once: true }));
}
