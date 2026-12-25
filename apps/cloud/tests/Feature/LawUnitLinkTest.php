<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\LawAuthorizationService;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Ligar pela ficha da empresa uma unidade do Cloud a uma unidade que já existe no Law. */
class LawUnitLinkTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private string $companyId;

    private string $unitId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        $this->owner = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Responsável Sintético', 'cpf' => '11144477735', 'email' => 'responsavel@example.test',
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $this->companyId = $this->company('Comarca Sintética');
        $this->unitId = $this->unit($this->companyId, '1ª Vara Sintética');
        $this->actingAs($this->platformAdmin(), 'platform');
    }

    public function test_only_free_law_units_are_offered(): void
    {
        $this->unit($this->company('Outra Empresa'), 'Vara de outra empresa', 'vara-2');
        $this->lawAnswers();

        $this->choices()->assertOk()->assertExactJson([
            'state' => 'normal', 'linked' => 1,
            'units' => [['id' => 'comarca-modelo/vara-1', 'name' => '1ª Vara Modelo', 'organization' => 'Comarca Modelo', 'people' => 0]],
        ]);
        Http::assertSent(function ($request): bool {
            [$timestamp, $nonce, $signature] = array_map(fn (string $name): string => $request->header($name)[0], ['x-fokus-timestamp', 'x-fokus-nonce', 'x-fokus-signature']);

            return $request->data() === ['issuer' => 'https://cloud.test']
                && $signature === LawInternalSignature::sign(str_repeat('s', 40), $timestamp, $nonce, '/internal/unit-directory', ['https://cloud.test']);
        });
    }

    public function test_the_reason_is_told_when_the_law_does_not_list_its_units(): void
    {
        $online = true;
        Http::fake(function () use (&$online) {
            return $online ? Http::response(['error' => 'not_found'], 404) : Http::failedConnection('segredo interno');
        });
        $this->choices()->assertOk()->assertExactJson(['state' => 'recusado', 'linked' => 0, 'units' => []]);
        $online = false;
        $this->choices()->assertOk()->assertJsonPath('state', 'sem_resposta');
        $this->link()->assertStatus(503)->assertJsonPath('message', 'O Law não respondeu. Nada foi alterado; tente de novo em alguns minutos.');
        config(['services.law_api.projection_secret' => null]);
        $this->choices()->assertOk()->assertJsonPath('state', 'sem_configuracao');
        $this->assertNull($this->linkedTo($this->unitId));
    }

    public function test_linking_sends_plan_and_people_and_is_audited(): void
    {
        $this->member($this->unitId);
        $this->lawAnswers();

        $this->link()->assertOk()->assertJsonPath('accepted', true)->assertJsonPath('unit.state', 'atualizada')->assertJsonPath('unit.people', 1);

        $this->assertSame('comarca-modelo/vara-1', $this->linkedTo($this->unitId));
        $this->assertSame(['lotacao', 'resumo'], DB::table('law_unit_deliveries')->where('law_unit_id', $this->unitId)->where('status', 'aceito')->orderBy('kind')->pluck('kind')->all());
        $event = DB::table('platform_audit_events')->where('action', 'backoffice.law_unit_linked')->sole();
        $this->assertSame([$this->unitId, $this->companyId], [$event->entity_id, $event->company_id]);
        $this->assertSame('comarca-modelo/vara-1', json_decode($event->metadata, true)['law_unit']);
    }

    public function test_the_link_stays_when_the_law_refuses_the_first_delivery(): void
    {
        $this->lawAnswers(accepts: false);

        $this->link()->assertOk()->assertJsonPath('accepted', false)->assertJsonPath('unit.state', 'desatualizada');

        $this->assertSame('comarca-modelo/vara-1', $this->linkedTo($this->unitId));
    }

    public function test_a_law_unit_belongs_to_a_single_cloud_unit_and_a_link_is_not_replaced(): void
    {
        $taken = $this->unit($this->company('Outra Empresa'), 'Vara de outra empresa', 'vara-2');
        $this->lawAnswers();

        $this->link('comarca-modelo/vara-2')->assertStatus(409)->assertJsonPath('message', 'Esta unidade do Law já está ligada a outra unidade do Cloud.');
        $this->assertNull($this->linkedTo($this->unitId));
        $this->link('comarca-modelo/vara-1', $taken, DB::table('law_units')->where('id', $taken)->value('company_id'))
            ->assertStatus(409)->assertJsonPath('message', 'Esta unidade já está ligada ao Law.');
        $this->assertSame('comarca-modelo/vara-2', $this->linkedTo($taken));
        $this->assertDatabaseMissing('platform_audit_events', ['action' => 'backoffice.law_unit_linked']);
    }

    public function test_only_an_active_unit_of_the_company_and_a_unit_the_law_lists_are_accepted(): void
    {
        $this->lawAnswers();
        $foreign = $this->unit($this->company('Outra Empresa'), 'Vara de outra empresa');

        $this->link(unit: $foreign)->assertNotFound();
        $this->choices($foreign)->assertNotFound();
        $this->link('comarca-modelo/vara-inexistente')->assertStatus(422)->assertJsonPath('message', 'O Law não tem mais esta unidade ativa. Escolha outra.');
        $this->link('')->assertStatus(422);
        DB::table('law_units')->where('id', $this->unitId)->update(['status' => 'inativo']);
        $this->link()->assertStatus(422)->assertJsonPath('message', 'Reative a unidade antes de ligá-la ao Law.');
        $this->assertNull($this->linkedTo($this->unitId));
        Http::assertNotSent(fn ($request): bool => ! str_ends_with($request->url(), '/internal/unit-directory'));
    }

    public function test_linking_requires_managing_companies(): void
    {
        Http::fake();
        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');

        $this->choices()->assertForbidden();
        $this->link()->assertForbidden();
        Http::assertNothingSent();
    }

    private function url(string $unit, ?string $company = null): string
    {
        return '/api/backoffice/companies/'.($company ?? $this->companyId)."/law-units/{$unit}/link";
    }

    private function choices(?string $unit = null): TestResponse
    {
        return $this->getJson($this->url($unit ?? $this->unitId));
    }

    private function link(string $lawUnit = 'comarca-modelo/vara-1', ?string $unit = null, ?string $company = null): TestResponse
    {
        return $this->postJson($this->url($unit ?? $this->unitId, $company), ['law_unit' => $lawUnit]);
    }

    private function linkedTo(string $unit): ?string
    {
        $row = DB::table('law_units')->where('id', $unit)->first();

        return $row->law_unit_id === null ? null : "{$row->law_organization_id}/{$row->law_unit_id}";
    }

    private function lawAnswers(bool $accepts = true): void
    {
        Http::fake([
            '*/internal/unit-directory' => Http::response(['units' => [
                ['unit' => 'comarca-modelo/vara-1', 'name' => '1ª Vara Modelo', 'organization' => 'Comarca Modelo', 'people' => 0],
                ['unit' => 'comarca-modelo/vara-2', 'name' => '2ª Vara Modelo', 'organization' => 'Comarca Modelo', 'people' => 18],
            ]]),
            '*' => Http::response([], $accepts ? 200 : 422),
        ]);
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('senha-interna-123'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    private function company(string $name): string
    {
        $id = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $id, 'document_type' => 'cnpj', 'document_number' => (string) random_int(10 ** 13, 10 ** 14 - 1), 'legal_name' => $name, 'status' => 'ativa', 'version' => 1,
            'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function unit(string $companyId, string $name, ?string $lawUnit = null): string
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $companyId, 'name' => $name, 'status' => 'ativo', 'law_organization_id' => $lawUnit ? 'comarca-modelo' : null, 'law_unit_id' => $lawUnit,
            'created_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function member(string $unitId): void
    {
        $audit = ['created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()];
        $membership = PrefixedUlid::make('MEM');
        DB::table('company_memberships')->insert(['id' => $membership, 'company_id' => $this->companyId, 'user_id' => $this->owner->id, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'version' => 1, ...$audit]);
        DB::table('law_unit_memberships')->insert([
            'id' => PrefixedUlid::make('LUM'), 'company_id' => $this->companyId, 'law_unit_id' => $unitId, 'company_membership_id' => $membership,
            'law_access_role_id' => app(LawAuthorizationService::class)->provisionUnitRoles($this->companyId, $unitId, $this->owner->id)['unit_admin'], 'status' => 'ativo', ...$audit,
        ]);
    }
}
