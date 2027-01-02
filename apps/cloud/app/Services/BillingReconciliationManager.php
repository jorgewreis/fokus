<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class BillingReconciliationManager
{
    public function reconcile(?string $subscriptionId = null, bool $dryRun = false): int
    {
        $query = DB::table('subscriptions')->whereNotNull('provider_subscription_id');
        if ($subscriptionId) {
            $query->where('id', $subscriptionId);
        }
        $created = 0;
        $failure = null;
        foreach ($query->get() as $subscription) {
            try {
                $remote = app(MercadoPagoClient::class)->getPreapproval($subscription->provider_subscription_id);
            } catch (\Throwable $exception) {
                // Uma assinatura sem resposta não impede a conferência das outras; a falha aparece no fim.
                $failure = $exception;

                continue;
            }
            $remoteStatus = (string) ($remote['status'] ?? '');
            $localStatus = $subscription->status;
            $expected = match ($remoteStatus) {
                'authorized' => 'ativa', 'paused' => 'suspensa', 'cancelled' => 'encerrada', default => 'aguardando_pagamento',
            };
            if ($expected !== $localStatus) {
                $created += $this->open($subscription, 'subscription_status', $localStatus, $remoteStatus, $expected === 'ativa' ? 'alto' : 'medio', $dryRun);
            }
        }

        if ($failure !== null) {
            throw $failure;
        }

        return $created;
    }

    public function list(array $filters = []): array
    {
        $query = DB::table('payment_reconciliation_alerts as alert')
            ->leftJoin('companies as company', 'company.id', '=', 'alert.company_id')
            ->select('alert.*', 'company.legal_name as company_name')
            ->orderByDesc('alert.opened_at');
        if (! empty($filters['status'])) {
            $query->where('alert.status', $filters['status']);
        }
        if (! empty($filters['impact'])) {
            $query->where('alert.impact', $filters['impact']);
        }
        if (! empty($filters['q'])) {
            $like = '%'.trim((string) $filters['q']).'%';
            $query->where(function ($search) use ($like): void {
                $search->where('company.legal_name', 'like', $like)
                    ->orWhere('alert.id', 'like', $like)
                    ->orWhere('alert.company_id', 'like', $like)
                    ->orWhere('alert.payment_id', 'like', $like)
                    ->orWhere('alert.subscription_id', 'like', $like);
            });
        }
        if (! empty($filters['date_from'])) {
            $query->whereDate('alert.opened_at', '>=', $filters['date_from']);
        }
        if (! empty($filters['date_to'])) {
            $query->whereDate('alert.opened_at', '<=', $filters['date_to']);
        }
        $paginator = $query->paginate(min(max((int) ($filters['per_page'] ?? 15), 1), 100));

        return ['data' => $paginator->items(), 'meta' => ['current_page' => $paginator->currentPage(), 'per_page' => $paginator->perPage(), 'total' => $paginator->total(), 'last_page' => $paginator->lastPage()]];
    }

    public function action(string $id, string $action, string $reason, object $admin, PlatformAudit $audit): object
    {
        // A consulta ao Mercado Pago acontece antes da transação, para não
        // manter travas de linha abertas durante a chamada HTTP. Dentro da
        // transação o resultado só é aceito se o identificador consultado
        // ainda for o do registro travado.
        $remote = $action === 'corrigir' && $admin->hasPermission('platform.reconciliation.manage') ? $this->remoteForCorrection($id) : null;

        return DB::transaction(function () use ($id, $action, $reason, $admin, $audit, $remote): object {
            $alert = DB::table('payment_reconciliation_alerts')->where('id', $id)->lockForUpdate()->first();
            abort_unless($alert, 404, 'Divergência não encontrada.');
            abort_unless(in_array($action, ['revisar', 'descartar', 'corrigir'], true), 422, 'Ação de conciliação inválida.');
            abort_unless(in_array($alert->status, ['aberta', 'em_revisao'], true), 409, 'Esta divergência já foi encerrada.');
            if ($action === 'corrigir') {
                abort_unless($admin->hasPermission('platform.reconciliation.manage'), 403, 'Somente o superadministrador pode corrigir divergências.');
                abort_unless(in_array($alert->type, ['payment_status', 'subscription_status'], true), 422, 'Este tipo de divergência exige revisão específica.');
                if ($alert->type === 'payment_status') {
                    $providerId = DB::table('payments')->where('id', $alert->payment_id)->lockForUpdate()->value('provider_payment_id');
                    abort_unless($providerId, 409, 'Pagamento sem identificador no provedor; execute nova conciliação.');
                } else {
                    $providerId = DB::table('subscriptions')->where('id', $alert->subscription_id)->lockForUpdate()->value('provider_subscription_id');
                    abort_unless($providerId, 409, 'Assinatura sem identificador no provedor; execute nova conciliação.');
                }
                abort_unless($remote !== null && $remote['provider_id'] === (string) $providerId, 409, 'O registro mudou durante a consulta ao provedor; execute nova conciliação.');
                abort_unless(is_string($remote['status'] ?? null) && $remote['status'] === $alert->mercado_pago_status, 409, 'O estado no provedor mudou ou não foi confirmado; execute nova conciliação.');
                if ($alert->payment_id) {
                    $paymentStatus = match ($alert->mercado_pago_status) {
                        'approved' => 'aprovado', 'rejected' => 'recusado', 'cancelled', 'expired' => 'cancelado', 'refunded' => 'estornado', default => null
                    };
                    $payment = DB::table('payments')->where('id', $alert->payment_id)->lockForUpdate()->first();
                    if ($alert->type === 'payment_status') {
                        abort_unless($payment && $payment->status === $alert->internal_status, 409, 'O pagamento mudou desde a divergência; execute nova conciliação.');
                    }
                    if ($paymentStatus && $payment && $payment->status !== $paymentStatus) {
                        DB::table('payments')->where('id', $payment->id)->update(['status' => $paymentStatus, 'updated_at' => now(), 'version' => DB::raw('version + 1')]);
                        app(AuditRecorder::class)->company($payment->company_id, $admin->id, 'payment', $payment->id, 'update', ['status' => $payment->status], ['status' => $paymentStatus], reason: $reason, actorType: 'admin');
                        $audit->record($admin->id, 'billing.payment_reconciled', 'payment', $payment->id, $payment->company_id, $reason, before: ['status' => $payment->status], after: ['status' => $paymentStatus]);
                    }
                }
                if ($alert->subscription_id) {
                    abort_if(DB::table('subscriptions')->where('id', $alert->subscription_id)->whereNull('provider_subscription_id')->exists()
                        && DB::table('voucher_redemptions as redemption')->join('vouchers as voucher', 'voucher.id', '=', 'redemption.voucher_id')
                            ->where('redemption.subscription_id', $alert->subscription_id)->where(fn ($query) => VoucherManager::freeBenefit($query))->exists(),
                        422, 'A assinatura foi ativada por voucher gratuito; a divergência antiga não pode alterar seu estado.');
                    $subscriptionStatus = match ($alert->mercado_pago_status) {
                        'authorized' => 'ativa', 'paused' => 'suspensa', 'cancelled' => 'encerrada', default => null
                    };
                    $subscription = DB::table('subscriptions')->where('id', $alert->subscription_id)->lockForUpdate()->first();
                    if ($alert->type === 'subscription_status') {
                        abort_unless($subscription && $subscription->status === $alert->internal_status, 409, 'A assinatura mudou desde a divergência; execute nova conciliação.');
                    }
                    if ($subscriptionStatus && $subscription && $subscription->status !== $subscriptionStatus) {
                        DB::table('subscriptions')->where('id', $subscription->id)->update(['status' => $subscriptionStatus, 'updated_at' => now(), 'version' => DB::raw('version + 1')]);
                        app(AuditRecorder::class)->company($subscription->company_id, $admin->id, 'subscription', $subscription->id, 'update', ['status' => $subscription->status], ['status' => $subscriptionStatus], reason: $reason, actorType: 'admin');
                        $audit->record($admin->id, 'billing.subscription_reconciled', 'subscription', $subscription->id, $subscription->company_id, $reason, before: ['status' => $subscription->status], after: ['status' => $subscriptionStatus]);
                    }
                }
                $status = 'corrigida';
                $auditAction = 'billing.reconciliation_corrected';
            } elseif ($action === 'descartar') {
                abort_unless($admin->hasPermission('platform.reconciliation.manage'), 403, 'Somente o superadministrador pode descartar divergências.');
                $status = 'descartada';
                $auditAction = 'billing.reconciliation_discarded';
            } else {
                $status = 'em_revisao';
                $auditAction = 'billing.reconciliation_reviewed';
            }
            DB::table('payment_reconciliation_alerts')->where('id', $id)->update([
                'status' => $status, 'reviewed_by_platform_admin_id' => $admin->id, 'corrected_by_platform_admin_id' => $action === 'corrigir' ? $admin->id : $alert->corrected_by_platform_admin_id,
                'correction_reason' => $reason, 'correction_snapshot' => json_encode(['mercado_pago_status' => $alert->mercado_pago_status, 'action' => $action]),
                'reviewed_at' => now(), 'corrected_at' => $action === 'corrigir' ? now() : $alert->corrected_at, 'discarded_at' => $action === 'descartar' ? now() : $alert->discarded_at, 'updated_at' => now(),
            ]);
            $audit->record($admin->id, $auditAction, 'payment_reconciliation_alert', $id, $alert->company_id, $reason, before: ['status' => $alert->status], after: ['status' => $status, 'mercado_pago_status' => $alert->mercado_pago_status]);

            return DB::table('payment_reconciliation_alerts')->where('id', $id)->first();
        });
    }

    /**
     * Lê no provedor o estado que a correção vai conferir. Devolve null quando
     * não há o que consultar; a transação então recusa a correção com a
     * mensagem adequada.
     *
     * @return array{provider_id: string, status: mixed}|null
     */
    private function remoteForCorrection(string $id): ?array
    {
        $alert = DB::table('payment_reconciliation_alerts')->where('id', $id)->first();
        if (! $alert || ! in_array($alert->status, ['aberta', 'em_revisao'], true) || ! in_array($alert->type, ['payment_status', 'subscription_status'], true)) {
            return null;
        }
        if ($alert->type === 'payment_status') {
            $providerId = DB::table('payments')->where('id', $alert->payment_id)->value('provider_payment_id');

            return $providerId ? ['provider_id' => (string) $providerId, 'status' => app(MercadoPagoClient::class)->getPayment((string) $providerId)['status'] ?? null] : null;
        }
        $providerId = DB::table('subscriptions')->where('id', $alert->subscription_id)->value('provider_subscription_id');

        return $providerId ? ['provider_id' => (string) $providerId, 'status' => app(MercadoPagoClient::class)->getPreapproval((string) $providerId)['status'] ?? null] : null;
    }

    public function open(object $subscription, string $type, string $internal, string $remote, string $impact, bool $dryRun = false): int
    {
        $fingerprint = hash('sha256', implode('|', [$subscription->id, $type, $internal, $remote]));
        if ($dryRun || DB::table('payment_reconciliation_alerts')->where('fingerprint', $fingerprint)->whereIn('status', ['aberta', 'em_revisao'])->exists()) {
            return 0;
        }
        $id = PrefixedUlid::make('RCA');
        DB::table('payment_reconciliation_alerts')->insert([
            'id' => $id, 'company_id' => $subscription->company_id, 'subscription_id' => $subscription->id, 'fingerprint' => $fingerprint,
            'type' => $type, 'internal_status' => $internal, 'mercado_pago_status' => $remote, 'impact' => $impact, 'status' => 'aberta', 'opened_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        app(AuditRecorder::class)->platform(null, 'billing.reconciliation_alert_opened', 'payment_reconciliation_alert', $id, $subscription->company_id,
            'Divergência identificada na conciliação com o Mercado Pago.', after: ['type' => $type, 'internal_status' => $internal, 'mercado_pago_status' => $remote, 'impact' => $impact, 'status' => 'aberta'],
            actorType: 'system', channel: 'scheduler', originContext: 'fokus:reconcile-mercado-pago');

        return 1;
    }
}
