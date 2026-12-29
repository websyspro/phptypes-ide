export interface Tarefa {
    titulo: string;
    feita: boolean;
}

export function pendentes(tarefas: Tarefa[]): number {
    return tarefas.filter((t) => !t.feita).length;
}
