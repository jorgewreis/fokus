<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/** Busca no DataJud para o Fokus Law, que atende unidades do TJBA. */
class LawDatajudSearch
{
    /**
     * Consulta pedida pelo Fokus Law: devolve o registro como o CNJ o publica, só com os campos que o Law lê.
     * O número e a resposta não vão para o registro de erros.
     *
     * @return array{status: int, hits: list<array{_source: array<string, mixed>}>}
     */
    public function search(string $digits): array
    {
        $apiKey = trim((string) config('services.datajud.api_key'));
        if ($apiKey === '') {
            return ['status' => 503, 'hits' => []];
        }
        try {
            // Menos que os 15 s que o Law espera, para a resposta chegar a tempo.
            $response = Http::connectTimeout(4)->timeout(12)->acceptJson()->withHeaders(['Authorization' => 'APIKey '.$apiKey])
                ->post(rtrim((string) config('services.datajud.base_url'), '/').'/api_publica_tjba/_search', [
                    'size' => 1,
                    '_source' => ['classe.codigo', 'classe.nome', 'assuntos', 'movimentos.codigo', 'movimentos.nome', 'movimentos.dataHora'],
                    'query' => ['match' => ['numeroProcesso' => $digits]],
                ]);
        } catch (ConnectionException) {
            return ['status' => 504, 'hits' => []];
        }
        $hits = $response->json('hits.hits');
        // Resposta incompleta é falha: vazia, ela seria lida como processo sem movimentação.
        if (! $response->successful() || ! is_array($hits) || $response->json('timed_out') === true || (int) $response->json('_shards.failed', 0) > 0) {
            return ['status' => $response->status() === 429 ? 429 : 502, 'hits' => []];
        }

        $records = [];
        foreach ($hits as $hit) {
            if (! is_array($hit) || ! is_array($hit['_source'] ?? null)) {
                return ['status' => 502, 'hits' => []];
            }
            $records[] = ['_source' => $hit['_source']];
        }

        return ['status' => 200, 'hits' => $records];
    }
}
