<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Empresas na tela de login (24/12/2026): lista pública por sistema e entrada direto na empresa escolhida. */
class LoginCompaniesTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'SenhaSegura!2026';

    private const AUTHOR = 'USR000000000000000000000000001';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
    }

    public function test_login_screen_lists_the_companies_of_each_system_with_only_id_and_name(): void
    {
        $beta = $this->company('Beta Advocacia Ltda', '11222333000181');
        $this->subscribe($beta, 'law');
        $alpha = $this->company('Razão Social Alfa Ltda', '11444777000161');
        $this->subscribe($alpha, 'law', 'Alfa Pública');
        $this->subscribe($alpha, 'lead');
        $suspended = $this->company('Suspensa Ltda', '22333444000181');
        $this->subscribe($suspended, 'law', status: 'suspensa');
        $inactive = $this->company('Inativa Ltda', '33444555000181', status: 'suspensa');
        $this->subscribe($inactive, 'law');
        $this->company('Sem Assinatura Ltda', '44555666000181');

        $this->getJson('/api/auth/login-companies')->assertOk()->assertExactJson([
            'law' => [['id' => $alpha, 'name' => 'Alfa Pública'], ['id' => $beta, 'name' => 'Beta Advocacia Ltda']],
            'lead' => [['id' => $alpha, 'name' => 'Razão Social Alfa Ltda']],
        ]);
    }

    public function test_company_registered_with_a_cpf_is_listed_only_by_its_public_name(): void
    {
        $person = $this->company('Pessoa Fictícia da Silva', '11144477735', 'cpf');
        $this->subscribe($person, 'law', 'Unidade Fictícia');
        $this->subscribe($person, 'lead');

        $this->getJson('/api/auth/login-companies')->assertOk()
            ->assertExactJson(['law' => [['id' => $person, 'name' => 'Unidade Fictícia']], 'lead' => []])
            ->assertDontSee('Pessoa Fictícia');
    }

    public function test_login_opens_the_chosen_company_when_the_account_has_more_than_one(): void
    {
        $user = $this->user();
        $first = $this->company('Primeira Ltda', '11222333000181');
        $second = $this->company('Segunda Ltda', '11444777000161');
        foreach ([$first, $second] as $company) {
            $this->subscribe($company, 'law');
            $this->link($user, $company);
        }

        $this->login()->assertOk()->assertJsonPath('active_company_id', null)->assertSessionMissing('oidc_login_company');
        $this->postJson('/api/auth/logout')->assertNoContent();
        $this->login($second)->assertOk()->assertJsonPath('active_company_id', $second)
            ->assertSessionHas('oidc_login_company', ['user_id' => $user->id, 'company_id' => $second]);
        $this->getJson('/api/auth/me')->assertOk()->assertJsonPath('active_company_id', $second);
    }

    public function test_login_refuses_a_company_the_account_is_not_linked_to_only_after_the_password(): void
    {
        $user = $this->user();
        $own = $this->company('Própria Ltda', '11222333000181');
        $this->subscribe($own, 'law');
        $this->link($user, $own);
        $other = $this->company('Alheia Ltda', '11444777000161');
        $this->subscribe($other, 'law');

        $this->postJson('/api/auth/login', ['cpf' => '11144477735', 'password' => 'SenhaErrada!2026', 'company_id' => $other])
            ->assertUnprocessable()->assertExactJson(['message' => 'CPF/CNPJ ou senha inválidos.']);
        $this->login($other)->assertUnprocessable()
            ->assertExactJson(['message' => 'Sua conta não está ligada à empresa escolhida. Escolha outra ou fale com o responsável por ela.']);
        $this->assertGuest('web');
        $this->login($own)->assertOk()->assertJsonPath('active_company_id', $own);
    }

    /** A empresa sem unidade no módulo novo continua no Law do Cloud, mesmo com o endereço do módulo configurado. */
    public function test_only_a_company_linked_to_the_new_law_module_goes_to_it(): void
    {
        config(['services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback']);
        $user = $this->user();
        $court = $this->company('Vara Fictícia', '11222333000181');
        $office = $this->company('Escritório Fictício', '11444777000161');
        foreach ([$court, $office] as $company) {
            $this->subscribe($company, 'law');
            $this->link($user, $company);
        }
        $this->lawUnit($user, $court, 'vara-ficticia');
        $this->lawUnit($user, $office, null);

        $this->login($court)->assertOk()->assertJsonPath('systems.0.url', 'https://law.example.test/auth/login');
        $this->login($office)->assertOk()->assertJsonPath('systems.0.url', '/portal/fokus-law');
        $this->login()->assertOk()->assertJsonPath('active_company_id', null)->assertJsonPath('systems.0.url', '/portal/fokus-law');
    }

    public function test_an_inactive_unit_does_not_send_the_company_to_the_new_law_module(): void
    {
        config(['services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback']);
        $user = $this->user();
        $court = $this->company('Vara Fictícia', '11222333000181');
        $this->subscribe($court, 'law');
        $this->link($user, $court);
        $this->lawUnit($user, $court, 'vara-ficticia', 'inativo');

        $this->login()->assertOk()->assertJsonPath('systems.0.url', '/portal/fokus-law');
    }

    private function lawUnit(User $user, string $companyId, ?string $lawUnitId, string $status = 'ativo'): void
    {
        DB::table('law_units')->insert([
            'id' => PrefixedUlid::make('LUN'), 'company_id' => $companyId, 'name' => 'Unidade Fictícia', 'status' => $status,
            'law_organization_id' => $lawUnitId ? 'org-ficticia' : null, 'law_unit_id' => $lawUnitId,
            'created_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function login(?string $companyId = null)
    {
        return $this->postJson('/api/auth/login', ['cpf' => '111.444.777-35', 'password' => self::PASSWORD, 'company_id' => $companyId]);
    }

    private function user(): User
    {
        return User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Teste', 'cpf' => '11144477735', 'email' => 'pessoa@example.test',
            'password' => self::PASSWORD, 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
    }

    private function company(string $name, string $document, string $type = 'cnpj', string $status = 'ativa'): string
    {
        $id = PrefixedUlid::make('EMP');
        DB::table('companies')->insert([
            'id' => $id, 'document_type' => $type, 'document_number' => $document, 'legal_name' => $name, 'status' => $status,
            'version' => 1, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function link(User $user, string $companyId): void
    {
        DB::table('company_memberships')->insert([
            'id' => PrefixedUlid::make('VNC'), 'company_id' => $companyId, 'user_id' => $user->id,
            'role_id' => DB::table('roles')->where('code', 'usuario')->value('id'), 'status' => 'ativo', 'version' => 1,
            'created_by' => self::AUTHOR, 'updated_by' => self::AUTHOR, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function subscribe(string $companyId, string $product, ?string $publicName = null, string $status = 'ativa'): void
    {
        $productId = DB::table('products')->where('code', $product)->value('id');
        DB::table('subscriptions')->insert([
            'id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $productId, 'public_name' => $publicName, 'status' => $status,
            'open_company_product' => $companyId.'-'.$productId, 'version' => 1, 'billing_cycle' => 'monthly',
            'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(), 'provider_subscription_id' => PrefixedUlid::make('TST'),
            'created_by' => self::AUTHOR, 'updated_by' => self::AUTHOR, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }
}
