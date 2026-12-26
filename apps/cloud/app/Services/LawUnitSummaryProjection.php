<?php

namespace App\Services;

use App\Support\LawInternalSignature;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Envia ao Fokus Law o resumo da unidade (dados cadastrais) e da assinatura (plano, situação e módulos contratados).
 * O envio é idempotente: o Law guarda apenas o resumo mais recente e ignora um mais antigo que o já gravado.
 */
final class LawUnitSummaryProjection
{
    private const TIMEZONE = 'America/Bahia';

    public function __construct(private readonly LawUnitDeliveries $deliveries) {}

    /** Situação da assinatura no Cloud para o vocabulário do Law. */
    private const STATUS_MAP = [
        'ativa' => 'active',
        'cancelamento_agendado' => 'active',
        'inadimplente' => 'grace',
        'suspensa' => 'suspended',
        'encerrada' => 'cancelled',
        'pendente' => 'none',
    ];

    /** Envia o resumo de todas as unidades ligadas ao Law. Retorna quantas foram aceitas. */
    public function all(): int
    {
        $sent = 0;
        foreach ($this->linkedUnits() as $unit) {
            if ($this->send($unit)) {
                $sent++;
            }
        }

        return $sent;
    }

    /** Envia o resumo das unidades de uma empresa. */
    public function forCompany(string $companyId): int
    {
        $sent = 0;
        foreach ($this->linkedUnits($companyId) as $unit) {
            if ($this->send($unit)) {
                $sent++;
            }
        }

        return $sent;
    }

    /** Envia o resumo da unidade alterada, para refletir imediatamente configurações de fuso e identidade. */
    public function forUnit(string $companyId, string $unitId): bool
    {
        foreach ($this->linkedUnits($companyId, $unitId) as $unit) {
            return $this->send($unit);
        }

        return false;
    }

    /** Monta o conteúdo enviado ao Law para uma unidade. */
    public function payload(object $unit): array
    {
        $subscription = $this->subscription((string) $unit->company_id);
        // Sem planos com módulos, o PHP escreveria uma lista vazia, e o Law espera um objeto: ele recusaria o resumo inteiro (422).
        $subscription['offers'] = (object) $subscription['offers'];

        return [
            'updated_at' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
            'unit' => [
                'name' => (string) $unit->name,
                'public_name' => $unit->public_name ?? null,
                'organization_name' => $unit->legal_name !== null ? (string) $unit->legal_name : null,
                'document' => $unit->document_number !== null ? (string) $unit->document_number : null,
                'address' => $unit->address ?? null,
                'city' => $unit->city ?? null,
                'contact' => $unit->contact ?? null,
                // Identidade institucional do setor (REI-836); vazia até o administrador preencher.
                'court' => $unit->court_name ?? null,
                'comarca' => $unit->comarca ?? null,
                'division' => $unit->court_division ?? null,
                'cnj_organ_code' => $unit->cnj_organ_code ?? null,
                'logo_url' => $unit->logo_url ?? null,
                'email' => $unit->institutional_email ?? null,
                'time_zone' => (string) ($unit->time_zone ?: self::TIMEZONE),
            ],
            'subscription' => $subscription,
        ];
    }

    private function linkedUnits(?string $companyId = null, ?string $unitId = null): iterable
    {
        $query = DB::table('law_units as unit')
            ->join('companies as company', 'company.id', '=', 'unit.company_id')
            ->whereNotNull('unit.law_organization_id')
            ->whereNotNull('unit.law_unit_id');
        if ($companyId !== null) {
            $query->where('unit.company_id', $companyId);
        }
        if ($unitId !== null) {
            $query->where('unit.id', $unitId);
        }

        return $query->get([
            'unit.id', 'unit.company_id', 'unit.name', 'unit.law_organization_id', 'unit.law_unit_id',
            'unit.court_name', 'unit.comarca', 'unit.court_division', 'unit.cnj_organ_code', 'unit.logo_url', 'unit.institutional_email', 'unit.time_zone',
            'unit.public_name', 'unit.address', 'unit.city', 'unit.contact',
            'company.legal_name', 'company.document_number',
        ]);
    }

