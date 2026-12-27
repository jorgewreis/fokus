<?php

namespace Tests\Feature;

use App\Http\Middleware\VerifyLawServiceSignature;
use App\Mail\FokusLawSystemMail;
use App\Models\User;
use App\Services\LawAccessLifecycle;
use App\Services\LawAuthorizationService;
use App\Services\LawDatajudSearch;
use App\Services\LawUnitDeliveries;
use App\Services\LawUnitProjection;
use App\Services\LawUnitSummaryProjection;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class LawPermissionsTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private string $companyId;

    private string $unitId;

    private array $roles;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->admin = $this->user('Admin', '11144477735', 'law-admin@example.test');
        $this->companyId = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $this->companyId, 'document_type' => 'cpf', 'document_number' => '11144477735',
            'legal_name' => 'Empresa Law', 'status' => 'ativa', 'version' => 1,
            'created_by' => $this->admin->id, 'updated_by' => $this->admin->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->membership($this->admin, 'admin');
        $product = DB::table('products')->where('code', 'law')->firstOrFail();
        $contactsModule = DB::table('modules')->where('product_id', $product->id)->where('module_code', 'contatos')
            ->where('status', 'ativo')->where('publication_state', 'publicado')->firstOrFail();
        $subscriptionId = PrefixedUlid::make('ASS');
        DB::table('subscriptions')->insert([
            'id' => $subscriptionId, 'company_id' => $this->companyId, 'product_id' => $product->id,
            'status' => 'ativa', 'open_company_product' => $this->companyId.'-'.$product->id, 'version' => 1,
            'billing_cycle' => 'monthly', 'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(),
            'commercial_snapshot' => json_encode(['segment' => 'setor_publico']), 'created_by' => $this->admin->id,
            'updated_by' => $this->admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('subscription_items')->insert([
            'id' => PrefixedUlid::make('ITM'), 'company_id' => $this->companyId, 'subscription_id' => $subscriptionId,
            'module_id' => $contactsModule->id, 'name_snapshot' => $contactsModule->name, 'quantity' => 1,
            'unit_price_snapshot' => $contactsModule->monthly_price, 'conditions_snapshot' => json_encode(['segment_code' => 'setor_publico']),
            'version' => 1, 'created_by' => $this->admin->id, 'updated_by' => $this->admin->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->unitId = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $this->unitId, 'company_id' => $this->companyId, 'name' => 'Setor Central',
            'status' => 'ativo', 'created_by' => $this->admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->roles = app(LawAuthorizationService::class)->provisionUnitRoles($this->companyId, $this->unitId, $this->admin->id);
        DB::table('law_user_active_units')->insert([
            'user_id' => $this->admin->id, 'company_id' => $this->companyId, 'law_unit_id' => $this->unitId,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public function test_company_admin_can_change_unit_time_zone_and_non_admin_cannot(): void
    {
        $this->assertSame('America/Bahia', DB::table('law_units')->where('id', $this->unitId)->value('time_zone'));

        $this->actingAs($this->admin)->withSession(['active_company_id' => $this->companyId])
            ->patchJson('/api/law/units/'.$this->unitId, ['time_zone' => 'America/Sao_Paulo'])
            ->assertOk()->assertJsonPath('time_zone', 'America/Sao_Paulo');
        $this->assertSame('America/Sao_Paulo', DB::table('law_units')->where('id', $this->unitId)->value('time_zone'));

        $this->actingAs($this->admin)->withSession(['active_company_id' => $this->companyId])
            ->patchJson('/api/law/units/'.$this->unitId, ['time_zone' => 'Mars/Olympus_Mons'])
            ->assertUnprocessable();

        $viewer = $this->user('Visualizador de fuso', '01234567890', 'timezone-viewer@example.test');
        $membershipId = $this->membership($viewer, 'usuario');
        $this->lawMembership($membershipId, $this->roles['viewer']);
        $this->actingAs($viewer)->withSession(['active_company_id' => $this->companyId])
            ->patchJson('/api/law/units/'.$this->unitId, ['time_zone' => 'America/Los_Angeles'])
            ->assertForbidden();
        $this->assertSame('America/Sao_Paulo', DB::table('law_units')->where('id', $this->unitId)->value('time_zone'));
    }

    public function test_unit_summary_is_signed_and_carries_plan_and_modules(): void
    {
        Http::fake(['*' => Http::response(['status' => 'stored'], 200)]);
        config(['services.law_api' => ['url' => 'https://law.test', 'issuer' => 'fokus-cloud', 'projection_secret' => 'segredo-de-teste']]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        DB::table('subscriptions')->where('company_id', $this->companyId)->update([
            'commercial_snapshot' => json_encode(['plan_code' => 'essencial', 'plan_name' => 'Essencial']),
        ]);
        // Identidade institucional (REI-836): o administrador preenche no setor e o resumo leva ao Law.
        $this->actingAs($this->admin)->withSession(['active_company_id' => $this->companyId])
            ->patchJson('/api/law/units/'.$this->unitId, ['court_name' => 'Tribunal Sintético', 'comarca' => 'Comarca Sintética',
                'court_division' => '1ª Vara Sintética', 'cnj_organ_code' => '0001', 'logo_url' => 'https://assets.example.test/logo.png',
                'institutional_email' => 'vara@example.test', 'time_zone' => 'America/Sao_Paulo'])
            ->assertOk()->assertJsonPath('comarca', 'Comarca Sintética')->assertJsonPath('time_zone', 'America/Sao_Paulo');
        $this->actingAs($this->admin)->withSession(['active_company_id' => $this->companyId])
            ->patchJson('/api/law/units/'.$this->unitId, ['logo_url' => 'http://assets.example.test/logo.png'])->assertStatus(422);

        $this->assertSame(1, app(LawUnitSummaryProjection::class)->forCompany($this->companyId));

        Http::assertSent(function ($request): bool {
            $body = $request->data();
            $expected = LawInternalSignature::sign('segredo-de-teste', $request->header('x-fokus-timestamp')[0],
                $request->header('x-fokus-nonce')[0], '/internal/unit-summaries', ['fokus-cloud', 'tjba', '1vcrime-ilheus', $body['payload']]);
            $payload = json_decode(base64_decode($body['payload']), true);

            return str_ends_with($request->url(), '/internal/unit-summaries')
                && hash_equals($expected, $request->header('x-fokus-signature')[0])
                && $payload['unit']['name'] === 'Setor Central'
                && $payload['unit']['organization_name'] === 'Empresa Law'
                && $payload['unit']['comarca'] === 'Comarca Sintética'
                && $payload['unit']['cnj_organ_code'] === '0001'
                && $payload['unit']['logo_url'] === 'https://assets.example.test/logo.png'
                && $payload['unit']['email'] === 'vara@example.test'
                && $payload['unit']['time_zone'] === 'America/Sao_Paulo'
                && $payload['subscription']['status'] === 'active'
                && $payload['subscription']['plan_code'] === 'essencial'
                && $payload['subscription']['plan_name'] === 'Essencial'
                && is_array($payload['subscription']['offers'])
                && count($payload['subscription']['modules']) === 1
                && $payload['subscription']['modules'][0]['code'] === 'contatos'
                && $payload['subscription']['modules'][0]['status'] === 'active';
        });
    }

    public function test_the_unit_summary_without_plan_modules_keeps_offers_as_an_object(): void
    {
        config(['services.law_api' => ['url' => 'https://law-api.example.test', 'issuer' => 'fokus-cloud', 'projection_secret' => 'segredo-de-teste']]);
        Http::fake(['*' => Http::response(['status' => 'stored'])]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        DB::table('plan_modules')->delete();

        $this->assertSame(1, app(LawUnitSummaryProjection::class)->forCompany($this->companyId));

        // O Law recusa uma lista neste campo; a conferência é no texto, porque json_decode em vetor esconderia a diferença.
        Http::assertSent(fn ($request): bool => str_contains(base64_decode($request->data()['payload']), '"offers":{}'));
    }

    public function test_the_unit_summary_finds_the_contract_under_the_older_product_code(): void
    {
        // O login, os módulos e a cobrança aceitam os dois códigos do produto; o resumo precisa enxergar o mesmo contrato.
        $current = app(LawUnitSummaryProjection::class)->subscription($this->companyId);
        DB::table('products')->where('code', 'law')->update(['code' => 'fokus-law']);

        $older = app(LawUnitSummaryProjection::class)->subscription($this->companyId);

        $this->assertSame('active', $older['status']);
        $this->assertSame(['contatos'], array_column($older['modules'], 'code'));
        $this->assertSame($current, $older);
    }

    public function test_company_administrator_without_assignment_is_projected_as_unit_administrator(): void
    {
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'fokus-cloud', 'projection_secret' => 'segredo-de-teste']]);
        $online = true;
        Http::fake(function () use (&$online) {
            return $online ? Http::response(['status' => 'active']) : Http::response([], 503);
        });
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $adminMembership = (string) DB::table('company_memberships')->where('company_id', $this->companyId)->where('user_id', $this->admin->id)->value('id');
        $plain = $this->user('Pessoa sem setor', '39053344705', 'sem-setor@example.test');
        $plainMembership = $this->membership($plain, 'usuario');

        // Quem não administra a empresa e não tem lotação não é enviado.
        $this->assertSame(0, app(LawUnitProjection::class)->forMembership($plainMembership));
        Http::assertNothingSent();

        $this->assertSame(1, app(LawUnitProjection::class)->forMembership($adminMembership));
        Http::assertSent(fn ($request): bool => $request['subject'] === $this->admin->id && $request['unit_id'] === '1vcrime-ilheus'
            && $request['role_code'] === 'administrator' && $request['valid_until'] === null);

        // Uma recusa do Law no envio do administrador aparece como acesso pendente no setor, mesmo sem lotação.
        $online = false;
        app(LawUnitProjection::class)->forMembership($adminMembership);
        $this->assertSame(1, app(LawUnitDeliveries::class)->unitPayload(DB::table('law_units')->where('id', $this->unitId)->first(), [])['pending_people']);
        $online = true;
        // A marca fica mesmo no envio sem resposta: o Law pode ter gravado o acesso antes de a resposta se perder.
        $this->assertNotNull(DB::table('law_unit_deliveries')->where('company_membership_id', $adminMembership)->where('status', 'falhou')->value('content'));

        // Deixou de administrar a empresa: o acesso que seguiu por este caminho é retirado no Law.
        DB::table('company_memberships')->where('id', $adminMembership)->update(['role_id' => DB::table('roles')->where('code', 'usuario')->value('id')]);
        $this->assertSame(1, app(LawUnitProjection::class)->forMembership($adminMembership));
        Http::assertSent(fn ($request): bool => $request['subject'] === $this->admin->id && $request['role_code'] === null);
    }

    public function test_the_last_unit_admin_keeps_law_access_until_another_admin_exists(): void
    {
        $first = $this->user('Primeira gestora', '52998224725', 'unit-admin-first@example.test');
        $firstMembership = $this->membership($first, 'usuario');
        $this->lawMembership($firstMembership, $this->roles['unit_admin']);
        $session = ['active_company_id' => $this->companyId];
        $version = fn (string $id): int => (int) DB::table('company_memberships')->where('id', $id)->value('version');
        $lawVersion = fn (string $id): int => (int) DB::table('law_unit_memberships')->where('company_membership_id', $id)->value('version');

        // Única administradora do setor: não perde o perfil, nem é suspensa ou removida da empresa.
        $this->actingAs($this->admin)->withSession($session)->putJson("/api/portal/users/{$firstMembership}/law-access", [
            'law_unit_id' => $this->unitId, 'law_access_role_id' => $this->roles['operator'], 'version' => $lawVersion($firstMembership),
        ])->assertStatus(422)->assertJsonPath('message', 'O setor precisa manter ao menos um administrador ativo.');
        // Mandar o próprio perfil de administrador junto com a suspensão também não passa.
        $this->actingAs($this->admin)->withSession($session)->putJson("/api/portal/users/{$firstMembership}/law-access", [
            'law_unit_id' => $this->unitId, 'law_access_role_id' => $this->roles['unit_admin'], 'status' => 'suspenso', 'version' => $lawVersion($firstMembership),
        ])->assertStatus(422)->assertJsonPath('message', 'O setor precisa manter ao menos um administrador ativo.');
        foreach (['suspenso', 'removido'] as $status) {
            $this->actingAs($this->admin)->withSession($session)->patchJson("/api/portal/users/{$firstMembership}", [
                'status' => $status, 'version' => $version($firstMembership),
            ])->assertStatus(422)->assertJsonPath('message', 'O setor precisa manter ao menos um administrador ativo.');
        }
        $this->assertSame('ativo', DB::table('company_memberships')->where('id', $firstMembership)->value('status'));

        // Com outra administradora ativa no setor, a primeira pode ser suspensa.
        $second = $this->user('Segunda gestora', '16899535009', 'unit-admin-second@example.test');
        $secondMembership = $this->membership($second, 'usuario');
        $this->lawMembership($secondMembership, $this->roles['unit_admin']);
        $this->actingAs($this->admin)->withSession($session)->patchJson("/api/portal/users/{$firstMembership}", [
            'status' => 'suspenso', 'version' => $version($firstMembership),
        ])->assertOk();
        // Agora a segunda é a única ativa.
        $this->actingAs($this->admin)->withSession($session)->patchJson("/api/portal/users/{$secondMembership}", [
            'status' => 'removido', 'version' => $version($secondMembership),
        ])->assertStatus(422);
    }

    public function test_unit_summary_skips_units_not_linked_to_law(): void
    {
        Http::fake();
        config(['services.law_api' => ['url' => 'https://law.test', 'issuer' => 'fokus-cloud', 'projection_secret' => 'segredo-de-teste']]);

        $this->assertSame(0, app(LawUnitSummaryProjection::class)->forCompany($this->companyId));
        Http::assertNothingSent();
    }

    public function test_scheduled_cancellation_preserves_access_until_its_effective_date(): void
    {
        DB::table('subscriptions')->where('company_id', $this->companyId)->update(['status' => 'cancelamento_agendado', 'cancel_at' => now()->addDay()]);
        $this->actingAs($this->admin)->withSession(['active_company_id' => $this->companyId])->getJson('/api/law/contacts')->assertOk();
        $this->travel(2)->days();
        $this->getJson('/api/law/contacts')->assertForbidden();
    }

    public function test_removed_modules_no_longer_grant_permissions(): void
    {
        DB::table('subscription_items')->where('company_id', $this->companyId)->update(['deleted_at' => now()]);
        $this->actingAs($this->admin)->withSession(['active_company_id' => $this->companyId])->getJson('/api/law/contacts')->assertForbidden();
    }

    public function test_permissions_are_enforced_on_direct_api_calls_and_scoped_to_the_active_unit(): void
    {
        $viewer = $this->user('Visualizador', '52998224725', 'viewer@example.test');
        $membershipId = $this->membership($viewer, 'usuario');
        $this->lawMembership($membershipId, $this->roles['viewer']);
        DB::table('law_user_active_units')->insert([
            'user_id' => $viewer->id, 'company_id' => $this->companyId, 'law_unit_id' => $this->unitId,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $session = ['active_company_id' => $this->companyId];
        $this->actingAs($viewer)->withSession($session)->getJson('/api/law/notifications')->assertOk();
        $this->actingAs($viewer)->withSession($session)->patchJson('/api/law/notifications/NOT-inexistente/read')->assertForbidden();
        $this->actingAs($viewer)->withSession($session)->getJson('/api/portal/users')->assertForbidden();

        $otherUnit = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $otherUnit, 'company_id' => $this->companyId, 'name' => 'Outro setor',
            'status' => 'ativo', 'created_by' => $this->admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->actingAs($viewer)->withSession($session)->postJson('/api/law/active-unit', ['unit_id' => $otherUnit])->assertForbidden();
    }

    public function test_local_role_manager_cannot_escalate_permissions_or_edit_protected_roles(): void
    {
        $unitAdmin = $this->user('Admin local', '52998224725', 'unit-admin@example.test');
        $membershipId = $this->membership($unitAdmin, 'gestor');
        $this->lawMembership($membershipId, $this->roles['unit_admin']);
        DB::table('law_user_active_units')->insert([
            'user_id' => $unitAdmin->id, 'company_id' => $this->companyId, 'law_unit_id' => $this->unitId,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $session = ['active_company_id' => $this->companyId];

        $this->actingAs($unitAdmin)->withSession($session)->patchJson('/api/law/access/roles/'.$this->roles['operator'], [
            'name' => 'Nome alterado', 'version' => 1,
        ])->assertUnprocessable();

        $this->actingAs($unitAdmin)->withSession($session)->postJson('/api/law/access/roles', [
            'law_unit_id' => $this->unitId, 'name' => 'Perfil acima do alcance',
            'permission_codes' => ['law.subscription.manage'],
        ])->assertForbidden();

        $this->actingAs($unitAdmin)->withSession($session)->postJson('/api/law/access/roles', [
            'law_unit_id' => $this->unitId, 'name' => 'Perfil operacional',
            'permission_codes' => ['law.contacts.view'],
        ])->assertCreated();
    }

    public function test_user_directory_does_not_return_full_cpf_and_invite_requires_explicit_unit_role(): void
    {
        $session = ['active_company_id' => $this->companyId];
        $this->actingAs($this->admin)->withSession($session)->getJson('/api/portal/users')
            ->assertOk()->assertJsonMissingPath('0.cpf');

        $this->actingAs($this->admin)->withSession($session)->postJson('/api/portal/users', [
            'name' => 'Pessoa convidada', 'cpf' => '52998224725', 'email' => 'invite@example.test',
        ])->assertUnprocessable();

        $this->actingAs($this->admin)->withSession($session)->postJson('/api/portal/users', [
            'name' => 'Pessoa convidada', 'cpf' => '52998224725', 'email' => 'invite@example.test',
            'law_assignments' => [['unit_id' => $this->unitId, 'role_id' => $this->roles['operator']]],
        ])->assertCreated();
        $membership = DB::table('company_memberships')->where('company_id', $this->companyId)->where('status', 'pendente')->first();
        $this->assertNotNull($membership);
        $this->assertDatabaseHas('law_unit_memberships', [
            'company_membership_id' => $membership->id, 'law_unit_id' => $this->unitId,
            'law_access_role_id' => $this->roles['operator'], 'status' => 'pendente',
        ]);
        $this->assertDatabaseMissing('law_unit_memberships', [
            'company_membership_id' => $membership->id, 'status' => 'ativo',
        ]);
    }

    public function test_batch_invitations_are_simulated_by_default_and_then_sent_row_by_row(): void
    {
        Mail::fake();
        $session = ['active_company_id' => $this->companyId];
        $assignment = [['unit_id' => $this->unitId, 'role_id' => $this->roles['operator']]];
        $rows = [
            ['name' => 'Servidora Um', 'cpf' => '39053344705', 'email' => 'um@example.test', 'law_assignments' => $assignment],
            ['name' => 'Servidor Dois', 'cpf' => '01234567890', 'email' => 'dois@example.test', 'law_assignments' => $assignment],
            ['name' => 'CPF inválido', 'cpf' => '12345678900', 'email' => 'tres@example.test', 'law_assignments' => $assignment],
            ['name' => 'CPF repetido', 'cpf' => '39053344705', 'email' => 'quatro@example.test', 'law_assignments' => $assignment],
        ];

        $this->actingAs($this->admin)->withSession($session)->postJson('/api/portal/users/batch', ['rows' => $rows])
            ->assertOk()
            ->assertJsonPath('dry_run', true)
            ->assertJsonPath('batch_id', null)
            ->assertJsonPath('summary.erros', 2)
            ->assertJsonPath('rows.0.status', 'validar_novo_convite')
            ->assertJsonMissingPath('rows.0.cpf')
            ->assertJsonMissing(['39053344705']);
        $this->assertDatabaseMissing('users', ['email' => 'um@example.test']);
        Mail::assertNothingSent();

        $this->actingAs($this->admin)->withSession($session)->postJson('/api/portal/users/batch', ['rows' => $rows, 'dry_run' => false])
            ->assertOk()
            ->assertJsonPath('dry_run', false)
            ->assertJsonPath('summary.convidados', 2)
            ->assertJsonPath('summary.erros', 2)
            ->assertJsonPath('rows.0.status', 'convidado')
            ->assertJsonPath('rows.2.status', 'erro')
            ->assertJsonPath('rows.3.status', 'erro');
        $this->assertDatabaseHas('users', ['email' => 'um@example.test', 'status' => 'pendente']);
        $this->assertDatabaseHas('users', ['email' => 'dois@example.test', 'status' => 'pendente']);
        $this->assertDatabaseMissing('users', ['email' => 'tres@example.test']);
        $this->assertDatabaseMissing('users', ['email' => 'quatro@example.test']);
        $this->assertSame(2, DB::table('law_unit_memberships')->where('law_unit_id', $this->unitId)->where('status', 'pendente')->count());
        Mail::assertSent(FokusLawSystemMail::class, 2);
    }

    public function test_batch_rejects_more_than_200_rows_and_requires_unit_permission(): void
    {
        $session = ['active_company_id' => $this->companyId];
        $row = ['name' => 'Pessoa', 'cpf' => '39053344705', 'email' => 'x@example.test', 'law_assignments' => [['unit_id' => $this->unitId, 'role_id' => $this->roles['operator']]]];
        $this->actingAs($this->admin)->withSession($session)->postJson('/api/portal/users/batch', ['rows' => array_fill(0, 201, $row)])
            ->assertUnprocessable();

        $viewer = $this->user('Visualizador', '01234567890', 'viewer-batch@example.test');
        $this->membership($viewer, 'usuario');
        $this->actingAs($viewer)->withSession($session)->postJson('/api/portal/users/batch', ['rows' => [$row]])
            ->assertForbidden();
    }

    public function test_projection_grants_mapped_law_role_only_for_linked_units(): void
    {
        Http::fake(['*' => Http::response(['status' => 'active'], 200)]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        $operator = $this->user('Operadora', '39053344705', 'operadora-projecao@example.test');
        $membershipId = $this->membership($operator, 'usuario');
        $this->lawMembership($membershipId, $this->roles['operator']);

        $this->assertSame(0, app(LawUnitProjection::class)->forMembership($membershipId));
        Http::assertNothingSent();

        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $this->assertSame(1, app(LawUnitProjection::class)->forMembership($membershipId));
        Http::assertSent(fn ($request): bool => $request->url() === 'http://law.test/internal/unit-projections'
            && $request['subject'] === $operator->id && $request['unit_id'] === '1vcrime-ilheus'
            && $request['organization_id'] === 'tjba' && $request['role_code'] === 'server'
            && $request->hasHeader('x-fokus-signature') && $request->hasHeader('x-fokus-timestamp'));
    }

    public function test_projection_signature_covers_a_single_use_nonce_method_and_path(): void
    {
        Http::fake(['*' => Http::response(['status' => 'active'], 200)]);
        $secret = str_repeat('s', 40);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => $secret]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $operator = $this->user('Operador Assinado', '74682489070', 'operador-assinado@example.test');
        $membershipId = $this->membership($operator, 'usuario');
        $this->lawMembership($membershipId, $this->roles['operator']);

        app(LawUnitProjection::class)->forMembership($membershipId);
        app(LawUnitProjection::class)->forMembership($membershipId);

        $nonces = [];
        Http::assertSent(function ($request) use ($secret, $operator, &$nonces): bool {
            $nonce = $request->header('x-fokus-nonce')[0] ?? '';
            $nonces[] = $nonce;
            $expected = LawInternalSignature::sign($secret, $request->header('x-fokus-timestamp')[0], $nonce, '/internal/unit-projections',
                ['https://cloud.test', $operator->id, 'tjba', '1vcrime-ilheus', 'server', '-', '-']);

            return preg_match('/^[A-Za-z0-9_-]{16,64}$/', $nonce) === 1 && hash_equals($expected, $request->header('x-fokus-signature')[0]);
        });
        Http::assertSentCount(2);
        $this->assertCount(2, array_unique($nonces));
    }

    public function test_projection_survives_law_being_unreachable(): void
    {
        Http::fake(['*' => Http::failedConnection()]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $operator = $this->user('Operadora Offline', '52998224725', 'operadora-offline@example.test');
        $membershipId = $this->membership($operator, 'usuario');
        $this->lawMembership($membershipId, $this->roles['operator']);

        $this->assertSame(0, app(LawUnitProjection::class)->forMembership($membershipId));
    }

    public function test_command_reprojects_every_membership_in_linked_units(): void
    {
        Http::fake(['*' => Http::response(['status' => 'active'], 200)]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $operator = $this->user('Operador Reenvio', '15350946056', 'operador-reenvio@example.test');
        $this->lawMembership($this->membership($operator, 'usuario'), $this->roles['operator']);
        // Quem tem lotação no setor e mais o administrador da empresa, que entra nele sem lotação própria.
        $expected = DB::table('law_unit_memberships')->where('law_unit_id', $this->unitId)->distinct()->count('company_membership_id') + 1;

        $this->artisan('law:project-memberships')
            ->expectsOutputToContain('vínculos consultados: '.$expected)
            ->assertSuccessful();

        Http::assertSentCount($expected);
        Http::assertSent(fn ($request): bool => $request['subject'] === $operator->id && $request['role_code'] === 'server');
        Http::assertSent(fn ($request): bool => $request['subject'] === $this->admin->id && $request['role_code'] === 'administrator');

        // Ex-administrador cujo acesso já foi aceito no Law volta a ser enviado, agora sem perfil: a retirada não depende de uma só tentativa.
        $adminMembership = (string) DB::table('company_memberships')->where('company_id', $this->companyId)->where('user_id', $this->admin->id)->value('id');
        DB::table('company_memberships')->where('id', $adminMembership)->update(['role_id' => DB::table('roles')->where('code', 'usuario')->value('id')]);
        $this->artisan('law:project-memberships')->assertSuccessful();
        Http::assertSent(fn ($request): bool => $request['subject'] === $this->admin->id && $request['role_code'] === null);
    }

    public function test_read_only_profile_is_projected_as_suspended_in_law(): void
    {
        Http::fake(['*' => Http::response(['status' => 'suspended'], 200)]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $viewer = $this->user('Leitora', '01234567890', 'leitora-projecao@example.test');
        $membershipId = $this->membership($viewer, 'usuario');
        $this->lawMembership($membershipId, $this->roles['viewer']);

        $this->assertSame(1, app(LawUnitProjection::class)->forMembership($membershipId));
        Http::assertSent(fn ($request): bool => $request['role_code'] === null);
    }

    public function test_removed_company_membership_is_projected_as_suspended_in_law(): void
    {
        Http::fake(['*' => Http::response(['status' => 'suspended'], 200)]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $operator = $this->user('Removida', '39053344705', 'removida-projecao@example.test');
        $membershipId = $this->membership($operator, 'usuario');
        $this->lawMembership($membershipId, $this->roles['operator']);
        DB::table('company_memberships')->where('id', $membershipId)->update(['status' => 'removido', 'deleted_at' => now()]);

        $this->assertSame(1, app(LawUnitProjection::class)->forMembership($membershipId));
        Http::assertSent(fn ($request): bool => $request['role_code'] === null);
    }

    public function test_transfer_acceptance_keeps_previous_admin_as_operator_when_requested(): void
    {
        $target = $this->user('Sucessor', '52998224725', 'successor@example.test');
        $targetMembership = $this->membership($target, 'usuario');
        DB::table('company_memberships')->where('id', DB::table('company_memberships')->where('user_id', $this->admin->id)->value('id'))
            ->update(['active_admin_company_id' => $this->companyId]);
        $token = $this->transferToken($target, $targetMembership, true);

        $this->postJson('/api/auth/accept-admin-transfer', ['token' => $token])->assertOk();

        $this->assertDatabaseHas('company_memberships', [
            'user_id' => $this->admin->id, 'company_id' => $this->companyId,
            'role_id' => DB::table('roles')->where('code', 'usuario')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => null,
        ]);
        $this->assertDatabaseHas('company_memberships', [
            'id' => $targetMembership, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'),
            'status' => 'ativo', 'active_admin_company_id' => $this->companyId,
        ]);
        $oldMembershipId = DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id');
        $this->assertDatabaseHas('law_unit_memberships', [
            'company_membership_id' => $oldMembershipId, 'law_unit_id' => $this->unitId,
            'law_access_role_id' => $this->roles['operator'], 'status' => 'ativo',
        ]);
    }

    public function test_transfer_acceptance_removes_previous_admin_when_access_is_not_kept(): void
    {
        $target = $this->user('Sucessor', '52998224725', 'successor@example.test');
        $targetMembership = $this->membership($target, 'usuario');
        $oldMembershipId = DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id');
        DB::table('company_memberships')->where('id', $oldMembershipId)->update(['active_admin_company_id' => $this->companyId]);
        $token = $this->transferToken($target, $targetMembership, false);

        $this->postJson('/api/auth/accept-admin-transfer', ['token' => $token])->assertOk();

        $this->assertDatabaseHas('company_memberships', ['id' => $oldMembershipId, 'status' => 'removido', 'active_admin_company_id' => null]);
        $this->assertDatabaseHas('company_memberships', [
            'id' => $targetMembership, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'),
            'status' => 'ativo', 'active_admin_company_id' => $this->companyId,
        ]);
        $this->assertDatabaseMissing('law_unit_memberships', ['company_membership_id' => $oldMembershipId, 'status' => 'ativo']);
    }

    public function test_transfer_without_keeping_access_hands_the_unit_administration_to_the_new_admin(): void
    {
        $this->assertTransferKeepsAUnitAdmin(false);
    }

    public function test_transfer_keeping_access_as_operator_hands_the_unit_administration_to_the_new_admin(): void
    {
        $this->assertTransferKeepsAUnitAdmin(true);
    }

    public function test_transfer_from_an_administrator_without_assignment_promotes_the_successor_in_the_linked_unit(): void
    {
        $oldMembershipId = DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id');
        DB::table('company_memberships')->where('id', $oldMembershipId)->update(['active_admin_company_id' => $this->companyId]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $target = $this->user('Sucessora', '52998224725', 'successor@example.test');
        $targetMembership = $this->membership($target, 'usuario');
        $this->lawMembership($targetMembership, $this->roles['operator']);

        $this->postJson('/api/auth/accept-admin-transfer', ['token' => $this->transferToken($target, $targetMembership, false)])->assertOk();

        // Quem saiu administrava o setor só por administrar a empresa: a sucessora, que era operadora nele, assume.
        $this->assertDatabaseHas('law_unit_memberships', [
            'company_membership_id' => $targetMembership, 'law_unit_id' => $this->unitId,
            'law_access_role_id' => $this->roles['unit_admin'], 'status' => 'ativo',
        ]);
    }

    public function test_company_administrator_who_is_the_only_one_in_law_cannot_take_a_lower_profile_first(): void
    {
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $adminMembership = (string) DB::table('company_memberships')->where('company_id', $this->companyId)->where('user_id', $this->admin->id)->value('id');
        $session = ['active_company_id' => $this->companyId];
        $grant = fn (string $role) => $this->actingAs($this->admin)->withSession($session)
            ->putJson("/api/portal/users/{$adminMembership}/law-access", ['law_unit_id' => $this->unitId, 'law_access_role_id' => $this->roles[$role]]);

        // Sem outra pessoa administrando o setor, o Law recusaria o rebaixamento: o Cloud recusa antes.
        $grant('operator')->assertStatus(422)->assertJsonPath('message', 'O setor precisa manter ao menos um administrador ativo.');
        $this->assertDatabaseMissing('law_unit_memberships', ['company_membership_id' => $adminMembership, 'law_unit_id' => $this->unitId]);

        $grant('unit_admin')->assertCreated();
    }

    public function test_pruning_keeps_the_last_delivery_of_an_administrator_without_assignment(): void
    {
        $adminMembership = (string) DB::table('company_memberships')->where('company_id', $this->companyId)->where('user_id', $this->admin->id)->value('id');
        foreach ([now()->subDays(90), now()->subDays(60)] as $at) {
            DB::table('law_unit_deliveries')->insert([
                'id' => PrefixedUlid::make('LDV'), 'company_id' => $this->companyId, 'law_unit_id' => $this->unitId,
                'company_membership_id' => $adminMembership, 'kind' => 'lotacao', 'status' => 'aceito', 'http_status' => 200, 'attempted_at' => $at,
                'content' => json_encode(LawUnitDeliveries::COMPANY_ADMINISTRATOR),
            ]);
        }

        $this->assertSame(1, app(LawUnitDeliveries::class)->prune());
        $this->assertSame(1, DB::table('law_unit_deliveries')->where('company_membership_id', $adminMembership)->count());
    }

    /** Onde a administradora anterior era a única do setor, a sucessora assume; onde havia outra, nada muda. */
    private function assertTransferKeepsAUnitAdmin(bool $keepAccess): void
    {
        $oldMembershipId = DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id');
        DB::table('company_memberships')->where('id', $oldMembershipId)->update(['active_admin_company_id' => $this->companyId]);
        $this->lawMembership($oldMembershipId, $this->roles['unit_admin']);
        $otherUnit = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $otherUnit, 'company_id' => $this->companyId, 'name' => 'Setor com outra gestora',
            'status' => 'ativo', 'created_by' => $this->admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $otherRoles = app(LawAuthorizationService::class)->provisionUnitRoles($this->companyId, $otherUnit, $this->admin->id);
        $colleague = $this->membership($this->user('Outra gestora', '16899535009', 'colleague-admin@example.test'), 'usuario');
        foreach ([$oldMembershipId, $colleague] as $membershipId) {
            DB::table('law_unit_memberships')->insert([
                'id' => PrefixedUlid::make('LUM'), 'company_id' => $this->companyId, 'law_unit_id' => $otherUnit,
                'company_membership_id' => $membershipId, 'law_access_role_id' => $otherRoles['unit_admin'], 'status' => 'ativo', 'version' => 1,
                'created_by' => $this->admin->id, 'updated_by' => $this->admin->id, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
        $target = $this->user('Sucessora', '52998224725', 'successor@example.test');
        $targetMembership = $this->membership($target, 'usuario');

        $this->postJson('/api/auth/accept-admin-transfer', ['token' => $this->transferToken($target, $targetMembership, $keepAccess)])->assertOk();

        $this->assertDatabaseHas('law_unit_memberships', [
            'company_membership_id' => $targetMembership, 'law_unit_id' => $this->unitId,
            'law_access_role_id' => $this->roles['unit_admin'], 'status' => 'ativo',
        ]);
        $this->assertDatabaseMissing('law_unit_memberships', ['company_membership_id' => $targetMembership, 'law_unit_id' => $otherUnit]);
        $this->assertDatabaseHas('law_unit_memberships', [
            'company_membership_id' => $colleague, 'law_unit_id' => $otherUnit, 'law_access_role_id' => $otherRoles['unit_admin'], 'status' => 'ativo',
        ]);
    }

    public function test_transfer_can_be_declined_without_changing_admin_and_is_audited(): void
    {
        $target = $this->user('Sucessor', '52998224725', 'successor@example.test');
        $targetMembership = $this->membership($target, 'usuario');
        $oldMembershipId = DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id');
        DB::table('company_memberships')->where('id', $oldMembershipId)->update(['active_admin_company_id' => $this->companyId]);
        $token = $this->transferToken($target, $targetMembership, true);

        $this->postJson('/api/auth/decline-admin-transfer', ['token' => $token])->assertOk()
            ->assertJsonPath('message', 'A transferência foi recusada. O admin atual permanece responsável pela empresa.');

        $this->assertDatabaseHas('company_memberships', ['id' => $oldMembershipId, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => $this->companyId]);
        $this->assertDatabaseHas('company_memberships', ['id' => $targetMembership, 'role_id' => DB::table('roles')->where('code', 'usuario')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => null]);
        $this->assertDatabaseHas('audit_events', ['company_id' => $this->companyId, 'entity_type' => 'company_membership', 'entity_id' => $targetMembership, 'operation' => 'admin_transfer_declined']);
    }

    public function test_permissions_migration_is_safe_to_rerun_and_maps_legacy_gestores_once(): void
    {
        $manager = $this->user('Gestor legado', '52998224725', 'legacy-manager@example.test');
        $membershipId = $this->membership($manager, 'gestor');
        $permissionCount = DB::table('customer_permissions')->count();
        $migration = require database_path('migrations/2026_09_28_000100_create_customer_law_permissions.php');

        $migration->up();
        $migration->up();

        $this->assertDatabaseCount('customer_permissions', $permissionCount);
        $this->assertDatabaseHas('customer_permissions', ['code' => 'law.contacts.sensitive.view']);
        $this->assertDatabaseHas('customer_permissions', ['code' => 'law.contacts.merge']);
        $this->assertDatabaseHas('customer_permissions', ['code' => 'law.contacts.shared.view']);
        $this->assertDatabaseHas('customer_permissions', ['code' => 'law.contacts.share.manage']);
        $this->assertDatabaseCount('law_access_roles', 4);
        $this->assertDatabaseCount('law_unit_memberships', 1);
        $roleId = DB::table('law_unit_memberships')->where('company_membership_id', $membershipId)->value('law_access_role_id');
        $this->assertDatabaseHas('law_access_roles', ['id' => $roleId, 'code' => 'chief_clerk', 'is_system' => true]);
    }

    public function test_law_service_registers_a_pending_person_on_behalf_of_the_signed_in_actor(): void
    {
        $this->configureLawService();
        $response = $this->signedLawServicePost('/api/internal/law/people/registrations', $this->registrationPayload($this->admin->id));

        $response->assertCreated()->assertJsonPath('existing_account', false)->assertJsonPath('expires_in_hours', 24)
            ->assertJsonPath('subject', User::where('email', 'nova@example.test')->value('id'));
        $this->assertDatabaseHas('users', ['email' => 'nova@example.test', 'status' => 'pendente']);
        $this->assertDatabaseHas('law_unit_memberships', [
            'law_unit_id' => $this->unitId, 'law_access_role_id' => $this->roles['operator'], 'status' => 'pendente',
        ]);
        $audit = DB::table('audit_events')->where('operation', 'create')->where('entity_type', 'company_membership')->orderByDesc('created_at')->first();
        $this->assertSame($this->admin->id, $audit->actor_user_id);
        $this->assertStringContainsString('internal/law/people', (string) $audit->origin_context);
        $this->assertStringNotContainsString('52998224725', (string) json_encode($audit));
    }

    public function test_law_service_rejects_missing_secret_bad_signature_stale_timestamp_and_replay(): void
    {
        $payload = $this->registrationPayload($this->admin->id);
        $this->signedLawServicePost('/api/internal/law/people/registrations', $payload)->assertStatus(503);

        $this->configureLawService();
        $body = json_encode($payload);
        $this->call('POST', '/api/internal/law/people/registrations', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_FOKUS_TIMESTAMP' => (string) (int) round(microtime(true) * 1000), 'HTTP_X_FOKUS_NONCE' => 'nonce-de-teste-0123456',
            'HTTP_X_FOKUS_SIGNATURE' => str_repeat('a', 64),
        ], $body)->assertUnauthorized();
        $this->signedLawServicePost('/api/internal/law/people/registrations', $payload, timestamp: (string) ((int) round(microtime(true) * 1000) - 600000))->assertUnauthorized();
        $this->assertDatabaseMissing('users', ['email' => 'nova@example.test']);

        $this->signedLawServicePost('/api/internal/law/people/registrations', $payload, nonce: 'nonce-repetido-0123456')->assertCreated();
        $this->signedLawServicePost('/api/internal/law/people/registrations', $payload, nonce: 'nonce-repetido-0123456')->assertStatus(409);
    }

    public function test_law_service_rejects_parameters_outside_the_signed_body(): void
    {
        $this->configureLawService();
        $path = '/api/internal/law/people/registrations';
        $payload = $this->registrationPayload($this->admin->id);
        unset($payload['email']);
        $body = (string) json_encode($payload);
        $timestamp = (string) (int) round(microtime(true) * 1000);
        $nonce = 'nonce-com-query-0123456';
        $signature = VerifyLawServiceSignature::signature(str_repeat('s', 40), $timestamp, $nonce, 'POST', $path, $body);

        // A assinatura confere com o corpo, mas o e-mail chega pela URL, fora do que foi assinado.
        $this->call('POST', $path.'?email=intrusa%40example.test', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_FOKUS_TIMESTAMP' => $timestamp, 'HTTP_X_FOKUS_NONCE' => $nonce, 'HTTP_X_FOKUS_SIGNATURE' => $signature,
        ], $body)->assertUnauthorized();
        $this->assertDatabaseMissing('users', ['email' => 'intrusa@example.test']);
    }

    public function test_law_service_enforces_the_actor_permission_and_assignable_roles(): void
    {
        $this->configureLawService();
        $operator = $this->user('Operador', '12345678909', 'operador@example.test');
        $this->lawMembership($this->membership($operator, 'usuario'), $this->roles['operator']);
        $chief = $this->user('Chefe', '39053344705', 'chefe@example.test');
        $this->lawMembership($this->membership($chief, 'usuario'), $this->roles['chief_clerk']);

        $payload = $this->registrationPayload($operator->id);
        $this->signedLawServicePost('/api/internal/law/people/registrations', $payload)->assertForbidden();
        $this->signedLawServicePost('/api/internal/law/people/registrations', array_merge($this->registrationPayload($chief->id), ['role_code' => 'unit_admin']))->assertForbidden();
        $this->signedLawServicePost('/api/internal/law/people/registrations', $this->registrationPayload('USR-inexistente'))->assertForbidden();
        $this->assertDatabaseMissing('users', ['email' => 'nova@example.test']);

        $this->signedLawServicePost('/api/internal/law/people/registrations', $this->registrationPayload($chief->id))->assertCreated();
    }

    public function test_law_service_updates_the_unit_institution_for_the_company_admin_only(): void
    {
        Http::fake(['*' => Http::response(['status' => 'stored'])]);
        $this->configureLawService();
        config(['services.law_api.url' => 'https://law.test', 'services.law_api.issuer' => 'fokus-cloud', 'services.law_api.projection_secret' => 'segredo-de-teste']);
        $unit = DB::table('law_units')->where('id', $this->unitId)->first();
        $scope = ['organization_id' => $unit->law_organization_id, 'unit_id' => $unit->law_unit_id];
        $path = '/api/internal/law/units/profile';
        $chief = $this->user('Chefe', '39053344705', 'chefe@example.test');
        $this->lawMembership($this->membership($chief, 'usuario'), $this->roles['unit_admin']);

        $this->signedLawServicePost($path, [...$scope, 'actor_subject' => $chief->id, 'city' => 'Intrusa'])->assertForbidden();
        $this->signedLawServicePost($path, [...$scope, 'actor_subject' => $this->admin->id])->assertUnprocessable();
        $this->signedLawServicePost($path, [...$scope, 'actor_subject' => $this->admin->id, 'institutional_email' => 'invalido'])->assertUnprocessable();
        $this->signedLawServicePost($path, ['organization_id' => 'outra', 'unit_id' => 'outra', 'actor_subject' => $this->admin->id, 'city' => 'X'])->assertNotFound();
        $this->assertNull(DB::table('law_units')->where('id', $this->unitId)->value('city'));

        DB::table('law_units')->where('id', $this->unitId)->update(['comarca' => 'Comarca mantida', 'contact' => 'Antigo']);
        $this->signedLawServicePost($path, [...$scope, 'actor_subject' => $this->admin->id, 'public_name' => ' Vara Sintética ', 'city' => 'Cidade Sintética', 'contact' => ''])
            ->assertOk()->assertJsonPath('projected', true);
        $saved = DB::table('law_units')->where('id', $this->unitId)->first();
        $this->assertSame(['Vara Sintética', 'Cidade Sintética', null, 'Comarca mantida'], [$saved->public_name, $saved->city, $saved->contact, $saved->comarca]);
        Http::assertSent(function ($request): bool {
            $sent = json_decode(base64_decode($request->data()['payload']), true)['unit'];

            return $sent['public_name'] === 'Vara Sintética' && $sent['city'] === 'Cidade Sintética' && $sent['contact'] === null;
        });
    }

    public function test_law_service_reads_datajud_with_the_key_kept_in_the_cloud(): void
    {
        $this->configureLawService();
        config(['services.datajud.api_key' => 'chave-de-teste', 'services.datajud.base_url' => 'https://datajud.test']);
        $path = '/api/internal/law/datajud/search';
        $number = '05001234520238050001';
        $record = ['classe' => ['codigo' => 283, 'nome' => 'Ação Penal'], 'movimentos' => [['codigo' => 581, 'nome' => 'Juntada', 'dataHora' => '2026-11-30T10:00:00.000Z']]];
        Http::fake(['datajud.test/*' => Http::sequence()
            ->push(['timed_out' => false, '_shards' => ['failed' => 0], 'hits' => ['hits' => [['_id' => 'interno', '_source' => $record]]]])
            ->push(['hits' => ['hits' => []]])
            ->push([], 429)
            ->push(['timed_out' => true, 'hits' => ['hits' => []]])
            ->push(['hits' => ['hits' => [null]]])
            ->push(['hits' => ['hits' => [['_id' => 'sem-registro']]]])]);

        $this->signedLawServicePost($path, ['process_number' => $number])->assertOk()->assertExactJson(['hits' => ['hits' => [['_source' => $record]]]]);
        Http::assertSent(fn ($request): bool => $request->url() === 'https://datajud.test/api_publica_tjba/_search'
            && $request->hasHeader('Authorization', 'APIKey chave-de-teste') && $request->data()['query']['match']['numeroProcesso'] === $number);
        $this->signedLawServicePost($path, ['process_number' => $number])->assertOk()->assertExactJson(['hits' => ['hits' => []]]);
        foreach ([429, 502, 502, 502] as $status) {
            $this->signedLawServicePost($path, ['process_number' => $number])->assertStatus($status);
        }

        $this->signedLawServicePost($path, ['process_number' => '123'])->assertUnprocessable();
        $this->postJson($path, ['process_number' => $number])->assertUnauthorized();
        Http::assertSentCount(6);
    }

    public function test_datajud_follows_the_court_of_the_unit_and_renews_the_public_key_by_itself(): void
    {
        $this->configureLawService();
        config(['services.datajud.api_key' => 'chave-antiga', 'services.datajud.base_url' => 'https://datajud.test', 'services.datajud.key_page_url' => 'https://wiki.test/acesso/']);
        $path = '/api/internal/law/datajud/search';
        $current = str_repeat('Nova', 14).'==';
        $record = ['classe' => ['codigo' => 283]];
        $page = '<p>utilize o formato "Authorization: APIKey <!-- -->[Chave Pública]<!-- -->"</p><li>Authorization: APIKey <strong>'.$current.'</strong></li>';
        $sent = [];
        Http::fake(function ($request) use (&$sent, &$page, $current, $record) {
            if ($request->url() === 'https://wiki.test/acesso/') {
                $sent[] = 'pagina';

                return Http::response($page);
            }
            $sent[] = basename(dirname($request->url()));
            if (! $request->hasHeader('Authorization', 'APIKey '.$current)) {
                return Http::response([], 401);
            }

            return Http::response(['hits' => ['hits' => str_contains($request->url(), 'trf1') ? [['_source' => $record]] : []]]);
        });
        $found = ['hits' => ['hits' => [['_source' => $record]]]];

        // O tribunal da unidade vem primeiro; sem o processo nele, vale o que o número indica. A chave recusada é trocada sozinha.
        $this->signedLawServicePost($path, ['process_number' => '10016228320244013301', 'court' => 'Tribunal de Justiça do Estado da Bahia'])->assertOk()->assertExactJson($found);
        $this->assertSame(['api_publica_tjba', 'pagina', 'api_publica_tjba', 'api_publica_trf1'], $sent);
        $sent = [];
        $this->signedLawServicePost($path, ['process_number' => '05001234520238050001', 'court' => 'TRF1'])->assertOk()->assertExactJson($found);
        $this->signedLawServicePost($path, ['process_number' => '05001234520238050001', 'court' => 'Fórum local'])->assertOk()->assertExactJson(['hits' => ['hits' => []]]);
        $this->assertSame(['api_publica_trf1', 'api_publica_tjba'], $sent);

        // Página sem chave reconhecível: a consulta falha e a página não é relida a cada pedido.
        Cache::forget('law:datajud:published-key');
        Cache::forget('law:datajud:published-key-pause');
        $page = '<p>em manutenção</p>';
        $sent = [];
        foreach ([1, 2] as $attempt) {
            $this->signedLawServicePost($path, ['process_number' => '05001234520238050001'])->assertStatus(502);
        }
        $this->assertSame(['api_publica_tjba', 'pagina', 'api_publica_tjba'], $sent);
        $this->signedLawServicePost($path, ['process_number' => '05001234520239990001'])->assertUnprocessable();

        $names = ['TJ-BA' => 'tjba', 'Tribunal de Justiça do Mato Grosso do Sul' => 'tjms', 'Tribunal de Justiça de Mato Grosso' => 'tjmt', 'TRE/BA' => 'tre-ba',
            'Tribunal Regional do Trabalho da 5ª Região' => 'trt5', 'Superior Tribunal de Justiça' => 'stj', 'STJ' => 'stj', 'Poder Judiciário' => null, '' => null];
        foreach ($names as $name => $court) {
            $this->assertSame($court, LawDatajudSearch::courtFromName($name), $name);
        }
        foreach (['tjse' => '00000000000008250000', 'tjsp' => '00000000000008260000', 'tjdft' => '00000000000008070000', 'tst' => '00000000000005000000'] as $court => $number) {
            $this->assertSame($court, LawDatajudSearch::courtFromNumber($number));
        }
    }

    public function test_law_service_invites_an_existing_account_by_email_only(): void
    {
        $this->configureLawService();
        $existing = $this->user('Pessoa existente', '39053344705', 'existente@example.test');
        $payload = ['actor_subject' => $this->admin->id, 'organization_id' => 'tjba', 'unit_id' => '1vcrime-ilheus', 'role_code' => 'operator'];

        $this->signedLawServicePost('/api/internal/law/people/invitations', $payload + ['email' => 'sem-conta@example.test'])->assertNotFound();
        $this->signedLawServicePost('/api/internal/law/people/invitations', $payload + ['email' => 'EXISTENTE@example.test'])
            ->assertCreated()->assertJsonPath('existing_account', true);
        $this->assertDatabaseHas('company_memberships', ['company_id' => $this->companyId, 'user_id' => $existing->id, 'status' => 'pendente']);
        $this->signedLawServicePost('/api/internal/law/people/invitations', $payload + ['email' => 'existente@example.test'])->assertStatus(409);
    }

    private function configureLawService(): void
    {
        config(['services.law_api.service_secret' => str_repeat('s', 40)]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
    }

    /** @return array<string, string> */
    private function registrationPayload(string $actor): array
    {
        return [
            'actor_subject' => $actor, 'organization_id' => 'tjba', 'unit_id' => '1vcrime-ilheus', 'role_code' => 'operator',
            'name' => 'Pessoa nova', 'cpf' => '52998224725', 'email' => 'nova@example.test',
        ];
    }

    private function signedLawServicePost(string $path, array $payload, ?string $timestamp = null, string $nonce = '', string $secret = ''): TestResponse
    {
        $body = (string) json_encode($payload);
        $timestamp ??= (string) (int) round(microtime(true) * 1000);
        $nonce = $nonce !== '' ? $nonce : bin2hex(random_bytes(12));
        $secret = $secret !== '' ? $secret : str_repeat('s', 40);

        return $this->call('POST', $path, [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_FOKUS_TIMESTAMP' => $timestamp, 'HTTP_X_FOKUS_NONCE' => $nonce,
            'HTTP_X_FOKUS_SIGNATURE' => VerifyLawServiceSignature::signature($secret, $timestamp, $nonce, 'POST', $path, $body),
        ], $body);
    }

    public function test_temporary_bond_requires_a_future_end_date_unless_the_unit_changed_the_rule(): void
    {
        $session = ['active_company_id' => $this->companyId];
        $today = CarbonImmutable::parse(app(LawAccessLifecycle::class)->today());
        $intern = $this->user('Estagiária', '86288366757', 'estagiaria@example.test');
        $membershipId = $this->membership($intern, 'usuario');
        $url = "/api/portal/users/{$membershipId}/law-access";
        $payload = ['law_unit_id' => $this->unitId, 'law_access_role_id' => $this->roles['operator'], 'bond_type' => 'intern'];

        $this->actingAs($this->admin)->withSession($session)->putJson($url, $payload)
            ->assertStatus(422)->assertJsonPath('message', 'Este tipo de vínculo exige data de término do acesso.');
        $this->actingAs($this->admin)->withSession($session)->putJson($url, [...$payload, 'valid_until' => $today->toDateString()])
            ->assertStatus(422)->assertJsonPath('message', 'A data de término do acesso precisa ser futura.');
        $this->actingAs($this->admin)->withSession($session)->putJson($url, [...$payload, 'bond_type' => 'cargo-inventado', 'valid_until' => $today->addMonth()->toDateString()])
            ->assertStatus(422)->assertJsonPath('message', 'Tipo de vínculo inválido.');
        $this->actingAs($this->admin)->withSession($session)->putJson($url, [...$payload, 'valid_until' => $today->addMonths(6)->toDateString()])->assertCreated();
        $stored = DB::table('law_unit_memberships')->where('company_membership_id', $membershipId)->first();
        $this->assertSame('intern', $stored->bond_type);
        $this->assertSame($today->addMonths(6)->toDateString(), substr((string) $stored->valid_until, 0, 10));

        // O setor pode dispensar a data para um tipo temporário; efetivo nunca exige.
        DB::table('law_unit_bond_policies')->insert(['company_id' => $this->companyId, 'law_unit_id' => $this->unitId, 'bond_type' => 'volunteer',
            'requires_validity' => false, 'created_at' => now(), 'updated_at' => now()]);
        $volunteer = $this->membership($this->user('Voluntário', '28625587887', 'voluntario@example.test'), 'usuario');
        $this->actingAs($this->admin)->withSession($session)->putJson("/api/portal/users/{$volunteer}/law-access", [...$payload, 'bond_type' => 'volunteer'])->assertCreated();
        $effective = $this->membership($this->user('Efetiva', '71428793860', 'efetiva@example.test'), 'usuario');
        $this->actingAs($this->admin)->withSession($session)->putJson("/api/portal/users/{$effective}/law-access", [...$payload, 'bond_type' => 'effective'])->assertCreated();
    }

    public function test_expired_access_is_suspended_projected_and_reactivated_only_with_a_new_date(): void
    {
        Http::fake(['*' => Http::response(['status' => 'active'], 200)]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $today = CarbonImmutable::parse(app(LawAccessLifecycle::class)->today());
        $person = $this->user('Residente', '45317828791', 'residente@example.test');
        $membershipId = $this->membership($person, 'usuario');
        $this->lawMembership($membershipId, $this->roles['operator']);
        DB::table('law_unit_memberships')->where('company_membership_id', $membershipId)->update(['bond_type' => 'resident', 'valid_until' => $today->subDay()->toDateString()]);

        $this->artisan('law:expire-memberships')->assertSuccessful();
        $suspended = DB::table('law_unit_memberships')->where('company_membership_id', $membershipId)->first();
        $this->assertSame('suspenso', $suspended->status);
        $this->assertSame(LawAccessLifecycle::EXPIRED_REASON, $suspended->suspended_reason);
        Http::assertSent(fn ($request): bool => $request['subject'] === $person->id && $request['role_code'] === null
            && $request['bond_type'] === 'resident' && $request['valid_until'] === $today->subDay()->toDateString());
        $this->assertTrue(DB::table('audit_events')->where('entity_id', $suspended->id)->where('operation', 'suspend')->exists());

        $session = ['active_company_id' => $this->companyId];
        $url = "/api/portal/users/{$membershipId}/law-access";
        $this->actingAs($this->admin)->withSession($session)->putJson($url, ['law_unit_id' => $this->unitId, 'status' => 'ativo', 'version' => (int) $suspended->version])
            ->assertStatus(422)->assertJsonPath('message', 'O acesso venceu. Informe uma nova data de término para reativar.');
        $newDate = $today->addMonths(3)->toDateString();
        $this->actingAs($this->admin)->withSession($session)->putJson($url, ['law_unit_id' => $this->unitId, 'status' => 'ativo', 'valid_until' => $newDate, 'version' => (int) $suspended->version])
            ->assertOk();
        $reactivated = DB::table('law_unit_memberships')->where('company_membership_id', $membershipId)->first();
        $this->assertSame('ativo', $reactivated->status);
        $this->assertNull($reactivated->suspended_reason);
        Http::assertSent(fn ($request): bool => $request['subject'] === $person->id && $request['role_code'] === 'server' && $request['valid_until'] === $newDate);
    }

    public function test_expiry_never_suspends_the_last_unit_admin_and_warns_the_company_admin_once_a_day(): void
    {
        Mail::fake();
        Http::fake(['*' => Http::response(['status' => 'active'], 200)]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        DB::table('law_units')->where('id', $this->unitId)->update(['law_organization_id' => 'tjba', 'law_unit_id' => '1vcrime-ilheus']);
        $yesterday = CarbonImmutable::parse(app(LawAccessLifecycle::class)->today())->subDay()->toDateString();
        $first = $this->user('Gestora cedida', '93541134780', 'gestora-cedida@example.test');
        $firstMembership = $this->membership($first, 'usuario');
        $this->lawMembership($firstMembership, $this->roles['unit_admin']);
        DB::table('law_unit_memberships')->where('company_membership_id', $firstMembership)->update(['bond_type' => 'seconded', 'valid_until' => $yesterday]);

        $this->artisan('law:expire-memberships')->assertSuccessful();
        $this->artisan('law:expire-memberships')->assertSuccessful();
        $this->assertSame('ativo', DB::table('law_unit_memberships')->where('company_membership_id', $firstMembership)->value('status'));
        Mail::assertSent(FokusLawSystemMail::class, fn (FokusLawSystemMail $mail): bool => $mail->hasTo('law-admin@example.test') && str_contains($mail->intro, 'Setor Central'));
        Mail::assertSent(FokusLawSystemMail::class, 1);
        // No Law, o último administrador vai sem data de término, para o acesso não ser cortado.
        Http::assertSent(fn ($request): bool => $request['subject'] === $first->id && $request['role_code'] === 'administrator' && $request['valid_until'] === null);

        // Com outra administradora ativa, a próxima execução suspende.
        $second = $this->user('Gestora titular', '20357658604', 'gestora-titular@example.test');
        $this->lawMembership($this->membership($second, 'usuario'), $this->roles['unit_admin']);
        $this->artisan('law:expire-memberships')->assertSuccessful();
        $this->assertSame('suspenso', DB::table('law_unit_memberships')->where('company_membership_id', $firstMembership)->value('status'));
    }

    public function test_semestral_access_review_opens_blocks_self_review_and_escalates_without_touching_pending_access(): void
    {
        Mail::fake();
        $session = ['active_company_id' => $this->companyId];
        $adminMembership = (string) DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id');
        $this->lawMembership($adminMembership, $this->roles['unit_admin']);
        $confirmed = $this->membership($this->user('Servidora confirmada', '62648716050', 'revisao-confirmada@example.test'), 'usuario');
        $this->lawMembership($confirmed, $this->roles['operator']);
        $revoked = $this->membership($this->user('Servidor revogado', '87748248800', 'revisao-revogada@example.test'), 'usuario');
        $this->lawMembership($revoked, $this->roles['operator']);

        $this->artisan('law:access-reviews')->assertSuccessful();
        $this->artisan('law:access-reviews')->assertSuccessful();
        $review = DB::table('law_access_reviews')->where('law_unit_id', $this->unitId)->sole();
        $this->assertSame('aberta', $review->status);
        $today = CarbonImmutable::parse(app(LawAccessLifecycle::class)->today());
        $this->assertSame($today->addDays(15)->toDateString(), substr((string) $review->due_on, 0, 10));
        $items = collect($this->actingAs($this->admin)->withSession($session)->getJson("/api/portal/law-access-reviews/{$review->id}")->assertOk()->json('data.items'));
        $this->assertCount(3, $items);
        $itemOf = fn (string $membershipId): string => (string) DB::table('law_access_review_items')->where('review_id', $review->id)->where('company_membership_id', $membershipId)->value('id');
        $decide = fn (string $membershipId, array $body): TestResponse => $this->actingAs($this->admin)->withSession($session)
            ->postJson('/api/portal/law-access-reviews/'.$review->id.'/items/'.$itemOf($membershipId).'/decision', $body);

        $decide($confirmed, ['decision' => 'confirmar'])->assertOk();
        $decide($confirmed, ['decision' => 'revogar'])->assertStatus(409);
        $decide($revoked, ['decision' => 'revogar', 'note' => 'Saiu do setor em novembro.'])->assertOk();
        $this->assertSame('suspenso', DB::table('law_unit_memberships')->where('company_membership_id', $revoked)->value('status'));
        // Perfil elevado não revisa o próprio acesso.
        $decide($adminMembership, ['decision' => 'confirmar'])->assertStatus(403)
            ->assertJsonPath('message', 'Perfis elevados não revisam o próprio acesso. Peça a outra pessoa da administração.');

        // Passado o prazo, a campanha escala e o acesso pendente continua como estava.
        $this->travel(16)->days();
        $this->artisan('law:access-reviews')->assertSuccessful();
        $this->assertSame('escalada', DB::table('law_access_reviews')->where('id', $review->id)->value('status'));
        $this->assertSame('ativo', DB::table('law_unit_memberships')->where('company_membership_id', $adminMembership)->value('status'));
        $this->assertSame('ativo', DB::table('law_unit_memberships')->where('company_membership_id', $confirmed)->value('status'));
        Mail::assertSent(FokusLawSystemMail::class, fn (FokusLawSystemMail $mail): bool => $mail->hasTo('law-admin@example.test')
            && str_contains($mail->intro, '1 acesso(s) sem decisão'));

        $csv = $this->actingAs($this->admin)->withSession($session)->get("/api/portal/law-access-reviews/{$review->id}/export")->assertOk();
        $this->assertStringContainsString('text/csv', (string) $csv->headers->get('Content-Type'));
        $this->assertStringContainsString('"pendente"', $csv->getContent());
        $this->assertStringContainsString('"revogar"', $csv->getContent());
    }

    private function user(string $name, string $cpf, string $email): User
    {
        return User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => $name, 'cpf' => $cpf, 'email' => $email,
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
    }

    private function membership(User $user, string $role): string
    {
        $id = PrefixedUlid::make('MEM');
        DB::table('company_memberships')->insert([
            'id' => $id, 'company_id' => $this->companyId, 'user_id' => $user->id,
            'role_id' => DB::table('roles')->where('code', $role)->value('id'), 'status' => 'ativo', 'version' => 1,
            'created_by' => $this->admin->id, 'updated_by' => $this->admin->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function lawMembership(string $membershipId, string $roleId): void
    {
        DB::table('law_unit_memberships')->insert([
            'id' => PrefixedUlid::make('LUM'), 'company_id' => $this->companyId,
            'law_unit_id' => $this->unitId, 'company_membership_id' => $membershipId,
            'law_access_role_id' => $roleId, 'status' => 'ativo', 'version' => 1,
            'created_by' => $this->admin->id, 'updated_by' => $this->admin->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function transferToken(User $target, string $targetMembership, bool $keepAccess): string
    {
        $plain = bin2hex(random_bytes(32));
        DB::table('security_tokens')->insert([
            'id' => PrefixedUlid::make('TKN'), 'user_id' => $target->id, 'purpose' => 'admin_transfer',
            'token_hash' => hash('sha256', $plain), 'payload' => json_encode([
                'company_id' => $this->companyId,
                'from_membership_id' => DB::table('company_memberships')->where('user_id', $this->admin->id)->where('company_id', $this->companyId)->value('id'),
                'to_membership_id' => $targetMembership, 'keep_previous_access' => $keepAccess,
            ]), 'expires_at' => now()->addDay(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $plain;
    }
}
