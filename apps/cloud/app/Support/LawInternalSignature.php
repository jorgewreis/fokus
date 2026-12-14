<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * Cabeçalhos das chamadas internas do Cloud para a law-api (projeção de lotação e resumo da unidade).
 *
 * A assinatura HMAC-SHA256 cobre o carimbo de tempo, um identificador de uso único, o método, o caminho lógico
 * da rota e os campos do corpo, nessa ordem e separados por quebra de linha (REI-791, I2). A law-api recusa
 * o identificador já usado, então uma chamada capturada não pode ser repetida dentro da janela de tolerância.
 * O texto canônico precisa ser idêntico ao de apps/law-api/src/unit-projection.ts e unit-summary.ts.
 */
final class LawInternalSignature
{
    /**
     * @param  list<string>  $fields
     * @return array{x-fokus-timestamp: string, x-fokus-nonce: string, x-fokus-signature: string}
     */
    public static function headers(string $secret, string $path, array $fields): array
    {
        $timestamp = (string) (int) round(microtime(true) * 1000);
        $nonce = Str::random(32);

        return [
            'x-fokus-timestamp' => $timestamp,
            'x-fokus-nonce' => $nonce,
            'x-fokus-signature' => self::sign($secret, $timestamp, $nonce, $path, $fields),
        ];
    }

    /** @param  list<string>  $fields */
    public static function sign(string $secret, string $timestamp, string $nonce, string $path, array $fields): string
    {
        return hash_hmac('sha256', implode("\n", [$timestamp, $nonce, 'POST', $path, ...$fields]), $secret);
    }
}
