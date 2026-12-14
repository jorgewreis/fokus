<?php

namespace App\Support;

/**
 * Busca por trecho com LIKE tratando % e _ digitados como texto, não como curinga.
 * O caractere de escape é '!', igual em MySQL e SQLite (o padrão de cada banco difere).
 */
final class LikeSearch
{
    public const ESCAPE = "ESCAPE '!'";

    public static function escape(string $term): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
    }

    public static function contains(string $term): string
    {
        return '%'.self::escape(trim($term)).'%';
    }
}
