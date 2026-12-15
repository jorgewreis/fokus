<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * REI-175: o contexto de empresa exige vínculo ativo com empresa ativa e não removida.
 */
class CompanyContextAvailabilityTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private string $companyId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('', 200)]);

        $this->user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Administrador Teste', 'cpf' => '11144477735',
            'email' => 'admin@example.test', 'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $this->companyId = PrefixedUlid::make('EMP');
        DB::table('companies')->insert([
            'id' => $this->companyId, 'document_type' => 'cnpj', 'document_number' => '11222333000181', 'legal_name' => 'Empresa Teste Ltda',
            'status' => 'ativa', 'version' => 1, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('company_memberships')->insert([
            'id' => PrefixedUlid::make('VNC'), 'company_id' => $this->companyId, 'user_id' => $this->user->id,
            'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo',
            'active_admin_company_id' => $this->companyId, 'version' => 1, 'created_by' => $this->user->id, 'updated_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public function test_active_company_keeps_its_context(): void
    {
        $this->actingAs($this->user)->withSession(['active_company_id' => $this->companyId])
            ->getJson('/api/portal/users')->assertOk();
        $this->actingAs($this->user)->postJson('/api/auth/select-company', ['company_id' => $this->companyId])
            ->assertOk()->assertJsonPath('active_company_id', $this->companyId);
        $this->actingAs($this->user)->getJson('/api/auth/me')->assertOk()->assertJsonPath('companies.0.id', $this->companyId);
    }

    public function test_suspended_company_loses_context_without_running_effects(): void
    {
        DB::table('companies')->where('id', $this->companyId)->update(['status' => 'suspensa']);

        $this->assertCompanyIsUnavailable();
    }

    public function test_removed_company_loses_context_without_running_effects(): void
    {
        // Remoção pelo backoffice: a empresa fica suspensa e marcada como excluída, sem mexer nos vínculos.
        DB::table('companies')->where('id', $this->companyId)->update(['status' => 'suspensa', 'deleted_at' => now()]);

        $this->assertCompanyIsUnavailable();
    }

    public function test_soft_deleted_company_loses_context_even_if_still_marked_active(): void
    {
        DB::table('companies')->where('id', $this->companyId)->update(['deleted_at' => now()]);

        $this->assertCompanyIsUnavailable();
    }

    public function test_login_does_not_open_a_suspended_company_as_context(): void
    {
        DB::table('companies')->where('id', $this->companyId)->update(['status' => 'suspensa']);

        $this->postJson('/api/auth/login', ['document' => '111.444.777-35', 'password' => 'SenhaSegura!2026'])
            ->assertOk()->assertJsonPath('active_company_id', null)->assertJsonPath('companies', []);
        $this->getJson('/api/portal/users')->assertStatus(409);
    }

    private function assertCompanyIsUnavailable(): void
    {
        $users = DB::table('users')->count();
        $memberships = DB::table('company_memberships')->count();

        // Rotas que dependem do contexto são negadas e a empresa sai da sessão.
        $this->actingAs($this->user)->withSession(['active_company_id' => $this->companyId])
            ->getJson('/api/portal/users')
            ->assertForbidden()->assertExactJson(['message' => 'Seu vínculo com a empresa não está ativo.'])
            ->assertSessionMissing('active_company_id');

        // Uma escrita com contexto não chega a executar nenhum efeito.
        $this->actingAs($this->user)->withSession(['active_company_id' => $this->companyId])
            ->postJson('/api/portal/users', [
                'name' => 'Pessoa Convidada', 'email' => 'convidada@example.test', 'cpf' => '52998224725', 'role' => 'member',
            ])
            ->assertForbidden()->assertSessionMissing('active_company_id');
        $this->assertSame($users, DB::table('users')->count());
        $this->assertSame($memberships, DB::table('company_memberships')->count());

        // A empresa não pode ser escolhida de novo, nem aparece entre as disponíveis.
        $this->actingAs($this->user)->withSession(['active_company_id' => $this->companyId])
            ->postJson('/api/auth/select-company', ['company_id' => $this->companyId])
            ->assertForbidden()->assertJsonPath('message', 'Sem acesso a esta empresa.')
            ->assertSessionMissing('active_company_id');
        $this->actingAs($this->user)->getJson('/api/auth/me')->assertOk()->assertJsonPath('companies', []);
    }
}
