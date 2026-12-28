<?php

namespace Tests\Unit;

use App\Services\LawCnjNumbering;
use App\Services\LawCourtTime;
use App\Services\LawDatajudClient;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LawDatajudClientTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['services.datajud.api_key' => 'test-key', 'services.datajud.base_url' => 'https://datajud.test', 'services.datajud.page_size' => 100]);
    }

    public function test_it_uses_all_records_in_a_page_and_flattens_nested_subjects(): void
    {
        Http::fake(['datajud.test/*' => Http::response(['timed_out' => false, '_shards' => ['failed' => 0], 'hits' => ['hits' => [
            ['_id' => 'one', '_source' => ['numeroProcesso' => '10016228320244013301', 'grau' => 'G1', '@timestamp' => '2025-01-01T00:00:00Z', 'assuntos' => [[['codigo' => 1, 'nome' => 'Assunto A']]], 'movimentos' => [['codigo' => 2, 'nome' => 'Movimento A', 'dataHora' => '2025-01-01T00:00:00Z']]]],
            ['_id' => 'two', '_source' => ['numeroProcesso' => '10016228320244013301', 'grau' => 'G2', '@timestamp' => '2025-02-01T00:00:00Z', 'assuntos' => [[['codigo' => 3, 'nome' => 'Assunto B']]], 'movimentos' => [['codigo' => 4, 'nome' => 'Movimento B', 'dataHora' => '2025-02-01T00:00:00Z']]]],
        ]]])]);

        $result = app(LawDatajudClient::class)->lookup('1001622-83.2024.4.01.3301');

        $this->assertSame('synced', $result['status']);
        $this->assertCount(2, $result['metadata']['records']);
        $this->assertCount(2, $result['metadata']['subjects']);
        $this->assertCount(2, $result['metadata']['recent_movements']);
        $this->assertArrayNotHasKey('official_status_text', $result['metadata']);
    }

    public function test_it_rejects_partial_search_responses_without_applying_metadata(): void
    {
        Http::fake(['datajud.test/*' => Http::response(['timed_out' => true, 'hits' => ['hits' => []]])]);

        $result = app(LawDatajudClient::class)->lookup('1001622-83.2024.4.01.3301');

        $this->assertSame('error', $result['status']);
        $this->assertSame('source_timeout', $result['code']);
        $this->assertArrayNotHasKey('metadata', $result);
    }

    public function test_all_91_public_tribunal_endpoints_are_routed_by_cnj_number(): void
    {
        $states = ['01' => 'ac', '02' => 'al', '03' => 'ap', '04' => 'am', '05' => 'ba', '06' => 'ce', '07' => 'df', '08' => 'es', '09' => 'go', '10' => 'ma', '11' => 'mt', '12' => 'ms', '13' => 'mg', '14' => 'pa', '15' => 'pb', '16' => 'pr', '17' => 'pe', '18' => 'pi', '19' => 'rj', '20' => 'rn', '21' => 'rs', '22' => 'ro', '23' => 'rr', '24' => 'sc', '25' => 'se', '26' => 'sp', '27' => 'to'];
        $routes = [];
        $names = collect(LawCnjNumbering::courts())->mapWithKeys(fn (array $item): array => [$item['segment'].'.'.$item['code'] => $item['name']]);
        foreach ($states as $code => $uf) {
            $routes[] = ['8', (string) $code, $code === '07' ? 'tjdft' : 'tj'.$uf];
            $routes[] = ['6', (string) $code, 'tre-'.($code === '07' ? 'dft' : $uf)];
            // O nome mostrado na tela é o do mesmo tribunal consultado: 25 é Sergipe e 26 é São Paulo.
            $short = $code === '07' ? 'TJDFT' : 'TJ'.strtoupper($uf);
            $this->assertStringEndsWith("({$short})", $names["8.{$code}"]);
        }
        for ($i = 1; $i <= 6; $i++) {
            $routes[] = ['4', sprintf('%02d', $i), 'trf'.$i];
        }
        for ($i = 1; $i <= 24; $i++) {
            $routes[] = ['5', sprintf('%02d', $i), 'trt'.$i];
        }
        array_push($routes, ['5', '00', 'tst'], ['6', '00', 'tse'], ['3', '00', 'stj'], ['7', '00', 'stm'], ['9', '13', 'tjmmg'], ['9', '21', 'tjmrs'], ['9', '26', 'tjmsp']);
        $this->assertCount(91, $routes);
        $urls = [];
        Http::fake(function (Request $request) use (&$urls) {
            $urls[] = $request->url();

            return Http::response(['hits' => ['hits' => []]]);
        });
        foreach ($routes as [$segment, $court, $alias]) {
            $this->assertSame('not_found', app(LawDatajudClient::class)->lookup('0000000000000'.$segment.$court.'0000')['status']);
            $this->assertSame('https://datajud.test/api_publica_'.$alias.'/_search', array_pop($urls));
        }
    }

    public function test_pagination_collects_all_returned_records(): void
    {
        config(['services.datajud.page_size' => 10]);
        $hits = [];
        for ($i = 1; $i <= 10; $i++) {
            $hits[] = ['sort' => [$i], '_source' => ['numeroProcesso' => '10016228320244013301', 'grau' => 'G1']];
        }
        Http::fake(function (Request $request) use ($hits) {
            return Http::response(['hits' => ['hits' => isset($request['search_after'])
                ? [['_source' => ['numeroProcesso' => '10016228320244013301', 'grau' => 'G2']]] : $hits]]);
        });
        $result = app(LawDatajudClient::class)->lookup('10016228320244013301');
        $this->assertSame('synced', $result['status']);
        $this->assertCount(11, $result['metadata']['records']);
        Http::assertSentCount(2);
        Http::assertSent(fn (Request $request): bool => ($request['search_after'] ?? null) === [10]);
    }

    public function test_pagination_without_a_cursor_fails_without_returning_partial_metadata(): void
    {
        config(['services.datajud.page_size' => 10]);
        $hits = array_fill(0, 10, ['_source' => ['numeroProcesso' => '10016228320244013301', 'grau' => 'G1']]);
        Http::fake(['datajud.test/*' => Http::response(['hits' => ['hits' => $hits]])]);
        $result = app(LawDatajudClient::class)->lookup('10016228320244013301');
        $this->assertSame('error', $result['status']);
        $this->assertSame('invalid_response', $result['code']);
        $this->assertArrayNotHasKey('metadata', $result);
    }

    public function test_movement_only_results_are_preserved_and_truncation_is_explicit(): void
    {
        $movements = array_fill(0, 5001, ['nome' => 'Movimentação', 'dataHora' => '2026-01-01T12:00:00Z']);
        Http::fake(['datajud.test/*' => Http::response(['hits' => ['hits' => [['_source' => ['numeroProcesso' => '10016228320244013301', 'movimentos' => $movements]]]]])]);
        $result = app(LawDatajudClient::class)->lookup('10016228320244013301');
        $this->assertSame('synced', $result['status']);
        $this->assertCount(5000, $result['metadata']['recent_movements']);
        $this->assertTrue($result['metadata']['movements_truncated']);
    }

    public function test_movement_times_are_read_in_the_unit_time_zone(): void
    {
        $movements = [
            ['nome' => 'Sem hora', 'dataHora' => '2026-12-09T00:00:00.000Z'],
            ['nome' => 'Conclusão', 'dataHora' => '2026-12-10T14:05:09.000Z'],
            ['nome' => 'Horário de verão antigo', 'dataHora' => '2011-12-15T14:00:00.000Z'],
        ];
        Http::fake(['datajud.test/*' => Http::response(['hits' => ['hits' => [['_source' => ['numeroProcesso' => '10016228320244013301', 'movimentos' => $movements]]]]])]);

        $bahia = app(LawDatajudClient::class)->lookup('10016228320244013301', 'America/Bahia')['metadata'];
        $this->assertSame(['2026-12-10T14:05:09-03:00', '2026-12-09', '2011-12-15T14:00:00-02:00'], array_column($bahia['recent_movements'], 'occurred_at'));
        $this->assertSame(LawCourtTime::MARK, $bahia['movement_times']);
        $manaus = app(LawDatajudClient::class)->lookup('10016228320244013301', 'America/Manaus')['metadata'];
        $this->assertSame('2026-12-10T14:05:09-04:00', $manaus['recent_movements'][0]['occurred_at']);
        $this->assertSame('2026-12-10T14:05:09-03:00', LawCourtTime::read('2026-12-10T14:05:09Z', 'fuso inválido'));
        foreach (['2026-12-10T14:00:00-04:00', '2026-02-31T10:00:00Z', 'ontem', '2026-12-10'] as $kept) {
            $this->assertSame($kept, LawCourtTime::read($kept, 'America/Bahia'));
        }
    }
}