    /** Plano, situação e módulos do Law contratados pela empresa, como seguem no resumo. */
    public function subscription(string $companyId): array
    {
        // O produto do Law existe com dois códigos, o atual e o anterior, como no login e na cobrança.
        $products = DB::table('products')->whereIn('code', ['law', 'fokus-law'])
            ->orderByRaw("CASE WHEN code = 'law' THEN 0 ELSE 1 END")->pluck('id');
        $subscription = DB::table('subscriptions')
            ->where('company_id', $companyId)->whereIn('product_id', $products)->whereNull('deleted_at')
            ->orderByRaw("CASE WHEN status = 'encerrada' THEN 1 ELSE 0 END")
            ->orderByDesc('created_at')->first();

        $offers = $this->offers($subscription?->product_id ?? $products->first());
        if ($subscription === null) {
            return ['plan_code' => null, 'plan_name' => null, 'status' => 'none', 'started_on' => null,
                'valid_until' => null, 'grace_until' => null, 'modules' => [], 'offers' => $offers];
        }

        $snapshot = json_decode((string) $subscription->commercial_snapshot, true) ?: [];
        $status = self::STATUS_MAP[$subscription->status] ?? 'none';
        $validUntil = $this->day($subscription->status === 'cancelamento_agendado' && $subscription->cancel_at
            ? $subscription->cancel_at : $subscription->current_period_ends_at);
        $moduleStatus = match ($status) {
            'suspended' => 'suspended',
            'cancelled' => 'expired',
            default => 'active',
        };

        $modules = DB::table('subscription_items as item')
            ->join('modules as module', 'module.id', '=', 'item.module_id')
            ->where('item.subscription_id', $subscription->id)
            ->whereNull('item.deleted_at')
            ->orderBy('module.module_code')
            ->get(['module.module_code as code', 'module.name as name'])
            ->unique('code')->take(50)
            ->map(fn ($row): array => ['code' => (string) $row->code, 'name' => (string) $row->name,
                'status' => $moduleStatus, 'valid_until' => $validUntil])
            ->values()->all();

        return [
            'plan_code' => isset($snapshot['plan_code']) ? (string) $snapshot['plan_code'] : null,
            'plan_name' => isset($snapshot['plan_name']) ? (string) $snapshot['plan_name'] : null,
            'status' => $status,
            'started_on' => $this->day($subscription->current_period_starts_at),
            'valid_until' => $validUntil,
            'grace_until' => $status === 'grace' ? $this->day($subscription->grace_ends_at) : null,
            'modules' => $modules,
            'offers' => $offers,
        ];
    }

    /** Nomes dos planos do Law que incluem cada módulo, para o aviso do menu do Law quando o módulo está fora do plano. */
    private function offers(?string $productId): array
    {
        if ($productId === null) {
            return [];
        }

        $offers = [];
        $rows = DB::table('plan_modules as link')
            ->join('plans as plan', 'plan.id', '=', 'link.plan_id')
            ->join('modules as module', 'module.id', '=', 'link.module_id')
            ->where('plan.product_id', $productId)
            ->orderBy('plan.name')
            ->get(['module.module_code as code', 'plan.name as plan']);
        foreach ($rows as $row) {
            $offers[(string) $row->code][] = (string) $row->plan;
        }

        return array_map(fn (array $plans): array => array_slice(array_values(array_unique($plans)), 0, 10), array_slice($offers, 0, 20, true));
    }

    private function day(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        $date = $value instanceof CarbonInterface ? $value : Carbon::parse((string) $value, 'UTC');

        return $date->copy()->setTimezone(self::TIMEZONE)->toDateString();
    }

    /** O envio ao Law depende do endereço, do emissor e do segredo configurados. */
    public function enabled(): bool
    {
        $settings = config('services.law_api');

        return ! empty($settings['url']) && ! empty($settings['issuer']) && ! empty($settings['projection_secret']);
    }

    private function send(object $unit): bool
    {
        $settings = config('services.law_api');
        if (! $this->enabled()) {
            Log::warning('Envio do resumo da unidade ao Law desativado: configuração ausente.');

            return false;
        }

        $issuer = (string) $settings['issuer'];
        $organizationId = (string) $unit->law_organization_id;
        $unitId = (string) $unit->law_unit_id;
        $payload = $this->payload($unit);
        $content = array_intersect_key($payload['subscription'], array_flip(['plan_code', 'plan_name', 'status', 'modules']));
        $record = fn (bool $accepted, ?int $status = null) => $this->deliveries->record((string) $unit->company_id, (string) $unit->id, LawUnitDeliveries::SUMMARY, $accepted, $status, content: $content);
        $encoded = base64_encode(json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        $headers = LawInternalSignature::headers((string) $settings['projection_secret'], '/internal/unit-summaries', [$issuer, $organizationId, $unitId, $encoded]);

        try {
            $response = Http::timeout(5)->acceptJson()
                ->withHeaders($headers)
                ->post(rtrim((string) $settings['url'], '/').'/internal/unit-summaries', [
                    'issuer' => $issuer, 'organization_id' => $organizationId, 'unit_id' => $unitId, 'payload' => $encoded,
                ]);
        } catch (\Throwable $exception) {
            Log::error('Resumo da unidade não enviado ao Law.', ['unit_id' => $unitId, 'erro' => $exception::class]);
            $record(false);

            return false;
        }

        if (! $response->successful()) {
            Log::error('Resumo da unidade recusado pelo Law.', ['status' => $response->status(), 'unit_id' => $unitId]);
            $record(false, $response->status());

            return false;
        }
        $record(true, $response->status());

        return true;
    }
}
