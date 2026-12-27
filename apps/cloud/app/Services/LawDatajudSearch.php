<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * Busca no DataJud para o Fokus Law. Cada tribunal tem o seu endereço: vale o tribunal informado na unidade
 * e, se ele não tiver o processo ou não for reconhecido, o tribunal que o próprio número do processo indica.
 */
class LawDatajudSearch
{
    /** Código do tribunal no número CNJ, nos segmentos estaduais. */
    private const STATES = [
        '01' => 'ac', '02' => 'al', '03' => 'ap', '04' => 'am', '05' => 'ba', '06' => 'ce', '07' => 'dft', '08' => 'es', '09' => 'go',
        '10' => 'ma', '11' => 'mt', '12' => 'ms', '13' => 'mg', '14' => 'pa', '15' => 'pb', '16' => 'pr', '17' => 'pe', '18' => 'pi',
        '19' => 'rj', '20' => 'rn', '21' => 'rs', '22' => 'ro', '23' => 'rr', '24' => 'sc', '25' => 'se', '26' => 'sp', '27' => 'to',
    ];

    /** O CNJ chega a levar perto de 30 s. Menos que os 55 s que o Law espera, para a resposta chegar a tempo. */
    private const BUDGET_SECONDS = 50;

    private float $startedAt = 0.0;

    public function __construct(private readonly LawDatajudKey $key) {}

    /**
     * Devolve o registro como o CNJ o publica, só com os campos que o Law lê.
     * O número e a resposta não vão para o registro de erros.
     *
     * @return array{status: int, hits: list<array{_source: array<string, mixed>}>}
     */
    public function search(string $digits, ?string $court = null): array
    {
        $this->startedAt = microtime(true);
        $courts = array_values(array_unique(array_filter([self::courtFromName($court), self::courtFromNumber($digits)])));
        if ($courts === []) {
            return ['status' => 422, 'hits' => []];
        }
        $result = ['status' => 200, 'hits' => []];
        foreach ($courts as $code) {
            $result = $this->searchCourt($code, $digits);
            if ($result['status'] !== 200 || $result['hits'] !== []) {
                break;
            }
        }

        return $result;
    }

    /** Tribunal escrito na unidade, por sigla ("TJBA", "TJ-BA") ou por nome ("Tribunal de Justiça do Estado da Bahia"). */
    public static function courtFromName(?string $text): ?string
    {
        $plain = static fn (string $value): string => trim((string) preg_replace('/[^a-z0-9]+/', ' ', Str::lower(Str::ascii($value))));
        $bare = static fn (string $value): string => trim((string) preg_replace(['/\b(?:do|da|de|dos|das|e|estado|regiao)\b/', '/(\d+)a\b/', '/\s+/'], ['', '$1', ' '], $plain($value)));
        $informed = ' '.$plain((string) $text).' ';
        if (trim($informed) === '') {
            return null;
        }
        if (str_contains($informed, ' stj ')) {
            return 'stj';
        }
        $byName = [];
        foreach (LawCnjNumbering::courts() as $item) {
            if (preg_match('/^(.+) \(([A-Z0-9-]+)\)$/u', $item['name'], $match) !== 1) {
                continue;
            }
            $code = Str::lower($match[2]);
            if (in_array($code, ['cjf', 'csjt'], true)) {
                continue;
            }
            $spelled = (string) preg_replace('/^(tj|tre|trf|trt)-?/', '$1 ', $code);
            if (str_contains($informed, ' '.str_replace('-', '', $code).' ') || str_contains($informed, " {$spelled} ")) {
                return $code;
            }
            $byName[$bare($match[1])] = $code;
        }
        $byName['superior tribunal justica'] = 'stj';
        // O nome mais longo primeiro: "Mato Grosso do Sul" contém "Mato Grosso".
        uksort($byName, static fn (string $a, string $b): int => strlen($b) <=> strlen($a));
        foreach ($byName as $name => $code) {
            if (str_contains(' '.$bare((string) $text).' ', " {$name} ")) {
                return $code;
            }
        }

        return null;
    }

    public static function courtFromNumber(string $digits): ?string
    {
        if (preg_match('/^\d{20}$/', $digits) !== 1) {
            return null;
        }
        $court = substr($digits, 14, 2);
        $state = self::STATES[$court] ?? null;

        return match ($digits[13]) {
            '3' => 'stj',
            '4' => (int) $court >= 1 && (int) $court <= 6 ? 'trf'.(int) $court : null,
            '5' => $court === '00' ? 'tst' : ((int) $court <= 24 ? 'trt'.(int) $court : null),
            '6' => $court === '00' ? 'tse' : ($state ? 'tre-'.$state : null),
            '7' => 'stm',
            '8' => $state ? 'tj'.$state : null,
            '9' => ['13' => 'tjmmg', '21' => 'tjmrs', '26' => 'tjmsp'][$court] ?? null,
            default => null,
        };
    }

    /** @return array{status: int, hits: list<array{_source: array<string, mixed>}>} */
    private function searchCourt(string $code, string $digits): array
    {
        $key = $this->key->current();
        try {
            $response = $key === '' ? null : $this->request($code, $digits, $key);
            if ($response === null || in_array($response->status(), [401, 403], true)) {
                $renewed = $this->key->refresh(min(5, $this->secondsLeft()));
                if ($renewed === null || $renewed === $key) {
                    return ['status' => $response === null ? 503 : 502, 'hits' => []];
                }
                $response = $this->request($code, $digits, $renewed);
            }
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

    private function request(string $code, string $digits, string $key): Response
    {
        return Http::connectTimeout(4)->timeout($this->secondsLeft())->acceptJson()->withHeaders(['Authorization' => 'APIKey '.$key])
            ->post(rtrim((string) config('services.datajud.base_url'), '/').'/api_publica_'.$code.'/_search', [
                'size' => 1,
                '_source' => ['classe.codigo', 'classe.nome', 'assuntos', 'movimentos.codigo', 'movimentos.nome', 'movimentos.dataHora'],
                'query' => ['match' => ['numeroProcesso' => $digits]],
            ]);
    }

    private function secondsLeft(): int
    {
        return max(1, (int) floor(self::BUDGET_SECONDS - (microtime(true) - $this->startedAt)));
    }
}
