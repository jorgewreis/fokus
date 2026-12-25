<?php

namespace Tests\Feature;

use App\Http\Middleware\EnforcePlatformSessionGeneration;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PlatformAudit;
use App\Services\PlatformSecurity;
use App\Services\PrefixedUlid;
use App\Support\Totp;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class PlatformSecurityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
    }

    public function test_customer_session_cannot_access_the_backoffice(): void
    {
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Cliente', 'cpf' => '12345678901', 'email' => 'cliente@example.test', 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);
        $this->actingAs($customer)->getJson('/api/backoffice/dashboard')->assertUnauthorized();
    }

    public function test_platform_admin_is_never_authenticated_as_a_portal_user(): void
    {
        $admin = $this->admin();
        $this->actingAs($admin, 'platform');
        $this->assertGuest('web');
        $this->assertAuthenticatedAs($admin, 'platform');
    }

    public function test_platform_logout_ends_the_admin_session_and_blocks_backoffice_access(): void
    {
        $admin = $this->admin();
        $this->actingAs($admin, 'platform');

        $this->postJson('/api/backoffice/auth/logout')->assertNoContent();
        $this->assertGuest('platform');
        $this->getJson('/api/backoffice/auth/me')->assertUnauthorized();
        $this->getJson('/api/backoffice/dashboard')->assertUnauthorized();
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.logout', 'platform_admin_id' => $admin->id]);
    }

    public function test_platform_login_requires_mfa_before_the_final_session(): void
    {
        $admin = $this->admin();
        $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])->assertOk()->assertJsonPath('mfa_required', true)->assertJsonPath('mfa_method', 'enroll');
        $this->assertGuest('platform');
    }

    public function test_platform_device_cookie_follows_the_session_parent_domain(): void
    {
        config()->set('session.domain', '.fokuscloud.com.br');
        config()->set('session.path', '/');
        config()->set('session.secure', true);
        config()->set('session.same_site', 'lax');
        $admin = $this->admin();

        $response = $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])
            ->assertOk()
            ->assertJsonPath('mfa_required', true);

        $deviceCookie = $response->getCookie('platform_device_id');
        $this->assertNotNull($deviceCookie);
        $this->assertSame('.fokuscloud.com.br', $deviceCookie->getDomain());
        $this->assertSame('/', $deviceCookie->getPath());
        $this->assertTrue($deviceCookie->isHttpOnly());
        $this->assertTrue($deviceCookie->isSecure());
        $this->assertSame('lax', strtolower((string) $deviceCookie->getSameSite()));
    }

    public function test_first_login_returns_the_totp_enrollment_key_and_later_logins_do_not(): void
    {
        $admin = $this->admin();
        $first = $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])->assertOk();
        $first->assertJsonPath('mfa_method', 'enroll')->assertJsonStructure(['secret', 'otpauth_uri']);
        $this->assertStringStartsWith('otpauth://totp/', $first->json('otpauth_uri'));
        Mail::assertNothingSent();

        $secret = $this->enroll($admin);
        $this->flushSession();
        $again = $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])->assertOk();
        $again->assertJsonPath('mfa_method', 'totp')->assertJsonMissingPath('secret');
        $this->assertNotSame('', $secret);
    }

    public function test_valid_totp_authenticates_the_platform_guard_and_marks_enrollment(): void
    {
        $admin = $this->admin();
        $secret = $this->secretFor($admin);
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])->assertOk()->assertJsonPath('admin.id', $admin->id);
        $this->assertAuthenticatedAs($admin, 'platform');
        $this->assertNotNull($admin->fresh()->totp_enabled_at);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.mfa_enrolled', 'platform_admin_id' => $admin->id]);
    }

    public function test_valid_totp_binds_the_authenticated_web_principal_to_the_session_authority(): void
    {
        config()->set('platform_session_authority.enabled', true);
        config()->set('session.driver', 'database');
        config()->set('session.connection', null);
        config()->set('session.table', 'sessions');
        config()->set('session.lifetime', 120);
        $admin = $this->admin();
        $secret = $this->secretFor($admin);
        $webUser = User::create([
            'id' => PrefixedUlid::make('USR'),
            'name' => 'Pessoa Web',
            'cpf' => '52998224725',
            'email' => 'web-mfa@example.test',
            'password' => Hash::make('SenhaCliente!2026'),
            'status' => 'ativa',
            'email_verified_at' => now(),
        ]);

        $this->actingAs($webUser, 'web')
            ->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])
            ->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])
            ->assertOk()
            ->assertJsonPath('admin.id', $admin->id);

        $this->assertAuthenticatedAs($admin, 'platform');
        $this->assertSame(1, DB::table('platform_session_authorities')->where('platform_admin_id', $admin->id)->count());
        $this->assertDatabaseHas('platform_session_authorities', [
            'platform_admin_id' => $admin->id,
            'web_principal_state' => 'known',
            'web_user_id' => $webUser->id,
            'state' => 'active',
        ]);
    }

    public function test_revoking_sessions_ends_a_backoffice_session_opened_before_the_revocation(): void
    {
        $target = $this->admin();
        $this->admin();

        $this->actingAs($target, 'platform')->getJson('/api/backoffice/auth/me')->assertOk();
        app(PlatformSecurity::class)->revokeSessions($target->id);

        $this->getJson('/api/backoffice/auth/me')->assertUnauthorized();
        $this->assertGuest('platform');
        $this->assertSame(1, (int) DB::table('platform_admins')->where('id', $target->id)->value('session_generation'));
    }

    public function test_login_records_the_current_session_generation_so_only_later_revocations_end_it(): void
    {
        $admin = $this->admin();
        $secret = $this->secretFor($admin);
        DB::table('platform_admins')->where('id', $admin->id)->update(['session_generation' => 2]);

        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])->assertOk();
        $this->assertSame(2, session(EnforcePlatformSessionGeneration::SESSION_KEY));
        $this->getJson('/api/backoffice/auth/me')->assertOk();

        app(PlatformSecurity::class)->revokeSessions($admin->id);
        $this->getJson('/api/backoffice/auth/me')->assertUnauthorized();
        $this->assertGuest('platform');
    }

    public function test_invalid_totp_is_refused(): void
    {
        $admin = $this->admin();
        $secret = $this->secretFor($admin);
        $wrong = Totp::codeAt($secret) === '000000' ? '111111' : '000000';
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])->postJson('/api/backoffice/auth/verify-mfa', ['code' => $wrong])->assertUnprocessable();
        $this->assertGuest('platform');
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.mfa_failed', 'platform_admin_id' => $admin->id]);
    }

    public function test_a_totp_code_cannot_be_reused(): void
    {
        $admin = $this->admin();
        $code = Totp::codeAt($this->secretFor($admin));
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])->postJson('/api/backoffice/auth/verify-mfa', ['code' => $code])->assertOk();
        $this->postJson('/api/backoffice/auth/logout')->assertNoContent();
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])->postJson('/api/backoffice/auth/verify-mfa', ['code' => $code])->assertUnprocessable();
        $this->assertGuest('platform');
    }

    public function test_fifth_invalid_totp_attempt_discards_the_pending_login(): void
    {
        $admin = $this->admin();
        $secret = $this->secretFor($admin);
        $wrong = Totp::codeAt($secret) === '000000' ? '111111' : '000000';
        // O contador fica na conta (REI-790): quatro falhas anteriores, de qualquer sessão, já contam.
        foreach (range(1, 4) as $attempt) {
            DB::table('platform_login_attempts')->insert(['id' => PrefixedUlid::make('PLA'), 'platform_admin_id' => $admin->id, 'email_hash' => hash('sha256', $admin->email), 'ip_address' => '127.0.0.1', 'device_hash' => hash('sha256', 'teste'), 'outcome' => 'mfa_failed', 'created_at' => now()->subMinute()]);
        }
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])
            ->postJson('/api/backoffice/auth/verify-mfa', ['code' => $wrong])
            ->assertStatus(429)
            ->assertSessionMissing('platform_pending_admin_id');
        $this->assertNotNull($admin->fresh()->locked_until);
    }

    public function test_expired_pending_password_step_is_refused_even_with_a_valid_code(): void
    {
        $admin = $this->admin();
        $secret = $this->secretFor($admin);
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->subSecond()->timestamp])
            ->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])
            ->assertUnauthorized()
            ->assertSessionMissing('platform_pending_admin_id');
        $this->assertGuest('platform');
    }

    public function test_the_email_code_endpoint_no_longer_exists(): void
    {
        $this->postJson('/api/backoffice/auth/resend-mfa')->assertStatus(404);
    }

    public function test_three_password_failures_temporarily_lock_an_internal_account(): void
    {
        $admin = $this->admin();
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'senha-incorreta'])->assertUnprocessable();
        }
        $this->assertNotNull($admin->fresh()->locked_until);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.account_temporarily_locked']);
    }

    public function test_login_is_refused_while_the_temporary_lock_is_active(): void
    {
        $admin = $this->admin();
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'senha-incorreta'])->assertUnprocessable();
        }
        $this->travel(2)->minutes();
        $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])->assertUnprocessable();
    }

    public function test_five_password_failures_in_one_day_create_a_manual_block(): void
    {
        $admin = $this->admin();
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'senha-incorreta'])->assertUnprocessable();
            $this->travel(11)->minutes();
        }
        $this->assertNotNull($admin->fresh()->manual_blocked_at);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.account_manually_blocked']);
    }

    public function test_five_distinct_emails_from_one_origin_block_further_attempts(): void
    {
        for ($attempt = 1; $attempt <= 5; $attempt++) {
            $this->postJson('/api/backoffice/auth/login', ['email' => "origem{$attempt}@example.test", 'password' => 'senha-incorreta'])->assertUnprocessable();
        }
        $this->travel(61)->seconds();
        $this->postJson('/api/backoffice/auth/login', ['email' => 'origem6@example.test', 'password' => 'senha-incorreta'])->assertStatus(429)->assertJsonPath('message', 'Origem temporariamente bloqueada. Tente novamente mais tarde.');
    }

    public function test_commercial_admin_cannot_manage_internal_accounts(): void
    {
        $admin = $this->admin('administrador_comercial');
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/admins')->assertForbidden();
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/directory/users', [])->assertForbidden();
    }

    public function test_commercial_admin_can_read_directory_but_never_receives_company_cpf(): void
    {
        $admin = $this->admin('administrador_comercial');
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Cliente', 'cpf' => '12345678901', 'email' => $admin->email, 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/directory/users')
            ->assertOk()->assertJsonCount(2, 'data');
        $this->actingAs($admin, 'platform')->getJson("/api/backoffice/directory/users/empresa/{$customer->id}")
            ->assertOk()->assertJsonMissingPath('cpf');
    }

    public function test_superadmin_can_read_full_cpf_and_duplicate_email_remains_two_accounts(): void
    {
        $admin = $this->admin();
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Cliente', 'cpf' => '12345678901', 'email' => $admin->email, 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/directory/users?q='.$admin->email)
            ->assertOk()->assertJsonCount(2, 'data');
        $this->actingAs($admin, 'platform')->getJson("/api/backoffice/directory/users/empresa/{$customer->id}")
            ->assertOk()->assertJsonPath('cpf', '12345678901');
    }

    public function test_company_user_details_include_current_company_memberships_and_company_subscriptions(): void
    {
        $admin = $this->admin();
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Cliente', 'cpf' => '12345678901', 'email' => 'cliente@example.test', 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);
        $companyId = PrefixedUlid::make('COM');
        $product = DB::table('products')->first();
        DB::table('companies')->insert(['id' => $companyId, 'document_type' => 'cnpj', 'document_number' => '12345678000100', 'legal_name' => 'Empresa vinculada', 'status' => 'ativa', 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('company_memberships')->insert(['id' => PrefixedUlid::make('MBS'), 'company_id' => $companyId, 'user_id' => $customer->id, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => $companyId, 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('subscriptions')->insert(['id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'ativa', 'open_company_product' => $companyId.'-'.$product->id, 'version' => 1, 'billing_cycle' => 'monthly', 'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial']), 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);

        $this->actingAs($admin, 'platform')->getJson("/api/backoffice/directory/users/empresa/{$customer->id}")
            ->assertOk()->assertJsonPath('memberships.0.company_name', 'Empresa vinculada')
            ->assertJsonPath('memberships.0.role', 'Administrador')
            ->assertJsonPath('memberships.0.subscriptions.0.plan_name', 'Essencial');

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/directory/users?q=cliente@example.test')
            ->assertOk()->assertJsonPath('data.0.profile', 'Administrador')
            ->assertJsonPath('data.0.company_names.0', 'Empresa vinculada');
    }

    public function test_superadmin_can_invite_external_user_to_active_law_company_with_role(): void
    {
        $admin = $this->admin();
        $owner = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Responsável', 'cpf' => '11144477735', 'email' => 'responsavel@example.test', 'password' => 'SenhaResponsavel!2026', 'status' => 'ativa', 'email_verified_at' => now()]);
        $companyId = PrefixedUlid::make('COM');
        $product = DB::table('products')->where('code', 'law')->firstOrFail();
        DB::table('companies')->insert(['id' => $companyId, 'document_type' => 'cnpj', 'document_number' => '12345678000100', 'legal_name' => 'Empresa Externa', 'status' => 'ativa', 'version' => 1, 'created_by' => $owner->id, 'updated_by' => $owner->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('company_memberships')->insert(['id' => PrefixedUlid::make('MBS'), 'company_id' => $companyId, 'user_id' => $owner->id, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => $companyId, 'version' => 1, 'created_by' => $owner->id, 'updated_by' => $owner->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('subscriptions')->insert(['id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'ativa', 'open_company_product' => $companyId.'-'.$product->id, 'version' => 1, 'billing_cycle' => 'monthly', 'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial']), 'created_by' => $owner->id, 'updated_by' => $owner->id, 'created_at' => now(), 'updated_at' => now()]);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/directory/companies')
            ->assertOk()->assertJsonPath('data.0.id', $companyId)
            ->assertJsonPath('data.0.label', 'Fokus Law - Empresa Externa');
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/directory/users', [
            'name' => 'Pessoa Convidada', 'email' => 'convidada@example.test', 'cpf' => '52998224725',
            'company_id' => $companyId, 'role' => 'gestor',
        ])->assertCreated();

        $invited = User::where('email', 'convidada@example.test')->firstOrFail();
        $membership = DB::table('company_memberships')->where('company_id', $companyId)->where('user_id', $invited->id)->first();
        $this->assertSame('pendente', $invited->status);
        $this->assertSame('pendente', $membership->status);
        $this->assertSame('gestor', DB::table('roles')->where('id', $membership->role_id)->value('code'));
        $this->assertDatabaseHas('company_invitations', ['membership_id' => $membership->id]);
        $this->assertDatabaseHas('security_tokens', ['user_id' => $invited->id, 'purpose' => 'password_creation']);
    }

    public function test_only_superadmin_can_list_law_subscriptions_for_support(): void
    {
        $commercial = $this->admin('administrador_comercial');
        $this->actingAs($commercial, 'platform')->getJson('/api/backoffice/support/law-context')->assertForbidden();
        $this->assertGuest('web');
    }

    public function test_superadmin_support_access_uses_real_member_and_is_audited_until_exit(): void
    {
        $admin = $this->admin();
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa de Teste', 'cpf' => '12345678901', 'email' => 'pessoa@example.test', 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);
        $companyId = PrefixedUlid::make('COM');
        $product = DB::table('products')->where('code', 'law')->firstOrFail();
        DB::table('products')->where('id', $product->id)->update(['code' => 'fokus-law']);
        DB::table('companies')->insert(['id' => $companyId, 'document_type' => 'cnpj', 'document_number' => '12345678000100', 'legal_name' => 'Empresa para suporte', 'status' => 'ativa', 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        $membershipId = PrefixedUlid::make('MBS');
        DB::table('company_memberships')->insert(['id' => $membershipId, 'company_id' => $companyId, 'user_id' => $customer->id, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => $companyId, 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        $subscriptionId = PrefixedUlid::make('ASS');
        DB::table('subscriptions')->insert(['id' => $subscriptionId, 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'suspensa', 'open_company_product' => null, 'version' => 1, 'billing_cycle' => 'monthly', 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial']), 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);

        $otherCompanyId = PrefixedUlid::make('COM');
        DB::table('companies')->insert(['id' => $otherCompanyId, 'document_type' => 'cnpj', 'document_number' => '32345678000100', 'legal_name' => 'Empresa fora do escopo', 'status' => 'ativa', 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('company_memberships')->insert(['id' => PrefixedUlid::make('MBS'), 'company_id' => $otherCompanyId, 'user_id' => $customer->id, 'role_id' => DB::table('roles')->where('code', 'usuario')->value('id'), 'status' => 'ativo', 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);

        $inactiveCompanyId = PrefixedUlid::make('COM');
        DB::table('companies')->insert(['id' => $inactiveCompanyId, 'document_type' => 'cnpj', 'document_number' => '22345678000100', 'legal_name' => 'Empresa suspensa', 'status' => 'suspensa', 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('subscriptions')->insert(['id' => PrefixedUlid::make('ASS'), 'company_id' => $inactiveCompanyId, 'product_id' => $product->id, 'status' => 'ativa', 'open_company_product' => null, 'version' => 1, 'billing_cycle' => 'monthly', 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial']), 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/support/law-context')->assertOk()
            ->assertJsonCount(1, 'subscriptions')
            ->assertJsonPath('subscriptions.0.status', 'suspensa')
            ->assertJsonPath('subscriptions.0.users.0.membership_id', $membershipId);
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/support/access', ['subscription_id' => $subscriptionId, 'membership_id' => $membershipId, 'reason' => 'Investigar falha reportada'])->assertOk()->assertJsonPath('redirect_to', '/portal');
        $this->assertAuthenticatedAs($customer, 'web');
        $this->assertAuthenticatedAs($admin, 'platform');
        $this->assertDatabaseHas('platform_support_sessions', ['platform_admin_id' => $admin->id, 'company_id' => $companyId, 'subscription_id' => $subscriptionId, 'target_user_id' => $customer->id, 'ended_at' => null]);
        $this->getJson('/api/auth/me')->assertUnauthorized()->assertExactJson(['message' => 'Unauthenticated.']);
        $this->withSession(['active_company_id' => $otherCompanyId])->getJson('/api/auth/me')
            ->assertUnauthorized()->assertExactJson(['message' => 'Unauthenticated.']);
        $this->withSession(['active_company_id' => $companyId]);
        $this->assertAuthenticatedAs($customer, 'web');
        $this->assertDatabaseHas('platform_support_sessions', ['platform_admin_id' => $admin->id, 'target_user_id' => $customer->id, 'ended_at' => null]);

        $this->getJson('/api/csrf-token')->assertOk()->assertJsonStructure(['token']);
        $this->patchJson('/api/auth/profile', ['name' => 'Nome alterado em suporte'])->assertForbidden();
        $this->assertSame('Pessoa de Teste', $customer->fresh()->name);

        $this->postJson('/api/auth/select-company', ['company_id' => $otherCompanyId])
            ->assertForbidden()->assertJsonPath('code', 'support_customer_api_denied');
        $this->assertSame($companyId, session('active_company_id'));
        $this->getJson('/api/lead/shell-context')->assertForbidden();
        $this->getJson('/api/subscriptions')->assertForbidden()->assertJsonPath('code', 'support_customer_api_denied');
        Http::fake();
        $billingCounts = [];
        foreach (['billing_checkout_attempts', 'voucher_redemption_reservations', 'subscriptions', 'payments'] as $table) {
            $billingCounts[$table] = DB::table($table)->count();
        }
        $this->postJson('/api/subscriptions/checkout', [
            'product_code' => 'fokus-law', 'selection_mode' => 'plan', 'plan_code' => 'law-advocacia', 'cycle' => 'monthly',
            'items' => [['module_code' => 'processos-advocacia', 'quantity' => 1]],
        ])->assertForbidden()->assertJsonPath('code', 'support_customer_api_denied');
        Http::assertNothingSent();
        foreach ($billingCounts as $table => $count) {
            $this->assertSame($count, DB::table($table)->count(), "Unexpected changes to {$table}");
        }
        $this->getJson('/api/portal/users')->assertForbidden();
        $this->getJson('/api/backoffice/auth/me')->assertForbidden()
            ->assertJsonPath('code', 'support_customer_api_denied');
        $this->getJson('/api/backoffice/support/law-context')->assertForbidden();
        $this->getJson('/api/backoffice/companies')->assertForbidden();
        $this->postJson('/api/webhooks/mercado-pago')->assertForbidden()
            ->assertJsonPath('code', 'support_customer_api_denied');
        $this->postJson('/api/integrations/usage')->assertForbidden()
            ->assertJsonPath('code', 'support_customer_api_denied');

        $lawCasesBefore = DB::table('law_cases')->count();
        $this->getJson('/api/law/cases')->assertForbidden();
        $this->getJson('/api/law/shell-context')->assertForbidden();
        $this->postJson('/api/law/cases', ['title' => 'Caso sintético não criado'])->assertForbidden();
        $this->assertSame($lawCasesBefore, DB::table('law_cases')->count());

        $this->postJson('/api/backoffice/support/exit')->assertOk()->assertJsonPath('redirect_to', '/backoffice/');
        $this->assertGuest('web');
        $this->assertAuthenticatedAs($admin, 'platform');
        $this->assertNotNull(DB::table('platform_support_sessions')->value('ended_at'));
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.support_access_started', 'platform_admin_id' => $admin->id]);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.support_access_ended', 'platform_admin_id' => $admin->id]);

        DB::table('subscriptions')->where('id', $subscriptionId)->update([
            'status' => 'ativa',
            'open_company_product' => $companyId.'-'.$product->id,
        ]);
        $customer->forceFill(['email_verified_at' => now()])->save();
        $this->actingAs($customer, 'web')->withSession(['active_company_id' => $companyId])
            ->getJson('/api/law/shell-context')->assertOk();

        $this->postJson('/api/backoffice/support/access', ['subscription_id' => $subscriptionId, 'membership_id' => $membershipId, 'reason' => 'Validar limite temporal do suporte'])->assertOk();
        $this->travel(31)->minutes();
        $this->getJson('/api/auth/me')->assertUnauthorized();
        $this->assertGuest('web');
        $this->assertSame(0, DB::table('platform_support_sessions')->whereNull('ended_at')->count());
        $this->travelBack();
    }

    public function test_internal_email_confirmation_is_single_use_and_updates_address_only_after_confirmation(): void
    {
        $admin = $this->admin();
        $token = str_repeat('b', 64);
        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/admins/{$admin->id}/profile", ['name' => 'Nome atualizado', 'email' => 'novo@example.test'])->assertOk()->assertJsonPath('email_change_pending', true);
        $this->assertSame($admin->email, $admin->fresh()->email);
        $this->assertSame('Nome atualizado', $admin->fresh()->name);

        DB::table('platform_admin_email_changes')->where('platform_admin_id', $admin->id)->update(['token_hash' => hash('sha256', $token)]);
        $this->postJson('/api/backoffice/auth/confirm-email-change', ['token' => $token])->assertOk();
        $this->assertSame('novo@example.test', $admin->fresh()->email);
        $this->postJson('/api/backoffice/auth/confirm-email-change', ['token' => $token])->assertUnprocessable();
    }

    public function test_expired_internal_email_confirmation_is_rejected(): void
    {
        $admin = $this->admin();
        $token = str_repeat('c', 64);
        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/admins/{$admin->id}/profile", ['name' => $admin->name, 'email' => 'expirado@example.test'])->assertOk();
        DB::table('platform_admin_email_changes')->where('platform_admin_id', $admin->id)->update(['token_hash' => hash('sha256', $token), 'expires_at' => now()->subSecond()]);

        $this->postJson('/api/backoffice/auth/confirm-email-change', ['token' => $token])->assertUnprocessable();
        $this->assertNotSame('expirado@example.test', $admin->fresh()->email);
    }

    public function test_internal_email_confirmation_rechecks_uniqueness_before_changing_address(): void
    {
        $admin = $this->admin();
        $token = str_repeat('d', 64);
        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/admins/{$admin->id}/profile", ['name' => $admin->name, 'email' => 'ocupado@example.test'])->assertOk();
        DB::table('platform_admin_email_changes')->where('platform_admin_id', $admin->id)->update(['token_hash' => hash('sha256', $token)]);
        $this->admin('administrador_comercial')->forceFill(['email' => 'ocupado@example.test'])->save();

        $this->postJson('/api/backoffice/auth/confirm-email-change', ['token' => $token])->assertUnprocessable();
        $this->assertNotSame('ocupado@example.test', $admin->fresh()->email);
    }

    public function test_invitation_creates_a_suspended_admin_without_a_plain_password_or_token(): void
    {
        $super = $this->admin();
        $this->actingAs($super, 'platform')->postJson('/api/backoffice/admins/invitations', ['name' => 'Comercial', 'email' => 'convidado@example.test', 'role' => 'administrador_comercial'])->assertCreated();
        $invited = PlatformAdmin::where('email', 'convidado@example.test')->firstOrFail();
        $invitation = DB::table('platform_admin_invitations')->where('platform_admin_id', $invited->id)->first();
        $this->assertSame('suspenso', $invited->status);
        $this->assertNotSame('SenhaInterna!2026', $invited->password);
        $this->assertSame(64, strlen($invitation->token_hash));
    }

    public function test_a_new_password_by_link_goes_straight_to_the_authenticator_code(): void
    {
        $admin = $this->admin();
        $secret = $this->enroll($admin);

        $this->newPasswordByLink($admin)->assertOk()->assertJsonPath('mfa_required', true)->assertJsonPath('mfa_method', 'totp')->assertJsonMissingPath('secret');
        $this->assertGuest('platform');

        $this->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])->assertOk()->assertJsonPath('admin.id', $admin->id);
        $this->assertAuthenticatedAs($admin, 'platform');
    }

    public function test_a_new_password_by_link_does_not_open_a_blocked_account(): void
    {
        $admin = $this->admin();
        $secret = $this->enroll($admin);
        $admin->forceFill(['manual_blocked_at' => now(), 'blocked_reason' => 'Notebook perdido.'])->save();

        $this->newPasswordByLink($admin)->assertOk()->assertJsonMissingPath('mfa_required');
        $this->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])->assertUnauthorized();
        $this->assertNotNull($admin->fresh()->manual_blocked_at);
    }

    public function test_failures_before_a_new_password_by_link_no_longer_count_towards_the_block(): void
    {
        $admin = $this->admin();
        $this->enroll($admin);
        $wrong = fn () => $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaErrada!2026']);
        foreach (range(1, 5) as $failure) {
            app(PlatformSecurity::class)->recordAttempt($admin, $admin->email, request(), 'password_failed');
        }
        $this->travel(11)->minutes();
        $this->newPasswordByLink($admin)->assertOk();
        $this->travel(1)->minutes();

        $wrong()->assertUnprocessable();
        $this->assertNull($admin->fresh()->manual_blocked_at);

        foreach (range(1, 4) as $failure) {
            $this->travel(11)->minutes();
            $wrong()->assertUnprocessable();
        }
        $this->assertNotNull($admin->fresh()->manual_blocked_at);
    }

    public function test_invitation_activation_sets_the_recipient_password_and_consumes_the_token(): void
    {
        $admin = $this->admin('administrador_comercial');
        $admin->forceFill(['status' => 'suspenso'])->save();
        $token = str_repeat('a', 64);
        DB::table('platform_admin_invitations')->insert(['id' => PrefixedUlid::make('PAI'), 'platform_admin_id' => $admin->id, 'invited_by_platform_admin_id' => $this->admin()->id, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->addDay(), 'created_at' => now(), 'updated_at' => now()]);
        $payload = ['token' => $token, 'password' => 'NovaSenhaSegura!2026', 'password_confirmation' => 'NovaSenhaSegura!2026'];
        $this->postJson('/api/backoffice/auth/activate-invitation', $payload)->assertOk();
        $this->postJson('/api/backoffice/auth/activate-invitation', $payload)->assertUnprocessable();
        $this->assertSame('ativo', $admin->fresh()->status);
        $this->assertTrue(Hash::check('NovaSenhaSegura!2026', $admin->fresh()->password));
    }

    public function test_last_active_superadmin_cannot_be_relegated_blocked_or_deactivated(): void
    {
        $admin = $this->admin();
        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/admins/{$admin->id}/role", ['role' => 'administrador_comercial', 'reason' => 'Teste'])->assertUnprocessable();
        $this->actingAs($admin, 'platform')->postJson("/api/backoffice/admins/{$admin->id}/block", ['reason' => 'Teste'])->assertUnprocessable();
        $this->actingAs($admin, 'platform')->postJson("/api/backoffice/admins/{$admin->id}/deactivate", ['reason' => 'Teste'])->assertUnprocessable();
    }

    public function test_admin_cannot_change_role_block_or_deactivate_own_account_even_with_another_superadmin(): void
    {
        $admin = $this->admin();
        $other = $this->admin();

        $this->actingAs($admin, 'platform')->patchJson("/api/backoffice/admins/{$admin->id}/role", ['role' => 'administrador_comercial', 'reason' => 'Teste'])
            ->assertUnprocessable()->assertJsonPath('message', 'Peça a outro superadministrador para alterar o perfil, bloquear ou desativar a sua própria conta.');
        $this->actingAs($admin, 'platform')->postJson("/api/backoffice/admins/{$admin->id}/block", ['reason' => 'Teste'])->assertUnprocessable();
        $this->actingAs($admin, 'platform')->postJson("/api/backoffice/admins/{$admin->id}/deactivate", ['reason' => 'Teste'])->assertUnprocessable();

        $fresh = $admin->fresh('role');
        $this->assertSame('superadministrador', $fresh->role->code);
        $this->assertNull($fresh->manual_blocked_at);
        $this->assertNull($fresh->deactivated_at);

        // Outro superadministrador pode bloquear, porque não é o último ativo.
        $this->actingAs($other, 'platform')->postJson("/api/backoffice/admins/{$admin->id}/block", ['reason' => 'Revisão de acesso.'])->assertOk();
        $this->assertNotNull($admin->fresh()->manual_blocked_at);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.admin_blocked', 'entity_id' => $admin->id, 'platform_admin_id' => $other->id]);
    }

    public function test_directory_masks_emails_and_refuses_partial_email_search_without_security_management(): void
    {
        $commercial = $this->admin('administrador_comercial');
        $super = $this->admin();
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Cliente', 'cpf' => '12345678901', 'email' => 'pessoa.cliente@example.test', 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);

        $list = $this->actingAs($commercial, 'platform')->getJson('/api/backoffice/directory/users')->assertOk();
        $this->assertContains('pe***@example.test', array_column($list->json('data'), 'email'));
        $this->assertStringNotContainsString('pessoa.cliente@example.test', $list->getContent());
        $this->assertStringNotContainsString($super->email, $list->getContent());
        $this->actingAs($commercial, 'platform')->getJson("/api/backoffice/directory/users/empresa/{$customer->id}")
            ->assertOk()->assertJsonPath('email', 'pe***@example.test');
        $this->actingAs($commercial, 'platform')->getJson("/api/backoffice/directory/users/plataforma/{$super->id}")
            ->assertOk()->assertJsonPath('email', preg_replace('/^(.{2}).+(@.+)$/', '$1***$2', $super->email));

        $this->actingAs($commercial, 'platform')->getJson('/api/backoffice/directory/users?q=pessoa.cli')
            ->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($commercial, 'platform')->getJson('/api/backoffice/directory/users?q=Pessoa.Cliente@example.test')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $customer->id);

        $this->actingAs($super, 'platform')->getJson("/api/backoffice/directory/users/empresa/{$customer->id}")
            ->assertOk()->assertJsonPath('email', 'pessoa.cliente@example.test');
        $this->actingAs($super, 'platform')->getJson('/api/backoffice/directory/users?q=pessoa.cli')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.email', 'pessoa.cliente@example.test');
    }

    public function test_security_audit_masks_sensitive_values_and_expires_after_180_days(): void
    {
        $admin = $this->admin();
        app(PlatformAudit::class)->record($admin->id, 'backoffice.audit_test', 'platform_admin', $admin->id, metadata: ['password' => 'segredo', 'token' => 'token-secreto', 'cpf' => '12345678901'], after: ['email' => $admin->email, 'code' => '123456'], request: request());
        $event = DB::table('platform_audit_events')->where('action', 'backoffice.audit_test')->first();
        $this->assertStringNotContainsString('segredo', $event->metadata);
        $this->assertStringNotContainsString('token-secreto', $event->metadata);
        $this->assertStringNotContainsString('12345678901', $event->metadata);
        $this->assertStringNotContainsString($admin->email, $event->after_masked);
        $this->assertSame(now()->addDays(180)->format('Y-m-d'), substr($event->expires_at, 0, 10));
    }

    public function test_mfa_reset_request_needs_the_password_step_and_an_enrolled_factor(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $this->enroll($admin);

        $this->postJson('/api/backoffice/auth/mfa-reset/request')->assertUnauthorized();
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->subMinute()->timestamp])
            ->postJson('/api/backoffice/auth/mfa-reset/request')->assertUnauthorized();
        $this->assertDatabaseCount('platform_mfa_reset_tokens', 0);
        Mail::assertNothingSent();
    }

    public function test_mfa_reset_request_emails_a_single_active_thirty_minute_link(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $this->enroll($admin);
        $session = ['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp];

        $this->withSession($session)->postJson('/api/backoffice/auth/mfa-reset/request')->assertOk()->assertJsonPath('message', fn ($m) => str_contains($m, '30 minutos') && ! str_contains($m, $admin->email));
        $this->withSession($session)->postJson('/api/backoffice/auth/mfa-reset/request')->assertOk();

        $this->assertSame(1, DB::table('platform_mfa_reset_tokens')->where('platform_admin_id', $admin->id)->whereNull('used_at')->count());
        $this->assertSame(2, DB::table('platform_mfa_reset_tokens')->count());
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.mfa_reset_requested', 'platform_admin_id' => $admin->id]);
        Mail::assertSentCount(2);
    }

    public function test_mfa_reset_link_clears_the_factor_ends_sessions_audits_and_is_single_use(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $this->enroll($admin);
        $token = str_repeat('a', 64);
        DB::table('platform_mfa_reset_tokens')->insert(['id' => PrefixedUlid::make('PMR'), 'platform_admin_id' => $admin->id, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->addMinutes(20), 'created_at' => now(), 'updated_at' => now()]);
        DB::table('sessions')->insert(['id' => 'sessao-do-admin', 'user_id' => $admin->id, 'ip_address' => '127.0.0.1', 'user_agent' => 'teste', 'payload' => '', 'last_activity' => now()->timestamp]);

        $response = $this->postJson('/api/backoffice/auth/mfa-reset/confirm', ['token' => $token])->assertOk();
        $this->assertMatchesRegularExpression('/^RMF-\d{8}-[A-Z0-9]{5}$/', $response->json('ticket'));

        $fresh = $admin->fresh();
        $this->assertNull($fresh->totp_secret);
        $this->assertNull($fresh->totp_enabled_at);
        $this->assertNull($fresh->totp_last_counter);
        $this->assertDatabaseMissing('sessions', ['id' => 'sessao-do-admin']);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.mfa_self_reset', 'platform_admin_id' => $admin->id, 'support_ticket' => $response->json('ticket')]);
        Mail::assertSentCount(1);

        $this->postJson('/api/backoffice/auth/mfa-reset/confirm', ['token' => $token])->assertUnprocessable();

        $login = $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026']);
        $login->assertOk()->assertJsonPath('mfa_method', 'enroll')->assertJsonStructure(['secret', 'otpauth_uri']);
    }

    public function test_mfa_reset_link_is_refused_when_expired_unknown_or_malformed(): void
    {
        $admin = $this->admin();
        $secret = $this->enroll($admin);
        $token = str_repeat('b', 64);
        DB::table('platform_mfa_reset_tokens')->insert(['id' => PrefixedUlid::make('PMR'), 'platform_admin_id' => $admin->id, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->subSecond(), 'created_at' => now(), 'updated_at' => now()]);

        $this->postJson('/api/backoffice/auth/mfa-reset/confirm', ['token' => $token])->assertUnprocessable();
        $this->postJson('/api/backoffice/auth/mfa-reset/confirm', ['token' => str_repeat('c', 64)])->assertUnprocessable();
        $this->postJson('/api/backoffice/auth/mfa-reset/confirm', ['token' => 'curto'])->assertUnprocessable();
        $this->assertNotNull($admin->fresh()->totp_enabled_at);
        $this->assertSame($secret, Crypt::decryptString($admin->fresh()->totp_secret));
    }

    public function test_mfa_reset_link_is_refused_for_a_blocked_account(): void
    {
        $admin = $this->admin();
        $this->enroll($admin);
        $token = str_repeat('d', 64);
        DB::table('platform_mfa_reset_tokens')->insert(['id' => PrefixedUlid::make('PMR'), 'platform_admin_id' => $admin->id, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->addMinutes(20), 'created_at' => now(), 'updated_at' => now()]);
        $admin->forceFill(['manual_blocked_at' => now()])->save();

        $this->postJson('/api/backoffice/auth/mfa-reset/confirm', ['token' => $token])->assertUnprocessable();
        $this->assertNotNull($admin->fresh()->totp_enabled_at);
    }

    private function admin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus', 'email' => $role === 'superadministrador' ? 'super'.PlatformAdmin::count().'@example.test' : 'comercial'.PlatformAdmin::count().'@example.test', 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now()]);
    }

    /** Cria outra senha pelo link de uso único, como a pessoa faria ao abrir o e-mail. */
    private function newPasswordByLink(PlatformAdmin $admin): TestResponse
    {
        $token = Str::random(64);
        DB::table('platform_admin_invitations')->insert(['id' => PrefixedUlid::make('PAI'), 'platform_admin_id' => $admin->id, 'invited_by_platform_admin_id' => $admin->id, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->addHour(), 'created_at' => now(), 'updated_at' => now()]);

        return $this->postJson('/api/backoffice/auth/activate-invitation', ['token' => $token, 'password' => 'NovaSenhaSegura!2026', 'password_confirmation' => 'NovaSenhaSegura!2026']);
    }

    /** Gera o segredo TOTP do administrador como o primeiro login faria. */
    private function secretFor(PlatformAdmin $admin): string
    {
        $secret = Totp::generateSecret();
        $admin->forceFill(['totp_secret' => Crypt::encryptString($secret)])->save();

        return $secret;
    }

    private function enroll(PlatformAdmin $admin): string
    {
        $secret = $this->secretFor($admin);
        $admin->forceFill(['totp_enabled_at' => now()])->save();

        return $secret;
    }
}
