<?php

namespace App\Services;

use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Venda de créditos do WhatsApp do Fokus Law (Jorge, 02/01/2027): recarga avulsa e pacote mensal somado à fatura da assinatura.
 *
 * Os pedidos ficam em tabela própria: o pagamento de uma recarga nunca altera a situação da assinatura. O dinheiro é do Cloud; o saldo e o
 * consumo são do Law, que recebe cada compra como uma concessão (LawMessageCredits).
 */
final class LawCreditSales
{
    public const TOP_UP = 'top_up';

    public const MONTHLY = 'monthly';

    public const WAITING = 'aguardando_pagamento';

    public const PAID = 'pago';

    public const REFUNDING = 'devolvendo';

    public const REFUNDED = 'devolvido';

    /** Devolvido ou contestado direto no Mercado Pago. */
    public const REVERSED = 'estornado';

    /** Centavos por crédito. O custo é no máximo a metade do preço (Jorge, 01/01/2027). */
    private const PRICE_CENTS = 10;

    private const SIZES = [200, 500, 1000];

    private const TOP_UP_MONTHS = 12;

    private const MONTHLY_MONTHS = 3;

    public const REFUND_DAYS = 7;

    private const SHOWN = 12;

    /** O link de pagamento vence, e o pedido não pago sai da tela. */
    private const LINK_DAYS = 5;

    /** Até quando a recarga é consultada no Mercado Pago: cobre o boleto pago no último dia e o pagamento repetido. */
    private const CHECK_DAYS = 12;

    /** Espera depois de uma devolução recusada pelo Mercado Pago. */
    private const REFUSED_REFUND_HOURS = 6;

    public function __construct(private readonly MercadoPagoClient $client, private readonly LawMessageCredits $credits, private readonly AuditRecorder $audit) {}

    /** A venda abre por configuração. Sem ela, só fora da produção. */
    public function open(): bool
    {
        $setting = config('services.law_api.credit_sales');

        return $setting === null || $setting === '' ? ! app()->environment('production') : filter_var($setting, FILTER_VALIDATE_BOOL);
    }

    /** O que os pacotes em vigor somam à fatura. A fatura anual não recebe pacote. */
    public static function invoiceAddition(string $subscriptionId, ?string $billingCycle): float
    {
        return $billingCycle === 'annual' ? 0.0 : (float) DB::table('law_message_credit_packs')->where('subscription_id', $subscriptionId)->whereNull('ended_at')->sum('amount');
    }

    /** O valor da fatura: o plano e os pacotes em vigor. */
    public static function invoiceAmount(string $subscriptionId, ?string $billingCycle, float $plan): float
    {
        return round($plan + self::invoiceAddition($subscriptionId, $billingCycle), 2);
    }

    public static function price(int $credits): float
    {
        return round($credits * self::PRICE_CENTS / 100, 2);
    }

    // ---- Tela do responsável pela assinatura ----

    public function forCompany(string $companyId): array
    {
        $subscription = $this->subscription($companyId);
        $refusal = $this->packRefusal($subscription);
        $reachable = true;

        return [
            'open' => $this->open() && $subscription?->status === 'ativa', 'refund_days' => self::REFUND_DAYS, 'top_up_months' => self::TOP_UP_MONTHS, 'monthly_months' => self::MONTHLY_MONTHS,
            'sizes' => array_map(fn (int $credits): array => ['credits' => $credits, 'amount' => self::price($credits)], self::SIZES),
            'monthly_refusal' => $refusal,
            'units' => $this->units($companyId, all: true)->map(function (object $unit) use (&$reachable): array {
                // Law fora do ar: uma espera basta, e as demais unidades saem sem saldo.
                $law = $reachable ? $this->credits->sync($unit) : ['state' => 'sem_resposta', 'balance' => null];
                $reachable = $law['state'] !== 'sem_resposta';
                $pack = DB::table('law_message_credit_packs')->where('law_unit_id', $unit->id)->whereNull('ended_at')->first();

                return [
                    'id' => $unit->id, 'name' => $unit->name, 'active' => $unit->status === 'ativo', 'balance' => $law['balance'],
                    'pack' => $pack ? ['credits' => (int) $pack->credits, 'amount' => (float) $pack->amount] : null,
                    'orders' => DB::table('law_message_credit_orders')->where('law_unit_id', $unit->id)
                        ->where(fn ($query) => $query->where('status', '<>', self::WAITING)->orWhere('created_at', '>', now()->subDays(self::LINK_DAYS)))->orderByDesc('id')->limit(self::SHOWN)->get()->map(fn (object $order): array => $this->orderView($order))->all(),
                ];
            })->all(),
        ];
    }

