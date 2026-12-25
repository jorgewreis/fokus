<?php

namespace App\Services;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Fila de trabalho da cobrança: o que está atrasado, divergente, para reembolsar ou pendente,
 * do mais urgente ao menos urgente. Só lê; cada decisão continua na lista do próprio registro.
 */
final class BillingQueue
{
    /** Permissão da lista que cada tipo de item resume, na ordem de urgência. */
    public const PERMISSIONS = [
        'atraso' => 'platform.subscriptions.manage',
        'divergencia' => 'platform.reconciliation.view',
        'reembolso' => 'platform.refunds.request',
        'pendente' => 'platform.subscriptions.manage',
    ];

    private const REFUND_TITLES = [
        'solicitado' => 'Pedido de reembolso', 'aprovado' => 'Reembolso aprovado, falta executar', 'executando' => 'Reembolso sem confirmação',
    ];

    private const REFUND_CASES = [
        'cobranca_duplicada' => 'Cobrança duplicada', 'erro_tecnico' => 'Erro técnico de cobrança',
        'acordo_comercial' => 'Acordo comercial excepcional', 'arrependimento_7_dias' => 'Arrependimento em até 7 dias',
    ];

    private const PROVIDER_STATUS = [
        'approved' => 'aprovado', 'rejected' => 'recusado', 'cancelled' => 'cancelado', 'refunded' => 'reembolsado', 'expired' => 'expirado',
        'authorized' => 'autorizada', 'paused' => 'pausada', 'pending' => 'pendente',
    ];

    /** @param list<string> $kinds */
    public function counts(array $kinds, string $term): array
    {
        $found = $this->query($kinds, $term)->groupBy('kind')->selectRaw('kind, count(*) as total')->pluck('total', 'kind');

        return collect($kinds)->mapWithKeys(fn (string $kind): array => [$kind => (int) ($found[$kind] ?? 0)])->all();
    }

    /** @param list<string> $kinds */
    public function query(array $kinds, string $term): Builder
    {
        $parts = collect($kinds)->flatMap(fn (string $kind): array => $this->parts($kind))
            ->map(fn (Builder $part): Builder => $part->join('companies as company', 'company.id', '=', 'item.company_id')
                ->whereNull('company.deleted_at')->when($term !== '', fn ($query) => $query->whereAnyContains(['company.legal_name'], $term)));

        return DB::query()->fromSub($parts->reduce(fn (?Builder $all, Builder $part): Builder => $all ? $all->unionAll($part) : $part), 'queue');
    }

    /** Ordena por urgência; dentro dela, o prazo ou a data mais antiga primeiro. */
    public function ordered(array $kinds, string $term): Builder
    {
        return $this->query($kinds, $term)->orderBy('urgency')->orderBy('sort_at')->orderBy('id');
    }

    /** Ordena por prazo, para a página Hoje; sem prazo, segue a ordem da fila. */
    public function byDeadline(array $kinds): Builder
    {
        return $this->query($kinds, '')->orderByRaw('due_at is null')->orderBy('due_at')->orderBy('urgency')->orderBy('sort_at')->orderBy('id');
    }

    /** @return list<Builder> */
    private function parts(string $kind): array
    {
        // Só o atraso tem prazo: o fim da tolerância, quando o acesso é suspenso.
        $due = $kind === 'atraso' ? 'item.grace_ends_at' : 'null';
        $part = fn (string $table, string $source, int $urgency, string $date): Builder => DB::table("{$table} as item")
            ->selectRaw("'{$kind}' as kind, '{$source}' as source, item.id as id, {$urgency} as urgency, {$date} as sort_at, {$due} as due_at");
        $subscriptions = fn (int $urgency, string $date): Builder => $part('subscriptions', 'subscription', $urgency, $date)->whereNull('item.deleted_at');

        return match ($kind) {
            'atraso' => [
                $subscriptions(1, 'COALESCE(item.grace_ends_at, item.delinquent_at, item.updated_at)')->where('item.status', 'inadimplente'),
                $subscriptions(2, 'item.delinquent_at')->where('item.status', 'suspensa')->whereNotNull('item.delinquent_at'),
            ],
            'divergencia' => [$part('payment_reconciliation_alerts', 'alert', 3, 'item.opened_at')->whereIn('item.status', ['aberta', 'em_revisao'])],
            'reembolso' => [$part('refund_requests', 'refund', 4, 'item.requested_at')->whereIn('item.status', array_keys(self::REFUND_TITLES))],
            'pendente' => [
                $subscriptions(5, 'item.created_at')->where('item.status', 'aguardando_pagamento'),
                $part('subscription_changes', 'change', 5, 'item.created_at')->where('item.status', 'aguardando_pagamento'),
            ],
        };
    }

