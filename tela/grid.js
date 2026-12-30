/**
 * O Grid como objeto, o mesmo na aba da tabela, no Mostrar SQL e nos Scripts SQL: cabeçalho, linhas e rodapé.
 * `estado` guarda os dados e o que falta gravar; `tela` diz onde ele está e de onde os dados vêm.
 */
class Grid {
    #acoes = {};

    /**
     * @param {{ id?: string, base?: string, tabela?: object, resposta: object, mudancas: Map, excluidas: Set, novas: Map[], edicao: ?object, total?: number, aviso?: object }} estado
     * @param {{ prefixo: string, painel: string, ativo: () => boolean, redesenhar: () => void, resumo: () => string,
     *   mostrarAviso: () => void, reler?: () => Promise<void> }} tela
     */
    constructor(estado, tela) {
        this.estado = estado;
        this.tela = tela;
        estado.grid = this;
    }

    /** O que o rodapé sabe fazer nesta tela; o resto fica desligado. */
    usar(acoes) {
        return this.#acoes = acoes;
    }

    /** As ações que mexem nos dados. */
    acoes() {
        const estado = this.estado;
        const marcada = () => {
            const celula = $(this.tela.painel).querySelector('td.marcada');
            return celula && { celula, i: celula.parentElement.sectionRowIndex, c: celula.cellIndex - 1 };
        };
        const novaLinha = (valores) => {
            estado.novas.push(valores);
            this.redesenharEm(estado.edicao.quantas() - 1, 0);
        };
        return {
            salvar: () => this.salvar().catch((e) => this.avisar(e.message, true)),
            descartar: () => this.descartar(),
            editar: () => { const m = marcada(); m && editarCelula(m.celula, estado.edicao); },
            incluir: () => novaLinha(new Map()),
            // a chave e o que não dá para editar ficam com o valor que o banco der
            duplicar: () => {
                const m = marcada();
                m && novaLinha(new Map(estado.resposta.colunas.map((_, c) => [c, estado.edicao.valor(m.i, c)])
                    .filter(([c, v]) => v !== undefined && !estado.edicao.chaves.includes(c) && !estado.edicao.bloqueadas.has(c) && !semEdicao(v))));
            },
            excluir: () => {
                const m = marcada();
                if (m) {
                    estado.excluidas.add(m.i);
                    this.redesenharEm(m.i, m.c);
                }
            },
        };
    }

    async salvar() {
        const { estado } = this;
        if (!pendentes(estado)) {
            return;
        }
        const mudancas = linhasMudadas(estado);
        // edição e inclusão vão direto; excluir não tem volta, e por isso pergunta antes
        if (estado.excluidas.size > 0) {
            const comandos = await ponte.comandosDaEdicao(estado.id, estado.base, estado.tabela, mudancas);
            const texto = comandos.slice(0, 8).join(';\n') + (comandos.length > 8 ? `;\n… e mais ${comandos.length - 8}` : '');
            if (!await confirmar({ titulo: `Excluir em "${conexaoDe(estado.id)?.nome}"?`, texto, botao: 'Excluir' })) {
                return;
            }
        }
        const quantas = await ponte.salvarEdicao(estado.id, estado.base, estado.tabela, mudancas);
        this.avisar(`Gravado: ${emLinhas(quantas)}.`);
        this.#esquecerMudancas();
        this.acertar();
        desenharAbas();
        await this.tela.reler();
    }

    descartar() {
        this.avisar('');
        this.#esquecerMudancas();
        this.sincronizar();
        desenharAbas();
    }

