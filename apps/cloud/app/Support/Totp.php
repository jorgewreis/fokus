<?php

namespace App\Support;

/**
 * TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s) usado pelo acesso interno do Backoffice.
 * Mesmo algoritmo do OidcController, aqui isolado para não depender do controller de clientes.
 */
final class Totp
{
    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function generateSecret(): string
    {
        $bits = '';
        foreach (str_split(random_bytes(20)) as $byte) {
            $bits .= str_pad(decbin(ord($byte)), 8, '0', STR_PAD_LEFT);
        }
        $output = '';
        foreach (str_split($bits, 5) as $chunk) {
            $output .= self::ALPHABET[bindec(str_pad($chunk, 5, '0'))];
        }

        return $output;
    }

    public static function uri(string $issuer, string $account, string $secret): string
    {
        return 'otpauth://totp/'.rawurlencode($issuer.':'.$account).'?'.http_build_query(['secret' => $secret, 'issuer' => $issuer, 'digits' => 6, 'period' => 30]);
    }

    /** Contador (janela de 30 s, tolerância de ±1) que confere com o código, ou null. */
    public static function validCounter(string $secret, string $code, ?int $now = null): ?int
    {
        $bits = '';
        foreach (str_split(strtoupper($secret)) as $char) {
            $index = strpos(self::ALPHABET, $char);
            if ($index === false) {
                return null;
            }
            $bits .= str_pad(decbin($index), 5, '0', STR_PAD_LEFT);
        }
        $binary = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $binary .= chr(bindec($byte));
            }
        }
        $now ??= time();
        for ($counter = intdiv($now, 30) - 1; $counter <= intdiv($now, 30) + 1; $counter++) {
            if (hash_equals(self::code($binary, $counter), $code)) {
                return $counter;
            }
        }

        return null;
    }

    public static function codeAt(string $secret, ?int $now = null): string
    {
        $bits = '';
        foreach (str_split(strtoupper($secret)) as $char) {
            $bits .= str_pad(decbin((int) strpos(self::ALPHABET, $char)), 5, '0', STR_PAD_LEFT);
        }
        $binary = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $binary .= chr(bindec($byte));
            }
        }

        return self::code($binary, intdiv($now ?? time(), 30));
    }

    private static function code(string $binary, int $counter): string
    {
        $hash = hash_hmac('sha1', pack('N2', 0, $counter), $binary, true);
        $offset = ord($hash[19]) & 15;
        $value = ((ord($hash[$offset]) & 127) << 24) | (ord($hash[$offset + 1]) << 16) | (ord($hash[$offset + 2]) << 8) | ord($hash[$offset + 3]);

        return str_pad((string) ($value % 1000000), 6, '0', STR_PAD_LEFT);
    }
}
