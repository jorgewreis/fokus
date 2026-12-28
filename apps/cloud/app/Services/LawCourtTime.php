<?php

namespace App\Services;

/**
 * Hora dos andamentos do DataJud. A fonte manda a hora do relógio do tribunal com a marca de UTC, e lê-la como UTC adiantava
 * o andamento: na Bahia, 14h aparecia como 11h. Meia-noite exata é "sem hora informada", como na maior parte dos do TJBA, e
 * fica só o dia. Um deslocamento explícito é respeitado.
 */
class LawCourtTime
{
    public const DEFAULT_ZONE = 'America/Bahia';

    /** Marca, junto dos andamentos guardados, de que a hora deles já foi lida no fuso da unidade. */
    public const MARK = 'court_zone';

    /** Instante no fuso da unidade ou, sem hora informada, só o dia. O ilegível fica como veio. */
    public static function read(string $value, ?string $zone): string
    {
        if (preg_match('/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/D', trim($value), $match) !== 1
            || ! in_array($match[3] ?? 'Z', ['Z', '+00:00', '-00:00', '+0000', '-0000'], true)) {
            return $value;
        }
        $time = strlen($match[2]) === 5 ? $match[2].':00' : $match[2];
        $instant = \DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $match[1].' '.$time, self::zone($zone));
        $errors = \DateTimeImmutable::getLastErrors();
        if ($instant === false || (is_array($errors) && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            return $value;
        }

        return $time === '00:00:00' ? $match[1] : $instant->format(\DateTimeInterface::ATOM);
    }

    /**
     * Dados oficiais como a tela os lê. Os guardados antes desta correção não têm a marca e são acertados na leitura; a
     * próxima consulta ao DataJud os grava já certos.
     *
     * @param  array<string, mixed>  $official
     * @return array<string, mixed>
     */
    public static function official(array $official, ?string $zone): array
    {
        if (($official['movement_times'] ?? null) === self::MARK || ! is_array($official['recent_movements'] ?? null)) {
            return $official;
        }
        foreach ($official['recent_movements'] as $index => $movement) {
            if (is_array($movement) && is_string($movement['occurred_at'] ?? null)) {
                $official['recent_movements'][$index]['occurred_at'] = self::read($movement['occurred_at'], $zone);
            }
        }

        return $official;
    }

    private static function zone(?string $zone): \DateTimeZone
    {
        try {
            return new \DateTimeZone((string) $zone !== '' ? (string) $zone : self::DEFAULT_ZONE);
        } catch (\Throwable) {
            return new \DateTimeZone(self::DEFAULT_ZONE);
        }
    }
}
