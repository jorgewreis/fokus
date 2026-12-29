<?php

namespace App\Support;

/** Número de processo (CNJ) e CPF em texto livre. O mesmo critério está em @fokus/contracts, que avisa antes do envio. */
final class SensitiveText
{
    private const CASE_NUMBER = '/(?<!\d)\d{7}[-.\s]?\d{2}[-.\s]?\d{4}[-.\s]?\d[-.\s]?\d{2}[-.\s]?\d{4}(?!\d)/';

    private const CPF = '/(?<!\d)\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2}(?!\d)/';

    /** O que foi encontrado, em palavras, ou nulo. */
    public static function in(?string $text): ?string
    {
        if ($text === null || $text === '') {
            return null;
        }
        if (preg_match(self::CASE_NUMBER, $text) === 1) {
            return 'número de processo';
        }
        preg_match_all(self::CPF, $text, $found);

        return collect($found[0])->contains(fn (string $value): bool => self::isCpf((string) preg_replace('/\D/', '', $value))) ? 'CPF' : null;
    }

    private static function isCpf(string $digits): bool
    {
        if (preg_match('/^(\d)\1{10}$/', $digits) === 1) {
            return false;
        }
        foreach ([9, 10] as $length) {
            $sum = 0;
            for ($index = 0; $index < $length; $index++) {
                $sum += (int) $digits[$index] * ($length + 1 - $index);
            }
            if ((int) $digits[$length] !== ($sum * 10) % 11 % 10) {
                return false;
            }
        }

        return true;
    }
}
