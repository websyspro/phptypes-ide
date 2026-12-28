<?php

declare(strict_types=1);

namespace App;

class Tarefa
{
    public string $titulo;
    public bool $feita;

    public function __construct(string $titulo, bool $feita = false)
    {
        $this->titulo = $titulo;
        $this->feita = $feita;
    }
}
