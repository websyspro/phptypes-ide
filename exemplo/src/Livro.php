<?php

declare(strict_types=1);

class Livro
{
    public function __construct(
        public string $titulo,
        public float $preco,
    ) {}
}
