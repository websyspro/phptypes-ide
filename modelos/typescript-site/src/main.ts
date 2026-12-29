import './estilo.css';
import { pendentes, type Tarefa } from './tarefa';

const tarefas: Tarefa[] = [
    { titulo: 'Criar o projeto', feita: true },
    { titulo: 'Mudar este arquivo e salvar', feita: false },
];

const titulo = document.querySelector<HTMLHeadingElement>('#titulo')!;
const lista = document.querySelector<HTMLUListElement>('#tarefas')!;

function desenhar(): void {
    titulo.textContent = `Tarefas: ${pendentes(tarefas)} por fazer`;
    lista.replaceChildren(...tarefas.map(linha));
}

function linha(tarefa: Tarefa): HTMLLIElement {
    const botao = document.createElement('button');
    botao.textContent = `${tarefa.feita ? '✓' : '○'} ${tarefa.titulo}`;
    botao.onclick = () => {
        tarefa.feita = !tarefa.feita;
        desenhar();
    };
    const item = document.createElement('li');
    item.append(botao);
    return item;
}

desenhar();
