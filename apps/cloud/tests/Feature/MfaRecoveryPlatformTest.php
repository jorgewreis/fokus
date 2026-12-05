<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class MfaRecoveryPlatformTest extends TestCase
{
    use RefreshDatabase;

    private string $companyId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->companyId = 'cmp_'.Str::lower(Str::random(26));
        DB::table('companies')->insert([
            'id' => $this->companyId, 'document_type' => 'cnpj', 'document_number' => '12345678000195',
            'legal_name' => 'Empresa Sintética', 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function platformAdmin(): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => 'pad_'.Str::lower(Str::random(26)), 'name' => 'Equipe Sintética',
            'email' => 'plataforma-'.Str::lower(Str::random(8)).'@example.test', 'password' => Hash::make('senha-interna-123'),
            'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', 'superadministrador')->value('id'),
            'email_verified_at' => now(),
        ]);
    }

    private function requesterWithPendingRecovery(): array
    {
        $id = 'usr_'.Str::lower(Str::random(26));
        DB::table('users')->insert([
            'id' => $id, 'name' => 'Servidor Sintético', 'cpf' => '98765432100', 'email' => $id.'@example.test',
            'password' => Hash::make('senha-sintetica-123'), 'status' => 'ativa', 'email_verified_at' => now(),
            'oidc_totp_secret' => 'segredo-sintetico', 'oidc_totp_enabled_at' => now(), 'oidc_totp_last_counter' => 42,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $roleId = DB::table('roles')->where('code', 'member')->value('id') ?? 'rol_mem_'.Str::lower(Str::random(22));
        if (! DB::table('roles')->where('id', $roleId)->exists()) {
            DB::table('roles')->insert(['id' => $roleId, 'code' => 'member', 'name' => 'Membro', 'created_at' => now(), 'updated_at' => now()]);
        }
        DB::table('company_memberships')->insert([
            'id' => 'mbr_'.Str::lower(Str::random(26)), 'company_id' => $this->companyId, 'user_id' => $id,
            'role_id' => $roleId, 'status' => 'ativo', 'version' => 1, 'created_by' => $id, 'updated_by' => $id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $requestId = DB::table('oidc_mfa_recovery_requests')->insertGetId([
            'user_id' => $id, 'company_id' => $this->companyId, 'status' => 'pending',
            'requested_at' => now(), 'deadline_at' => now()->addDays(7), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return [User::query()->findOrFail($id), $requestId];
    }

    public function test_platform_admin_approves_recovery_with_own_identity(): void
    {
        [$requester, $requestId] = $this->requesterWithPendingRecovery();
        $admin = $this->platformAdmin();

        $this->actingAs($admin, 'platform')
            ->postJson("/api/backoffice/mfa-recuperacao/{$requestId}/aprovar")
            ->assertOk();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', [
            'id' => $requestId, 'status' => 'approved', 'decided_by_platform_admin_id' => $admin->id, 'decided_by_user_id' => null,
        ]);
        $requester->refresh();
        $this->assertNull($requester->oidc_totp_secret);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'customer.mfa_recovery_approved', 'platform_admin_id' => $admin->id]);
    }

    public function test_platform_approval_is_refused_during_a_support_session(): void
    {
        [$requester, $requestId] = $this->requesterWithPendingRecovery();
        $admin = $this->platformAdmin();

        $this->actingAs($admin, 'platform')
            ->withSession(['support_session_id' => 'sup_sintetico'])
            ->postJson("/api/backoffice/mfa-recuperacao/{$requestId}/aprovar")
            ->assertForbidden();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $requestId, 'status' => 'pending']);
        $requester->refresh();
        $this->assertNotNull($requester->oidc_totp_enabled_at);
    }
}
