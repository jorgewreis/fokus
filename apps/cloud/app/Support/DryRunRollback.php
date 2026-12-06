<?php

namespace App\Support;

use RuntimeException;

/**
 * Interrompe uma transação de convite apenas para desfazer as escritas de uma
 * simulação (dry run). Carrega se a conta já existia, para o relatório do lote.
 */
final class DryRunRollback extends RuntimeException
{
    public function __construct(public readonly bool $existingAccount)
    {
        parent::__construct('Simulação de convite: nenhuma alteração foi gravada.');
    }
}