    /**
     * Completa os itens de uma página da fila, na ordem recebida.
     *
     * @param  Collection<int, object>  $rows
     * @return Collection<int, array<string, mixed>>
     */
    public function items(Collection $rows): Collection
    {
        $ids = fn (string $source): Collection => $rows->where('source', $source)->pluck('id');
        $refunds = DB::table('refund_requests')->whereIn('id', $ids('refund'))->get()->keyBy('id');
        $alerts = DB::table('payment_reconciliation_alerts')->whereIn('id', $ids('alert'))->get()->keyBy('id');
        $changes = DB::table('subscription_changes')->whereIn('id', $ids('change'))->get()->keyBy('id');
        $subscriptions = DB::table('subscriptions as subscription')->join('products as product', 'product.id', '=', 'subscription.product_id')
            ->whereIn('subscription.id', $ids('subscription')->concat($refunds->pluck('subscription_id'))->concat($alerts->pluck('subscription_id'))->concat($changes->pluck('subscription_id'))->filter()->unique())
            ->get(['subscription.*', 'product.code as product_code', 'product.name as product_name'])->keyBy('id');
        $records = ['subscription' => $subscriptions, 'refund' => $refunds, 'alert' => $alerts, 'change' => $changes];
        $companies = DB::table('companies')->whereIn('id', $rows->map(fn (object $row) => $records[$row->source][$row->id]->company_id)->unique())->pluck('legal_name', 'id');
        $refusals = DB::table('payments')->where('status', 'recusado')->whereIn('subscription_id', $ids('subscription'))
            ->groupBy('subscription_id')->selectRaw('subscription_id, max(created_at) as at')->pluck('at', 'subscription_id');
        $charges = $this->lastCharges($ids('subscription'));
        $payments = DB::table('payments')->whereIn('id', $alerts->pluck('payment_id')->filter())->pluck('amount', 'id');
        $units = DB::table('law_units')->whereIn('company_id', $companies->keys())->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')
            ->groupBy('company_id')->selectRaw('company_id, count(*) as total')->pluck('total', 'company_id');

        return $rows->map(function (object $row) use ($records, $subscriptions, $companies, $refusals, $charges, $payments, $units): array {
            $record = $records[$row->source][$row->id];
            $subscription = $row->source === 'subscription' ? $record : $subscriptions->get($record->subscription_id);
            $details = match ($row->source) {
                'subscription' => $this->subscriptionDetails($record, $refusals[$record->id] ?? null, $charges[$record->id] ?? null),
                'refund' => ['title' => self::REFUND_TITLES[$record->status], 'note' => self::REFUND_CASES[$record->allowed_case] ?? null, 'amount' => (float) $record->amount, 'at' => $record->requested_at],
                'alert' => [
                    'title' => $record->payment_id ? 'Pagamento divergente' : 'Assinatura divergente',
                    'note' => sprintf('No Cloud: %s. No Mercado Pago: %s.', $this->readable($record->internal_status), self::PROVIDER_STATUS[$record->mercado_pago_status] ?? $this->readable($record->mercado_pago_status)),
                    'amount' => isset($payments[$record->payment_id]) ? (float) $payments[$record->payment_id] : null, 'at' => $record->opened_at,
                ],
                'change' => ['title' => 'Mudança de plano', 'note' => 'Aguarda pagamento', 'amount' => (float) $record->proration_amount, 'at' => $record->created_at],
            };
            $effect = $row->source === 'subscription' && $record->product_code === 'law' ? match ($record->status) {
                'inadimplente' => ['effect' => 'Em tolerância', 'until' => $this->iso($record->grace_ends_at)],
                'suspensa' => ['effect' => 'Acesso suspenso', 'until' => null],
                default => ['effect' => 'Acesso ainda não liberado', 'until' => null],
            } : null;

            return [
                'id' => $row->id, 'kind' => $row->kind, 'company_id' => $record->company_id, 'company_name' => $companies[$record->company_id],
                'product_name' => $subscription?->product_name, 'plan_name' => $subscription ? $this->snapshot($subscription)['plan_name'] ?? null : null,
                ...$details, 'at' => $this->iso($details['at']), 'due_at' => $this->iso($row->due_at),
                'law' => $effect ? [...$effect, 'units' => (int) ($units[$record->company_id] ?? 0)] : null,
            ];
        })->values();
    }

