'use strict';

const path = require('path');
const { Arquivos } = require('./arquivos');
const { Execucao } = require('./execucao');
const { ExecucaoNode } = require('./execucao-node');
const { ehNode } = require('./node');
const { Scripts } = require('./scripts');
const { Tphp } = require('./tphp');
const { Typescript } = require('./typescript');

/** Um projeto aberto na janela, com os seus arquivos, tipos, servidor e scripts. */
class ProjetoAberto {
    /**
     * @param {{ avisar: Function, composer: import('./composer').Composer, npm: import('./npm').Npm, phps: import('./php').Php, quemUsa: (porta: number) => ?string }} meios
     */
    constructor(pasta, { avisar, composer, npm, phps, quemUsa }) {
        // A tela mostra a Saída, o servidor e os scripts de cada projeto em separado.
        const dele = (canal, dados) => avisar(canal, {
            saida: () => ({ pasta, texto: dados }),
            servidor: () => ({ pasta, ...dados }),
            pagina: () => ({ pasta, ...dados }),
            scripts: () => ({ pasta, ...dados }),
            'tphp-caiu': () => ({ pasta, ...dados }),
            'erros-do-projeto': () => ({ pasta, ...dados }),
        }[canal]?.() ?? dados);
        this.pasta = pasta;
        this.phps = phps;
        this.node = ehNode(pasta); // vale até a pasta ser aberta de novo
        this.gerente = this.node ? npm : composer;
        this.tphp = this.node ? new Typescript(dele) : new Tphp(dele); // quem conhece os tipos
        this.execucao = this.node ? new ExecucaoNode(dele, npm) : new Execucao(dele, quemUsa);
        this.scripts = new Scripts(this.gerente, this.node ? 'package.json' : 'composer.json', dele);
        this.arquivos = new Arquivos(pasta, (mudancas) => {
            this.tphp.mudouNoDisco(mudancas);
            this.execucao.mudou(mudancas);
            avisar('mudou-no-disco', mudancas);
        });
    }

    get nome() {
        return path.basename(this.pasta) || this.pasta;
    }

    iniciarTphp() {
        if (this.node) {
            this.tphp.iniciar(this.pasta);
            return;
        }
        const php = this.phps.doTphp(this.pasta);
        if (php) {
            this.tphp.iniciar(php.caminho, this.pasta);
        }
    }

    /** Quando uma pasta muda, o vigia avisa só dela, e não das classes que estão dentro. */
    async reiniciarTphp() {
        await this.tphp.parar();
        this.iniciarTphp();
    }

    /** @returns {boolean} */
    tem(caminho) {
        const relativo = path.relative(this.pasta, path.resolve(caminho));
        return relativo !== '..' && !relativo.startsWith('..' + path.sep) && !path.isAbsolute(relativo);
    }

    async fechar() {
        this.arquivos.parar();
        await Promise.all([this.execucao.parar(), this.scripts.pararTodos(), this.tphp.parar()]);
    }

    /** Ao sair da IDE não dá para esperar. */
    fecharAgora() {
        this.arquivos.parar();
        this.node ? this.execucao.pararAgora() : this.execucao.parar();
        this.scripts.pararAgora();
        this.tphp.parar();
    }
}

module.exports = { ProjetoAberto };
