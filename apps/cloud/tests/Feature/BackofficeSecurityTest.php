<?php

namespace Tests\Feature;

use App\Http\Middleware\SecurityResponseHeaders;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class BackofficeSecurityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
    }

    public function test_backoffice_pages_forbid_inline_and_third_party_script(): void
    {
        foreach (['/backoffice/ativar', '/backoffice/confirmar-email', '/backoffice/redefinir-autenticador', '/backoffice/painel'] as $path) {
            $policy = (string) $this->get($path)->headers->get('Content-Security-Policy');
            $this->assertSame(SecurityResponseHeaders::BACKOFFICE_CSP, $policy, $path);
            $this->assertStringContainsString("script-src 'self';", $policy, $path);
            $this->assertStringNotContainsString('googletagmanager', $policy, $path);
        }

        $public = (string) $this->get('/')->headers->get('Content-Security-Policy');
        $this->assertSame(SecurityResponseHeaders::CSP, $public);

        // Em produção o nginx troca a CSP do Laravel pela dele: as duas precisam ser iguais.
        $nginx = (string) file_get_contents(base_path('deploy/cloudpanel-legacy-redirects.conf'));
        $this->assertStringContainsString('~^/backoffice(/|$) "'.SecurityResponseHeaders::BACKOFFICE_CSP.'";', $nginx);
        $this->assertStringContainsString('default "'.SecurityResponseHeaders::CSP.'";', $nginx);
        $this->assertSame(2, substr_count($nginx, 'add_header Content-Security-Policy $fokus_content_security_policy always;'));
        $this->assertStringNotContainsString('add_header Content-Security-Policy "', $nginx);
    }

    public function test_backoffice_markup_has_no_inline_script(): void
    {
        $files = array_merge(glob(public_path('backoffice/*.html')), glob(public_path('backoffice/pages/*.html')));
        $this->assertGreaterThan(15, count($files));

        foreach ($files as $file) {
            $html = (string) file_get_contents($file);
            $name = basename($file);
            $this->assertDoesNotMatchRegularExpression('/<script\b(?![^>]*\bsrc=)[^>]*>/i', $html, "{$name}: script inline");
            $this->assertDoesNotMatchRegularExpression('/\son[a-z]+\s*=\s*["\']/i', $html, "{$name}: manipulador de evento inline");
            $this->assertStringNotContainsString('javascript:', $html, $name);
        }
    }

    public function test_customer_session_cannot_access_backoffice(): void
    {
        $this->getJson('/api/backoffice/dashboard')->assertUnauthorized();
    }

    public function test_header_alerts_skip_revenue_and_dashboard_audit(): void
    {
        $this->getJson('/api/backoffice/alerts')->assertUnauthorized();
        $admin = $this->admin();

        // O topo só precisa dos avisos: sem receita, sem métricas e sem registrar uma visita ao painel (REI-793).
        $response = $this->actingAs($admin, 'platform')->getJson('/api/backoffice/alerts')->assertOk();
        $this->assertSame(['alerts'], array_keys($response->json()));
        $this->assertIsArray($response->json('alerts'));
        $this->assertSame(0, DB::table('platform_audit_events')->where('action', 'backoffice.dashboard_viewed')->count());

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/auth/me')
            ->assertOk()
            ->assertJsonPath('admin.role', 'superadministrador')
            ->assertJsonPath('admin.role_name', PlatformRole::where('code', 'superadministrador')->value('name'));
    }

    public function test_unauthenticated_browser_never_receives_backoffice_shell(): void
    {
        $this->get('/backoffice/')->assertRedirect('/?acesso=administrativo');
        $this->get('/backoffice/index.html')->assertRedirect('/?acesso=administrativo');
    }

    public function test_authenticated_platform_admin_can_receive_backoffice_shell(): void
    {
        $this->actingAs($this->admin(), 'platform');

        foreach (['/backoffice/', '/backoffice/index.html', '/backoffice/empresas'] as $uri) {
            $response = $this->get($uri)->assertOk();
            // O shell sempre é revalidado: um shell antigo carregaria JS antigo com HTML novo.
            $this->assertStringContainsString('no-cache', (string) $response->headers->get('Cache-Control'));
        }
    }

    public function test_backoffice_login_requires_totp_after_password(): void
    {
        $admin = $this->admin();
        $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])
            ->assertOk()->assertJsonPath('mfa_required', true)->assertJsonPath('mfa_method', 'enroll');
        Mail::assertNothingSent();
    }

    public function test_backoffice_access_uses_the_home_platform_card(): void
    {
        $this->get('/acesso')->assertRedirect('/?acesso=cliente');
        $this->get('/')->assertOk();
        $this->assertStringContainsString(
            'data-platform-access-card',
            file_get_contents(base_path('public/index.html'))
        );
        $this->get('/backoffice/acesso')->assertNotFound();
    }

    public function test_usage_integration_requires_shared_secret(): void
    {
        $this->postJson('/api/integrations/usage', [])->assertUnauthorized();
    }

    public function test_superadmin_can_create_a_voucher(): void
    {
        $admin = $this->admin();
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', ['code' => 'BEMVINDO10', 'discount_type' => 'percentage', 'discount_value' => 10])
            ->assertCreated();
        $this->assertDatabaseHas('vouchers', ['code' => 'BEMVINDO10']);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.voucher_created']);
    }

    public function test_superadmin_can_create_a_complete_plan_voucher(): void
    {
        $admin = $this->admin();
        $catalog = $this->actingAs($admin, 'platform')->getJson('/api/backoffice/catalog')
            ->assertOk()
            ->json('products');

        $product = collect($catalog)->firstWhere('code', 'law');
        $plan = collect($product['plans'])->firstWhere('code', 'law-cartorio-criminal');

        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', [
            'name' => 'Campanha anual FokusLaw',
            'code' => 'LAW20',
            'discount_type' => 'percentage',
            'discount_value' => 20,
            'product_id' => $product['id'],
            'plan_id' => $plan['id'],
            'base_amount' => $plan['monthly_amount'],
            'benefit_duration' => 'm3',
            'redemption_limit' => 100,
            'redemption_limit_per_company' => 1,
            'starts_at' => now()->toDateString(),
            'ends_at' => now()->addMonths(3)->toDateString(),
            'status' => 'ativa',
            'origin' => 'Lançamento',
            'notes' => 'Voucher promocional inicial.',
        ])->assertCreated();

        $this->assertDatabaseHas('vouchers', [
            'code' => 'LAW20',
            'name' => 'Campanha anual FokusLaw',
            'plan_id' => $plan['id'],
            'benefit_duration' => 'm3',
            'origin' => 'Lançamento',
        ]);
    }

    public function test_free_voucher_requires_duration_and_legacy_voucher_can_be_repaired(): void
    {
        $admin = $this->admin();
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();
        $basePayload = [
            'code' => 'FREEWITHOUTDURATION',
            'discount_type' => 'trial_free',
            'discount_value' => 100,
            'product_id' => $product->id,
            'plan_id' => $plan->id,
        ];

        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', $basePayload)
            ->assertUnprocessable()->assertJsonValidationErrors('benefit_duration');

        $legacyId = PrefixedUlid::make('VCH');
        DB::table('vouchers')->insert([
            ...$basePayload,
            'id' => $legacyId,
            'code' => 'LEGACYFREE',
            'status' => 'ativa',
            'created_by_platform_admin_id' => $admin->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$legacyId}", ['name' => 'Voucher sem duração'])
            ->assertUnprocessable()->assertJsonPath('message', 'Voucher de assinatura gratuita precisa ter uma duração definida.');

        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$legacyId}", ['benefit_duration' => 'm1'])
            ->assertOk();
        $this->assertDatabaseHas('vouchers', ['id' => $legacyId, 'benefit_duration' => 'm1']);
    }

    public function test_commercial_credit_is_capped_and_voucher_can_be_edited_before_first_redemption(): void
    {
        $admin = $this->admin();
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();

        $voucherId = $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', [
            'name' => 'Crédito de implantação',
            'discount_type' => 'commercial_credit',
            'discount_value' => 500,
            'product_id' => $product->id,
            'plan_id' => $plan->id,
            'benefit_duration' => 'm1',
            'redemption_limit' => 10,
            'redemption_limit_per_company' => 1,
            'starts_at' => now()->toDateString(),
            'ends_at' => now()->addMonth()->toDateString(),
        ])->assertCreated()->json('id');

        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", [
            'name' => 'Crédito atualizado',
            'discount_value' => 300,
        ])->assertOk();
        $this->assertDatabaseHas('vouchers', ['id' => $voucherId, 'name' => 'Crédito atualizado', 'discount_value' => 300]);
    }

    public function test_voucher_update_rejects_empty_body_and_keeps_percentage_voucher_without_plan(): void
    {
        $admin = $this->admin();
        $voucherId = $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', ['code' => 'SEMPLANO15', 'discount_type' => 'percentage', 'discount_value' => 15])
            ->assertCreated()->json('id');

        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", [])
            ->assertUnprocessable()->assertJsonPath('message', 'Informe ao menos um campo do voucher para atualizar.');
        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", ['name' => 'Percentual geral', 'discount_value' => 20])
            ->assertOk();
        $this->assertDatabaseHas('vouchers', ['id' => $voucherId, 'name' => 'Percentual geral', 'discount_value' => 20, 'plan_id' => null, 'base_amount' => null]);
        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", ['status' => 'suspensa'])->assertOk();
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.voucher_paused', 'entity_id' => $voucherId]);
    }

    public function test_final_voucher_actions_require_superadmin_permission(): void
    {
        $commercial = PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'),
            'name' => 'Comercial',
            'email' => 'comercial-'.PlatformAdmin::count().'@example.test',
            'password' => Hash::make('SenhaInterna!2026'),
            'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', 'administrador_comercial')->value('id'),
            'email_verified_at' => now(),
        ]);
        $voucherId = $this->actingAs($this->admin(), 'platform')->postJson('/api/backoffice/vouchers', [
            'code' => 'FINALTEST',
            'discount_type' => 'percentage',
            'discount_value' => 10,
        ])->assertCreated()->json('id');

        $this->actingAs($commercial, 'platform')->postJson("/api/backoffice/vouchers/{$voucherId}/archive", ['reason' => 'Não permitido.'])->assertForbidden();
        $this->actingAs($commercial, 'platform')->deleteJson("/api/backoffice/vouchers/{$voucherId}", ['reason' => 'Não permitido.'])->assertForbidden();

        // Pausar e reativar também cabem só ao superadministrador (REI-794); editar segue liberado.
        foreach (['suspensa', 'ativa'] as $status) {
            $this->actingAs($commercial, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", ['status' => $status])
                ->assertForbidden()
                ->assertJsonPath('message', 'Somente o superadministrador pode pausar, reativar, arquivar ou excluir vouchers.');
        }
        $this->actingAs($commercial, 'platform')->patchJson("/api/backoffice/vouchers/{$voucherId}", ['name' => 'Editado pelo comercial'])->assertOk();
        $this->assertDatabaseHas('vouchers', ['id' => $voucherId, 'status' => 'ativa', 'name' => 'Editado pelo comercial']);
        $this->assertDatabaseMissing('platform_audit_events', ['action' => 'backoffice.voucher_paused', 'entity_id' => $voucherId]);
    }

    public function test_vouchers_paginate_and_filter_beyond_the_first_hundred(): void
    {
        $admin = $this->admin();
        for ($i = 0; $i < 105; $i++) {
            DB::table('vouchers')->insert([
                'id' => PrefixedUlid::make('VCH'), 'code' => sprintf('TEST%03d', $i),
                'discount_type' => 'percentage', 'discount_value' => 10, 'status' => 'ativa',
                'created_by_platform_admin_id' => $admin->id, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/vouchers')->assertOk()->assertHeader('Deprecation', 'true')->assertJsonCount(100);
        $this->getJson('/api/backoffice/vouchers?paginate=1&per_page=20&page=6')
            ->assertOk()->assertJsonPath('meta.total', 105)->assertJsonCount(5, 'data');
        $this->getJson('/api/backoffice/vouchers?paginate=1&search=TEST000')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.code', 'TEST000');
    }

    public function test_access_audit_filters_before_paginating_all_events(): void
    {
        $admin = $this->admin();
        $oldId = PrefixedUlid::make('PAE');
        DB::table('platform_audit_events')->insert([
            'id' => $oldId, 'action' => 'backoffice.login_failed', 'actor_type' => 'platform_admin', 'reason' => 'Teste sintético',
            'metadata' => json_encode(['status' => 'failed']), 'created_at' => now()->subDay(), 'expires_at' => now()->addDay(),
        ]);
        $rows = [];
        for ($i = 0; $i < 2001; $i++) {
            $rows[] = ['id' => PrefixedUlid::make('PAE'), 'action' => 'backoffice.login_succeeded',
                'actor_type' => 'platform_admin', 'reason' => 'Teste sintético', 'metadata' => json_encode(['status' => 'success']),
                'created_at' => now(), 'expires_at' => now()->addDay()];
        }
        foreach (array_chunk($rows, 100) as $chunk) {
            DB::table('platform_audit_events')->insert($chunk);
        }
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/audit/access-control?status=failed')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $oldId);
    }

    private function admin(): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus', 'email' => 'interno@example.test', 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', 'superadministrador')->value('id'), 'email_verified_at' => now()]);
    }
}