    /** Ficha da empresa no Backoffice: pacote em vigor, totais e últimas compras da unidade. Só consulta. */
    public function forBackoffice(string $unitId): array
    {
        $pack = DB::table('law_message_credit_packs')->where('law_unit_id', $unitId)->whereNull('ended_at')->first();
        $orders = DB::table('law_message_credit_orders')->where('law_unit_id', $unitId);
        $paid = (clone $orders)->whereNotIn('status', [self::WAITING, self::REVERSED]);

        return [
            'pack' => $pack ? ['credits' => (int) $pack->credits, 'amount' => (float) $pack->amount, 'created_at' => Carbon::parse($pack->created_at, 'UTC')->toIso8601String(), 'confirmed' => $pack->billed_at !== null] : null,
            'received' => round((float) (clone $paid)->sum('amount'), 2),
            'refunded' => round((float) (clone $paid)->where('status', self::REFUNDED)->sum('refund_amount'), 2),
            'orders' => $orders->where(fn ($query) => $query->where('status', '<>', self::WAITING)->orWhere('created_at', '>', now()->subDays(self::LINK_DAYS)))->orderByDesc('id')->limit(self::SHOWN)->get()
                ->map(fn (object $order): array => [
                    ...array_diff_key($this->orderView($order), ['checkout_url' => true, 'refundable' => true]),
                    'revoked_credits' => $order->revoked_credits === null ? null : (int) $order->revoked_credits, 'refund_refused' => $order->status === self::REFUNDING && (int) $order->refund_refusals > 0,
                    'delivered' => $order->delivered_at !== null,
                ])->all(),
        ];
    }

    private function orderView(object $order): array
    {
        $instant = fn (?string $value): ?string => $value === null ? null : Carbon::parse($value, 'UTC')->toIso8601String();

        return [
            'id' => $order->id, 'kind' => $order->kind, 'credits' => (int) $order->credits, 'amount' => (float) $order->amount, 'status' => $order->status,
            'created_at' => $instant($order->created_at), 'paid_at' => $instant($order->paid_at), 'expires_at' => $instant($order->expires_at),
            'checkout_url' => $order->status === self::WAITING ? $order->checkout_url : null,
            'refundable' => $this->refundRefusal($order) === null, 'refund_amount' => $order->refund_amount === null ? null : (float) $order->refund_amount,
        ];
    }

    /** Abre o pagamento de uma recarga. O mesmo pedido repetido devolve o mesmo pagamento. */
    public function buy(string $companyId, string $unitId, int $credits, string $requestId, object $user, Request $request): string
    {
        $this->assertOpen();
        abort_unless(in_array($credits, self::SIZES, true), 422, 'Escolha uma das quantidades oferecidas.');
        $unit = $this->unit($companyId, $unitId);
        $subscription = $this->subscription($companyId);
        abort_unless($subscription?->status === 'ativa', 422, 'A compra de créditos exige uma assinatura ativa do Fokus Law.');
        $id = PrefixedUlid::make('LCO');
        $created = DB::table('law_message_credit_orders')->insertOrIgnore([
            'id' => $id, 'company_id' => $companyId, 'law_unit_id' => $unit->id, 'kind' => self::TOP_UP, 'credits' => $credits, 'amount' => self::price($credits),
            'status' => self::WAITING, 'request_id' => $requestId, 'created_by_user_id' => $user->id, 'created_at' => now(),
        ]);
        $order = DB::table('law_message_credit_orders')->where('request_id', $requestId)->first();
        abort_unless($order && $order->company_id === $companyId && $order->law_unit_id === $unit->id && (int) $order->credits === $credits, 409, 'Este pedido já foi usado em outra compra. Atualize a página.');
        abort_unless($order->status === self::WAITING, 409, 'Este pedido já foi pago. Atualize a página.');
        if ($created === 1) {
            $this->audit->company($companyId, $user->id, 'law_message_credit_order', $order->id, 'create', null, ['credits' => $credits, 'amount' => (float) $order->amount, 'law_unit_id' => $unit->id],
                reason: 'Compra de créditos do WhatsApp iniciada.', request: $request, actorType: 'customer');
        }
        if ($order->checkout_url) {
            return $order->checkout_url;
        }
        $base = rtrim((string) config('app.url'), '/');
        $return = $base.'/portal/fokus-law/assinatura';
        $payment = [
            'expires' => true, 'expiration_date_to' => Carbon::parse($order->created_at, 'UTC')->addDays(self::LINK_DAYS)->format('Y-m-d\TH:i:s.vP'),
            'external_reference' => $order->id,
            'items' => [['id' => $order->id, 'title' => number_format($credits, 0, ',', '.').' créditos do WhatsApp — Fokus Law', 'quantity' => 1, 'currency_id' => 'BRL', 'unit_price' => (float) $order->amount]],
            'payer' => ['email' => $this->client->payerEmail((string) $user->email)],
            'notification_url' => $base.'/api/webhooks/mercado-pago',
            'back_urls' => ['success' => $return.'?creditos=pago', 'pending' => $return.'?creditos=pendente', 'failure' => $return.'?creditos=recusado'],
            'auto_return' => 'approved',
        ];
        try {
            $preference = $this->client->createPreference($payment, $order->id);
        } catch (\Throwable $exception) {
            Log::warning('Pagamento da recarga de créditos não aberto.', ['order' => $order->id, 'error' => $exception->getMessage()]);
            abort(502, 'O Mercado Pago não respondeu. Nada foi cobrado. Tente de novo em alguns minutos.');
        }
        $url = $preference['init_point'] ?? $preference['sandbox_init_point'] ?? null;
        abort_unless(is_string($url) && str_starts_with($url, 'https://') && ! empty($preference['id']), 502, 'Não foi possível abrir o pagamento. Tente de novo.');
        DB::table('law_message_credit_orders')->where('id', $order->id)->update(['provider_preference_id' => (string) $preference['id'], 'checkout_url' => $url]);

        return $url;
    }

