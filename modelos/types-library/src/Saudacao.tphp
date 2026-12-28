<?php

declare(strict_types=1);

namespace App;

class Saudacao
{
    public function para($nome: string): string
    {
        return "Olá, $nome!";
    }

    public function paraTodos($nomes: string[]): string[]
    {
        return array_map($n => $this->para($n), $nomes);
    }
}
