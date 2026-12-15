<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PrefixedUlid;
use App\Services\VoucherAttemptLimiter;
use App\Services\VoucherCodeGenerator;
use App\Services\VoucherManager;
use Illuminate\Cache\RateLimiter as CacheRateLimiter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class VoucherRedemptionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
        Config::set('services.mercado_pago.access_token', 'test-token');
        Config::set('services.mercado_pago.webhook_secret', 'test-secret');
        Config::set('services.mercado_pago.test_payer_email', 'test_user_1234567890@testuser.com');
    }

    public function test_checkout_rejects_non_admin_members_before_any_billing_effect(): void
    {
        [$user, $companyId] = $this->customerContext();
        DB::table('products')->where('code', 'lead')->update(['code' => 'fokus-lead']);
        $leadCatalog = $this->getJson('/api/catalog/fokus-lead')->assertOk()->json();
        $leadPlan = collect($leadCatalog['plans'])->firstWhere('code', 'lead-one-essencial');
        $this->assertNotNull($leadPlan);
        $payloads = [
            [
                'product_code' => 'law', 'items' => [
                    ['module_code' => 'processos-advocacia', 'quantity' => 1],
                    ['module_code' => 'contatos-advocacia', 'quantity' => 1],
                    ['module_code' => 'tarefas-advocacia', 'quantity' => 1],
                ], 'cycle' => 'monthly', 'selection_mode' => 'plan', 'plan_code' => 'law-advocacia',
            ],
            [
                'product_code' => 'fokus-lead', 'selection_mode' => 'plan', 'plan_code' => $leadPlan['code'], 'cycle' => 'monthly',
                'items' => collect($leadPlan['module_codes'])->map(fn (string $code) => ['module_code' => $code, 'quantity' => 1])->all(),
            ],
        ];
        Http::fake();
        $counts = [];
        foreach (['billing_checkout_attempts', 'voucher_redemption_reservations', 'subscriptions', 'payments'] as $table) {
            $counts[$table] = DB::table($table)->count();
        }
        foreach (['gestor', 'usuario'] as $role) {
            DB::table('company_memberships')->where('company_id', $companyId)->where('user_id', $user->id)
                ->update(['role_id' => DB::table('roles')->where('code', $role)->value('id')]);
            foreach ($payloads as $payload) {
                $this->actingAs($user)->withSession(['active_company_id' => $companyId])
                    ->postJson('/api/subscriptions/checkout', $payload)
                    ->assertForbidden()->assertJsonPath('message', 'Apenas o administrador da empresa pode iniciar uma assinatura.');
            }
        }
        Http::assertNothingSent();
        foreach ($counts as $table => $count) {
            $this->assertSame($count, DB::table($table)->count(), "Unexpected changes to {$table}");
        }
        $this->assertSame(4, DB::table('audit_events')->where('company_id', $companyId)
            ->where('actor_user_id', $user->id)->where('operation', 'checkout_denied')->count());
    }

    public function test_checkout_reserves_voucher_and_webhook_confirms_full_snapshot(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();
        $voucherId = PrefixedUlid::make('VCH');
        DB::table('vouchers')->insert([
            'id' => $voucherId,
            'code' => 'CREDITO500',
            'name' => 'Crédito comercial',
            'discount_type' => 'commercial_credit',
            'discount_value' => 500,
            'product_id' => $product->id,
            'plan_id' => $plan->id,
            'base_amount' => 64.70,
            'benefit_duration' => 'm1',
            'redemption_limit' => 1,
            'redemption_limit_per_company' => 1,
            'starts_at' => now()->subDay(),
            'ends_at' => now()->addMonth(),
            'status' => 'ativa',
            'created_by_platform_admin_id' => $admin->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response(['id' => 'preapproval-test', 'init_point' => 'https://mercadopago.test/checkout'], 201),
            'https://api.mercadopago.com/preapproval/preapproval-test' => Http::response(['status' => 'authorized'], 200),
        ]);

        $response = $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => 'law',
            'items' => [
                ['module_code' => 'processos-advocacia', 'quantity' => 1],
                ['module_code' => 'contatos-advocacia', 'quantity' => 1],
                ['module_code' => 'tarefas-advocacia', 'quantity' => 1],
            ],
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => 'law-advocacia',
            'voucher_code' => 'CREDITO500',
        ])->assertCreated();

        Http::assertSent(fn ($request) => $request->url() === 'https://api.mercadopago.com/preapproval'
            && $request['payer_email'] === 'test_user_1234567890@testuser.com');

        $subscriptionId = $response->json('subscription_id');
        $this->assertSame(0, DB::table('voucher_redemptions')->count());
        $this->assertDatabaseHas('voucher_redemption_reservations', [
            'voucher_id' => $voucherId,
            'subscription_id' => $subscriptionId,
            'status' => 'pending',
        ]);

        $timestamp = (string) now()->timestamp;
        $signature = 'ts='.$timestamp.',v1='.hash_hmac('sha256', 'id:preapproval-test;request-id:req-1;ts:'.$timestamp.';', 'test-secret');
        $this->withHeaders(['x-signature' => $signature, 'x-request-id' => 'req-1'])
            ->postJson('/api/webhooks/mercado-pago?data.id=preapproval-test', ['type' => 'preapproval'])
            ->assertOk();

        $this->assertDatabaseHas('voucher_redemption_reservations', ['subscription_id' => $subscriptionId, 'status' => 'confirmed']);
        $this->assertDatabaseHas('voucher_redemptions', ['voucher_id' => $voucherId, 'subscription_id' => $subscriptionId]);
        $snapshot = json_decode((string) DB::table('voucher_redemptions')->where('subscription_id', $subscriptionId)->value('snapshot'), true);
        $this->assertSame('commercial_credit', $snapshot['discount_type']);
        $this->assertSame('CREDITO500', $snapshot['code']);
        $this->assertSame('law-advocacia', $snapshot['plan_code']);
        $this->assertSame($companyId, $snapshot['company_id']);
        $this->assertNotNull($snapshot['benefit_starts_at']);
        $this->assertNotNull($snapshot['benefit_ends_at']);
    }

    public function test_checkout_accepts_plan_with_published_extra_and_snapshots_exact_composition(): void
    {
        [$user, $companyId] = $this->customerContext();
        Http::fake(['https://api.mercadopago.com/preapproval' => Http::response(['id' => 'preapproval-plan-extra', 'init_point' => 'https://mercadopago.test/checkout'], 201)]);
        $publication = DB::table('catalog_publications')->where('product_id', DB::table('products')->where('code', 'law')->value('id'))->latest('version')->first();
        $catalog = json_decode($publication->snapshot, true);
        // Synthetic plan includes two modules; Tarefas exercises the published extra.
        foreach ($catalog['plans'] as &$plan) {
            if ($plan['code'] === 'law-advocacia') {
                $plan['module_codes'] = ['processos-advocacia', 'contatos-advocacia'];
            }
        }
        unset($plan);
        DB::table('catalog_publications')->where('id', $publication->id)->update(['snapshot' => json_encode($catalog)]);
        $items = [
            ['module_code' => 'processos-advocacia', 'quantity' => 1],
            ['module_code' => 'contatos-advocacia', 'quantity' => 1],
            ['module_code' => 'tarefas-advocacia', 'quantity' => 1],
        ];
        $payload = ['product_code' => 'law', 'items' => $items, 'cycle' => 'monthly', 'selection_mode' => 'plan', 'plan_code' => 'law-advocacia'];
        $quote = $this->postJson('/api/catalog/law/quote', $payload)->assertOk()->json();
        $result = $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', $payload)->assertCreated();

        $subscriptionId = $result->json('subscription_id');
        $snapshot = json_decode((string) DB::table('subscriptions')->where('id', $subscriptionId)->value('commercial_snapshot'), true);
        $this->assertEquals($quote['amount'], (float) $result->json('amount'));
        $this->assertEquals($quote['breakdown'], $snapshot['price_breakdown']);
        $this->assertCount(3, $snapshot['items']);
        $this->assertEqualsWithDelta($quote['amount'], collect($snapshot['items'])->sum(fn (array $item) => $item['unit_price'] * $item['quantity']), 0.01);
        $this->assertSame('law-advocacia', $snapshot['plan_code']);
    }

    public function test_canonical_fokus_lead_plan_can_be_quoted_and_checked_out(): void
    {
        [$user, $companyId] = $this->customerContext();
        DB::table('products')->where('code', 'lead')->update(['code' => 'fokus-lead']);
        $catalog = $this->getJson('/api/catalog/fokus-lead')->assertOk()->json();
        $plan = collect($catalog['plans'])->firstWhere('code', 'lead-one-essencial');
        $payload = [
            'product_code' => 'fokus-lead', 'selection_mode' => 'plan', 'plan_code' => $plan['code'], 'cycle' => 'monthly',
            'items' => collect($plan['module_codes'])->map(fn (string $code) => ['module_code' => $code, 'quantity' => 1])->all(),
        ];
        $quote = $this->postJson('/api/catalog/fokus-lead/quote', $payload)->assertOk()->json();
        Http::fake(['https://api.mercadopago.com/preapproval' => Http::response(['id' => 'lead-preapproval', 'init_point' => 'https://mercadopago.test/lead-checkout'], 201)]);

        $result = $this->actingAs($user)->withSession(['active_company_id' => $companyId])
            ->postJson('/api/subscriptions/checkout', $payload)->assertCreated();

        $this->assertSame('https://mercadopago.test/lead-checkout', $result->json('checkout_url'));
        $this->assertEquals($quote['amount'], (float) $result->json('amount'));
        $this->assertDatabaseHas('subscriptions', [
            'id' => $result->json('subscription_id'),
            'product_id' => DB::table('products')->where('code', 'fokus-lead')->value('id'),
        ]);
    }

    public function test_failed_gateway_checkout_releases_the_voucher_reservation_without_persisting_commercial_data(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan, $voucherId] = $this->voucher($admin, 'FAILCHECKOUT');

        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response(['message' => 'sandbox indisponível'], 500),
        ]);

        $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => $product->code,
            'items' => $this->planItems(),
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => $plan->code,
            'voucher_code' => 'FAILCHECKOUT',
        ])->assertStatus(502);

        $this->assertDatabaseHas('voucher_redemption_reservations', [
            'voucher_id' => $voucherId,
            'company_id' => $companyId,
            'status' => 'released',
        ]);
        $this->assertDatabaseCount('subscriptions', 0);
        $this->assertDatabaseCount('payments', 0);
    }

    public function test_repeated_checkout_with_the_same_idempotency_key_returns_the_original_result(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan] = $this->voucher($admin, 'CHECKOUTREPLAY');
        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response([
                'id' => 'preapproval-replay',
                'init_point' => 'https://mercadopago.test/checkout',
            ], 201),
        ]);
        $payload = [
            'product_code' => $product->code,
            'items' => $this->planItems(),
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => $plan->code,
            'voucher_code' => 'CHECKOUTREPLAY',
        ];
        $headers = ['Idempotency-Key' => 'checkout-replay-key'];

        $first = $this->actingAs($user)->withSession(['active_company_id' => $companyId])
            ->withHeaders($headers)->postJson('/api/subscriptions/checkout', $payload)->assertCreated();
        $second = $this->withoutExceptionHandling()->actingAs($user)->withSession(['active_company_id' => $companyId])
            ->withHeaders($headers)->postJson('/api/subscriptions/checkout', $payload)->assertCreated();

        // JSON object key order is not significant and MySQL's native JSON type
        // can return object keys in a different order on replay.
        $this->assertEquals($first->json(), $second->json());
        $this->assertDatabaseCount('subscriptions', 1);
        $this->assertDatabaseCount('payments', 1);
        Http::assertSentCount(1);
    }

    public function test_invalid_voucher_does_not_leave_a_started_checkout_attempt(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan] = $this->voucher($admin, 'VALIDCODE');
        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response(['id' => 'preapproval-after-invalid', 'init_point' => 'https://mercadopago.test/checkout'], 201),
        ]);
        $payload = [
            'product_code' => $product->code,
            'items' => $this->planItems(),
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => $plan->code,
            'voucher_code' => 'NAOEXISTE',
        ];
        $headers = ['Idempotency-Key' => 'checkout-invalid-voucher-key'];

        foreach ([1, 2] as $attempt) {
            $this->actingAs($user)->withSession(['active_company_id' => $companyId])
                ->withHeaders($headers)->postJson('/api/subscriptions/checkout', $payload)
                ->assertUnprocessable()->assertJsonPath('message', 'Voucher inválido ou indisponível.');
        }
        $this->assertDatabaseCount('billing_checkout_attempts', 0);
        Http::assertNothingSent();

        $this->actingAs($user)->withSession(['active_company_id' => $companyId])
            ->withHeaders($headers)->postJson('/api/subscriptions/checkout', [...$payload, 'voucher_code' => 'VALIDCODE'])
            ->assertCreated();
        $this->assertDatabaseHas('billing_checkout_attempts', ['company_id' => $companyId, 'status' => 'completed']);
    }

    public function test_repeated_preapproval_webhook_does_not_change_subscription_version_or_duplicate_redemption(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan] = $this->voucher($admin, 'IDEMPOTENT');

        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response(['id' => 'preapproval-idempotent', 'init_point' => 'https://mercadopago.test/checkout'], 201),
            'https://api.mercadopago.com/preapproval/preapproval-idempotent' => Http::response(['status' => 'authorized'], 200),
        ]);

        $response = $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => $product->code,
            'items' => $this->planItems(),
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => $plan->code,
            'voucher_code' => 'IDEMPOTENT',
        ])->assertCreated();

        $subscriptionId = $response->json('subscription_id');
        $timestamp = (string) now()->timestamp;
        $signature = 'ts='.$timestamp.',v1='.hash_hmac('sha256', 'id:preapproval-idempotent;request-id:req-idempotent;ts:'.$timestamp.';', 'test-secret');
        $headers = ['x-signature' => $signature, 'x-request-id' => 'req-idempotent'];

        $this->withHeaders($headers)->postJson('/api/webhooks/mercado-pago?data.id=preapproval-idempotent', ['type' => 'preapproval'])->assertOk();
        $version = DB::table('subscriptions')->where('id', $subscriptionId)->value('version');
        $this->withHeaders($headers)->postJson('/api/webhooks/mercado-pago?data.id=preapproval-idempotent', ['type' => 'preapproval'])->assertOk();

        $this->assertSame($version, DB::table('subscriptions')->where('id', $subscriptionId)->value('version'));
        $this->assertDatabaseCount('voucher_redemptions', 1);
    }

    public function test_expired_voucher_reservation_is_released_and_no_longer_consumes_a_limit(): void
    {
        [, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan, $voucherId] = $this->voucher($admin, 'EXPIRED', limit: 1);
        $voucher = DB::table('vouchers')->where('id', $voucherId)->first();

        $reservation = app(VoucherManager::class)->reserve($voucher, $companyId, 'request-expired', [
            'product_id' => $product->id,
            'plan_code' => $plan->code,
        ]);
        DB::table('voucher_redemption_reservations')->where('id', $reservation->id)->update(['expires_at' => now()->subMinute()]);

        $this->assertSame(1, app(VoucherManager::class)->expireReservations());
        $this->assertDatabaseHas('voucher_redemption_reservations', ['id' => $reservation->id, 'status' => 'expired']);
        $this->assertSame($voucherId, app(VoucherManager::class)->findEligible('EXPIRED', $product->id, $companyId, $this->moduleCodes(), $plan->code)->id);
    }

    public function test_redeemed_voucher_cannot_be_edited_and_pending_reservation_cannot_be_deleted(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan, $voucherId] = $this->voucher($admin, 'GOVERNED');

        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::sequence()
                ->push(['id' => 'preapproval-governed', 'init_point' => 'https://mercadopago.test/checkout'], 201)
                ->push(['id' => 'preapproval-pending', 'init_point' => 'https://mercadopago.test/checkout'], 201),
            'https://api.mercadopago.com/preapproval/preapproval-governed' => Http::response(['status' => 'authorized'], 200),
        ]);
        $response = $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => $product->code,
            'items' => $this->planItems(),
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => $plan->code,
            'voucher_code' => 'GOVERNED',
        ])->assertCreated();

        $subscriptionId = $response->json('subscription_id');
        $timestamp = (string) now()->timestamp;
        $signature = 'ts='.$timestamp.',v1='.hash_hmac('sha256', 'id:preapproval-governed;request-id:req-governed;ts:'.$timestamp.';', 'test-secret');
        $this->withHeaders(['x-signature' => $signature, 'x-request-id' => 'req-governed'])
            ->postJson('/api/webhooks/mercado-pago?data.id=preapproval-governed', ['type' => 'preapproval'])
            ->assertOk();

        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", ['discount_value' => 10])
            ->assertUnprocessable();

        [$pendingUser, $pendingCompanyId] = $this->customerContext();
        [$pendingProduct, $pendingPlan, $pendingVoucherId] = $this->voucher($admin, 'PENDINGDELETE');
        $this->actingAs($pendingUser)->withSession(['active_company_id' => $pendingCompanyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => $pendingProduct->code,
            'items' => $this->planItems(),
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => $pendingPlan->code,
            'voucher_code' => 'PENDINGDELETE',
        ])->assertCreated();

        $this->actingAs($admin, 'platform')->deleteJson("/api/backoffice/vouchers/{$pendingVoucherId}", ['reason' => 'Reserva pendente.'])
            ->assertUnprocessable();
    }

    public function test_voucher_with_closed_checkout_reservation_cannot_be_deleted(): void
    {
        [, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [, , $voucherId] = $this->voucher($admin, 'RELEASEDHIST');
        DB::table('voucher_redemption_reservations')->insert([
            'id' => PrefixedUlid::make('VRR'), 'voucher_id' => $voucherId, 'company_id' => $companyId, 'request_key' => 'released-history',
            'status' => 'released', 'snapshot' => json_encode(['code' => 'RELEASEDHIST']), 'reserved_at' => now()->subHour(),
            'expires_at' => now()->subMinutes(30), 'released_at' => now()->subMinutes(40), 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs($admin, 'platform')->deleteJson("/api/backoffice/vouchers/{$voucherId}", ['reason' => 'Limpeza.'])
            ->assertUnprocessable()->assertJsonPath('message', 'Vouchers já usados em checkout não podem ser excluídos. Pause o voucher para impedir novos usos.');
        $this->assertDatabaseHas('vouchers', ['id' => $voucherId]);
        $this->assertDatabaseHas('voucher_redemption_reservations', ['voucher_id' => $voucherId, 'status' => 'released']);
    }

    public function test_voucher_bound_to_plan_cannot_be_used_on_another_plan(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();
        DB::table('vouchers')->insert([
            'id' => PrefixedUlid::make('VCH'), 'code' => 'PLANONLY', 'name' => 'Plano específico',
            'discount_type' => 'percentage', 'discount_value' => 10, 'product_id' => $product->id, 'plan_id' => $plan->id,
            'status' => 'ativa', 'created_by_platform_admin_id' => $admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => 'law',
            'items' => [['module_code' => 'processos-advocacia', 'quantity' => 1]],
            'cycle' => 'monthly', 'selection_mode' => 'modules', 'voucher_code' => 'PLANONLY',
        ])->assertUnprocessable()->assertJsonPath('message', 'Voucher não é elegível para este plano.');
    }

    public function test_all_voucher_discount_types_are_supported_and_capped(): void
    {
        $manager = new VoucherManager;
        $this->assertSame(100.0, $manager->discount((object) ['discount_type' => 'trial_free', 'discount_value' => 100], 100));
        $this->assertSame(25.0, $manager->discount((object) ['discount_type' => 'percentage', 'discount_value' => 25], 100));
        $this->assertSame(40.0, $manager->discount((object) ['discount_type' => 'fixed', 'discount_value' => 40], 100));
        $this->assertSame(100.0, $manager->discount((object) ['discount_type' => 'commercial_credit', 'discount_value' => 150], 100));
    }

    /**
     * O limiter usa um store em memória próprio do teste. Na suíte MySQL o cache
     * pode ser o Redis, que expira pela hora real do servidor (o travel() não o
     * alcança) e guarda as tentativas por IP de testes anteriores.
     */
    private function isolateVoucherLimiter(): void
    {
        RateLimiter::swap(new CacheRateLimiter(Cache::store('array')));
    }

    private function customerContext(): array
    {
        $cpf = '111444777'.str_pad((string) (35 + User::count()), 2, '0', STR_PAD_LEFT);
        $user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Cliente Teste', 'cpf' => $cpf,
            'email' => 'cliente-'.User::count().'@example.test', 'password' => Hash::make('SenhaSegura!2026'),
            'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $companyId = PrefixedUlid::make('EMP');
        $documentNumber = '11222333000'.str_pad((string) (181 + DB::table('companies')->count()), 3, '0', STR_PAD_LEFT);
        DB::table('companies')->insert([
            'id' => $companyId, 'document_type' => 'cnpj', 'document_number' => $documentNumber,
            'legal_name' => 'Empresa de Teste', 'status' => 'ativa', 'version' => 1,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $roleId = DB::table('roles')->where('code', 'admin')->value('id');
        DB::table('company_memberships')->insert([
            'id' => PrefixedUlid::make('MBR'), 'company_id' => $companyId, 'user_id' => $user->id,
            'role_id' => $roleId, 'status' => 'ativo', 'version' => 1, 'created_by' => $user->id,
            'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return [$user, $companyId];
    }

    private function platformAdmin(): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus',
            'email' => 'plataforma-'.PlatformAdmin::count().'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', 'superadministrador')->value('id'),
            'email_verified_at' => now(),
        ]);
    }

    public function test_pause_blocks_new_reservations_but_honours_a_paid_reservation_and_audits_the_status(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [, , $voucherId] = $this->voucher($admin, 'PAUSADO5A', limit: 5);
        $subscriptionId = $this->checkoutWithVoucher($user, $companyId, 'PAUSADO5A');

        DB::table('vouchers')->where('id', $voucherId)->update(['status' => 'suspensa', 'updated_at' => now()]);
        $this->confirmPreapprovalWebhook('req-pause');

        $this->assertDatabaseHas('voucher_redemption_reservations', ['subscription_id' => $subscriptionId, 'status' => 'confirmed']);
        $this->assertSame(1, DB::table('voucher_redemptions')->where('voucher_id', $voucherId)->count());
        $event = DB::table('platform_audit_events')->where('action', 'billing.voucher_redemption_confirmed')->latest('created_at')->first();
        $this->assertNotNull($event);
        $this->assertSame('suspensa', json_decode((string) $event->metadata, true)['voucher_status_at_confirm']);

        [, $otherCompanyId] = $this->customerContext();
        $voucher = DB::table('vouchers')->where('id', $voucherId)->first();
        try {
            app(VoucherManager::class)->reserve($voucher, $otherCompanyId, 'request-after-pause', ['subscription_id' => null]);
            $this->fail('Voucher pausado aceitou uma reserva nova.');
        } catch (HttpException $exception) {
            $this->assertSame(422, $exception->getStatusCode());
        }
        $this->assertSame(0, DB::table('voucher_redemption_reservations')->where('request_key', 'request-after-pause')->count());
    }

    public function test_active_voucher_confirmation_audits_the_active_status(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        $this->voucher($admin, 'ATIVO5A', limit: 5);
        $subscriptionId = $this->checkoutWithVoucher($user, $companyId, 'ATIVO5A');
        $this->confirmPreapprovalWebhook('req-active');

        $this->assertDatabaseHas('voucher_redemption_reservations', ['subscription_id' => $subscriptionId, 'status' => 'confirmed']);
        $event = DB::table('platform_audit_events')->where('action', 'billing.voucher_redemption_confirmed')->latest('created_at')->first();
        $this->assertSame('ativa', json_decode((string) $event->metadata, true)['voucher_status_at_confirm']);
    }

    public function test_reservation_at_the_exact_expiry_instant_is_expired_not_confirmed(): void
    {
        $this->freezeTime();
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [, , $voucherId] = $this->voucher($admin, 'LIMITE5A', limit: 5);
        $subscriptionId = $this->checkoutWithVoucher($user, $companyId, 'LIMITE5A');
        DB::table('voucher_redemption_reservations')->where('subscription_id', $subscriptionId)->update(['expires_at' => now()]);

        $this->confirmPreapprovalWebhook('req-boundary');

        $this->assertDatabaseHas('voucher_redemption_reservations', ['subscription_id' => $subscriptionId, 'status' => 'expired']);
        $this->assertSame(0, DB::table('voucher_redemptions')->where('voucher_id', $voucherId)->count());
        $this->assertFalse(VoucherManager::isLiveReservation((object) ['status' => 'pending', 'expires_at' => now()]));
        $this->assertTrue(VoucherManager::isLiveReservation((object) ['status' => 'pending', 'expires_at' => now()->addSecond()]));
        $this->assertFalse(VoucherManager::isLiveReservation((object) ['status' => 'confirmed', 'expires_at' => now()->addMinute()]));
    }

    public function test_archived_voucher_cannot_be_reactivated_or_paused(): void
    {
        $admin = $this->platformAdmin();
        [, , $voucherId] = $this->voucher($admin, 'ARQUIVADO5A');
        DB::table('vouchers')->where('id', $voucherId)->update(['status' => 'encerrada', 'updated_at' => now()]);

        foreach (['ativa', 'suspensa'] as $status) {
            $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", ['status' => $status])
                ->assertUnprocessable()
                ->assertJsonPath('message', 'Voucher arquivado não pode ser reativado nem pausado.');
            $this->assertSame('encerrada', DB::table('vouchers')->where('id', $voucherId)->value('status'));
        }
    }

    public function test_repeated_failed_voucher_attempts_are_limited_and_the_limit_expires(): void
    {
        $this->isolateVoucherLimiter();
        Config::set('services.vouchers.failed_attempts', 3);
        Config::set('services.vouchers.failed_attempts_decay_seconds', 600);
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        [$product, $plan] = $this->voucher($admin, 'LIMITEVALIDO');
        Http::fake();
        $payload = [
            'product_code' => $product->code, 'items' => $this->planItems(), 'cycle' => 'monthly',
            'selection_mode' => 'plan', 'plan_code' => $plan->code,
        ];
        $checkout = fn (string $code) => $this->actingAs($user)->withSession(['active_company_id' => $companyId])
            ->postJson('/api/subscriptions/checkout', [...$payload, 'voucher_code' => $code.'-'.Str::random(6)]);

        foreach ([1, 2, 3] as $attempt) {
            $checkout('NAOEXISTE')->assertUnprocessable()->assertJsonPath('message', 'Voucher inválido ou indisponível.');
        }
        $checkout('NAOEXISTE')->assertStatus(429)->assertJsonPath('message', VoucherAttemptLimiter::MESSAGE);
        // Bloqueado também para um código válido: o limite vale para a empresa, não para o código.
        $this->actingAs($user)->withSession(['active_company_id' => $companyId])
            ->postJson('/api/subscriptions/checkout', [...$payload, 'voucher_code' => 'LIMITEVALIDO'])
            ->assertStatus(429);
        $this->assertDatabaseCount('billing_checkout_attempts', 0);
        $this->assertDatabaseCount('voucher_redemption_reservations', 0);
        Http::assertNothingSent();
        $window = RateLimiter::availableIn('voucher-failures:company:'.$companyId);
        $this->assertGreaterThan(0, $window);
        $this->assertLessThanOrEqual(600, $window);

        $this->travel(601)->seconds();
        $checkout('NAOEXISTE')->assertUnprocessable()->assertJsonPath('message', 'Voucher inválido ou indisponível.');
    }

    public function test_successful_voucher_lookup_does_not_consume_the_failure_limit(): void
    {
        $this->isolateVoucherLimiter();
        Config::set('services.vouchers.failed_attempts', 1);
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        $this->voucher($admin, 'SUCESSO5A', limit: 5);
        $this->checkoutWithVoucher($user, $companyId, 'SUCESSO5A');

        $this->assertSame(0, RateLimiter::attempts('voucher-failures:company:'.$companyId));
        $this->assertSame(0, RateLimiter::attempts('voucher-failures:user:'.$user->id));
        $this->assertFalse(RateLimiter::tooManyAttempts('voucher-failures:company:'.$companyId, 1));
    }

    public function test_batch_generator_keeps_only_digest_serial_and_hint_and_delivers_codes_once(): void
    {
        $admin = $this->platformAdmin();
        $voucherId = $this->batchVoucher($admin);

        $result = app(VoucherCodeGenerator::class)->generate($voucherId, 3, 'fks', $admin->id);

        $lines = explode("\n", trim($result['csv']));
        $this->assertSame("\u{FEFF}n\u{00BA};código", $lines[0]);
        $this->assertCount(4, $lines);
        $this->assertSame('aguardando_confirmacao', $result['batch']->status);
        $this->assertSame(hash('sha256', $result['csv']), $result['batch']->file_sha256);
        $stored = DB::table('voucher_codes')->where('batch_id', $result['batch']->id)->orderBy('serial')->get();
        $this->assertSame([1, 2, 3], $stored->pluck('serial')->map(fn ($serial) => (int) $serial)->all());
        foreach (array_slice($lines, 1) as $index => $line) {
            [$serial, $code] = explode(';', $line);
            $this->assertSame($index + 1, (int) $serial);
            $this->assertMatchesRegularExpression('/^FKS(-[0-9A-HJKMNP-TV-Z]{4}){5}$/', $code);
            $row = $stored[$index];
            $this->assertSame(hash('sha256', str_replace('-', '', $code)), $row->code_hash);
            $this->assertSame(substr($code, -4), $row->code_hint);
            $this->assertSame('disponivel', $row->status);
            $this->assertStringNotContainsString(str_replace('-', '', $code), json_encode(DB::table('voucher_codes')->get()));
            $this->assertStringNotContainsString($code, json_encode(DB::table('voucher_code_batches')->get()));
        }
    }

    public function test_batch_generator_refuses_bad_quantity_prefix_and_single_code_vouchers(): void
    {
        $admin = $this->platformAdmin();
        $voucherId = $this->batchVoucher($admin);
        foreach ([[0, 'FKS'], [1001, 'FKS'], [1, 'FOKUS'], [1, 'A'], [1, 'ABCDEFG']] as [$quantity, $prefix]) {
            try {
                app(VoucherCodeGenerator::class)->generate($voucherId, $quantity, $prefix, $admin->id);
                $this->fail('Lote inválido aceito: '.$quantity.' '.$prefix);
            } catch (\InvalidArgumentException) {
                $this->assertSame(0, DB::table('voucher_code_batches')->count());
            }
        }
        [, , $singleId] = $this->voucher($admin, 'UNICO5A');
        try {
            app(VoucherCodeGenerator::class)->generate($singleId, 1, 'FKS', $admin->id);
            $this->fail('Voucher de código único recebeu lote.');
        } catch (HttpException $exception) {
            $this->assertSame(422, $exception->getStatusCode());
        }
        $this->assertSame(0, DB::table('voucher_codes')->count());
    }

    public function test_batch_code_is_redeemed_once_and_only_after_activation(): void
    {
        [$user, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        $voucherId = $this->batchVoucher($admin);
        [$batch, $codes] = $this->generatedBatch($voucherId, $admin, 2);
        $product = DB::table('products')->where('code', 'law')->first();
        $manager = app(VoucherManager::class);

        $this->assertVoucherRefused(fn () => $manager->findEligible($codes[0], $product->id, $companyId, $this->moduleCodes(), 'law-advocacia'));
        DB::table('voucher_code_batches')->where('id', $batch->id)->update(['status' => 'ativo', 'activated_at' => now()]);
        foreach (['LOTE5A', '', 'NULL', 'LOTEINTERNO5A'] as $guess) {
            $this->assertVoucherRefused(fn () => $manager->findEligible($guess, $product->id, $companyId, $this->moduleCodes(), 'law-advocacia'));
        }
        $typed = strtolower(str_replace('-', ' ', $codes[0]));
        $this->assertSame($voucherId, $manager->findEligible($typed, $product->id, $companyId, $this->moduleCodes(), 'law-advocacia')->id);

        $subscriptionId = $this->checkoutWithVoucher($user, $companyId, $typed);
        $code = DB::table('voucher_codes')->where('batch_id', $batch->id)->where('serial', 1)->first();
        $this->assertDatabaseHas('voucher_redemption_reservations', ['subscription_id' => $subscriptionId, 'voucher_code_id' => $code->id, 'status' => 'pending']);
        [, $rivalCompanyId] = $this->customerContext();
        $this->assertVoucherRefused(fn () => $manager->findEligible($codes[0], $product->id, $rivalCompanyId, $this->moduleCodes(), 'law-advocacia'));

        $this->confirmPreapprovalWebhook('req-batch');

        $this->assertDatabaseHas('voucher_codes', ['id' => $code->id, 'status' => 'resgatado', 'redeemed_company_id' => $companyId]);
        $redemption = DB::table('voucher_redemptions')->where('subscription_id', $subscriptionId)->first();
        $this->assertSame($code->id, $redemption->voucher_code_id);
        $snapshot = json_decode((string) $redemption->snapshot, true);
        $this->assertSame('FKS-…-'.$code->code_hint, $snapshot['code']);
        $this->assertSame(1, $snapshot['voucher_code_serial']);
        $this->assertStringNotContainsString(str_replace('-', '', $codes[0]), (string) $redemption->snapshot);
        $metadata = json_decode((string) DB::table('platform_audit_events')->where('action', 'billing.voucher_redemption_confirmed')->value('metadata'), true);
        $this->assertSame('ativo', $metadata['batch_status_at_confirm']);
        $this->assertSame('disponivel', $metadata['code_status_at_confirm']);
        $this->assertSame($batch->id, $metadata['voucher_code_batch_id']);

        // Código já resgatado: mesma mensagem genérica para outra empresa.
        $this->assertVoucherRefused(fn () => $manager->findEligible($codes[0], $product->id, $rivalCompanyId, $this->moduleCodes(), 'law-advocacia'));
        // D3: a mesma empresa não usa um segundo código do mesmo lote.
        try {
            $manager->findEligible($codes[1], $product->id, $companyId, $this->moduleCodes(), 'law-advocacia');
            $this->fail('Empresa usou dois códigos do mesmo lote.');
        } catch (HttpException $exception) {
            $this->assertSame('Voucher já atingiu o limite para esta empresa.', $exception->getMessage());
        }
    }

    public function test_paused_or_archived_batch_voucher_refuses_every_code_of_the_batch(): void
    {
        [, $companyId] = $this->customerContext();
        $admin = $this->platformAdmin();
        $voucherId = $this->batchVoucher($admin);
        [$batch, $codes] = $this->generatedBatch($voucherId, $admin, 2);
        DB::table('voucher_code_batches')->where('id', $batch->id)->update(['status' => 'ativo', 'activated_at' => now()]);
        $product = DB::table('products')->where('code', 'law')->first();
        $manager = app(VoucherManager::class);
        $find = fn (string $code) => fn () => $manager->findEligible($code, $product->id, $companyId, $this->moduleCodes(), 'law-advocacia');
        $this->assertSame($voucherId, $find($codes[0])()->id);

        // Pausa pela API do backoffice: nenhum código do lote vale, nem os que ninguém usou.
        $this->actingAs($admin, 'platform')->patchJson('/api/backoffice/vouchers/'.$voucherId, ['status' => 'suspensa'])->assertOk();
        $this->assertDatabaseHas('vouchers', ['id' => $voucherId, 'status' => 'suspensa']);
        foreach ($codes as $code) {
            $this->assertVoucherRefused($find($code));
        }

        // Reativado, o lote volta a valer.
        $this->actingAs($admin, 'platform')->patchJson('/api/backoffice/vouchers/'.$voucherId, ['status' => 'ativa'])->assertOk();
        $this->assertSame($voucherId, $find($codes[1])()->id);

        // Arquivado, o lote não vale mais e o voucher não pode ser reativado.
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers/'.$voucherId.'/archive', ['reason' => 'Campanha encerrada.'])->assertOk();
        $this->assertDatabaseHas('vouchers', ['id' => $voucherId, 'status' => 'encerrada']);
        foreach ($codes as $code) {
            $this->assertVoucherRefused($find($code));
        }
        $this->actingAs($admin, 'platform')->patchJson('/api/backoffice/vouchers/'.$voucherId, ['status' => 'ativa'])->assertUnprocessable();
        $this->assertSame(0, DB::table('voucher_redemption_reservations')->where('voucher_id', $voucherId)->count());
    }

    public function test_single_voucher_code_cannot_use_the_batch_format(): void
    {
        $admin = $this->platformAdmin();
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', [
            'code' => 'FKS0123456789ABCDEFGHJK', 'discount_type' => 'percentage', 'discount_value' => 10,
        ])->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->assertSame(0, DB::table('vouchers')->where('code', 'FKS0123456789ABCDEFGHJK')->count());
    }

    public function test_batch_migration_refuses_to_roll_back_over_generated_codes(): void
    {
        $admin = $this->platformAdmin();
        $voucherId = $this->batchVoucher($admin);
        $this->generatedBatch($voucherId, $admin, 1);
        $migration = require database_path('migrations/2026_12_15_000001_add_voucher_code_batches.php');

        try {
            $migration->down();
            $this->fail('A reversão apagaria códigos gerados.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('Corrija para frente', $exception->getMessage());
        }
        $this->assertSame(1, DB::table('voucher_codes')->count());
    }

    private function batchVoucher(PlatformAdmin $admin): string
    {
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();
        $voucherId = PrefixedUlid::make('VCH');
        DB::table('vouchers')->insert([
            'id' => $voucherId, 'code' => 'LOTEINTERNO5A', 'code_mode' => 'batch', 'name' => 'LOTE5A',
            'discount_type' => 'commercial_credit', 'discount_value' => 500, 'product_id' => $product->id, 'plan_id' => $plan->id,
            'base_amount' => 64.70, 'benefit_duration' => 'm1', 'redemption_limit' => null, 'redemption_limit_per_company' => 1,
            'starts_at' => now()->subDay(), 'ends_at' => now()->addMonth(), 'status' => 'ativa',
            'created_by_platform_admin_id' => $admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $voucherId;
    }

    /** @return array{0: object, 1: list<string>} */
    private function generatedBatch(string $voucherId, PlatformAdmin $admin, int $quantity): array
    {
        $result = app(VoucherCodeGenerator::class)->generate($voucherId, $quantity, 'FKS', $admin->id);
        $codes = array_map(fn (string $line) => explode(';', $line)[1], array_slice(explode("\n", trim($result['csv'])), 1));

        return [$result['batch'], $codes];
    }

    private function assertVoucherRefused(\Closure $lookup): void
    {
        try {
            $lookup();
            $this->fail('Voucher aceito quando devia ser recusado.');
        } catch (HttpException $exception) {
            $this->assertSame(422, $exception->getStatusCode());
            $this->assertSame('Voucher inválido ou indisponível.', $exception->getMessage());
        }
    }

    private function checkoutWithVoucher(User $user, string $companyId, string $code): string
    {
        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response(['id' => 'preapproval-test', 'init_point' => 'https://mercadopago.test/checkout'], 201),
            'https://api.mercadopago.com/preapproval/preapproval-test' => Http::response(['status' => 'authorized'], 200),
        ]);
        $response = $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => 'law',
            'items' => [
                ['module_code' => 'processos-advocacia', 'quantity' => 1],
                ['module_code' => 'contatos-advocacia', 'quantity' => 1],
                ['module_code' => 'tarefas-advocacia', 'quantity' => 1],
            ],
            'cycle' => 'monthly',
            'selection_mode' => 'plan',
            'plan_code' => 'law-advocacia',
            'voucher_code' => $code,
        ])->assertCreated();
        $subscriptionId = $response->json('subscription_id');
        $this->assertDatabaseHas('voucher_redemption_reservations', ['subscription_id' => $subscriptionId, 'status' => 'pending']);

        return $subscriptionId;
    }

    private function confirmPreapprovalWebhook(string $requestId): void
    {
        $timestamp = (string) now()->timestamp;
        $signature = 'ts='.$timestamp.',v1='.hash_hmac('sha256', 'id:preapproval-test;request-id:'.$requestId.';ts:'.$timestamp.';', 'test-secret');
        $this->withHeaders(['x-signature' => $signature, 'x-request-id' => $requestId])
            ->postJson('/api/webhooks/mercado-pago?data.id=preapproval-test', ['type' => 'preapproval'])
            ->assertOk();
    }

    private function voucher(PlatformAdmin $admin, string $code, int $limit = 10): array
    {
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();
        $voucherId = PrefixedUlid::make('VCH');
        DB::table('vouchers')->insert([
            'id' => $voucherId,
            'code' => $code,
            'name' => $code,
            'discount_type' => 'commercial_credit',
            'discount_value' => 500,
            'product_id' => $product->id,
            'plan_id' => $plan->id,
            'base_amount' => 64.70,
            'benefit_duration' => 'm1',
            'redemption_limit' => $limit,
            'redemption_limit_per_company' => 1,
            'starts_at' => now()->subDay(),
            'ends_at' => now()->addMonth(),
            'status' => 'ativa',
            'created_by_platform_admin_id' => $admin->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return [$product, $plan, $voucherId];
    }

    private function planItems(): array
    {
        return [
            ['module_code' => 'processos-advocacia', 'quantity' => 1],
            ['module_code' => 'contatos-advocacia', 'quantity' => 1],
            ['module_code' => 'tarefas-advocacia', 'quantity' => 1],
        ];
    }

    private function moduleCodes(): array
    {
        return array_column($this->planItems(), 'module_code');
    }
}