    /** Contrata, troca ou encerra (nulo) o pacote mensal da unidade. Falso se o Mercado Pago ainda não confirmou o encerramento. */
    public function choosePack(string $companyId, string $unitId, ?int $credits, object $user, Request $request): bool
    {
        if ($credits !== null) {
            $this->assertOpen();
            abort_unless(in_array($credits, self::SIZES, true), 422, 'Escolha uma das quantidades oferecidas.');
        }
        $unit = $this->unit($companyId, $unitId, all: $credits === null);
        [$subscription, $previous, $pack] = DB::transaction(function () use ($companyId, $unit, $credits, $user, $request): array {
            $subscription = $this->subscription($companyId, lock: true);
            if ($credits !== null) {
                $refusal = $this->packRefusal($subscription);
                abort_if($refusal !== null, 422, $refusal);
            }
            $previous = DB::table('law_message_credit_packs')->where('law_unit_id', $unit->id)->whereNull('ended_at')->lockForUpdate()->first();
            abort_if($previous === null && $credits === null, 422, 'Esta unidade não tem pacote mensal.');
            abort_if($previous !== null && (int) $previous->credits === $credits, 422, 'Este já é o pacote da unidade.');
            if ($previous) {
                DB::table('law_message_credit_packs')->where('id', $previous->id)->update(['ended_at' => now()]);
            }
            $pack = $credits === null ? null : PrefixedUlid::make('LCP');
            if ($pack) {
                DB::table('law_message_credit_packs')->insert([
                    'id' => $pack, 'company_id' => $companyId, 'law_unit_id' => $unit->id, 'subscription_id' => $subscription->id, 'credits' => $credits, 'amount' => self::price($credits),
                    'created_by_user_id' => $user->id, 'created_at' => now(),
                ]);
            }
            $this->audit->company($companyId, $user->id, 'law_message_credit_pack', $pack ?? $previous->id, $pack ? 'create' : 'update', $previous ? ['credits' => (int) $previous->credits] : null, ['credits' => $credits],
                reason: $pack ? 'Pacote mensal de créditos do WhatsApp contratado.' : 'Pacote mensal de créditos do WhatsApp encerrado.', request: $request, actorType: 'customer');

            return [$subscription, $previous, $pack];
        });
        if ($subscription === null || $this->updateInvoice($subscription->id)) {
            return true;
        }
        if ($pack === null) {
            return false;
        }
        // Sem confirmação do valor novo, a contratação não vale: a rotina manda de novo o valor sem ela.
        $undone = DB::transaction(function () use ($pack, $previous, $unit): bool {
            $current = DB::table('law_message_credit_packs')->where('id', $pack)->lockForUpdate()->first();
            if ($current->billed_at !== null && $current->ended_at === null) {
                return false; // A rotina confirmou nesse meio-tempo.
            }
            if ($current->ended_at !== null) {
                return true;
            }
            DB::table('law_message_credit_packs')->where('id', $pack)->update(['ended_at' => now()]);
            if ($previous && ! DB::table('law_message_credit_packs')->where('law_unit_id', $unit->id)->whereNull('ended_at')->exists()) {
                DB::table('law_message_credit_packs')->where('id', $previous->id)->whereNull('unbilled_at')->update(['ended_at' => null]);
            }

            return true;
        });
        if (! $undone) {
            return true;
        }
        abort(502, 'O Mercado Pago não confirmou o novo valor da fatura. Nada foi contratado. Tente de novo em alguns minutos.');
    }

    /** Devolve uma compra: o Law retira os créditos que sobraram e o valor deles volta a quem pagou. */
    public function refund(string $companyId, string $orderId, object $user, Request $request): object
    {
        $order = DB::transaction(function () use ($companyId, $orderId, $user, $request): object {
            $order = DB::table('law_message_credit_orders')->where('id', $orderId)->where('company_id', $companyId)->lockForUpdate()->first();
            abort_unless($order, 404, 'Compra não encontrada.');
            $refusal = $this->refundRefusal($order);
            abort_if($refusal !== null, 422, $refusal);
            DB::table('law_message_credit_orders')->where('id', $order->id)->update(['status' => self::REFUNDING, 'revoke_requested_at' => now()]);
            $this->audit->company($companyId, $user->id, 'law_message_credit_order', $order->id, 'update', ['status' => $order->status], ['status' => self::REFUNDING],
                reason: 'Devolução de créditos do WhatsApp pedida pelo responsável.', request: $request, actorType: 'customer');

            return $order;
        });
        $this->credits->sync(DB::table('law_units')->where('id', $order->law_unit_id)->first());
        // Mercado Pago fora do ar: a devolução está registrada, e a rotina a conclui.
        $this->attempt(fn () => $this->advanceRefund($order->id));

        return DB::table('law_message_credit_orders')->where('id', $order->id)->first();
    }

