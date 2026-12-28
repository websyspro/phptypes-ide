<?php

declare(strict_types=1);

use App\Tarefa;

require __DIR__ . '/../vendor/autoload.php';

$tarefas = [
    new Tarefa('Criar o projeto', true),
    new Tarefa('Mudar este arquivo e salvar'),
];

$pendentes = array_filter($tarefas, fn ($t) => !$t->feita);
?>
<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<title>Meu projeto</title>
<h1>Tarefas: <?= count($pendentes) ?> por fazer</h1>
<ul>
<?php foreach ($tarefas as $tarefa): ?>
    <li><?= $tarefa->feita ? '✓' : '○' ?> <?= htmlspecialchars($tarefa->titulo) ?></li>
<?php endforeach ?>
</ul>
</html>
