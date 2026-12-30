'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ACOES = [
    'inicio', 'abrirPasta', 'adicionarPasta', 'tirarProjeto', 'usarProjeto', 'todosOsArquivos', 'procurarNoConteudo', 'editar', 'sobre', 'listar', 'ler', 'gravar', 'criar', 'excluir', 'renomear', 'trocasDaClasse', 'classeNoCursor', 'mostrarNoExplorador', 'completar', 'detalharSugestao', 'parametrosNoCursor', 'formatarNoServidor', 'explicar', 'declaracao', 'contarUsos', 'referencias', 'ehCompilado', 'compilarArquivo', 'gerarDist', 'rodarScript', 'pararScript', 'rodar', 'parar', 'recargaLigada', 'ligarRecarga', 'abrirNoNavegador', 'mostrarPagina', 'emularAparelho',
    'versaoDoNode', 'phps', 'usarPhp', 'adicionarPhp', 'phpsParaBaixar', 'baixarPhp', 'cancelarPhp', 'opcoesDoNovo', 'escolherOnde', 'criarProjeto', 'temTipos', 'lerProjeto', 'gravarProjeto', 'pacotes', 'situacaoDoPacote', 'publicarPacote', 'lerSite', 'gerarChaves', 'salvarSite', 'publicarSite', 'copiarDoSite', 'novidadesDosPacotes',
    'lerConexoes', 'guardarPastaDeConexoes', 'guardarConexao', 'moverConexao', 'excluirConexao', 'testarConexao', 'escolherSqlite', 'conexoesDoDocker', 'desconectarBanco',
    'basesDaConexao', 'tabelasDaBase', 'colunasDaTabela', 'indicesDaTabela', 'estrangeirasDaTabela', 'referenciasDaTabela', 'gatilhosDaTabela', 'scriptDaTabela', 'rotinasDaBase', 'parametrosDaRotina', 'scriptDaRotina', 'linhasDaTabela', 'lerSql', 'guardarSql', 'lerSalvos', 'guardarSalvo', 'excluirSalvo', 'rodarSql', 'cancelarSql', 'maisDoResultado', 'ordenarResultado', 'exportarResultado', 'exportarDiagrama', 'exportarTabela', 'comandosDaEdicao', 'salvarEdicao', 'contarLinhas', 'sqlDaTabela', 'filtroDaChave', 'opcoesDaChave',
    'lerRotas', 'guardarRotas', 'enviarRota', 'codigoDaRota', 'escolherArquivoDoCorpo', 'cancelarRota', 'esquecerCookiesDasRotas',
    'estadoDoDocker', 'adicionarAoDocker', 'iniciarNoDocker', 'pararNoDocker', 'tirarDoDocker', 'copiarSenhaDoDocker', 'abrirPaginaDoDocker', 'abrirDockerDesktop',
    'listarContainers', 'mudarContainer', 'excluirContainer', 'excluirDoDocker', 'escolherParaContainer', 'conteudoDoContainer', 'cancelarEnvio', 'enviarAoContainer', 'paginaDoDocker', 'instalarDocker', 'criarContainer', 'portaLivre', 'pesquisarImagens', 'baixarImagem', 'cancelarImagem', 'imagensFavoritas', 'favoritarImagem', 'abrirExec', 'escreverNoExec', 'redimensionarExec', 'fecharExec', 'logsDoContainer', 'statsDoContainer',
    'estadoDoGit', 'compararNoGit', 'fazerCommit', 'enviarAoGit', 'desfazerNoGit', 'contaDoGit', 'contasDoGit', 'usarContaDoGit', 'entrarNoGitHub',
    'procurarPacotes', 'instalarPacotes', 'adicionarPacote', 'atualizarPacote', 'removerPacote', 'cancelarPacotes', 'comandoDoComposer', 'baixarComposer', 'perguntarSalvar', 'fechar', 'minimizarJanela', 'maximizarJanela', 'fecharJanela', 'janelaMaximizada',
];
const AVISOS = ['mudou-no-disco', 'diagnosticos', 'tphp-caiu', 'erros-do-projeto', 'saida', 'servidor', 'pagina', 'tecla', 'scripts', 'baixando', 'envio', 'exec', 'imagem', 'instalacao', 'etapa', 'quer-fechar', 'maximizada'];

const ponte = {
    documento: (metodo, params) => ipcRenderer.send('documento', metodo, params),
    ao: (aviso, funcao) => {
        if (AVISOS.includes(aviso)) {
            ipcRenderer.on(aviso, (_, dados) => funcao(dados));
        }
    },
};
for (const acao of ACOES) {
    ponte[acao] = async (...argumentos) => {
        const { valor, erro } = await ipcRenderer.invoke(acao, ...argumentos);
        if (erro !== undefined) {
            throw new Error(erro);
        }
        return valor;
    };
}
contextBridge.exposeInMainWorld('ponte', ponte);