    private function refundRefusal(object $order): ?string
    {
        return match (true) {
            $order->status !== self::PAID || $order->provider_payment_id === null => 'Só uma compra paga pode ser devolvida.',
            $order->revoked_credits !== null => 'Todos os créditos desta compra já foram usados.',
            Carbon::parse($order->paid_at, 'UTC')->addDays(self::REFUND_DAYS)->isPast() => 'O prazo de '.self::REFUND_DAYS.' dias para devolver esta compra terminou.',
            default => null,
        };
    }

    // ---- Mercado Pago ----

    /** O pagamento é de uma recarga? A referência é o pedido. */
    public static function isOrder(mixed $reference): bool
    {
        return is_string($reference) && preg_match('/^LCO-[0-9A-HJKMNP-TV-Z]{26}$/', $reference) === 1;
    }

    /** Situação de um pagamento de recarga, conferida no Mercado Pago. Pode chegar repetida e fora de ordem. */
    public function applyPayment(string $orderId, array $remote, string $status, ?string $correlationId = null): void
    {
        $providerId = isset($remote['id']) ? (string) $remote['id'] : null;
        if ($providerId === null) {
            return;
        }
        $outcome = DB::transaction(function () use ($orderId, $remote, $status, $providerId, $correlationId): ?array {
            $order = DB::table('law_message_credit_orders')->where('id', $orderId)->where('kind', self::TOP_UP)->lockForUpdate()->first();
            if (! $order) {
                return null;
            }
            if ($status === 'aprovado') {
                if ($order->provider_payment_id !== null && $order->provider_payment_id !== $providerId) {
                    // O mesmo pedido pago duas vezes: o segundo pagamento volta inteiro.
                    return ['duplicate' => $providerId];
                }
                if ($order->status === self::REVERSED) {
                    $this->warnRestored($order);
                }
                if ($order->status !== self::WAITING) {
                    return null;
                }
                if (round((float) ($remote['transaction_amount'] ?? 0), 2) !== round((float) $order->amount, 2) || ($remote['currency_id'] ?? 'BRL') !== 'BRL') {
                    Log::critical('Recarga de créditos paga com valor diferente do pedido.', ['order' => $order->id]);

                    return null;
                }
                $paidAt = isset($remote['date_approved']) ? Carbon::parse($remote['date_approved'])->utc() : now();
                DB::table('law_message_credit_orders')->where('id', $order->id)->update([
                    'status' => self::PAID, 'provider_payment_id' => $providerId, 'paid_at' => $paidAt, 'expires_at' => $paidAt->copy()->addMonthsNoOverflow(self::TOP_UP_MONTHS), 'grant_id' => PrefixedUlid::make('LMC'),
                ]);
                $this->auditGateway($order, self::PAID, 'Recarga de créditos do WhatsApp paga.', $correlationId);

                return ['unit' => $order->law_unit_id];
            }
            if (self::undone($remote) && $order->provider_payment_id === $providerId) {
                return $this->reverse($order, $correlationId) ? ['unit' => $order->law_unit_id] : null;
            }

            return null;
        });
        $this->finish($outcome);
    }

    /** O dinheiro já voltou ao comprador. A reclamação em aberto ainda não desfaz nada, e a contestação perdida por ele também não. */
    private static function undone(array $payment): bool
    {
        return ($payment['status'] ?? null) === 'refunded' || (($payment['status'] ?? null) === 'charged_back' && ($payment['status_detail'] ?? null) !== 'reimbursed');
    }

    /** O Mercado Pago voltou atrás depois da retirada. É raro, e a equipe repõe os créditos por cortesia, na ficha da empresa. */
    private function warnRestored(object $order): void
    {
        Log::critical('Compra de créditos desfeita voltou a constar como paga: repor os créditos por cortesia.', ['order' => $order->id, 'credits' => (int) $order->revoked_credits]);
    }

    /** O pagamento de uma fatura foi devolvido ou contestado: os créditos que ela trouxe saem do saldo. */
    public function reverseInvoice(array $payment, ?string $correlationId = null): void
    {
        if (! isset($payment['id']) || ! self::undone($payment)) {
            return;
        }
        $units = DB::transaction(fn (): array => DB::table('law_message_credit_orders')->where('kind', self::MONTHLY)->where('provider_payment_id', (string) $payment['id'])->lockForUpdate()->get()
            ->filter(fn (object $order): bool => $this->reverse($order, $correlationId))->pluck('law_unit_id')->all());
        foreach ($units as $unit) {
            $this->finish(['unit' => $unit]);
        }
    }

