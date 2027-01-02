<?php

namespace Tests\Feature;

use App\Http\Middleware\VerifyLawServiceSignature;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\LawCreditSales;
use App\Services\PrefixedUlid;
use App\Services\SubscriptionChangeManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Venda de créditos do WhatsApp, pedida pelo Law: recarga, pacote mensal na fatura e devolução (Jorge, 02/01/2027). */
class LawCreditSaleTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private string $companyId;

    private string $unitId;

    private string $subscriptionId;

    /** @var array<string, array{credits: int, left: int, revoked: ?int}> O saldo do Law, por concessão. */
    private array $law = [];

    /** Quem pede, pela conta. */
    private string $actor;

    private bool $lawOnline = true;

    private bool $gatewayOnline = true;

    private string $refundStatus = 'approved';

    /** O Mercado Pago aceita o valor, mas a resposta se perde. */
    private bool $answerLost = false;

    private float $invoiceAmount = 64.70;

    /** @var array<string, array<string, mixed>> */
    private array $payments = [];

    /** @var array<string, array<string, mixed>> */
    private array $invoices = [];

    /** @var list<array<string, mixed>> */
    private array $refunds = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->withoutMiddleware(ThrottleRequests::class);
        config([
            'services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40), 'service_secret' => str_repeat('v', 40), 'credit_sales' => true],
            'services.fokus_oidc.redirect_uri' => 'https://law.test/auth/callback',
            'services.mercado_pago.access_token' => 'sandbox-token', 'services.mercado_pago.webhook_secret' => 'test-secret',
        ]);
        $this->owner = $this->user('11144477735', 'responsavel@example.test');
        $this->companyId = $this->company('Comarca Sintética');
        $this->member($this->owner, 'admin');
        $this->unitId = $this->unit($this->companyId, '1ª Vara Sintética', 'vara-1');
        $this->subscriptionId = PrefixedUlid::make('ASS');
        $product = DB::table('products')->where('code', 'law')->value('id');
        DB::table('subscriptions')->insert(['id' => $this->subscriptionId, 'company_id' => $this->companyId, 'product_id' => $product, 'status' => 'ativa', 'open_company_product' => $this->companyId.'-'.$product, 'version' => 1,
            'billing_cycle' => 'monthly', 'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'provider_subscription_id' => 'pre-law', 'commercial_snapshot' => json_encode(['amount' => 64.70, 'monthly_amount' => 64.70, 'billing_cycle' => 'monthly', 'items' => []]),
            'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()]);
        $this->actor = $this->owner->id;
        Http::fake(fn (Request $request) => str_starts_with($request->url(), 'http://law.test') ? $this->lawApi($request) : $this->gateway($request));
    }

    public function test_a_top_up_is_paid_once_and_reaches_the_law_with_its_expiry(): void
    {
        $this->law('sales')->assertOk()->assertJsonPath('open', true)->assertJsonPath('sizes.1', ['credits' => 500, 'amount' => 50])->assertJsonPath('orders', []);
        $request = (string) Str::uuid();
        $url = $this->buy(500, $request)->assertOk()->json('checkout_url');
        $this->assertSame('https://pay.test/1', $url);
        // O mesmo pedido, repetido depois de uma falha de rede, abre o mesmo pagamento.
        $this->assertSame($url, $this->buy(500, $request)->assertOk()->json('checkout_url'));
        $this->buy(200, $request)->assertStatus(409);
        $order = DB::table('law_message_credit_orders')->sole();
        $sent = $this->sent('/checkout/preferences')->sole()->data();
        $this->assertSame([$order->id, 50.0], [$sent['external_reference'], (float) $sent['items'][0]['unit_price']]);
        $this->assertSame('https://law.test/sistema/assinatura?creditos=pago', $sent['back_urls']['success']);

        $this->pay('pay-1', $order->id, 50);
        $this->pay('pay-1', $order->id, 50, 'outro-aviso');
        $paid = DB::table('law_message_credit_orders')->sole();
        $this->assertSame([LawCreditSales::PAID, 'pay-1'], [$paid->status, $paid->provider_payment_id]);
        $this->assertSame([$paid->grant_id => ['credits' => 500, 'left' => 500, 'revoked' => null]], $this->law);
        $this->assertTrue(Carbon::parse($paid->expires_at)->between(now()->addMonths(12)->subDays(2), now()->addMonths(12)->addDay()));
        $this->law('sales')->assertJsonPath('orders.0.refundable', true)->assertJsonPath('orders.0.checkout_url', null);
        // A recarga não entra nos pagamentos da assinatura nem muda a situação dela.
        $this->assertDatabaseCount('payments', 0);
        $this->assertDatabaseHas('subscriptions', ['id' => $this->subscriptionId, 'status' => 'ativa', 'version' => 1]);
        $this->buy(500, $request)->assertStatus(409);
    }

    public function test_a_refused_short_or_repeated_payment_never_adds_credits(): void
    {
        $this->buy(200)->assertOk();
        $order = DB::table('law_message_credit_orders')->value('id');
        $this->pay('pay-no', $order, 20, status: 'rejected');
        $this->pay('pay-short', $order, 2);
        $this->assertSame([LawCreditSales::WAITING, []], [DB::table('law_message_credit_orders')->value('status'), $this->law]);
        $this->assertDatabaseHas('subscriptions', ['id' => $this->subscriptionId, 'status' => 'ativa']);

        $this->pay('pay-1', $order, 20);
        // O mesmo pedido pago de novo: o segundo pagamento volta inteiro.
        $this->pay('pay-2', $order, 20);
        $this->assertSame('pay-1', DB::table('law_message_credit_orders')->value('provider_payment_id'));
        $this->assertCount(1, $this->law);
        $this->assertSame([['payment' => 'pay-2', 'amount' => null]], array_map(fn (array $refund): array => ['payment' => $refund['payment'], 'amount' => $refund['asked']], $this->refunds));
    }

    public function test_a_lost_notice_and_an_offline_law_are_solved_by_the_routine(): void
    {
        $this->buy(200)->assertOk();
        $order = DB::table('law_message_credit_orders')->value('id');
        $this->lawOnline = false;
        $this->payments['pay-1'] = $this->payment('pay-1', $order, 20, 'approved');
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::PAID, 'delivered_at' => null]);
        $this->artisan('law:send-message-credits')->assertFailed();
        $this->lawOnline = true;
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertNotNull(DB::table('law_message_credit_orders')->value('delivered_at'));
        $this->assertSame(200, array_sum(array_column($this->law, 'left')));
    }

    public function test_only_unused_credits_are_refunded_within_seven_days(): void
    {
        $order = $this->paidOrder(500, 50);
        $this->use($order, 120);
        $this->refund($order)->assertOk()->assertJsonPath('result', 'refunded')->assertJsonPath('amount', 38)->assertJsonPath('credits', 380)->assertJsonPath('sales.orders.0.status', LawCreditSales::REFUNDED);
        $row = DB::table('law_message_credit_orders')->where('id', $order)->first();
        $this->assertSame([LawCreditSales::REFUNDED, 380, 38.0], [$row->status, (int) $row->revoked_credits, (float) $row->refund_amount]);
        $this->assertSame(0, array_sum(array_column($this->law, 'left')));
        $this->refund($order)->assertStatus(422);
        $this->assertCount(1, $this->refunds);

        $used = $this->paidOrder(200, 20);
        $this->use($used, 200);
        $this->refund($used)->assertOk()->assertJsonPath('result', 'nothing_left');
        $this->refund($used)->assertStatus(422)->assertJsonPath('message', 'Todos os créditos desta compra já foram usados.');

        $late = $this->paidOrder(200, 20);
        $this->travel(8)->days();
        $this->refund($late)->assertStatus(422)->assertJsonPath('message', 'O prazo de 7 dias para devolver esta compra terminou.');
        $this->assertCount(1, $this->refunds);
    }

    public function test_an_unanswered_refund_is_looked_up_before_being_sent_again(): void
    {
        $order = $this->paidOrder(200, 20);
        $this->lawOnline = false;
        $this->refund($order)->assertOk()->assertJsonPath('result', 'in_progress');
        $this->assertSame([], $this->refunds);
        $this->lawOnline = true;
        $this->gatewayOnline = false;
        $this->artisan('law:send-message-credits')->assertFailed();
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::REFUNDING, 'revoked_credits' => 200]);
        // O Mercado Pago tinha feito a devolução, e só a resposta se perdeu.
        $this->gatewayOnline = true;
        $this->refunds[] = ['id' => 'ref-perdida', 'payment' => 'pay-'.$order, 'asked' => 20.0, 'amount' => 20.0, 'status' => 'approved'];
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::REFUNDING]);
        $this->travel(3)->minutes();
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::REFUNDED, 'provider_refund_id' => 'ref-perdida']);
        $this->assertCount(1, $this->refunds);
    }

    public function test_a_purchase_reversed_at_the_gateway_leaves_the_balance(): void
    {
        $order = $this->paidOrder(500, 50);
        $this->use($order, 100);
        $this->pay('pay-'.$order, $order, 50, 'contestacao', 'charged_back');
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::REVERSED, 'revoked_credits' => 400]);
        $this->assertSame(0, array_sum(array_column($this->law, 'left')));
        $this->assertSame([], $this->refunds);

        // Desfeita antes de o Law receber: entra e sai na mesma chamada.
        $this->lawOnline = false;
        $early = $this->paidOrder(200, 20);
        $this->pay('pay-'.$early, $early, 20, 'contestacao', 'charged_back');
        $this->lawOnline = true;
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $early, 'status' => LawCreditSales::REVERSED, 'revoked_credits' => 200]);
        $this->assertSame(0, array_sum(array_column($this->law, 'left')));
    }

    public function test_the_monthly_pack_joins_the_invoice_and_credits_each_paid_one(): void
    {
        $this->pack(500)->assertOk();
        $this->assertSame(114.70, $this->invoiceAmount);
        $this->law('sales')->assertJsonPath('pack', ['credits' => 500, 'amount' => 50]);
        $this->pack(500)->assertStatus(422);

        // A fatura emitida antes da contratação não cobrou o pacote.
        $this->invoice('fat-0', 64.70, now()->subDay());
        $this->assertSame([], $this->law);
        $this->travel(1)->days();
        $this->invoice('fat-1', 114.70, now());
        $this->invoice('fat-1', 114.70, now(), 'repetido');
        $this->travel(30)->days();
        $this->invoice('fat-2', 114.70, now());
        $orders = DB::table('law_message_credit_orders')->orderBy('id')->get();
        $this->assertSame([LawCreditSales::MONTHLY, LawCreditSales::MONTHLY], $orders->pluck('kind')->all());
        $this->assertTrue(Carbon::parse($orders[1]->expires_at)->between(now()->addMonths(3)->subDay(), now()->addMonths(3)->addDay()));
        $this->assertSame(1000, array_sum(array_column($this->law, 'left')));

        $this->pack(200)->assertOk();
        $this->assertSame(84.70, $this->invoiceAmount);
        $this->pack(null)->assertOk();
        $this->assertSame(64.70, $this->invoiceAmount);
        $this->travel(1)->days();
        $this->invoice('fat-3', 64.70, now());
        $this->assertDatabaseCount('law_message_credit_orders', 2);
        $this->pack(null)->assertStatus(422);
    }

    public function test_a_pack_is_not_sold_without_the_gateway_and_its_end_is_sent_later(): void
    {
        $this->gatewayOnline = false;
        $this->pack(500)->assertStatus(502);
        $this->assertSame(0, DB::table('law_message_credit_packs')->whereNull('ended_at')->count());
        $this->gatewayOnline = true;
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertSame(64.70, $this->invoiceAmount);

        $this->pack(200)->assertOk();
        $this->gatewayOnline = false;
        $this->pack(1000)->assertStatus(502);
        $this->assertSame([200], DB::table('law_message_credit_packs')->whereNull('ended_at')->pluck('credits')->map(fn ($value): int => (int) $value)->all());
        $this->pack(null)->assertOk()->assertJsonPath('confirmed', false);
        $this->gatewayOnline = true;
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertSame(64.70, $this->invoiceAmount);
        $this->assertSame(0, DB::table('law_message_credit_packs')->whereNull('unbilled_at')->count());
    }

    public function test_a_lost_invoice_notice_is_found_by_the_daily_review(): void
    {
        $this->pack(200)->assertOk();
        $this->travel(1)->days();
        $this->invoices['fat-1'] = $this->invoiceData('fat-1', 84.70, now());
        $this->artisan('fokus:reconcile-mercado-pago')->assertSuccessful();
        $this->artisan('fokus:reconcile-mercado-pago')->assertSuccessful();
        $this->assertSame(200, array_sum(array_column($this->law, 'left')));
    }

    public function test_plan_changes_keep_the_pack_in_the_invoice_and_annual_billing_refuses_it(): void
    {
        $this->assertSame(0.0, LawCreditSales::invoiceAddition($this->subscriptionId, 'monthly'));
        $this->pack(500)->assertOk();
        $this->assertSame([50.0, 0.0], [LawCreditSales::invoiceAddition($this->subscriptionId, 'monthly'), LawCreditSales::invoiceAddition($this->subscriptionId, 'annual')]);
        DB::table('subscriptions')->where('id', $this->subscriptionId)->update(['billing_cycle' => 'annual']);
        $this->pack(200)->assertStatus(422)->assertJsonPath('message', 'A assinatura anual não recebe pacote mensal. Use a recarga avulsa.');
        // Assinatura encerrada leva junto o pacote.
        DB::table('subscriptions')->where('id', $this->subscriptionId)->update(['status' => 'encerrada']);
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertSame(0, DB::table('law_message_credit_packs')->whereNull('ended_at')->count());
        $this->buy(200)->assertStatus(422);
    }

    public function test_plan_changes_send_the_plan_and_the_pack_together(): void
    {
        $this->pack(500)->assertOk();
        // Redução agendada: o valor novo do plano, mais o pacote.
        $this->planChange('downgrade', 'agendada', ['amount' => 40.0, 'billing_cycle' => 'monthly', 'items' => []]);
        $this->artisan('fokus:apply-subscription-changes')->assertSuccessful();
        $this->assertSame(90.0, $this->invoiceAmount);
        // Redução antiga, sem a composição de destino: o plano continua com o preço dele.
        $this->planChange('downgrade', 'agendada', null);
        $this->artisan('fokus:apply-subscription-changes')->assertSuccessful();
        $this->assertSame(90.0, $this->invoiceAmount);

        // Ampliação calculada antes de o pacote terminar: o valor é refeito depois de aplicada.
        $change = $this->planChange('upgrade', 'aguardando_pagamento', ['amount' => 100.0, 'billing_cycle' => 'monthly', 'items' => []]);
        $this->invoiceAmount = 150.0;
        DB::table('law_message_credit_packs')->update(['ended_at' => now()]);
        app(SubscriptionChangeManager::class)->applyApprovedChange($change);
        $this->assertSame(100.0, $this->invoiceAmount);
        $this->assertSame(0, DB::table('law_message_credit_packs')->whereNull('unbilled_at')->count());
    }

    public function test_an_invoice_that_does_not_cover_plan_and_pack_opens_an_alert(): void
    {
        $this->pack(500)->assertOk();
        $this->travel(1)->days();
        $this->invoice('fat-1', 64.70, now());
        $this->assertSame([], $this->law);
        $this->assertDatabaseHas('payment_reconciliation_alerts', ['subscription_id' => $this->subscriptionId, 'type' => 'credit_invoice_amount', 'internal_status' => '114.70', 'mercado_pago_status' => '64.70']);
        // O plano subiu depois da emissão: vale o preço de quando a fatura saiu.
        $this->invoices['fat-2'] = $this->invoiceData('fat-2', 114.70, now());
        $this->travel(1)->hours();
        app(SubscriptionChangeManager::class)->applyApprovedChange($this->planChange('upgrade', 'aguardando_pagamento', ['amount' => 100.0, 'billing_cycle' => 'monthly', 'items' => []]));
        $this->webhook('subscription_authorized_payment', 'fat-2', 'aviso');
        $this->assertSame(500, array_sum(array_column($this->law, 'left')));
        // O valor trocado por fora volta ao certo na revisão diária, mesmo com a conciliação de outra assinatura falhando.
        $this->invoiceAmount = 100.0;
        $this->artisan('fokus:reconcile-mercado-pago')->assertSuccessful();
        $this->assertSame(150.0, $this->invoiceAmount);
    }

    public function test_the_pack_ends_with_the_unit_and_with_annual_billing(): void
    {
        $change = $this->planChange('upgrade', 'aguardando_pagamento', ['amount' => 600.0, 'billing_cycle' => 'annual', 'items' => []]);
        $this->pack(200)->assertStatus(422)->assertJsonPath('message', 'Há uma mudança para a cobrança anual em andamento. Use a recarga avulsa.');
        DB::table('subscription_changes')->where('id', $change)->update(['status' => 'cancelada']);

        $this->pack(200)->assertOk();
        DB::table('law_units')->where('id', $this->unitId)->update(['status' => 'inativo']);
        // Inativada, a unidade não compra, mas ainda devolve e encerra; e o pacote termina sozinho.
        $this->law('sales')->assertOk()->assertJsonPath('open', false)->assertJsonPath('pack.credits', 200);
        $this->buy(200)->assertNotFound();
        $this->pack(500)->assertNotFound();
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertSame([64.70, 0], [$this->invoiceAmount, DB::table('law_message_credit_packs')->whereNull('ended_at')->count()]);
    }

    public function test_a_lost_answer_about_the_invoice_is_checked_before_undoing_the_pack(): void
    {
        $this->answerLost = true;
        $this->pack(500)->assertOk();
        $this->assertSame(114.70, $this->invoiceAmount);
        $this->assertSame(1, DB::table('law_message_credit_packs')->whereNotNull('billed_at')->whereNull('ended_at')->count());
    }

    public function test_an_open_dispute_keeps_the_credits_and_a_refunded_invoice_takes_them(): void
    {
        $order = $this->paidOrder(200, 20);
        $this->pay('pay-'.$order, $order, 20, 'reclamacao', 'in_mediation');
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::PAID]);

        $this->pack(500)->assertOk();
        $this->travel(1)->days();
        $this->invoice('fat-1', 114.70, now());
        $this->assertSame(700, array_sum(array_column($this->law, 'left')));
        // O estorno da fatura chega como aviso de pagamento comum.
        $this->payments['pay-fat-1'] = ['id' => 'pay-fat-1', 'status' => 'refunded', 'transaction_amount' => 114.70];
        $this->webhook('payment', 'pay-fat-1', 'estorno');
        $this->assertSame(200, array_sum(array_column($this->law, 'left')));
        $this->assertDatabaseHas('law_message_credit_orders', ['kind' => LawCreditSales::MONTHLY, 'status' => LawCreditSales::REVERSED, 'revoked_credits' => 500]);
    }

    public function test_a_refused_refund_is_tried_again_with_another_key(): void
    {
        $order = $this->paidOrder(200, 20);
        $this->refundStatus = 'rejected';
        $this->refund($order)->assertOk()->assertJsonPath('result', 'in_progress');
        $this->travel(1)->hours();
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertCount(1, $this->refunds);
        $this->refundStatus = 'approved';
        $this->travel(6)->hours();
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertDatabaseHas('law_message_credit_orders', ['id' => $order, 'status' => LawCreditSales::REFUNDED, 'refund_refusals' => 1]);
        $this->assertSame(['law-credits-refund-'.$order, 'law-credits-refund-'.$order.'-1'], array_column($this->refunds, 'key'));
    }

    public function test_the_gateway_offline_answers_clearly_and_a_second_payment_is_found_later(): void
    {
        $this->gatewayOnline = false;
        $this->buy(200)->assertStatus(502)->assertJsonPath('message', 'O Mercado Pago não respondeu. Nada foi cobrado. Tente de novo em alguns minutos.');
        $this->gatewayOnline = true;
        DB::table('law_message_credit_orders')->delete();
        $order = $this->paidOrder(200, 20);
        $this->gatewayOnline = false;
        $this->refund($order)->assertOk()->assertJsonPath('result', 'in_progress');
        $this->gatewayOnline = true;

        // O aviso do segundo pagamento se perdeu.
        $other = $this->paidOrder(500, 50);
        $this->payments['pay-dobro'] = $this->payment('pay-dobro', $other, 50, 'approved');
        $this->travel(25)->hours();
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertContains('pay-dobro', array_column($this->refunds, 'payment'));
    }

    public function test_the_backoffice_sees_the_purchases_only_with_the_payments_permission(): void
    {
        $order = $this->paidOrder(500, 50);
        $this->use($order, 120);
        $this->refund($order)->assertOk();
        $this->paidOrder(200, 20);
        $this->pack(1000)->assertOk();
        $this->buy(200)->assertOk();
        $url = "/api/backoffice/companies/{$this->companyId}/law-units/{$this->unitId}/message-credits";

        $this->actingAs($this->platformAdmin('superadministrador'), 'platform');
        $response = $this->getJson($url)->assertOk()->assertJsonPath('balance', 200)->assertJsonPath('sales.pack.credits', 1000)->assertJsonPath('sales.pack.confirmed', true)
            ->assertJsonPath('sales.received', 70)->assertJsonPath('sales.refunded', 38)->assertJsonPath('sales.orders.*.status', [LawCreditSales::WAITING, LawCreditSales::PAID, LawCreditSales::REFUNDED])
            ->assertJsonPath('sales.orders.2.revoked_credits', 380);
        // O link de pagamento é do cliente.
        $this->assertStringNotContainsString('pay.test', $response->getContent());

        $viewer = $this->platformAdmin('administrador_comercial');
        $viewer->role->permissions()->detach(DB::table('platform_permissions')->where('code', 'platform.payments.view')->value('id'));
        $this->actingAs($viewer, 'platform');
        $this->getJson($url)->assertOk()->assertJsonPath('sales', null)->assertJsonPath('balance', 200);
    }

    public function test_only_the_company_administrator_buys_and_only_while_sales_are_open(): void
    {
        $foreign = $this->unit($this->company('Outra Empresa'), 'Vara de outra empresa', 'vara-2');
        $this->assertNotNull($foreign);
        $this->law('orders', ['unit_id' => 'vara-2', 'credits' => 200, 'request_id' => (string) Str::uuid()])->assertForbidden();
        $this->law('orders', ['unit_id' => 'vara-inexistente', 'credits' => 200, 'request_id' => (string) Str::uuid()])->assertNotFound();
        foreach ([0, 100, 250, 100000, null] as $credits) {
            $this->buy($credits)->assertStatus(422);
        }
        $order = $this->paidOrder(200, 20);
        $server = $this->user('52998224725', 'servidor@example.test');
        $this->member($server, 'usuario');
        $this->actor = $server->id;
        $this->law('sales')->assertForbidden();
        $this->buy(200)->assertForbidden();
        $this->pack(200)->assertForbidden();
        $this->refund($order)->assertForbidden();

        $this->actor = $this->owner->id;
        // A compra é de outra unidade da mesma empresa: não se devolve por aqui.
        $this->unit($this->companyId, '2ª Vara Sintética', 'vara-3');
        $this->law('refunds', ['unit_id' => 'vara-3', 'order_id' => $order])->assertNotFound();
        // Ligação repetida no Cloud: não se sabe de quem é o dinheiro.
        $twin = $this->unit($this->companyId, 'Cópia da 1ª Vara', 'vara-1');
        $this->law('sales')->assertNotFound();
        DB::table('law_units')->where('id', $twin)->delete();
        config(['services.fokus_oidc.redirect_uri' => '']);
        $this->buy(200)->assertStatus(422)->assertJsonPath('message', 'A compra de créditos ainda não está configurada neste ambiente.');
        config(['services.fokus_oidc.redirect_uri' => 'https://law.test/auth/callback']);
        // Sem a assinatura do Law, nada responde.
        $this->postJson('/api/internal/law/message-credits/sales', $this->who())->assertUnauthorized();
        config(['services.law_api.credit_sales' => 'false']);
        $this->buy(200)->assertForbidden()->assertJsonPath('message', 'A venda de créditos ainda não está aberta.');
        $this->pack(200)->assertForbidden();
        // Fechada a venda, quem comprou ainda devolve.
        $this->refund($order)->assertOk();
        config(['services.law_api.credit_sales' => null]);
        $this->assertTrue(app(LawCreditSales::class)->open());
        $this->app->detectEnvironment(fn (): string => 'production');
        $this->assertFalse(app(LawCreditSales::class)->open());
    }

    // ---- Apoio ----

    private function planChange(string $type, string $status, ?array $after): string
    {
        $id = PrefixedUlid::make('SCH');
        DB::table('subscription_changes')->insert(['id' => $id, 'company_id' => $this->companyId, 'subscription_id' => $this->subscriptionId, 'type' => $type, 'status' => $status, 'effective_at' => now(),
            'items_snapshot' => '[]', 'before_snapshot' => '{}', 'after_snapshot' => $after === null ? null : json_encode($after), 'reason' => 'Teste', 'requested_by_user_id' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function who(): array
    {
        return ['actor_subject' => $this->actor, 'organization_id' => 'comarca-modelo', 'unit_id' => 'vara-1'];
    }

    /** Chamada do Law, assinada. */
    private function law(string $action, array $data = []): TestResponse
    {
        $path = "/api/internal/law/message-credits/{$action}";
        $body = json_encode([...$this->who(), ...$data], JSON_THROW_ON_ERROR);
        $timestamp = (string) (int) round(microtime(true) * 1000);
        $nonce = Str::random(32);

        return $this->call('POST', $path, server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_FOKUS_TIMESTAMP' => $timestamp, 'HTTP_X_FOKUS_NONCE' => $nonce,
            'HTTP_X_FOKUS_SIGNATURE' => VerifyLawServiceSignature::signature(str_repeat('v', 40), $timestamp, $nonce, 'POST', $path, $body),
        ], content: $body);
    }

    private function buy(?int $credits, ?string $request = null): TestResponse
    {
        return $this->law('orders', ['credits' => $credits, 'request_id' => $request ?? (string) Str::uuid()]);
    }

    private function pack(?int $credits): TestResponse
    {
        return $this->law('pack', ['credits' => $credits]);
    }

    private function refund(string $order): TestResponse
    {
        return $this->law('refunds', ['order_id' => $order]);
    }

    private function paidOrder(int $credits, float $amount): string
    {
        $this->buy($credits)->assertOk();
        $order = DB::table('law_message_credit_orders')->where('status', LawCreditSales::WAITING)->value('id');
        $this->pay('pay-'.$order, $order, $amount);

        return $order;
    }

    private function use(string $order, int $credits): void
    {
        $this->law[DB::table('law_message_credit_orders')->where('id', $order)->value('grant_id')]['left'] -= $credits;
    }

    private function payment(string $id, string $order, float $amount, string $status): array
    {
        return ['id' => $id, 'status' => $status, 'external_reference' => $order, 'transaction_amount' => $amount, 'currency_id' => 'BRL', 'date_approved' => now()->toISOString()];
    }

    private function pay(string $id, string $order, float $amount, string $notice = 'aviso', string $status = 'approved'): void
    {
        $this->payments[$id] = $this->payment($id, $order, $amount, $status);
        $this->webhook('payment', $id, $notice.$status);
    }

    private function invoiceData(string $id, float $amount, Carbon $issued): array
    {
        return ['id' => $id, 'preapproval_id' => 'pre-law', 'date_created' => $issued->toISOString(), 'payment' => ['id' => 'pay-'.$id, 'status' => 'approved', 'transaction_amount' => $amount, 'date_approved' => $issued->toISOString()]];
    }

    private function invoice(string $id, float $amount, Carbon $issued, string $notice = 'aviso'): void
    {
        $this->invoices[$id] = $this->invoiceData($id, $amount, $issued);
        $this->webhook('subscription_authorized_payment', $id, $notice);
    }

    private function webhook(string $type, string $resource, string $notice): void
    {
        $timestamp = (string) now()->timestamp;
        $this->withHeaders(['x-request-id' => 'req-'.$resource, 'x-signature' => 'ts='.$timestamp.',v1='.hash_hmac('sha256', "id:{$resource};request-id:req-{$resource};ts:{$timestamp};", 'test-secret')])
            ->postJson('/api/webhooks/mercado-pago?data.id='.$resource, ['id' => $notice.'-'.$resource, 'type' => $type])->assertOk();
    }

    private function lawApi(Request $request)
    {
        if (! $this->lawOnline) {
            return Http::failedConnection('sem rede');
        }
        $payload = json_decode(base64_decode($request->data()['payload']), true);
        foreach ($payload['grants'] as $grant) {
            $this->assertContains($grant['origin'], ['top_up', 'monthly']);
            $this->assertGreaterThan($grant['granted_at'], $grant['expires_at']);
            $this->law[$grant['id']] ??= ['credits' => $grant['amount'], 'left' => $grant['amount'], 'revoked' => null];
        }
        $revoked = [];
        foreach ($payload['revocations'] ?? [] as $id) {
            $this->law[$id]['revoked'] ??= $this->law[$id]['left'];
            $this->law[$id]['left'] = 0;
            $revoked[$id] = $this->law[$id]['revoked'];
        }

        return Http::response(['balance' => array_sum(array_column($this->law, 'left')), 'granted' => array_sum(array_column($this->law, 'credits')), 'revoked' => (object) $revoked]);
    }

    private function gateway(Request $request)
    {
        $path = (string) parse_url($request->url(), PHP_URL_PATH);
        if (! $this->gatewayOnline && $request->method() !== 'GET') {
            return Http::failedConnection('sem rede');
        }
        if ($path === '/checkout/preferences') {
            return Http::response(['id' => 'pref-1', 'init_point' => 'https://pay.test/'.DB::table('law_message_credit_orders')->count()]);
        }
        if ($path === '/v1/payments/search') {
            return Http::response(['results' => array_values(array_filter($this->payments, fn (array $payment): bool => $payment['external_reference'] === $request->data()['external_reference']))]);
        }
        if (preg_match('#^/v1/payments/([^/]+)/refunds/([^/]+)$#', $path, $match)) {
            return Http::response(collect($this->refunds)->firstWhere('id', $match[2]));
        }
        if (preg_match('#^/v1/payments/([^/]+)/refunds$#', $path, $match)) {
            if ($request->method() === 'GET') {
                return Http::response(array_values(array_filter($this->refunds, fn (array $refund): bool => $refund['payment'] === $match[1])));
            }
            $asked = $request->data()['amount'] ?? null;
            $this->refunds[] = ['id' => 'ref-'.count($this->refunds), 'payment' => $match[1], 'asked' => $asked, 'amount' => $asked, 'status' => $this->refundStatus, 'key' => $request->header('X-Idempotency-Key')[0] ?? null];

            return Http::response(end($this->refunds));
        }
        if (preg_match('#^/v1/payments/([^/]+)$#', $path, $match)) {
            return Http::response($this->payments[$match[1]]);
        }
        if ($path === '/authorized_payments/search') {
            return Http::response(['results' => array_values($this->invoices)]);
        }
        if (preg_match('#^/authorized_payments/([^/]+)$#', $path, $match)) {
            return Http::response($this->invoices[$match[1]]);
        }
        if ($path === '/preapproval/pre-law') {
            if ($request->method() === 'PUT') {
                $this->invoiceAmount = (float) $request->data()['auto_recurring']['transaction_amount'];
                if ($this->answerLost) {
                    return Http::failedConnection('resposta perdida');
                }
            }

            return Http::response(['id' => 'pre-law', 'status' => 'authorized', 'auto_recurring' => ['transaction_amount' => $this->invoiceAmount]]);
        }
        $this->fail('Chamada inesperada: '.$request->method().' '.$path);
    }

    private function sent(string $path)
    {
        return Http::recorded()->map(fn (array $pair): Request => $pair[0])->filter(fn (Request $request): bool => str_ends_with((string) parse_url($request->url(), PHP_URL_PATH), $path))->values();
    }

    private function platformAdmin(string $role): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('senha-interna-123'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    private function user(string $cpf, string $email): User
    {
        return User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Sintética', 'cpf' => $cpf, 'email' => $email,
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
    }

    private function member(User $user, string $role): void
    {
        DB::table('company_memberships')->insert([
            'id' => PrefixedUlid::make('MBS'), 'company_id' => $this->companyId, 'user_id' => $user->id, 'role_id' => DB::table('roles')->where('code', $role)->value('id'), 'status' => 'ativo',
            'active_admin_company_id' => $role === 'admin' ? $this->companyId : null, 'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function company(string $name): string
    {
        $id = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $id, 'document_type' => 'cnpj', 'document_number' => (string) random_int(10 ** 13, 10 ** 14 - 1), 'legal_name' => $name, 'status' => 'ativa', 'version' => 1,
            'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function unit(string $companyId, string $name, ?string $lawUnit = null): string
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $companyId, 'name' => $name, 'status' => 'ativo', 'law_organization_id' => $lawUnit ? 'comarca-modelo' : null, 'law_unit_id' => $lawUnit,
            'created_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }
}
