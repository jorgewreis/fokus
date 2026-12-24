<?php

namespace App\Services;

use App\Support\LawInternalSignature;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/** Consulta no Fokus Law quantas entradas de suporte uma conta já usou em cada chamado (ADR-0003). Quem conta e recusa é o Law. */
final class LawSupportTicketAccesses
{
    public const PATH = '/internal/support-ticket-accesses';

    /**
     * @param  list<string>  $tickets
     * @return array{limit: int, accesses: list<array{organization_id: string, unit_id: string, ticket: string, count: int}>}|null nulo quando o Law não respondeu
     */
    public function forSubject(string $userId, array $tickets): ?array
    {
        $settings = config('services.law_api');
        if ($tickets === [] || empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            return null;
        }
        $issuer = (string) $settings['issuer'];
        $headers = LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, [$issuer, $userId, implode(',', $tickets)]);

        try {
            // Prazo curto: a lista de chamados abre sem a contagem quando o Law demora.
            $response = Http::timeout(3)->acceptJson()->withHeaders($headers)
                ->post(rtrim((string) $settings['url'], '/').self::PATH, ['issuer' => $issuer, 'subject' => $userId, 'tickets' => $tickets]);
        } catch (ConnectionException $exception) {
            Log::warning('Entradas de suporte não consultadas: Law inacessível.', ['error' => $exception->getMessage()]);

            return null;
        }
        if (! $response->successful() || ! is_int($response->json('limit')) || ! is_array($response->json('accesses'))) {
            Log::warning('Consulta das entradas de suporte recusada pelo Law.', ['status' => $response->status()]);

            return null;
        }

        return ['limit' => $response->json('limit'), 'accesses' => $response->json('accesses')];
    }
}