    /** Fatura da assinatura: paga, credita cada pacote que ela cobrou, uma vez só. */
    public function applyInvoice(string $invoiceId, array $invoice, string $status, ?string $correlationId = null): void
    {
        $payment = is_array($invoice['payment'] ?? null) ? $invoice['payment'] : $invoice;
        if (in_array($status, ['estornado', 'em_disputa'], true)) {
            $this->reverseInvoice($payment, $correlationId);

            return;
        }
        $subscriptionId = $invoice['preapproval_id'] ?? $payment['preapproval_id'] ?? null;
        $issued = $invoice['date_created'] ?? $payment['date_created'] ?? null;
        if ($status !== 'aprovado' || ! is_string($subscriptionId) || ! is_string($issued)) {
            return;
        }
        // A fatura cobra os pacotes que o Mercado Pago já conhecia quando a emitiu, mesmo que tenham terminado depois.
        $issuedAt = Carbon::parse($issued)->utc();
        $packs = DB::table('law_message_credit_packs as pack')->join('subscriptions as subscription', 'subscription.id', '=', 'pack.subscription_id')
            ->where('subscription.provider_subscription_id', $subscriptionId)->whereNotNull('pack.billed_at')->where('pack.billed_at', '<=', $issuedAt)
            ->where(fn ($query) => $query->whereNull('pack.ended_at')->orWhereNull('pack.unbilled_at')->orWhere('pack.unbilled_at', '>', $issuedAt))->select('pack.*')->get();
        if ($packs->isEmpty()) {
            return;
        }
        // O plano pode ter mudado depois da emissão: vale o preço de agora ou o de antes de cada mudança.
        $subscription = DB::table('subscriptions')->where('provider_subscription_id', $subscriptionId)->first();
        $plans = DB::table('subscription_changes')->where('subscription_id', $subscription->id)->where('status', 'aplicada')->where('updated_at', '>=', $issuedAt)->pluck('before_snapshot')
            ->map(fn (?string $before): float => (float) (json_decode((string) $before, true)['amount'] ?? 0))->push($this->planAmount($subscription));
        $amount = round((float) ($payment['transaction_amount'] ?? $invoice['transaction_amount'] ?? 0), 2);
        $expected = round($plans->min() + (float) $packs->sum('amount'), 2);
        if ($amount < $expected) {
            app(BillingReconciliationManager::class)->open($subscription, 'credit_invoice_amount', number_format($expected, 2, '.', ''), number_format($amount, 2, '.', ''), 'alto');
            Log::critical('Fatura paga não cobre o plano e os pacotes de créditos.', ['invoice' => $invoiceId]);

            return;
        }
        $paidAt = isset($payment['date_approved']) ? Carbon::parse($payment['date_approved'])->utc() : now();
        foreach ($packs as $pack) {
            $created = DB::transaction(function () use ($pack, $invoiceId, $payment, $paidAt, $correlationId): bool {
                $id = PrefixedUlid::make('LCO');
                $created = DB::table('law_message_credit_orders')->insertOrIgnore([
                    'id' => $id, 'company_id' => $pack->company_id, 'law_unit_id' => $pack->law_unit_id, 'kind' => self::MONTHLY, 'credits' => $pack->credits, 'amount' => $pack->amount, 'status' => self::PAID,
                    'invoice_key' => $invoiceId.'|'.$pack->id, 'provider_payment_id' => isset($payment['id']) ? (string) $payment['id'] : null, 'created_at' => now(), 'paid_at' => $paidAt,
                    'expires_at' => $paidAt->copy()->addMonthsNoOverflow(self::MONTHLY_MONTHS), 'grant_id' => PrefixedUlid::make('LMC'),
                ]) === 1;
                if (! $created && ($known = DB::table('law_message_credit_orders')->where('invoice_key', $invoiceId.'|'.$pack->id)->where('status', self::REVERSED)->first())) {
                    $this->warnRestored($known);
                }
                if ($created) {
                    $this->auditGateway(DB::table('law_message_credit_orders')->where('id', $id)->first(), self::PAID, 'Pacote mensal de créditos do WhatsApp pago na fatura.', $correlationId);
                }

                return $created;
            });
            if ($created) {
                $this->finish(['unit' => $pack->law_unit_id]);
            }
        }
    }

    /** Compra desfeita no Mercado Pago, e não por aqui: o que sobrou sai do saldo. */
    private function reverse(object $order, ?string $correlationId): bool
    {
        if ($order->status !== self::PAID) {
            return false;
        }
        DB::table('law_message_credit_orders')->where('id', $order->id)->update([
            'status' => self::REVERSED, 'revoke_requested_at' => now(),
        ]);
        $this->auditGateway($order, self::REVERSED, 'Compra de créditos devolvida ou contestada no Mercado Pago.', $correlationId);

        return true;
    }

    /** O que vem depois da transação: falar com o Law e com o Mercado Pago. Se falhar, a rotina refaz. */
    private function finish(?array $outcome): void
    {
        if (isset($outcome['unit'])) {
            $this->credits->sync(DB::table('law_units')->where('id', $outcome['unit'])->first());
        }
        if (isset($outcome['duplicate'])) {
            $this->client->createRefund($outcome['duplicate'], null, 'law-credits-duplicate-'.$outcome['duplicate']);
        }
    }

    private function auditGateway(object $order, string $status, string $reason, ?string $correlationId): void
    {
        $this->audit->company($order->company_id, null, 'law_message_credit_order', $order->id, 'update', ['status' => $order->status], ['status' => $status, 'credits' => (int) $order->credits, 'amount' => (float) $order->amount],
            reason: $reason, actorType: 'gateway', channel: 'webhook', originContext: '/api/webhooks/mercado-pago', correlationId: $correlationId);
    }

