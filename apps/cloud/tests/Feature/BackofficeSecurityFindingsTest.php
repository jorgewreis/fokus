<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\ProductInterest;
use App\Models\User;
use App\Services\PlatformAudit;
use App\Services\PrefixedUlid;
use App\Support\Totp;
use Illuminate\Contracts\Hashing\Hasher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use RuntimeException;
use Tests\TestCase;

/**
 * Regressões dos achados S11, S12, S16, S17 e S18 da auditoria do Cloud admin de 13/12/2026 (REI-790).
 */
class BackofficeSecurityFindingsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
    }

    /** S17: a senha é conferida mesmo sem conta, para o tempo de resposta não revelar e-mails cadastrados. */
    public function test_login_checks_a_password_even_when_the_account_does_not_exist(): void
    {
        $hasher = new class(app('hash')) implements Hasher
        {
            public int $checks = 0;

            public function __construct(private readonly Hasher $inner) {}

            public function info($hashedValue)
            {
                return $this->inner->info($hashedValue);
            }

            public function make($value, array $options = [])
            {
                return $this->inner->make($value, $options);
            }

            public function check($value, $hashedValue, array $options = [])
            {
                $this->checks++;

                return $this->inner->check($value, $hashedValue, $options);
            }

            public function needsRehash($hashedValue, array $options = [])
            {
                return $this->inner->needsRehash($hashedValue, $options);
            }

            public function __call(string $method, array $arguments): mixed
            {
                return $this->inner->{$method}(...$arguments);
            }
        };
        Hash::swap($hasher);

        $this->postJson('/api/backoffice/auth/login', ['email' => 'ninguem@example.test', 'password' => 'qualquer-senha'])
            ->assertUnprocessable()->assertJsonPath('message', 'Credenciais internas inválidas.');
        $this->assertSame(1, $hasher->checks);
    }

    /** S12: as tentativas de MFA contam por conta e não zeram quando a pessoa refaz o login. */
    public function test_mfa_failures_are_counted_per_account_across_new_logins(): void
    {
        $admin = $this->admin();
        $secret = Totp::generateSecret();
        $admin->forceFill(['totp_secret' => Crypt::encryptString($secret)])->save();
        $wrong = Totp::codeAt($secret) === '000000' ? '111111' : '000000';

        for ($attempt = 1; $attempt <= 4; $attempt++) {
            // Cada volta é um login novo: a sessão começa sem contador.
            $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])
                ->postJson('/api/backoffice/auth/verify-mfa', ['code' => $wrong])->assertUnprocessable();
            $this->flushSession();
        }
        $this->assertNull($admin->fresh()->locked_until);

        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])
            ->postJson('/api/backoffice/auth/verify-mfa', ['code' => $wrong])
            ->assertStatus(429)
            ->assertSessionMissing('platform_pending_admin_id');
        $this->assertTrue($admin->fresh()->locked_until->isFuture());
        $this->assertSame(5, DB::table('platform_login_attempts')->where('platform_admin_id', $admin->id)->where('outcome', 'mfa_failed')->count());
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.account_temporarily_locked', 'entity_id' => $admin->id]);

        // Com a conta bloqueada, nem o código certo nem a senha certa abrem a sessão.
        // Um minuto depois o limite de requisições da rota já liberou; o bloqueio de 10 minutos não.
        $this->travel(61)->seconds();
        $this->flushSession();
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])
            ->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])->assertUnauthorized();
        $this->postJson('/api/backoffice/auth/login', ['email' => $admin->email, 'password' => 'SenhaInterna!2026'])->assertUnprocessable();
        $this->assertGuest('platform');
        $this->travelBack();
    }

    /** S16: % e _ digitados na busca são texto, não curinga. */
    public function test_backoffice_search_treats_percent_and_underscore_as_text(): void
    {
        $admin = $this->admin();
        $this->company('Alfa_1 Consultoria', '11111111000111');
        $this->company('AlfaX1 Consultoria', '22222222000122');
        $this->company('Desconto 100% Ltda', '33333333000133');
        $this->company('Desconto 1000 Ltda', '44444444000144');

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/companies?q='.rawurlencode('Alfa_1'))
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.legal_name', 'Alfa_1 Consultoria');
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/companies?q='.rawurlencode('100%'))
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.legal_name', 'Desconto 100% Ltda');
        // Sem curinga, a busca por trecho continua achando as duas empresas.
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/companies?q=Alfa')
            ->assertOk()->assertJsonCount(2, 'data');
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/search?q='.rawurlencode('Alfa_1'))
            ->assertOk()->assertJsonPath('groups.0.items.0.title', 'Alfa_1 Consultoria')->assertJsonCount(1, 'groups.0.items');
    }

    /** S11: se a auditoria falhar, a sessão de suporte não é criada e ninguém entra como o cliente. */
    public function test_support_access_is_not_opened_when_its_audit_record_fails(): void
    {
        $admin = $this->admin();
        [$subscriptionId, $membershipId] = $this->supportTarget();
        $this->mock(PlatformAudit::class, function ($mock): void {
            $mock->shouldReceive('record')->andReturnUsing(function (?string $adminId, string $action): void {
                if ($action === 'backoffice.support_access_started') {
                    throw new RuntimeException('Falha simulada ao gravar a auditoria.');
                }
            });
        });

        $this->withoutExceptionHandling();
        try {
            $this->actingAs($admin, 'platform')->postJson('/api/backoffice/support/access', ['subscription_id' => $subscriptionId, 'membership_id' => $membershipId, 'reason' => 'Investigar falha reportada']);
            $this->fail('A falha da auditoria deveria interromper o acesso de suporte.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Falha simulada ao gravar a auditoria.', $exception->getMessage());
        }

        $this->assertSame(0, DB::table('platform_support_sessions')->count());
        $this->assertGuest('web');
    }

    /** S18: leituras de dados pessoais no backoffice deixam rastro. */
    public function test_personal_data_reads_are_audited(): void
    {
        $admin = $this->admin();
        $interest = ProductInterest::create([
            'id' => PrefixedUlid::make('INT'), 'name' => 'Pessoa Interessada', 'email' => 'interesse@example.test', 'products' => ['law'], 'profiles' => [],
            'privacy_version' => '2.0', 'status' => 'novo', 'consented_at' => now(), 'last_submitted_at' => now(),
        ]);
        $product = DB::table('products')->where('code', 'law')->first();
        $voucherId = PrefixedUlid::make('VCH');
        DB::table('vouchers')->insert([
            'id' => $voucherId, 'code' => 'AUDITADO10', 'discount_type' => 'percentage', 'discount_value' => 10, 'product_id' => $product->id,
            'status' => 'ativa', 'created_by_platform_admin_id' => $admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/product-interests')->assertOk();
        $this->actingAs($admin, 'platform')->getJson("/api/backoffice/product-interests/{$interest->id}")->assertOk();
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/admins')->assertOk();
        $this->actingAs($admin, 'platform')->getJson("/api/backoffice/admins/{$admin->id}/security-events")->assertOk()
            ->assertJsonMissing(['action' => 'backoffice.platform_admin_security_events_viewed']);
        $this->actingAs($admin, 'platform')->getJson("/api/backoffice/vouchers/{$voucherId}")->assertOk();

        foreach ([
            ['backoffice.product_interests_viewed', null],
            ['backoffice.product_interest_viewed', $interest->id],
            ['backoffice.platform_admins_viewed', null],
            ['backoffice.platform_admin_security_events_viewed', $admin->id],
            ['backoffice.voucher_viewed', $voucherId],
        ] as [$action, $entityId]) {
            $this->assertDatabaseHas('platform_audit_events', array_filter(['action' => $action, 'platform_admin_id' => $admin->id, 'entity_id' => $entityId]));
        }
    }

    private function admin(): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus', 'email' => 'super'.PlatformAdmin::count().'@example.test', 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', 'superadministrador')->value('id'), 'email_verified_at' => now()]);
    }

    private function company(string $name, string $document): string
    {
        $id = PrefixedUlid::make('COM');
        DB::table('companies')->insert(['id' => $id, 'document_type' => 'cnpj', 'document_number' => $document, 'legal_name' => $name, 'status' => 'ativa', 'version' => 1, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    /** @return array{0: string, 1: string} assinatura do Fokus Law e vínculo ativo de um cliente. */
    private function supportTarget(): array
    {
        $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa de Teste', 'cpf' => '12345678901', 'email' => 'pessoa@example.test', 'password' => 'SenhaCliente!2026', 'status' => 'ativa']);
        $product = DB::table('products')->where('code', 'law')->firstOrFail();
        $companyId = $this->company('Empresa para suporte', '12345678000100');
        $membershipId = PrefixedUlid::make('MBS');
        DB::table('company_memberships')->insert(['id' => $membershipId, 'company_id' => $companyId, 'user_id' => $customer->id, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => $companyId, 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
        $subscriptionId = PrefixedUlid::make('ASS');
        DB::table('subscriptions')->insert(['id' => $subscriptionId, 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'ativa', 'open_company_product' => null, 'version' => 1, 'billing_cycle' => 'monthly', 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial']), 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);

        return [$subscriptionId, $membershipId];
    }
}
