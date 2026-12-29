import { useState } from 'react';
import { pendentes, type Tarefa } from './tarefa';

const INICIO: Tarefa[] = [
    { titulo: 'Criar o projeto', feita: true },
    { titulo: 'Mudar este arquivo e salvar', feita: false },
];

export function App() {
    const [tarefas, setTarefas] = useState(INICIO);
    const trocar = (qual: Tarefa) => setTarefas(tarefas.map((t) => (t === qual ? { ...t, feita: !t.feita } : t)));

    return (
        <>
            <h1>Tarefas: {pendentes(tarefas)} por fazer</h1>
            <ul>
                {tarefas.map((tarefa) => (
                    <li key={tarefa.titulo}>
                        <button onClick={() => trocar(tarefa)}>
                            {tarefa.feita ? '✓' : '○'} {tarefa.titulo}
                        </button>
                    </li>
                ))}
            </ul>
        </>
    );
}
