<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class MfaRecoveryTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'senha-sintetica-123';

    private string $companyId;

    private string $adminRoleId;

    private string $memberRoleId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->companyId = 'cmp_'.Str::lower(Str::random(26));
        $this->adminRoleId = 'rol_adm_'.Str::lower(Str::random(22));
        $this->memberRoleId = 'rol_mem_'.Str::lower(Str::random(22));
        DB::table('roles')->insert([
            ['id' => $this->adminRoleId, 'code' => 'admin', 'name' => 'Administrador', 'created_at' => now(), 'updated_at' => now()],
            ['id' => $this->memberRoleId, 'code' => 'member', 'name' => 'Membro', 'created_at' => now(), 'updated_at' => now()],
        ]);
        DB::table('companies')->insert([
            'id' => $this->companyId, 'document_type' => 'cnpj', 'document_number' => '12345678000195',
            'legal_name' => 'Empresa Sintética', 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function user(string $roleId, bool $withTotp = true): User
    {
        $id = 'usr_'.Str::lower(Str::random(26));
        DB::table('users')->insert([
            'id' => $id,
            'name' => 'Servidor Sintético',
            'cpf' => str_pad((string) random_int(1, 99999999999), 11, '0', STR_PAD_LEFT),
            'email' => $id.'@example.test',
            'password' => Hash::make(self::PASSWORD),
            'status' => 'ativa',
            'email_verified_at' => now(),
            'oidc_totp_secret' => $withTotp ? Crypt::encryptString('JBSWY3DPEHPK3PXP') : null,
            'oidc_totp_enabled_at' => $withTotp ? now() : null,
            'oidc_totp_last_counter' => $withTotp ? 42 : null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('company_memberships')->insert([
            'id' => 'mbr_'.Str::lower(Str::random(26)), 'company_id' => $this->companyId, 'user_id' => $id,
            'role_id' => $roleId, 'status' => 'ativo', 'version' => 1,
            'created_by' => $id, 'updated_by' => $id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::query()->findOrFail($id);
    }

    private function recoveryRequestFor(User $user, ?\DateTimeInterface $deadline = null): int
    {
        return DB::table('oidc_mfa_recovery_requests')->insertGetId([
            'user_id' => $user->id, 'company_id' => $this->companyId, 'status' => 'pending',
            'requested_at' => now(), 'deadline_at' => $deadline ?? now()->addDays(7),
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public function test_user_requests_recovery_with_password_and_deadline_is_seven_days(): void
    {
        $user = $this->user($this->memberRoleId);

        $this->actingAs($user)->post('/conta/mfa/recuperacao', ['password' => self::PASSWORD])->assertRedirect();

        $row = DB::table('oidc_mfa_recovery_requests')->where('user_id', $user->id)->first();
        $this->assertNotNull($row);
        $this->assertSame('pending', $row->status);
        $this->assertEqualsWithDelta(7 * 86400, strtotime($row->deadline_at) - strtotime($row->requested_at), 5);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'customer.mfa_recovery_requested']);
    }

    public function test_recovery_request_rejects_wrong_password(): void
    {
        $user = $this->user($this->memberRoleId);

        $this->actingAs($user)->post('/conta/mfa/recuperacao', ['password' => 'errada'])
            ->assertSessionHasErrors('password');

        $this->assertDatabaseCount('oidc_mfa_recovery_requests', 0);
    }

    public function test_company_admin_approval_revokes_totp_and_unused_codes(): void
    {
        $requester = $this->user($this->memberRoleId);
        $admin = $this->user($this->adminRoleId);
        $requestId = $this->recoveryRequestFor($requester);
        DB::table('oidc_recovery_codes')->insert([
            'user_id' => $requester->id, 'code_hash' => hash('sha256', 'ABC'), 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs($admin)->post("/portal/mfa-recuperacao/{$requestId}/aprovar")->assertRedirect();

        $requester->refresh();
        $this->assertNull($requester->oidc_totp_secret);
        $this->assertNull($requester->oidc_totp_enabled_at);
        $this->assertNull($requester->oidc_totp_last_counter);
        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'approved', 'decided_by_user_id' => $admin->id]);
        $this->assertDatabaseMissing('oidc_recovery_codes', ['user_id' => $requester->id, 'used_at' => null]);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'customer.mfa_recovery_approved']);
    }

    public function test_non_admin_member_cannot_approve(): void
    {
        $requester = $this->user($this->memberRoleId);
        $colleague = $this->user($this->memberRoleId);
        $requestId = $this->recoveryRequestFor($requester);

        $this->actingAs($colleague)->post("/portal/mfa-recuperacao/{$requestId}/aprovar")->assertForbidden();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'pending']);
        $requester->refresh();
        $this->assertNotNull($requester->oidc_totp_enabled_at);
    }

    public function test_admin_cannot_approve_own_request(): void
    {
        $admin = $this->user($this->adminRoleId);
        $requestId = $this->recoveryRequestFor($admin);

        $this->actingAs($admin)->post("/portal/mfa-recuperacao/{$requestId}/aprovar")->assertForbidden();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'pending']);
    }

    public function test_expired_request_cannot_be_approved(): void
    {
        $requester = $this->user($this->memberRoleId);
        $admin = $this->user($this->adminRoleId);
        $requestId = $this->recoveryRequestFor($requester, now()->subMinute());

        $this->actingAs($admin)->post("/portal/mfa-recuperacao/{$requestId}/aprovar")->assertRedirect();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'expired']);
        $requester->refresh();
        $this->assertNotNull($requester->oidc_totp_enabled_at);
    }

    public function test_approval_is_cancelled_when_requester_lost_membership_in_the_company(): void
    {
        $requester = $this->user($this->memberRoleId);
        $admin = $this->user($this->adminRoleId);
        $requestId = $this->recoveryRequestFor($requester);
        DB::table('company_memberships')->where('user_id', $requester->id)->update(['status' => 'suspenso']);

        $this->actingAs($admin)->post("/portal/mfa-recuperacao/{$requestId}/aprovar")->assertRedirect();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'cancelled']);
        $requester->refresh();
        $this->assertNotNull($requester->oidc_totp_enabled_at);
        $this->assertDatabaseMissing('platform_audit_events', ['action' => 'customer.mfa_recovery_approved']);
    }

    public function test_support_session_cannot_approve_recovery_on_behalf_of_the_company(): void
    {
        $requester = $this->user($this->memberRoleId);
        $admin = $this->user($this->adminRoleId);
        $requestId = $this->recoveryRequestFor($requester);

        $this->actingAs($admin)
            ->withSession(['support_session_id' => 'sup_sintetico'])
            ->post("/portal/mfa-recuperacao/{$requestId}/aprovar")
            ->assertForbidden();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'pending']);
        $requester->refresh();
        $this->assertNotNull($requester->oidc_totp_enabled_at);
    }
}
