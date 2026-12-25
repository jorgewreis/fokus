<?php

namespace App\Services;

use App\Support\LawInternalSignature;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/** Pergunta ao Fokus Law quantas consultas aos tribunais esperam ou falharam em cada unidade: só números, nenhum processo. */
final class LawUnitConsultations
{
    public const PATH = '/internal/unit-consultation-status';

    /** Limite de unidades por pergunta, o mesmo do Law. */
    public const MAX_UNITS = 100;

    /**
     * @param  list<string>  $units  cada uma como organização/unidade do Law
     * @return array{state: string, worker_enabled: ?bool, units: array<string, array{waiting: int, failed: int, oldest_waiting_at: ?string}>}
     */
    public function forUnits(array $units): array
    {
        $settings = config('services.law_api');
        if (empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            return $this->without('sem_configuracao');
        }
        $issuer = (string) $settings['issuer'];
        $headers = LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, [$issuer, implode(',', $units)]);
        try {
            $response = Http::timeout(5)->acceptJson()->withHeaders($headers)->post(rtrim((string) $settings['url'], '/').self::PATH, ['issuer' => $issuer, 'units' => $units]);
        } catch (ConnectionException $exception) {
            Log::warning('Filas do Law não consultadas: Law inacessível.', ['error' => $exception->getMessage()]);

            return $this->without('sem_resposta');
        }
        if (! $response->successful() || ! is_array($response->json('units')) || ! is_bool($response->json('worker_enabled'))) {
            Log::warning('Consulta das filas recusada pelo Law.', ['status' => $response->status()]);

            return $this->without('recusado');
        }

        return ['state' => 'normal', 'worker_enabled' => $response->json('worker_enabled'), 'units' => collect($response->json('units'))->keyBy('unit')
            ->map(fn (array $unit): array => ['waiting' => (int) $unit['waiting'], 'failed' => (int) $unit['failed'], 'oldest_waiting_at' => $unit['oldest_waiting_at']])->all()];
    }

    private function without(string $state): array
    {
        return ['state' => $state, 'worker_enabled' => null, 'units' => []];
    }
}
