import { createServer } from 'node:http';
import type { Tarefa } from './tarefa.ts';

const tarefas: Tarefa[] = [
    { titulo: 'Criar a API', feita: true },
    { titulo: 'Mudar este arquivo e salvar', feita: false },
];

const rotas: Record<string, unknown> = {
    '/': { mensagem: 'A API está no ar' },
    '/tarefas': tarefas,
};

const porta = Number(process.env.PORT ?? 8000);

createServer((pedido, resposta) => {
    const [caminho = '/'] = (pedido.url ?? '/').split('?');
    const existe = Object.hasOwn(rotas, caminho);
    resposta.writeHead(existe ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8' });
    resposta.end(JSON.stringify(existe ? rotas[caminho] : { erro: 'Rota não encontrada' }));
}).listen(porta, () => console.log(`A API está em http://localhost:${porta}`));
