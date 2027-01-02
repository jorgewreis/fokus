<?php

namespace App\Services;

use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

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

    /** Depois disto, o pedido sem pagamento deixa de ser consultado no Mercado Pago. */
    private const CHECK_DAYS = 5;

    public function __construct(private readonly MercadoPagoClient $client, private readonly LawMessageCredits $credits, private readonly AuditRecorder $audit) {}

    /** A venda abre por configuração. Sem ela, só fora da produção. */
    public function open(): bool
    {
        return filter_var(config('services.law_api.credit_sales') ?? ! app()->environment('production'), FILTER_VALIDATE_BOOL);
    }

    /** O que os pacotes em vigor somam à fatura. A fatura anual não recebe pacote. */
    public static function invoiceAddition(string $subscriptionId, ?string $billingCycle): float
    {
        return $billingCycle === 'annual' ? 0.0 : (float) DB::table('law_message_credit_packs')->where('subscription_id', $subscriptionId)->whereNull('ended_at')->sum('amount');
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
            'open' => $this->open(), 'refund_days' => self::REFUND_DAYS, 'top_up_months' => self::TOP_UP_MONTHS, 'monthly_months' => self::MONTHLY_MONTHS,
            'sizes' => array_map(fn (int $credits): array => ['credits' => $credits, 'amount' => self::price($credits)], self::SIZES),
            'monthly_refusal' => $refusal,
            'units' => $this->units($companyId)->map(function (object $unit) use (&$reachable): array {
                // Law fora do ar: uma espera basta, e as demais unidades saem sem saldo.
                $law = $reachable ? $this->credits->sync($unit) : ['state' => 'sem_resposta', 'balance' => null];
                $reachable = $law['state'] !== 'sem_resposta';
                $pack = DB::table('law_message_credit_packs')->where('law_unit_id', $unit->id)->whereNull('ended_at')->first();

                return [
                    'id' => $unit->id, 'name' => $unit->name, 'balance' => $law['balance'],
                    'pack' => $pack ? ['credits' => (int) $pack->credits, 'amount' => (float) $pack->amount] : null,
                    'orders' => DB::table('law_message_credit_orders')->where('law_unit_id', $unit->id)
                        ->where(fn ($query) => $query->where('status', '<>', self::WAITING)->orWhere('created_at', '>', now()->subDays(self::CHECK_DAYS)))->orderByDesc('id')->limit(self::SHOWN)->get()->map(fn (object $order): array => $this->orderView($order))->all(),
                ];
            })->all(),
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
        $preference = $this->client->createPreference([
            'external_reference' => $order->id,
            'items' => [['id' => $order->id, 'title' => number_format($credits, 0, ',', '.').' créditos do WhatsApp — Fokus Law', 'quantity' => 1, 'currency_id' => 'BRL', 'unit_price' => (float) $order->amount]],
            'payer' => ['email' => $this->client->payerEmail((string) $user->email)],
            'notification_url' => $base.'/api/webhooks/mercado-pago',
            'back_urls' => ['success' => $return.'?creditos=pago', 'pending' => $return.'?creditos=pendente', 'failure' => $return.'?creditos=recusado'],
            'auto_return' => 'approved',
        ], $order->id);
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
        $unit = $this->unit($companyId, $unitId);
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
        DB::transaction(function () use ($pack, $previous, $unit): void {
            $current = DB::table('law_message_credit_packs')->where('id', $pack)->lockForUpdate()->first();
            if ($current->ended_at !== null || $current->billed_at !== null) {
                return;
            }
            DB::table('law_message_credit_packs')->where('id', $pack)->update(['ended_at' => now()]);
            if ($previous && ! DB::table('law_message_credit_packs')->where('law_unit_id', $unit->id)->whereNull('ended_at')->exists()) {
                DB::table('law_message_credit_packs')->where('id', $previous->id)->whereNull('unbilled_at')->update(['ended_at' => null]);
            }
        });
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
        $this->advanceRefund($order->id);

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
            if (in_array($status, ['estornado', 'em_disputa'], true) && $order->provider_payment_id === $providerId) {
                return $this->reverse($order, $correlationId) ? ['unit' => $order->law_unit_id] : null;
            }

            return null;
        });
        $this->finish($outcome);
    }

    /** Fatura da assinatura: paga, credita cada pacote que ela cobrou, uma vez só. */
    public function applyInvoice(string $invoiceId, array $invoice, string $status, ?string $correlationId = null): void
    {
        $payment = is_array($invoice['payment'] ?? null) ? $invoice['payment'] : $invoice;
        if (in_array($status, ['estornado', 'em_disputa'], true)) {
            $units = DB::transaction(fn (): array => DB::table('law_message_credit_orders')->where('invoice_key', 'like', $invoiceId.'|%')->lockForUpdate()->get()
                ->filter(fn (object $order): bool => $this->reverse($order, $correlationId))->pluck('law_unit_id')->all());
            foreach ($units as $unit) {
                $this->finish(['unit' => $unit]);
            }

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
        $amount = (float) ($payment['transaction_amount'] ?? $invoice['transaction_amount'] ?? 0);
        if ($amount < (float) $packs->sum('amount')) {
            Log::critical('Fatura paga não cobre os pacotes de créditos.', ['invoice' => $invoiceId]);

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

    /** Uma vez por dia: faturas pagas cujo aviso se perdeu. */
    public function reviewInvoices(callable $mapStatus): void
    {
        $subscriptions = DB::table('law_message_credit_packs as pack')->join('subscriptions as subscription', 'subscription.id', '=', 'pack.subscription_id')->whereNotNull('subscription.provider_subscription_id')
            ->where(fn ($query) => $query->whereNull('pack.ended_at')->orWhere('pack.ended_at', '>', now()->subDays(45)))->distinct()->pluck('subscription.provider_subscription_id');
        foreach ($subscriptions as $providerId) {
            $this->attempt(function () use ($providerId, $mapStatus): void {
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
        return DB::table('law_message_credit_orders')->where('status', self::WAITING)->whereNotNull('checkout_url')->where('created_at', '>', now()->subDays(self::CHECK_DAYS))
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
        $active = $packs->whereNull('ended_at');
        if ($subscription->provider_subscription_id && ! in_array($subscription->status, ['encerrada', 'cancelada'], true)) {
            $amount = round((float) app(SubscriptionChangeManager::class)->snapshot($subscription)['amount'] + self::invoiceAddition($subscriptionId, $subscription->billing_cycle), 2);
            $key = hash('sha256', json_encode([$subscriptionId, $amount, $packs->map(fn (object $pack): array => [$pack->id, $pack->ended_at])->all()]));
            try {
                $this->client->updatePreapproval((string) $subscription->provider_subscription_id, ['auto_recurring' => [
                    'frequency' => $subscription->billing_cycle === 'annual' ? 12 : 1, 'frequency_type' => 'months', 'transaction_amount' => $amount, 'currency_id' => 'BRL',
                ]], 'law-credits-'.$key);
            } catch (\Throwable $exception) {
                Log::warning('Valor da fatura com créditos do WhatsApp não confirmado pelo Mercado Pago.', ['subscription' => $subscriptionId, 'error' => $exception->getMessage()]);

                return false;
            }
        }
        DB::table('law_message_credit_packs')->whereIn('id', $active->whereNull('billed_at')->pluck('id'))->update(['billed_at' => now()]);
        DB::table('law_message_credit_packs')->whereIn('id', $packs->whereNotNull('ended_at')->whereNull('unbilled_at')->pluck('id'))->whereNotNull('ended_at')->update(['unbilled_at' => now()]);

        return true;
    }

    /** Devolve o dinheiro depois que o Law disse quantos créditos retirou. */
    private function advanceRefund(string $orderId): void
    {
        $order = DB::transaction(function () use ($orderId): ?object {
            $order = DB::table('law_message_credit_orders')->where('id', $orderId)->lockForUpdate()->first();
            // Outra execução pode estar falando com o Mercado Pago agora.
            if (! $order || $order->status !== self::REFUNDING || $order->revoked_credits === null
                || ($order->refund_attempted_at !== null && Carbon::parse($order->refund_attempted_at, 'UTC')->gt(now()->subMinutes(2)))) {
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
        $remote ??= $this->client->createRefund($payment, (float) $order->refund_amount, 'law-credits-refund-'.$order->id);
        if (empty($remote['id'])) {
            throw new \RuntimeException('O Mercado Pago não identificou a devolução.');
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

        return collect($refunds)->first(fn (mixed $refund): bool => is_array($refund) && isset($refund['id']) && ! in_array((string) $refund['id'], $used, true)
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
            default => null,
        };
    }

    private function subscription(string $companyId, bool $lock = false): ?object
    {
        return DB::table('subscriptions')->where('company_id', $companyId)->whereIn('product_id', DB::table('products')->whereIn('code', ['law', 'fokus-law'])->select('id'))
            ->whereNotIn('status', ['encerrada', 'cancelada'])->orderByDesc('created_at')->when($lock, fn ($query) => $query->lockForUpdate())->first();
    }

    private function units(string $companyId): Collection
    {
        return DB::table('law_units')->where('company_id', $companyId)->where('status', 'ativo')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->orderBy('name')->get();
    }

    private function unit(string $companyId, string $unitId): object
    {
        $unit = $this->units($companyId)->firstWhere('id', $unitId);
        abort_unless($unit, 404, 'Unidade não encontrada nesta empresa.');

        return $unit;
    }
}
