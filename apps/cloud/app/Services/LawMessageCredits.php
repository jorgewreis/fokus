<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use App\Support\LawInternalSignature;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Créditos pré-pagos do WhatsApp do Fokus Law: um crédito vale uma mensagem. O Cloud guarda cada concessão e a envia; o saldo e o
 * consumo são do Law, que soma cada concessão uma vez só, pelo identificador dela.
 */
final class LawMessageCredits
{
    public const PATH = '/internal/message-credits';

    /** O máximo de uma cortesia: um número digitado a mais não vira prejuízo. */
    public const MAX_COURTESY = 1000;

    private const COURTESY = 'courtesy';

    /** O limite de concessões por envio, o mesmo do Law. */
    private const BATCH = 50;

    private const SHOWN = 10;

    public function __construct(private readonly PlatformAudit $audit) {}

    /** @param  array{request_id: string, amount: int, reason: string}  $data */
    public function grant(object $unit, array $data, PlatformAdmin $actor, Request $request): array
    {
        DB::transaction(function () use ($unit, $data, $actor, $request): void {
            $id = PrefixedUlid::make('LMC');
            $created = DB::table('law_message_credit_grants')->insertOrIgnore([
                'id' => $id, 'request_id' => $data['request_id'], 'company_id' => $unit->company_id, 'law_unit_id' => $unit->id, 'origin' => self::COURTESY,
                'amount' => $data['amount'], 'reason' => $data['reason'], 'created_by_platform_admin_id' => $actor->id, 'created_at' => now(),
            ]);
            if ($created === 1) {
                $this->audit->record($actor->id, 'backoffice.law_message_credits_granted', 'law_unit', $unit->id, $unit->company_id,
                    after: ['grant' => $id, 'amount' => $data['amount'], 'reason' => $data['reason']], request: $request);

                return;
            }
            // Mesmo pedido: só é repetição se pedir o mesmo. Mudado depois de uma resposta perdida, ele não vale como outra concessão.
            $previous = DB::table('law_message_credit_grants')->where('request_id', $data['request_id'])->first();
            abort_unless($previous !== null && $previous->law_unit_id === $unit->id && (int) $previous->amount === $data['amount'] && $previous->reason === $data['reason'], 409,
                'A concessão anterior já tinha sido registrada. Confira a lista antes de conceder outra.');
        });

        return $this->forUnit($unit);
    }

    /** Saldo na hora, direto do Law, e as últimas concessões. Aproveita a consulta para enviar o que o Law não confirmou. */
    public function forUnit(object $unit): array
    {
        $law = $this->sync($unit);

        return [
            ...$law, 'max_courtesy' => self::MAX_COURTESY,
            'grants' => DB::table('law_message_credit_grants as credit')->leftJoin('platform_admins as admin', 'admin.id', '=', 'credit.created_by_platform_admin_id')
                ->where('credit.law_unit_id', $unit->id)->orderByDesc('credit.id')->limit(self::SHOWN)->get(['credit.*', 'admin.name as admin_name'])
                ->map(fn (object $row): array => [
                    'id' => $row->id, 'amount' => (int) $row->amount, 'reason' => $row->reason, 'created_by' => $row->admin_name,
                    'created_at' => Carbon::parse($row->created_at, 'UTC')->toIso8601String(), 'delivered' => $row->delivered_at !== null,
                ])->all(),
        ];
    }

    /** Refaz o envio das concessões que o Law não confirmou. Falso se alguma ficou por enviar. */
    public function sendPending(): bool
    {
        $units = DB::table('law_units')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')
            ->whereIn('id', DB::table('law_message_credit_grants')->whereNull('delivered_at')->select('law_unit_id'))->orderBy('id')->get();
        $done = true;
        foreach ($units as $unit) {
            $done = $this->sync($unit)['state'] === 'normal' && $done;
        }

        return $done;
    }

    /** @return array{state: string, balance: ?int, granted: ?int} */
    private function sync(object $unit): array
    {
        $settings = config('services.law_api');
        if (empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            return $this->without('sem_configuracao');
        }
        $pending = DB::table('law_message_credit_grants')->where('law_unit_id', $unit->id)->whereNull('delivered_at')->orderBy('id')->limit(self::BATCH)->get();
        $body = [
            'issuer' => (string) $settings['issuer'], 'unit' => "{$unit->law_organization_id}/{$unit->law_unit_id}",
            'payload' => base64_encode((string) json_encode(['grants' => $pending->map(fn (object $row): array => [
                'id' => $row->id, 'amount' => (int) $row->amount, 'origin' => $row->origin, 'granted_at' => Carbon::parse($row->created_at, 'UTC')->getTimestampMs(),
            ])->all()])),
        ];
        try {
            $response = Http::timeout(5)->acceptJson()->withHeaders(LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, array_values($body)))
                ->post(rtrim((string) $settings['url'], '/').self::PATH, $body);
        } catch (ConnectionException $exception) {
            Log::warning('Créditos do WhatsApp não enviados: Law inacessível.', ['error' => $exception->getMessage()]);

            return $this->without('sem_resposta');
        }
        if (! $response->successful() || ! is_int($response->json('balance')) || ! is_int($response->json('granted'))) {
            Log::warning('Créditos do WhatsApp recusados pelo Law.', ['unit' => $unit->id, 'status' => $response->status()]);

            return $this->without('recusado');
        }
        DB::table('law_message_credit_grants')->whereIn('id', $pending->pluck('id'))->whereNull('delivered_at')->update(['delivered_at' => now()]);

        return ['state' => 'normal', 'balance' => $response->json('balance'), 'granted' => $response->json('granted')];
    }

    private function without(string $state): array
    {
        return ['state' => $state, 'balance' => null, 'granted' => null];
    }
}