    /** Totais do topo da página; null na parte que o perfil não pode consultar. */
    public function summary(array $kinds): array
    {
        $subscriptions = in_array('atraso', $kinds, true);
        $active = fn (): Builder => DB::table('subscriptions as subscription')->join('companies as company', 'company.id', '=', 'subscription.company_id')
            ->whereNull('company.deleted_at')->whereNull('subscription.deleted_at')->select('subscription.id', 'subscription.commercial_snapshot');

        return [
            'overdue' => $subscriptions ? $this->total($active()->where(fn ($query) => $query->where('subscription.status', 'inadimplente')
                ->orWhere(fn ($late) => $late->where('subscription.status', 'suspensa')->whereNotNull('subscription.delinquent_at')))->get()) : null,
            // Sem recorrência no provedor (voucher gratuito, por exemplo), o fim do período não gera cobrança.
            'upcoming' => $subscriptions ? $this->total($active()->where('subscription.status', 'ativa')->whereNotNull('subscription.provider_subscription_id')->whereNull('subscription.cancel_at')
                ->whereBetween('subscription.current_period_ends_at', [now(), now()->addDays(7)])->get()) : null,
            'refunds' => in_array('reembolso', $kinds, true) ? $this->refundsToDecide() : null,
            'divergences' => in_array('divergencia', $kinds, true) ? $this->counts(['divergencia'], '')['divergencia'] : null,
        ];
    }

    private function refundsToDecide(): array
    {
        $row = DB::table('refund_requests as refund')->join('companies as company', 'company.id', '=', 'refund.company_id')->whereNull('company.deleted_at')
            ->where('refund.status', 'solicitado')->selectRaw('count(*) as total, sum(refund.amount) as amount')->first();

        return ['amount' => (float) $row->amount, 'count' => (int) $row->total];
    }

    private function total(Collection $subscriptions): array
    {
        $charges = $this->lastCharges($subscriptions->pluck('id'));

        return [
            'amount' => round($subscriptions->sum(fn (object $row): float => (float) $this->amount($row, $charges[$row->id] ?? null)), 2),
            'count' => $subscriptions->count(),
        ];
    }

    private function subscriptionDetails(object $subscription, ?string $refusedAt, ?string $charge): array
    {
        $amount = $this->amount($subscription, $charge);

        return match ($subscription->status) {
            'inadimplente' => ['title' => 'Pagamento recusado', 'note' => $refusedAt ? 'Última recusa' : 'Em atraso', 'amount' => $amount, 'at' => $refusedAt ?? $subscription->delinquent_at],
            'suspensa' => ['title' => 'Suspensa por falta de pagamento', 'note' => 'Em atraso', 'amount' => $amount, 'at' => $subscription->delinquent_at],
            default => ['title' => 'Primeira assinatura', 'note' => 'Aguarda pagamento', 'amount' => $amount, 'at' => $subscription->created_at],
        };
    }

    /** Valor do contrato; nos contratos antigos, sem valor registrado, o da última cobrança. */
    private function amount(object $subscription, ?string $charge): ?float
    {
        $amount = $this->snapshot($subscription)['amount'] ?? $charge;

        return $amount === null ? null : (float) $amount;
    }

    /** @return Collection<string, string> valor da última cobrança de cada assinatura */
    private function lastCharges(Collection $subscriptions): Collection
    {
        return DB::table('payments')->whereIn('subscription_id', $subscriptions)->orderBy('created_at')->pluck('amount', 'subscription_id');
    }

    private function snapshot(object $subscription): array
    {
        return json_decode((string) $subscription->commercial_snapshot, true) ?: [];
    }

    private function readable(?string $code): string
    {
        return $code ? str_replace('_', ' ', $code) : 'sem situação';
    }

    private function iso(?string $date): ?string
    {
        return $date ? Carbon::parse($date, 'UTC')->toIso8601String() : null;
    }
}