    // ---- Rotina ----

    /** Refaz o que ficou pela metade. Falso se algo ainda depende de outra tentativa. */
    public function work(): bool
    {
        $done = true;
        foreach ($this->waitingOrders() as $order) {
            $done = $this->attempt(fn () => $this->checkPayment($order)) && $done;
        }
        // Assinatura encerrada ou que deixou de ter cobrança leva junto o pacote.
        DB::table('law_message_credit_packs')->whereNull('ended_at')->whereIn('subscription_id', DB::table('subscriptions')
            ->where(fn ($query) => $query->whereIn('status', ['encerrada', 'cancelada'])->orWhereNull('provider_subscription_id'))->select('id'))->update(['ended_at' => now(), 'unbilled_at' => now()]);
        // Unidade inativada ou assinatura que passou a anual: o pacote termina, e a fatura é corrigida logo abaixo.
        DB::table('law_message_credit_packs')->whereNull('ended_at')->where(fn ($query) => $query
            ->whereIn('law_unit_id', DB::table('law_units')->where('status', '<>', 'ativo')->select('id'))
            ->orWhereIn('subscription_id', DB::table('subscriptions')->where('billing_cycle', 'annual')->select('id')))->update(['ended_at' => now()]);
        $unconfirmed = DB::table('law_message_credit_packs')->where(fn ($query) => $query->whereNull('ended_at')->whereNull('billed_at'))
            ->orWhere(fn ($query) => $query->whereNotNull('ended_at')->whereNull('unbilled_at'))->distinct()->pluck('subscription_id');
        foreach ($unconfirmed as $subscriptionId) {
            $done = $this->updateInvoice($subscriptionId) && $done;
        }
        foreach (DB::table('law_message_credit_orders')->where('status', self::REFUNDING)->orderBy('id')->limit(50)->pluck('id') as $id) {
            $done = $this->attempt(fn () => $this->advanceRefund($id)) && $done;
        }

        return $done;
    }

    /** Uma vez por dia: faturas pagas cujo aviso se perdeu e valor de fatura que ficou diferente no Mercado Pago. */
    public function reviewInvoices(callable $mapStatus): void
    {
        $subscriptions = DB::table('law_message_credit_packs as pack')->join('subscriptions as subscription', 'subscription.id', '=', 'pack.subscription_id')->whereNotNull('subscription.provider_subscription_id')
            ->where(fn ($query) => $query->whereNull('pack.ended_at')->orWhere('pack.ended_at', '>', now()->subDays(45)))->distinct()->pluck('subscription.provider_subscription_id', 'subscription.id');
        foreach ($subscriptions as $subscriptionId => $providerId) {
            $this->attempt(function () use ($subscriptionId, $providerId, $mapStatus): void {
                $subscription = DB::table('subscriptions')->where('id', $subscriptionId)->first();
                if (! in_array($subscription->status, ['encerrada', 'cancelada'], true)
                    && $this->remoteAmount((string) $providerId) !== self::invoiceAmount($subscriptionId, $subscription->billing_cycle, $this->planAmount($subscription))) {
                    $this->updateInvoice($subscriptionId);
                }
                foreach ($this->client->searchAuthorizedPayments((string) $providerId)['results'] ?? [] as $invoice) {
                    if (is_array($invoice) && isset($invoice['id'])) {
                        $this->applyInvoice((string) $invoice['id'], $invoice, $mapStatus($invoice['payment']['status'] ?? $invoice['status'] ?? null));
                    }
                }
            });
        }
    }

    /** @return Collection<int, object> */
    private function waitingOrders(): Collection
    {
        // O pedido já pago continua na lista, uma vez por dia, para achar um segundo pagamento que o aviso não trouxe.
        return DB::table('law_message_credit_orders')->where('kind', self::TOP_UP)->whereNotNull('checkout_url')->where('created_at', '>', now()->subDays(self::CHECK_DAYS))
            ->where(fn ($query) => $query->where('status', self::WAITING)->orWhere('checked_at', '<', now()->subDay())->orWhere(fn ($paid) => $paid->whereNull('checked_at')->where('created_at', '<', now()->subDay())))
            ->where(fn ($query) => $query->whereNull('checked_at')->orWhere('checked_at', '<', now()->subHour())
                ->orWhere(fn ($recent) => $recent->where('created_at', '>', now()->subHour())->where('checked_at', '<', now()->subMinutes(4))))
            ->orderBy('checked_at')->limit(20)->get();
    }

    private function checkPayment(object $order): void
    {
        DB::table('law_message_credit_orders')->where('id', $order->id)->update(['checked_at' => now()]);
        foreach ($this->client->searchPayments($order->id)['results'] ?? [] as $payment) {
            if (is_array($payment) && ($payment['external_reference'] ?? null) === $order->id && ($payment['status'] ?? null) === 'approved') {
                $this->applyPayment($order->id, $payment, 'aprovado');
            }
        }
    }

