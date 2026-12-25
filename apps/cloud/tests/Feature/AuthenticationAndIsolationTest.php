<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Hashing\HashManager;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class AuthenticationAndIsolationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('', 200)]);
    }

    public function test_company_registration_rejects_invalid_cpf(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration(['cpf' => '111.111.111-11']))
            ->assertUnprocessable()->assertJsonValidationErrors('cpf');
    }

    public function test_registration_creates_company_user_and_single_admin(): void
    {
        $response = $this->postJson('/api/auth/register-company', $this->registration());
        $response->assertCreated()->assertJsonPath('message', 'Cadastro criado. Confirme seu e-mail antes de escolher a assinatura.');
        $this->assertDatabaseCount('companies', 1);
        $this->assertDatabaseCount('users', 1);
        $this->assertDatabaseHas('company_memberships', ['status' => 'ativo']);
        $this->assertDatabaseHas('legal_acceptances', ['document_type' => 'terms', 'document_version' => '2.0']);
        $this->assertDatabaseHas('legal_acceptances', ['document_type' => 'privacy', 'document_version' => '2.0']);
    }

    public function test_registration_requires_explicit_legal_manifestations(): void
    {
        $payload = $this->registration();
        unset($payload['terms'], $payload['privacy']);
        $this->postJson('/api/auth/register-company', $payload)
            ->assertUnprocessable()->assertJsonValidationErrors(['terms', 'privacy']);
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('companies', 0);
        $this->assertDatabaseCount('legal_acceptances', 0);
    }

    public function test_registration_rejects_outdated_legal_document_versions(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration(['terms_version' => '1.0', 'privacy_version' => '1.0']))
            ->assertUnprocessable()->assertJsonValidationErrors(['terms_version', 'privacy_version']);
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('companies', 0);
        $this->assertDatabaseCount('legal_acceptances', 0);
    }

    public function test_law_offer_intent_is_preserved_in_email_verification_token(): void
    {
        $offer = [
            'selection_mode' => 'modules', 'cycle' => 'annual', 'quote_version' => 7,
            'items' => [['module_code' => 'contatos-advocacia', 'quantity' => 1, 'personalizations' => [['type_code' => 'contatos_cadastrados', 'tier_value' => 5000]]]],
        ];
        $this->postJson('/api/auth/register-company', $this->registration([
            'return_to' => '/contratar/fokus-law', 'offer_intent' => $offer,
        ]))->assertCreated();

        $tokenPayload = json_decode((string) DB::table('security_tokens')->where('purpose', 'email_verification')->latest('created_at')->value('payload'), true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame('/contratar/fokus-law', $tokenPayload['return_to']);
        $this->assertEquals($offer, $tokenPayload['offer_intent']);
        $this->assertArrayNotHasKey('amount', $tokenPayload['offer_intent']);
    }

    public function test_existing_company_document_is_not_duplicated(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $this->postJson('/api/auth/register-company', $this->registration(['cpf' => '11144477735', 'email' => 'outro@example.test']))
            ->assertConflict();
    }

    public function test_login_blocks_after_five_failed_attempts(): void
    {
        $user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Teste', 'cpf' => '11144477735',
            'email' => 'pessoa@example.test', 'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson('/api/auth/login', ['cpf' => $user->cpf, 'password' => 'senha-errada'])->assertUnprocessable();
        }
        $this->assertDatabaseHas('users', ['id' => $user->id, 'status' => 'bloqueada']);
    }

    public function test_company_admin_can_log_in_with_a_cnpj(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $user = User::where('cpf', '11144477735')->firstOrFail();
        $user->forceFill(['email_verified_at' => now(), 'status' => 'ativa'])->save();
        DB::table('companies')->update(['status' => 'ativa']);

        $this->postJson('/api/auth/login', [
            'document' => '11.222.333/0001-81',
            'password' => 'SenhaSegura!2026',
        ])->assertOk()->assertJsonPath('user.id', $user->id)->assertJsonPath('active_company_id', DB::table('companies')->value('id'))
            ->assertJsonPath('oidc_pending', false)->assertJsonStructure(['systems']);
    }

    public function test_login_lists_fokus_law_only_after_the_password_and_keeps_the_public_name(): void
    {
        config(['services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback']);
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $user = User::where('email', 'admin@example.test')->firstOrFail();
        $companyId = DB::table('companies')->value('id');
        DB::table('users')->where('id', $user->id)->update(['status' => 'ativa', 'email_verified_at' => now()]);
        DB::table('companies')->where('id', $companyId)->update(['status' => 'ativa']);
        $subscriptionId = $this->lawSubscription($user, $companyId);
        DB::table('law_units')->insert(['id' => PrefixedUlid::make('LUN'), 'company_id' => $companyId, 'name' => 'Unidade Teste', 'status' => 'ativo',
            'law_organization_id' => 'org-teste', 'law_unit_id' => 'unidade-teste', 'created_by' => $user->id, 'created_at' => now(), 'updated_at' => now()]);

        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaErrada!2026'])
            ->assertStatus(422)->assertExactJson(['message' => 'CPF/CNPJ ou senha inválidos.']);
        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertOk()
            ->assertJsonPath('active_company_id', $companyId)
            ->assertJsonPath('systems', [['code' => 'law', 'name' => 'Fokus Law', 'url' => 'https://law.example.test/auth/login']]);
        DB::table('subscriptions')->where('id', $subscriptionId)->update(['public_name' => 'Empresa Alpha']);
        $this->actingAs($user)->getJson('/api/auth/me')->assertOk()->assertJsonPath('companies.0.name', 'Empresa Alpha')->assertJsonPath('companies.0.legal_name', 'Empresa Teste Ltda');
    }

    public function test_pre_login_lookup_and_legacy_email_login_routes_no_longer_exist(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        // O cadastro já autentica quem cadastrou; as tentativas abaixo partem de visitante.
        Auth::guard('web')->logout();
        DB::table('users')->update(['status' => 'ativa', 'email_verified_at' => now()]);
        DB::table('companies')->update(['status' => 'ativa']);
        $missing = $this->postJson('/api/auth/rota-inexistente', ['email' => 'admin@example.test']);
        $missing->assertNotFound();

        foreach (['law-context', 'lead-context', 'law-login', 'lead-login'] as $route) {
            foreach (['admin@example.test', 'nao-existe@example.test'] as $email) {
                $response = $this->postJson('/api/auth/'.$route, ['email' => $email, 'password' => 'SenhaSegura!2026', 'company_id' => 'EMP', 'profile' => 'admin']);
                $response->assertNotFound()->assertDontSee('Administrador Teste')->assertDontSee('admin@example.test')->assertDontSee('Empresa Teste');
                // Mesmo texto de qualquer rota desconhecida, mudando apenas o caminho citado.
                $this->assertSame(str_replace('rota-inexistente', $route, $missing->json('message')), $response->json('message'), $route);
            }
        }
        $this->assertGuest();
    }

    public function test_login_failure_is_identical_and_always_checks_a_password(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        // O cadastro já autentica quem cadastrou; as tentativas abaixo partem de visitante.
        Auth::guard('web')->logout();
        $user = User::where('cpf', '11144477735')->firstOrFail();
        $user->forceFill(['status' => 'ativa', 'email_verified_at' => now()])->save();
        DB::table('companies')->update(['status' => 'ativa']);
        $expected = ['message' => 'CPF/CNPJ ou senha inválidos.'];
        $attempts = [
            'CPF sem conta' => [['document' => '529.982.247-25', 'password' => 'SenhaSegura!2026'], null],
            'CNPJ sem empresa' => [['document' => '98.765.432/0001-98', 'password' => 'SenhaSegura!2026'], null],
            'senha errada' => [['document' => '111.444.777-35', 'password' => 'SenhaErrada!2026'], null],
            'conta desativada' => [['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'], ['status' => 'desativada']],
            'conta bloqueada' => [['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'], ['status' => 'bloqueada', 'locked_until' => now()->addMinutes(30)]],
        ];

        // Gerenciador de hash real que apenas conta as conferências de senha.
        $hasher = new class($this->app) extends HashManager
        {
            public int $checks = 0;

            public function check($value, $hashedValue, array $options = []): bool
            {
                $this->checks++;

                return parent::check($value, $hashedValue, $options);
            }
        };
        Hash::swap($hasher);

        foreach ($attempts as $case => [$payload, $state]) {
            $user->forceFill(['status' => 'ativa', 'locked_until' => null, 'failed_login_attempts' => 0, 'login_attempt_window_started_at' => null])->save();
            if ($state) {
                $user->forceFill($state)->save();
            }
            $hasher->checks = 0;

            $this->postJson('/api/auth/login', $payload)->assertStatus(422)->assertExactJson($expected);
            $this->assertSame(1, $hasher->checks, "O login deve conferir uma senha mesmo no caso: {$case}.");
        }
        $this->assertGuest();
    }

    public function test_failed_logins_during_a_lockout_do_not_renew_it(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        // O cadastro já autentica quem cadastrou; as tentativas abaixo partem de visitante.
        Auth::guard('web')->logout();
        $user = User::where('cpf', '11144477735')->firstOrFail();
        $user->forceFill(['status' => 'ativa', 'email_verified_at' => now()])->save();
        DB::table('companies')->update(['status' => 'ativa']);
        $expected = ['message' => 'CPF/CNPJ ou senha inválidos.'];
        // Poucas requisições de propósito: a rota limita a 5 por minuto por IP.
        $user->forceFill(['failed_login_attempts' => 4, 'login_attempt_window_started_at' => now(), 'locked_until' => null])->save();

        // A quinta falha bloqueia por 30 minutos.
        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaErrada!2026'])
            ->assertStatus(422)->assertExactJson($expected);
        $locked = $user->fresh();
        $this->assertSame(5, $locked->failed_login_attempts);
        $this->assertTrue($locked->locked_until->isFuture());
        $lockedUntil = $locked->locked_until->copy();

        // Dez minutos depois, outra tentativa errada não soma falha nem estende o bloqueio, e a resposta é a mesma.
        $this->travel(10)->minutes();
        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaErrada!2026'])
            ->assertStatus(422)->assertExactJson($expected);
        $during = $user->fresh();
        $this->assertSame(5, $during->failed_login_attempts);
        $this->assertTrue($lockedUntil->equalTo($during->locked_until), 'O bloqueio não pode ser renovado por tentativas durante ele.');

        // A senha correta durante o bloqueio também recebe a mesma resposta, sem renovar o bloqueio.
        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertStatus(422)->assertExactJson($expected);
        $this->assertGuest();
        $stillLocked = $user->fresh();
        $this->assertSame(5, $stillLocked->failed_login_attempts);
        $this->assertTrue($lockedUntil->equalTo($stillLocked->locked_until), 'O bloqueio não pode ser renovado pela senha correta durante ele.');

        // Todas as falhas, inclusive as do período bloqueado, continuam auditadas.
        $this->assertSame(3, DB::table('platform_audit_events')->where('action', 'customer.login_failed')->where('entity_id', $user->id)->count());

        // Passados os 30 minutos da quinta falha, a senha correta entra e zera o contador.
        $this->travel(21)->minutes();
        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])->assertOk();
        $after = $user->fresh();
        $this->assertSame(0, $after->failed_login_attempts);
        $this->assertNull($after->locked_until);
    }

    public function test_login_lists_fokus_lead_for_an_active_lead_subscription_and_opens_the_workspace(): void
    {
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $user = User::where('email', 'admin@example.test')->firstOrFail();
        $companyId = DB::table('companies')->value('id');
        DB::table('users')->where('id', $user->id)->update(['status' => 'ativa', 'email_verified_at' => now()]);
        DB::table('companies')->where('id', $companyId)->update(['status' => 'ativa']);
        $product = DB::table('products')->where('code', 'lead')->firstOrFail();
        DB::table('subscriptions')->insert([
            'id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'ativa',
            'open_company_product' => $companyId.'-'.$product->id, 'version' => 1, 'billing_cycle' => 'monthly',
            'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'provider_subscription_id' => 'lead-login-test',
            'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertOk()->assertJsonPath('systems', [['code' => 'lead', 'name' => 'Fokus Lead', 'url' => '/portal/fokus-lead']]);

        $this->get('/portal/fokus-lead')->assertOk()->assertViewIs('portal.fokus-lead')->assertSee('Bem-vindo ao Fokus Lead')->assertSee('data-initial-page="dashboard"', false);
    }

    /** 24/12/2026: em produção, sem o endereço do módulo novo, quem assina os dois sistemas só via o Lead e caía nele. */
    public function test_login_lists_both_systems_when_the_new_law_module_has_no_address(): void
    {
        config(['services.fokus_oidc.redirect_uri' => null]);
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $user = User::where('email', 'admin@example.test')->firstOrFail();
        $companyId = DB::table('companies')->value('id');
        DB::table('users')->where('id', $user->id)->update(['status' => 'ativa', 'email_verified_at' => now()]);
        DB::table('companies')->where('id', $companyId)->update(['status' => 'ativa']);
        $this->lawSubscription($user, $companyId);
        $lead = DB::table('products')->where('code', 'lead')->firstOrFail();
        DB::table('subscriptions')->insert([
            'id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $lead->id, 'status' => 'ativa',
            'open_company_product' => $companyId.'-'.$lead->id, 'version' => 1, 'billing_cycle' => 'monthly',
            'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'provider_subscription_id' => 'lead-e-law-test',
            'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertOk()->assertJsonPath('active_company_id', $companyId)->assertJsonPath('systems', [
                ['code' => 'law', 'name' => 'Fokus Law', 'url' => '/portal/fokus-law'],
                ['code' => 'lead', 'name' => 'Fokus Lead', 'url' => '/portal/fokus-lead'],
            ]);
        $this->get('/portal/fokus-law')->assertOk()->assertViewIs('portal.fokus-law');
        $this->get('/portal/fokus-lead')->assertOk()->assertViewIs('portal.fokus-lead');
    }

    public function test_lead_workspace_requires_authentication(): void
    {
        $this->get('/portal/fokus-lead')->assertRedirect('/?acesso=cliente');
    }

    public function test_login_lists_no_system_without_a_usable_subscription(): void
    {
        config(['services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback']);
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $user = User::where('email', 'admin@example.test')->firstOrFail();
        $companyId = DB::table('companies')->value('id');
        DB::table('users')->where('id', $user->id)->update(['status' => 'ativa']);
        DB::table('companies')->where('id', $companyId)->update(['status' => 'ativa']);

        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertOk()->assertJsonCount(0, 'systems');
    }

    public function test_login_accepts_the_fokus_law_product_code(): void
    {
        config(['services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback']);
        $this->postJson('/api/auth/register-company', $this->registration())->assertCreated();
        $user = User::where('email', 'admin@example.test')->firstOrFail();
        $companyId = DB::table('companies')->value('id');
        DB::table('users')->where('id', $user->id)->update(['status' => 'ativa', 'email_verified_at' => now()]);
        DB::table('companies')->where('id', $companyId)->update(['status' => 'ativa']);
        DB::table('products')->where('code', 'law')->update(['code' => 'fokus-law']);
        $this->lawSubscription($user, $companyId);

        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertOk()->assertJsonPath('systems.0.code', 'law')->assertJsonPath('active_company_id', $companyId);
    }

    public function test_user_cannot_select_another_company_without_membership(): void
    {
        $user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Teste', 'cpf' => '11144477735',
            'email' => 'pessoa@example.test', 'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $companyId = PrefixedUlid::make('EMP');
        DB::table('companies')->insert(['id' => $companyId, 'document_type' => 'cnpj', 'document_number' => '11222333000181', 'legal_name' => 'Outra Empresa', 'status' => 'ativa', 'version' => 1, 'created_at' => now(), 'updated_at' => now()]);
        $this->actingAs($user)->postJson('/api/auth/select-company', ['company_id' => $companyId])->assertForbidden();
    }

    private function lawSubscription(User $user, string $companyId): string
    {
        $product = DB::table('products')->whereIn('code', ['law', 'fokus-law'])->firstOrFail();
        $module = DB::table('modules as module')->join('module_segments as segment', 'segment.module_id', '=', 'module.id')->where('module.product_id', $product->id)->where('segment.segment_code', 'advocacia')->firstOrFail(['module.*']);
        $subscriptionId = PrefixedUlid::make('ASS');
        DB::table('subscriptions')->insert([
            'id' => $subscriptionId, 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'ativa',
            'open_company_product' => $companyId.'-'.$product->id, 'version' => 1, 'billing_cycle' => 'monthly',
            'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'provider_subscription_id' => 'login-systems-test',
            'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('subscription_items')->insert([
            'id' => PrefixedUlid::make('ITM'), 'company_id' => $companyId, 'subscription_id' => $subscriptionId, 'module_id' => $module->id,
            'name_snapshot' => $module->name, 'quantity' => 1, 'unit_price_snapshot' => $module->monthly_price,
            'conditions_snapshot' => json_encode(['segment_code' => 'advocacia']), 'version' => 1,
            'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $subscriptionId;
    }

    private function registration(array $overrides = []): array
    {
        return array_merge([
            'document_type' => 'cnpj', 'document_number' => '11.222.333/0001-81', 'legal_name' => 'Empresa Teste Ltda',
            'name' => 'Administrador Teste', 'cpf' => '11144477735', 'email' => 'admin@example.test',
            'password' => 'SenhaSegura!2026', 'terms' => true, 'privacy' => true, 'terms_version' => '2.0', 'privacy_version' => '2.0',
        ], $overrides);
    }
}
