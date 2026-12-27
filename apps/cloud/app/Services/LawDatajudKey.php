<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Chave pública do DataJud. É uma só para todos os tribunais, e o CNJ a publica e troca quando quer.
 * Quando ele recusa a que está em uso, a vigente é lida na página oficial, sem ninguém digitar nada.
 */
class LawDatajudKey
{
    private const CACHE_KEY = 'law:datajud:published-key';

    private const PAUSE_KEY = 'law:datajud:published-key-pause';

    public function current(): string
    {
        $published = Cache::get(self::CACHE_KEY);

        return is_string($published) && $published !== '' ? $published : trim((string) config('services.datajud.api_key'));
    }

    /** Lê a chave publicada. Uma leitura a cada dez minutos, para uma falha não virar insistência contra o CNJ. */
    public function refresh(int $timeout = 5): ?string
    {
        if (! Cache::add(self::PAUSE_KEY, true, now()->addMinutes(10))) {
            return null;
        }
        try {
            $page = Http::connectTimeout(3)->timeout($timeout)->withoutRedirecting()->get((string) config('services.datajud.key_page_url'));
        } catch (ConnectionException) {
            return null;
        }
        if (! $page->successful() || preg_match('~Authorization:\s*APIKey\s*(?:<[^>]*>\s*)*([A-Za-z0-9+/_-]{20,200}={0,2})\s*<~', $page->body(), $match) !== 1) {
            return null;
        }
        Cache::forever(self::CACHE_KEY, $match[1]);

        return $match[1];
    }
}
