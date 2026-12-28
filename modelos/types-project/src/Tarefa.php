<?php

declare(strict_types=1);

namespace App;

class Tarefa
{
    public function __construct(
        public $titulo: string,
        public $feita: bool = false,
    ) {}
}
