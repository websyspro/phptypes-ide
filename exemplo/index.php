<?php

declare(strict_types=1);

echo phpinfo();
/*
require __DIR__ . '/src/Livro.php';

$livros: Livro[] = [
    new Livro('Dom Casmurro', 30),
    new Livro('PHP na prática', 80),
    new Livro('Iracema', 25.5),
    new Livro('Iracema', 14.58)
];

usort($livros, ($a, $b) => $a->preco <=> $b->preco);
$baratos = array_filter($livros, $l => $l->preco < 50);
?>
<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<title>Livraria</title>
<h1>Livros até R$ 50</h1>
<ul>
<?php foreach ($baratos as $livro): ?>
    <li><?= htmlspecialchars($livro->titulo) ?>: R$ <?= number_format($livro->preco, 2, ',', '.') ?></li>
<?php endforeach ?>
</ul>
</html> */
