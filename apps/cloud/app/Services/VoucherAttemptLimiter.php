<?php

namespace App\Services;

use Closure;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Limita tentativas falhas de voucher no checkout, por empresa, por usuário e
 * por IP. Só a falha conta: quem digita um código válido nunca é bloqueado
 * pelo limite. Deve ser chamado fora de transação, porque com o cache em
 * banco o contador seria desfeito junto com o rollback.
 */
class VoucherAttemptLimiter
{
    public const MESSAGE = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';

    public function attempt(string $companyId, ?string $userId, ?string $ip, Closure $lookup): mixed
    {
        $keys = $this->keys($companyId, $userId, $ip);
        $max = $this->maxFailures();
        foreach ($keys as $key) {
            abort_if(RateLimiter::tooManyAttempts($key, $max), 429, self::MESSAGE);
        }

        try {
            return $lookup();
        } catch (HttpException $exception) {
            if ($exception->getStatusCode() === 422) {
                foreach ($keys as $key) {
                    RateLimiter::hit($key, $this->decaySeconds());
                }
            }
            throw $exception;
        }
    }

    /** @return list<string> */
    private function keys(string $companyId, ?string $userId, ?string $ip): array
    {
        return array_values(array_filter([
            'voucher-failures:company:'.$companyId,
            $userId ? 'voucher-failures:user:'.$userId : null,
            $ip ? 'voucher-failures:ip:'.hash('sha256', $ip) : null,
        ]));
    }

    private function maxFailures(): int
    {
        return max(1, (int) config('services.vouchers.failed_attempts', 10));
    }

    private function decaySeconds(): int
    {
        return max(60, (int) config('services.vouchers.failed_attempts_decay_seconds', 600));
    }
}
