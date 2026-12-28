<?php

declare(strict_types=1);

use App\Tarefa;

require __DIR__ . '/../vendor/autoload.php';

$tarefas: Tarefa[] = [
    new Tarefa('Criar a API', true),
    new Tarefa('Mudar este arquivo e salvar'),
];

$rotas = [
    '/' => ['mensagem' => 'A API está no ar'],
    '/tarefas' => $tarefas,
];
$caminho = strtok($_SERVER['REQUEST_URI'], '?');

http_response_code(isset($rotas[$caminho]) ? 200 : 404);
header('Content-Type: application/json; charset=utf-8');
echo json_encode($rotas[$caminho] ?? ['erro' => 'Rota não encontrada'], JSON_UNESCAPED_UNICODE);
