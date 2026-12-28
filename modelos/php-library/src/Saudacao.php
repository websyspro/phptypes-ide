<?php

declare(strict_types=1);

namespace App;

class Saudacao
{
    public function para(string $nome): string
    {
        return "Olá, $nome!";
    }
}
