<?php

namespace App\Services;

use Closure;
use RuntimeException;

/**
 * Sinaliza que uma transação chegou a uma escrita no provedor de pagamento.
 *
 * A transação é desfeita, a escrita é enviada sem nenhuma trava de linha
 * aberta e o corpo roda de novo, já sabendo que aquela escrita foi feita.
 * Ver SubscriptionChangeManager::transactionWithProviderWrites().
 */
final class DeferredProviderWrite extends RuntimeException
{
    public function __construct(public readonly string $key, public readonly Closure $send)
    {
        parent::__construct('Escrita no provedor adiada para depois da transação: '.$key);
    }
}