    /** Manda ao Mercado Pago o valor da fatura com os pacotes em vigor. É sempre o valor inteiro, então repetir não soma. */
    private function updateInvoice(string $subscriptionId): bool
    {
        try {
            // Um envio de cada vez: fora de ordem, o valor antigo ficaria valendo no Mercado Pago.
            return Cache::lock('law-credit-invoice-'.$subscriptionId, 60)->block(10, fn (): bool => $this->sendInvoiceAmount($subscriptionId));
        } catch (LockTimeoutException) {
            return false;
        }
    }

    private function sendInvoiceAmount(string $subscriptionId): bool
    {
        $subscription = DB::table('subscriptions')->where('id', $subscriptionId)->first();
        $packs = DB::table('law_message_credit_packs')->where('subscription_id', $subscriptionId)->orderBy('id')->get();
        if ($subscription->provider_subscription_id && ! in_array($subscription->status, ['encerrada', 'cancelada'], true)) {
            $amount = self::invoiceAmount($subscriptionId, $subscription->billing_cycle, $this->planAmount($subscription));
            try {
                $this->client->updatePreapproval((string) $subscription->provider_subscription_id, ['auto_recurring' => [
                    'frequency' => $subscription->billing_cycle === 'annual' ? 12 : 1, 'frequency_type' => 'months', 'transaction_amount' => $amount, 'currency_id' => 'BRL',
                ]], 'law-credits-'.Str::uuid());
            } catch (\Throwable $exception) {
                if ($this->confirmedRemotely((string) $subscription->provider_subscription_id, $amount)) {
                    return $this->markInvoice($packs);
                }
                Log::warning('Valor da fatura com créditos do WhatsApp não confirmado pelo Mercado Pago.', ['subscription' => $subscriptionId, 'error' => $exception->getMessage()]);

                return false;
            }
        }

        return $this->markInvoice($packs);
    }

    /** @param  Collection<int, object>  $packs  Os pacotes como estavam quando o valor foi calculado. */
    private function markInvoice(Collection $packs): bool
    {
        DB::table('law_message_credit_packs')->whereIn('id', $packs->whereNull('ended_at')->whereNull('billed_at')->pluck('id'))->update(['billed_at' => now()]);
        DB::table('law_message_credit_packs')->whereIn('id', $packs->whereNotNull('ended_at')->whereNull('unbilled_at')->pluck('id'))->whereNotNull('ended_at')->update(['unbilled_at' => now()]);

        return true;
    }

    /** A mudança de plano grava a fatura por conta própria. Com pacote na assinatura, o valor é refeito aqui, já com as duas coisas. */
    public function settleInvoice(string $subscriptionId): void
    {
        if (DB::table('law_message_credit_packs')->where('subscription_id', $subscriptionId)->where(fn ($query) => $query->whereNull('ended_at')->orWhereNull('unbilled_at'))->exists()) {
            $this->attempt(fn () => $this->updateInvoice($subscriptionId));
        }
    }

    private function planAmount(object $subscription): float
    {
        return (float) (app(SubscriptionChangeManager::class)->snapshot($subscription)['amount'] ?? 0);
    }

    private function remoteAmount(string $providerId): ?float
    {
        $amount = $this->client->getPreapproval($providerId)['auto_recurring']['transaction_amount'] ?? null;

        return is_numeric($amount) ? round((float) $amount, 2) : null;
    }

    /** O pedido pode ter sido aceito e só a resposta se perdido. */
    private function confirmedRemotely(string $providerId, float $amount): bool
    {
        try {
            return $this->remoteAmount($providerId) === $amount;
        } catch (\Throwable) {
            return false;
        }
    }

    /** Devolve o dinheiro depois que o Law disse quantos créditos retirou. */
    private function advanceRefund(string $orderId): void
    {
        $order = DB::transaction(function () use ($orderId): ?object {
            $order = DB::table('law_message_credit_orders')->where('id', $orderId)->lockForUpdate()->first();
            // Outra execução pode estar falando com o Mercado Pago agora.
            if (! $order || $order->status !== self::REFUNDING || $order->revoked_credits === null
                || ($order->refund_attempted_at !== null && Carbon::parse($order->refund_attempted_at, 'UTC')->gt($order->refund_refusals > 0 && $order->provider_refund_id === null ? now()->subHours(self::REFUSED_REFUND_HOURS) : now()->subMinutes(2)))) {
                return null;
            }
            if ((int) $order->revoked_credits === 0) {
                DB::table('law_message_credit_orders')->where('id', $order->id)->update(['status' => self::PAID]);

                return null;
            }
            $amount = (int) $order->revoked_credits === (int) $order->credits ? (float) $order->amount : self::price((int) $order->revoked_credits);
            DB::table('law_message_credit_orders')->where('id', $order->id)->update(['refund_amount' => $amount, 'refund_attempted_at' => now()]);
            $order->refund_amount = $amount;

            return $order;
        });
        if (! $order) {
            return;
        }
        $payment = (string) $order->provider_payment_id;
        $remote = null;
        if ($order->provider_refund_id) {
            $remote = $this->client->getRefund($payment, $order->provider_refund_id);
        } elseif ($order->refund_attempted_at !== null) {
            // A tentativa anterior ficou sem resposta: pode ter sido feita.
            $remote = $this->knownRefund($order);
        }
        $remote ??= $this->client->createRefund($payment, (float) $order->refund_amount, 'law-credits-refund-'.$order->id.($order->refund_refusals > 0 ? '-'.$order->refund_refusals : ''));
        if (empty($remote['id'])) {
            throw new \RuntimeException('O Mercado Pago não identificou a devolução.');
        }
        if (in_array($remote['status'] ?? null, ['rejected', 'cancelled'], true)) {
            // Recusada: outra tentativa, com outra chave, daqui a algumas horas.
            DB::table('law_message_credit_orders')->where('id', $order->id)->where('status', self::REFUNDING)->update(['provider_refund_id' => null, 'refund_refusals' => (int) $order->refund_refusals + 1]);
            Log::critical('Devolução de créditos recusada pelo Mercado Pago.', ['order' => $order->id, 'refusals' => (int) $order->refund_refusals + 1]);

            return;
        }
        $approved = ($remote['status'] ?? null) === 'approved';
        DB::table('law_message_credit_orders')->where('id', $order->id)->where('status', self::REFUNDING)->update([
            'provider_refund_id' => (string) $remote['id'], ...($approved ? ['status' => self::REFUNDED, 'refunded_at' => now()] : []),
        ]);
        if ($approved) {
            $this->audit->company($order->company_id, null, 'law_message_credit_order', $order->id, 'update', ['status' => self::REFUNDING], ['status' => self::REFUNDED, 'credits' => (int) $order->revoked_credits, 'amount' => (float) $order->refund_amount],
                reason: 'Valor dos créditos não usados devolvido pelo Mercado Pago.', actorType: 'system', channel: 'scheduler', originContext: 'law:send-message-credits');
        }
    }