    #esquecerMudancas() {
        this.estado.mudancas.clear();
        this.estado.excluidas.clear();
        this.estado.novas = [];
    }

    /** O CSV pergunta como; o Excel vai direto. O arquivo abre sozinho, e o cabeçalho diz em que pé está. */
    async exportar(formato, gravar) {
        if (this.estado.ocupado) {
            return;
        }
        const opcoes = formato === 'csv' ? await perguntarCsv() : {};
        if (!opcoes) {
            return;
        }
        this.estado.ocupado = 'Exportando…';
        this.tela.mostrarAviso();
        try {
            const onde = await gravar(opcoes);
            this.estado.ocupado = '';
            this.avisar(`Exportado: ${onde.split(/[\\/]/).pop()}`);
        } catch (e) {
            this.estado.ocupado = '';
            this.avisar(e.message, true);
        }
    }

    /** O de sucesso some sozinho; o de erro fica até gravar de novo ou cancelar. */
    avisar(texto, erro = false) {
        const aviso = texto ? { texto, erro } : null;
        this.estado.aviso = aviso;
        this.tela.mostrarAviso();
        aviso && !erro && setTimeout(() => this.estado.aviso === aviso && this.avisar(''), 9000);
    }

    /** Acerta o que está na tela com os dados, célula por célula: sem redesenhar, não pisca e a marca fica. */
    sincronizar() {
        const { prefixo, painel, ativo, redesenhar, resumo } = this.tela;
        if (!ativo()) {
            return;
        }
        const grade = $(painel).querySelector('.grade');
        if (!grade || this.estado.resposta.linhas.length === 0) {
            redesenhar();
            return;
        }
        grade.sincronizar();
        $(`${prefixo}-quais`).textContent = resumo();
        this.acertar();
    }

    /** Redesenha mantendo o lugar, e marca de novo a célula. */
    redesenharEm(i, c) {
        const lista = () => $(this.tela.painel).querySelector('.listagem');
        const [x, y] = [lista().scrollLeft, lista().scrollTop];
        this.tela.redesenhar();
        desenharAbas();
        lista().scrollTo(x, y);
        lista().querySelector('tbody')?.rows[i]?.cells[c + 1]?.click();
    }

    /** Liga e desliga os botões do rodapé. Em edição ou inserção o resto espera; Salvar e Cancelar pedem algo confirmado. */
    acertar() {
        const { prefixo, painel, ativo } = this.tela;
        if (!ativo()) {
            return;
        }
        const quantas = pendentes(this.estado);
        const { resposta, total, edicao } = this.estado;
        const pronta = Boolean(resposta?.colunas && !resposta.erro); // "Feito" não tem o que exportar
        const ocupada = quantas > 0 || Boolean($(painel).querySelector('td textarea'));
        const semLinhas = !$(painel).querySelector('tbody tr');
        const desligar = (qual, sim) => { const b = $(`${prefixo}-${qual}`); b && (b.disabled = sim); };
        const falta = (qual) => !this.#acoes[qual];
        desligar('salvar', quantas === 0); // só o que já foi confirmado com Enter
        desligar('descartar', quantas === 0);
        desligar('atualizar', ocupada || falta('atualizar'));
        desligar('tamanho', ocupada || falta('tamanho'));
        desligar('exportar', ocupada || !pronta);
        desligar('contar', ocupada || !pronta || falta('contar'));
        ['primeira', 'antes', 'depois', 'ultima'].forEach((qual) => desligar(qual, ocupada || semLinhas));
        ['editar', 'incluir', 'duplicar', 'excluir'].forEach((qual) => desligar(qual, ocupada || !edicao));
        $(`${prefixo}-total`) && ($(`${prefixo}-total`).textContent = total === null || total === undefined ? '' : `de ${Number(total).toLocaleString('pt-BR')}`);
    }
}

/** O aviso do cabeçalho: o que se está esperando do banco, ou o resultado da gravação. */
function mostrarAviso(prefixo, aviso, lendo = '') {
    const { texto = '', erro = false } = lendo ? { texto: lendo } : aviso ?? {};
    const marca = lendo ? criar('span', { className: 'spinner' }) : texto && icone(erro ? 'fechar' : 'salvar');
    const onde = $(`${prefixo}-aviso`);
    onde.title = texto;
    onde.replaceChildren(...(texto ? [marca, criar('span', { textContent: texto })] : []));
    onde.classList.toggle('com-erro', erro);
    onde.classList.toggle('lendo', Boolean(lendo));
    $(`${prefixo}-aviso-barra`).hidden = texto === '';
}

let fecharCsv = () => {}; // fecha a gaveta aberta, se houver

/**
 * A gaveta do CSV entra pela direita, sobre um fundo que escurece a janela toda. Lembra a última escolha.
 * @returns {Promise<?object>} null em Cancelar, em Esc, no clique no fundo e ao trocar de aba
 */
function perguntarCsv() {
    fecharCsv();
    const gaveta = $('opcoes-csv');
    const { separador, decimal, aspas } = gaveta.querySelector('form').elements;
    const salvas = JSON.parse(localStorage.getItem('opcoes-csv') ?? '{}');
    separador.value = salvas.separador ?? ';';
    decimal.value = salvas.decimal ?? ',';
    aspas.value = salvas.aspas ?? '"';
    // a gaveta e o fundo cobrem a janela toda, inclusive os botões dela
    const fundo = $('opcoes-csv-fundo');
    fundo.onclick = () => fecharCsv();
    fundo.hidden = false;
    gaveta.hidden = false;
    gaveta.querySelector('[value="ok"]').focus({ preventScroll: true }); // ela ainda está entrando
    return new Promise((resolve) => {
        fecharCsv = (confirmado = false) => {
            fecharCsv = () => {};
            gaveta.hidden = fundo.hidden = true;
            if (!confirmado) {
                return resolve(null);
            }
            const escolha = { separador: separador.value, decimal: decimal.value, aspas: aspas.value };
            localStorage.setItem('opcoes-csv', JSON.stringify(escolha));
            resolve(escolha);
        };
        for (const botao of gaveta.querySelectorAll('button')) {
            botao.onclick = () => fecharCsv(botao.value === 'ok');
        }
        gaveta.onkeydown = (e) => { // Enter exporta, de qualquer campo; nos botões ele já é o clique
            e.key === 'Escape' && (e.stopPropagation(), fecharCsv());
            e.key === 'Enter' && e.target.tagName !== 'BUTTON' && (e.preventDefault(), fecharCsv(true));
        };
    });
}