    private function knownRefund(object $order): ?array
    {
        $refunds = $this->client->listRefunds((string) $order->provider_payment_id);
        $used = DB::table('law_message_credit_orders')->whereNotNull('provider_refund_id')->pluck('provider_refund_id')
            ->merge(DB::table('refund_requests')->whereNotNull('provider_refund_id')->pluck('provider_refund_id'))->all();

        return collect($refunds)->first(fn (mixed $refund): bool => is_array($refund) && isset($refund['id']) && ! in_array($refund['status'] ?? null, ['rejected', 'cancelled'], true) && ! in_array((string) $refund['id'], $used, true)
            && round((float) ($refund['amount'] ?? 0), 2) === round((float) $order->refund_amount, 2));
    }

    private function attempt(callable $work): bool
    {
        try {
            $work();

            return true;
        } catch (\Throwable $exception) {
            Log::warning('Venda de créditos do WhatsApp: tentativa sem sucesso.', ['error' => $exception->getMessage()]);

            return false;
        }
    }

    // ---- Apoio ----

    private function assertOpen(): void
    {
        abort_unless($this->open(), 403, 'A venda de créditos ainda não está aberta.');
    }

    private function packRefusal(?object $subscription): ?string
    {
        return match (true) {
            $subscription?->status !== 'ativa' => 'O pacote mensal exige uma assinatura ativa do Fokus Law.',
            ! $subscription->provider_subscription_id => 'O pacote mensal é cobrado na fatura, e esta assinatura não tem cobrança mensal. Use a recarga avulsa.',
            $subscription->billing_cycle === 'annual' => 'A assinatura anual não recebe pacote mensal. Use a recarga avulsa.',
            $this->turningAnnual($subscription->id) => 'Há uma mudança para a cobrança anual em andamento. Use a recarga avulsa.',
            default => null,
        };
    }

    private function turningAnnual(string $subscriptionId): bool
    {
        return DB::table('subscription_changes')->where('subscription_id', $subscriptionId)->whereIn('status', ['agendada', 'aguardando_pagamento'])->pluck('after_snapshot')
            ->contains(fn (?string $after): bool => (json_decode((string) $after, true)['billing_cycle'] ?? null) === 'annual');
    }

    private function subscription(string $companyId, bool $lock = false): ?object
    {
        return DB::table('subscriptions')->where('company_id', $companyId)->whereIn('product_id', DB::table('products')->whereIn('code', ['law', 'fokus-law'])->select('id'))
            ->whereNotIn('status', ['encerrada', 'cancelada'])->orderByDesc('created_at')->when($lock, fn ($query) => $query->lockForUpdate())->first();
    }

    /** As unidades que podem comprar. Com `all`, também a inativa que ainda tem pacote ou compra a resolver. */
    private function units(string $companyId, bool $all = false): Collection
    {
        return DB::table('law_units')->where('company_id', $companyId)->where(fn ($query) => $query->where('status', 'ativo')->when($all, fn ($known) => $known
            ->orWhereIn('id', DB::table('law_message_credit_packs')->whereNull('ended_at')->select('law_unit_id'))
            ->orWhereIn('id', DB::table('law_message_credit_orders')->where('status', '<>', self::WAITING)->select('law_unit_id'))))->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->orderBy('name')->get();
    }

    private function unit(string $companyId, string $unitId, bool $all = false): object
    {
        $unit = $this->units($companyId, $all)->firstWhere('id', $unitId);
        abort_unless($unit, 404, 'Unidade não encontrada nesta empresa.');

        return $unit;
    }
}
