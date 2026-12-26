<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\LawAuthorizationService;
use App\Services\LawUnitProjection;
use App\Services\LawUnitSummaryProjection;
use App\Services\PlatformAudit;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CompanyRecordTest extends TestCase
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
        $this->companyId = $this->company('Comarca Sintética', '12345678000195');
        $this->unitId = $this->unit($this->companyId, '1ª Vara Sintética', linked: true);
        $this->subscribe('contatos');
    }

    public function test_every_delivery_to_law_is_recorded_with_its_outcome(): void
    {
        $membershipId = $this->lawMember();
        Http::fake(['*/internal/unit-summaries' => Http::response(['status' => 'stored'], 200), '*/internal/unit-projections' => Http::response([], 422)]);

        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        app(LawUnitProjection::class)->forMembership($membershipId);

        $summary = DB::table('law_unit_deliveries')->where('law_unit_id', $this->unitId)->where('kind', 'resumo')->sole();
        $this->assertSame('aceito', $summary->status);
        $this->assertSame(['contatos'], array_column(json_decode($summary->content, true)['modules'], 'code'));
        $projection = DB::table('law_unit_deliveries')->where('law_unit_id', $this->unitId)->where('kind', 'lotacao')->sole();
        $this->assertSame(['falhou', 'recusado', 422, $membershipId], [$projection->status, $projection->reason, (int) $projection->http_status, $projection->company_membership_id]);
    }

    public function test_unreachable_law_is_recorded_without_exposing_the_error_text(): void
    {
        Http::fake(['*' => Http::failedConnection('segredo interno')]);

        $this->assertSame(0, app(LawUnitSummaryProjection::class)->forCompany($this->companyId));

        $row = DB::table('law_unit_deliveries')->sole();
        $this->assertSame(['falhou', 'sem_resposta', null], [$row->status, $row->reason, $row->http_status]);
        $this->assertStringNotContainsString('segredo interno', json_encode($row));
    }

    public function test_record_shows_contract_units_and_modules_received_by_law(): void
    {
        $this->lawMember();
        $this->unit($this->companyId, 'Setor sem vínculo', linked: false);
        Http::fake(['*' => Http::response(['status' => 'stored'], 200)]);
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        $this->subscribe('processos', newSubscription: false);

        $record = $this->actingAs($this->platformAdmin(), 'platform')->getJson("/api/backoffice/companies/{$this->companyId}/record")
            ->assertOk()
            ->assertJsonPath('company.legal_name', 'Comarca Sintética')
            ->assertJsonPath('law.contract.plan_name', 'Institucional')
            ->assertJsonPath('can_resend', true)
            ->json();

        $this->assertStringNotContainsString('11144477735', json_encode($record));
        $this->assertStringNotContainsString('12345678000195', json_encode($record));
        $units = array_column($record['law']['units'], null, 'name');
        $this->assertSame('atualizada', $units['1ª Vara Sintética']['state']);
        $this->assertSame(1, $units['1ª Vara Sintética']['people']);
        $this->assertSame(['contatos' => 'recebido', 'processos' => 'aguardando'], array_column($units['1ª Vara Sintética']['modules'], 'state', 'code'));
        $this->assertSame('sem_vinculo', $units['Setor sem vínculo']['state']);
        $this->assertSame([], $units['Setor sem vínculo']['deliveries']);
    }

    public function test_unit_is_outdated_after_a_failure_a_pending_person_or_silence(): void
    {
        $state = fn (): array => $this->actingAs($this->platformAdmin(), 'platform')
            ->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertOk()->json('law.units.0');
        $this->assertSame('sem_envio', $state()['state']);

        $online = true;
        $acceptPeople = false;
        Http::fake(function ($request) use (&$online, &$acceptPeople) {
            $accepted = str_ends_with($request->url(), 'unit-summaries') ? $online : $acceptPeople;

            return Http::response([], $accepted ? 200 : 503);
        });
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        $this->assertSame('atualizada', $state()['state']);

        $membershipId = $this->lawMember();
        app(LawUnitProjection::class)->forMembership($membershipId);
        $this->assertSame(['desatualizada', 1], [$state()['state'], $state()['pending_people']]);
        $acceptPeople = true;
        app(LawUnitProjection::class)->forMembership($membershipId);
        $this->assertSame(['atualizada', 0], [$state()['state'], $state()['pending_people']]);

        $online = false;
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        $this->assertSame('desatualizada', $state()['state']);
        $online = true;
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        $this->assertSame('atualizada', $state()['state']);

        $this->travel(61)->minutes();
        $this->assertSame('desatualizada', $state()['state'], 'sem envio recente, a rotina de 15 minutos parou');
    }

    public function test_resend_updates_only_the_chosen_unit_and_is_audited(): void
    {
        $membershipId = $this->lawMember();
        $other = $this->unit($this->companyId, '2ª Vara Sintética', linked: true);
        $this->lawMember($other, $membershipId);
        Http::fake(['*' => Http::response(['status' => 'stored'], 200)]);
        $admin = $this->platformAdmin();

        $this->actingAs($admin, 'platform')->postJson("/api/backoffice/companies/{$this->companyId}/law-units/{$this->unitId}/resend")
            ->assertOk()->assertJsonPath('accepted', true)->assertJsonPath('unit.state', 'atualizada');

        Http::assertSentCount(2);
        $this->assertSame([$this->unitId], DB::table('law_unit_deliveries')->distinct()->pluck('law_unit_id')->all());
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.law_unit_resent', 'entity_id' => $this->unitId, 'company_id' => $this->companyId, 'platform_admin_id' => $admin->id]);
    }

    public function test_resend_reports_refusal_and_stops_before_sending_people(): void
    {
        $this->lawMember();
        Http::fake(['*' => Http::response([], 503)]);

        $this->actingAs($this->platformAdmin(), 'platform')->postJson("/api/backoffice/companies/{$this->companyId}/law-units/{$this->unitId}/resend")
            ->assertOk()->assertJsonPath('accepted', false)->assertJsonPath('unit.state', 'desatualizada');

        Http::assertSentCount(1);
    }

    public function test_resend_refuses_other_company_unlinked_unit_and_missing_configuration(): void
    {
        Http::fake();
        $foreign = $this->unit($this->company('Outra Empresa', '11222333000181'), 'Vara Alheia', linked: true);
        $unlinked = $this->unit($this->companyId, 'Setor sem vínculo', linked: false);
        $this->actingAs($this->platformAdmin(), 'platform');
        $resend = fn (string $unit) => $this->postJson("/api/backoffice/companies/{$this->companyId}/law-units/{$unit}/resend");

        $resend($foreign)->assertNotFound();
        $resend($unlinked)->assertStatus(422);
        config(['services.law_api.projection_secret' => null]);
        $resend($this->unitId)->assertStatus(503);
        Http::assertNothingSent();
        $this->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertOk()->assertJsonPath('law.enabled', false);
    }

    public function test_commercial_admin_reads_the_record_but_cannot_resend(): void
    {
        Http::fake();
        $this->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertUnauthorized();
        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');

        $this->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertOk()->assertJsonPath('can_resend', false);
        $this->postJson("/api/backoffice/companies/{$this->companyId}/law-units/{$this->unitId}/resend")->assertForbidden();
        Http::assertNothingSent();
    }

    public function test_old_deliveries_are_pruned_but_the_last_accepted_one_is_kept(): void
    {
        $accepted = true;
        Http::fake(function () use (&$accepted) {
            return Http::response([], $accepted ? 200 : 503);
        });
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        $accepted = false;
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);
        $lastAccepted = DB::table('law_unit_deliveries')->where('status', 'aceito')->max('id');
        $lastAttempt = DB::table('law_unit_deliveries')->max('id');

        $this->travel(31)->days();
        $this->artisan('fokus:prune-expired-data')->assertSuccessful();

        $this->assertSame([$lastAccepted, $lastAttempt], DB::table('law_unit_deliveries')->orderBy('id')->pluck('id')->all());
    }

    public function test_person_already_erased_from_cloud_no_longer_keeps_the_unit_outdated(): void
    {
        $membershipId = $this->lawMember();
        // Pessoa comum: o administrador da empresa segue no setor mesmo sem lotação, e por isso continuaria sendo acompanhado.
        DB::table('company_memberships')->where('id', $membershipId)->update(['role_id' => DB::table('roles')->where('code', 'usuario')->value('id')]);
        Http::fake(['*/internal/unit-summaries' => Http::response([], 200), '*/internal/unit-projections' => Http::response([], 503)]);
        app(LawUnitProjection::class)->forMembership($membershipId);
        DB::table('law_unit_memberships')->where('company_membership_id', $membershipId)->delete();
        app(LawUnitSummaryProjection::class)->forCompany($this->companyId);

        $this->actingAs($this->platformAdmin(), 'platform')->getJson("/api/backoffice/companies/{$this->companyId}/record")
            ->assertOk()->assertJsonPath('law.units.0.state', 'atualizada')->assertJsonPath('law.units.0.pending_people', 0);

        $this->travel(31)->days();
        $this->artisan('fokus:prune-expired-data')->assertSuccessful();
        $this->assertDatabaseMissing('law_unit_deliveries', ['company_membership_id' => $membershipId]);
    }

    public function test_timeline_joins_registration_invitations_and_billing(): void
    {
        $membershipId = $this->invite('Pessoa Convidada', expiresAt: now()->addDay());
        $this->invite('Pessoa Atrasada', expiresAt: now()->subHour());
        $this->payment($this->companyId, 'aprovado');

        $record = $this->actingAs($this->platformAdmin(), 'platform')->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertOk()->json();

        $this->assertEquals(['cadastro' => 1, 'convite' => 2, 'pagamento' => 1], array_count_values(array_column($record['activity'], 'type')));
        $this->assertEqualsCanonicalizing(['pendente', 'vencido'], array_column(array_filter($record['activity'], fn (array $item): bool => $item['type'] === 'convite'), 'status'));
        $this->assertStringNotContainsString('Pessoa Convidada', json_encode($record), 'o resumo não expõe quem foi convidado');

        DB::table('company_invitations')->where('membership_id', $membershipId)->update(['accepted_at' => now()]);
        $activity = $this->getJson("/api/backoffice/companies/{$this->companyId}/record")->json('activity');
        $this->assertContains('aceito', array_column($activity, 'status'));
    }

    public function test_people_list_shows_company_role_units_and_what_law_received(): void
    {
        $membershipId = $this->lawMember();
        Http::fake(['*' => Http::response([], 503)]);
        app(LawUnitProjection::class)->forMembership($membershipId);
        $this->invite('Pessoa Convidada', expiresAt: now()->addDay());
        $foreign = $this->company('Outra Empresa', '11222333000181');
        $this->invite('Pessoa Alheia', expiresAt: now()->addDay(), companyId: $foreign);
        $admin = $this->platformAdmin();

        $response = $this->actingAs($admin, 'platform')->getJson("/api/backoffice/companies/{$this->companyId}/people")->assertOk()->assertJsonPath('meta.total', 2);

        $people = array_column($response->json('data'), null, 'name');
        $this->assertSame(['Pessoa Convidada', 'Responsável Sintético'], array_keys($people));
        $owner = $people['Responsável Sintético'];
        $this->assertSame(['ativo', 'responsavel@example.test'], [$owner['status'], $owner['email']]);
        $this->assertSame([['1ª Vara Sintética', 'ativo', 'falhou']], array_map(fn (array $unit): array => [$unit['name'], $unit['status'], $unit['delivery']], $owner['units']));
        $this->assertSame(['pendente', []], [$people['Pessoa Convidada']['status'], $people['Pessoa Convidada']['units']]);
        $this->assertNotNull($people['Pessoa Convidada']['invitation_expires_at']);
        $this->assertStringNotContainsString('11144477735', $response->getContent());
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.company_people_viewed', 'company_id' => $this->companyId, 'platform_admin_id' => $admin->id]);
        $this->getJson('/api/backoffice/companies/COM_INEXISTENTE/people')->assertNotFound();
    }

    public function test_people_email_is_masked_for_who_does_not_manage_accounts(): void
    {
        $this->lawMember();
        $this->getJson("/api/backoffice/companies/{$this->companyId}/people")->assertUnauthorized();

        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform')->getJson("/api/backoffice/companies/{$this->companyId}/people")
            ->assertOk()->assertJsonPath('data.0.email', 're***@example.test');
    }

    public function test_company_audit_lists_changes_and_only_shows_views_on_request(): void
    {
        $admin = $this->platformAdmin();
        $foreign = $this->company('Outra Empresa', '11222333000181');
        $audit = app(PlatformAudit::class);
        $audit->record($admin->id, 'backoffice.company_updated', 'company', $this->companyId, $this->companyId, metadata: ['detalhe' => 'interno']);
        $audit->record(null, 'billing.payment_status_updated', 'payment', null, $this->companyId, actorType: 'gateway');
        $audit->record($admin->id, 'backoffice.company_viewed', 'company', $this->companyId, $this->companyId);
        $audit->record($admin->id, 'backoffice.company_updated', 'company', $foreign, $foreign);
        $this->actingAs($admin, 'platform');

        $response = $this->getJson("/api/backoffice/companies/{$this->companyId}/audit")->assertOk()->assertJsonPath('meta.total', 2);
        $this->assertEqualsCanonicalizing(
            [['backoffice.company_updated', 'Equipe Sintética'], ['billing.payment_status_updated', null]],
            array_map(fn (array $event): array => [$event['action'], $event['actor_name']], $response->json('data')),
        );
        $this->assertSame(['action', 'actor_name', 'actor_type', 'created_at', 'id'], collect($response->json('data.0'))->keys()->sort()->values()->all());
        $this->getJson("/api/backoffice/companies/{$this->companyId}/audit?views=1")->assertOk()->assertJsonPath('meta.total', 3);
        $this->getJson('/api/backoffice/companies/COM_INEXISTENTE/audit')->assertNotFound();
    }

    public function test_company_audit_keeps_the_commercial_filter(): void
    {
        $audit = app(PlatformAudit::class);
        $audit->record(null, 'backoffice.company_updated', 'company', $this->companyId, $this->companyId);
        $audit->record(null, 'backoffice.support_access_started', 'company', $this->companyId, $this->companyId);
        $this->getJson("/api/backoffice/companies/{$this->companyId}/audit")->assertUnauthorized();

        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform')->getJson("/api/backoffice/companies/{$this->companyId}/audit")
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.action', 'backoffice.company_updated');
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('senha-interna-123'), 'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    private function company(string $name, string $document): string
    {
        $id = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $id, 'document_type' => 'cnpj', 'document_number' => $document, 'legal_name' => $name, 'status' => 'ativa', 'version' => 1,
            'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function unit(string $companyId, string $name, bool $linked): string
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $companyId, 'name' => $name, 'status' => 'ativo',
            'law_organization_id' => $linked ? 'org-sintetica' : null, 'law_unit_id' => $linked ? strtolower($id) : null,
            'created_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function subscribe(string $moduleCode, bool $newSubscription = true): void
    {
        $productId = DB::table('products')->where('code', 'law')->value('id');
        $module = DB::table('modules')->where('product_id', $productId)->where('module_code', $moduleCode)->first();
        $audit = ['created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()];
        if ($newSubscription) {
            DB::table('subscriptions')->insert([
                'id' => PrefixedUlid::make('ASS'), 'company_id' => $this->companyId, 'product_id' => $productId, 'status' => 'ativa',
                'open_company_product' => $this->companyId.'-'.$productId, 'version' => 1, 'billing_cycle' => 'monthly',
                'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(),
                'commercial_snapshot' => json_encode(['plan_code' => 'institucional', 'plan_name' => 'Institucional', 'monthly_amount' => 2400]), ...$audit,
            ]);
        }
        DB::table('subscription_items')->insert([
            'id' => PrefixedUlid::make('ITM'), 'company_id' => $this->companyId, 'module_id' => $module->id, 'name_snapshot' => $module->name,
            'subscription_id' => DB::table('subscriptions')->where('company_id', $this->companyId)->value('id'), 'quantity' => 1,
            'unit_price_snapshot' => 10, 'conditions_snapshot' => '{}', 'version' => 1, ...$audit,
        ]);
    }

    /** Convida uma pessoa nova para a empresa e devolve o id do vínculo. */
    private function invite(string $name, \DateTimeInterface $expiresAt, ?string $companyId = null): string
    {
        $companyId ??= $this->companyId;
        $user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => $name, 'email' => strtolower(PrefixedUlid::make('USR')).'@example.test',
            'cpf' => (string) random_int(10_000_000_000, 99_999_999_999), 'password' => Hash::make('SenhaSegura!2026'), 'status' => 'pendente',
        ]);
        $membershipId = PrefixedUlid::make('VNC');
        $times = ['created_at' => now(), 'updated_at' => now()];
        DB::table('company_memberships')->insert([
            'id' => $membershipId, 'company_id' => $companyId, 'user_id' => $user->id, 'role_id' => DB::table('roles')->where('code', 'usuario')->value('id'),
            'status' => 'pendente', 'version' => 1, 'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, ...$times,
        ]);
        DB::table('company_invitations')->insert([
            'id' => PrefixedUlid::make('CNV'), 'company_id' => $companyId, 'membership_id' => $membershipId,
            'created_by' => $this->owner->id, 'expires_at' => $expiresAt, ...$times,
        ]);

        return $membershipId;
    }

    private function payment(string $companyId, string $status): void
    {
        DB::table('payments')->insert([
            'id' => PrefixedUlid::make('PAG'), 'company_id' => $companyId, 'subscription_id' => DB::table('subscriptions')->where('company_id', $companyId)->value('id'),
            'provider' => 'mercado_pago', 'status' => $status, 'amount' => 2400, 'currency' => 'BRL', 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /** Lota o responsável no setor e devolve o id do vínculo com a empresa. */
    private function lawMember(?string $unitId = null, ?string $membershipId = null): string
    {
        $unitId ??= $this->unitId;
        $audit = ['created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()];
        if ($membershipId === null) {
            $membershipId = PrefixedUlid::make('MEM');
            DB::table('company_memberships')->insert([
                'id' => $membershipId, 'company_id' => $this->companyId, 'user_id' => $this->owner->id,
                'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'version' => 1, ...$audit,
            ]);
        }
        $roles = app(LawAuthorizationService::class)->provisionUnitRoles($this->companyId, $unitId, $this->owner->id);
        DB::table('law_unit_memberships')->insert([
            'id' => PrefixedUlid::make('LUM'), 'company_id' => $this->companyId, 'law_unit_id' => $unitId,
            'company_membership_id' => $membershipId, 'law_access_role_id' => $roles['unit_admin'], 'status' => 'ativo', 'version' => 1, ...$audit,
        ]);

        return $membershipId;
    }
}
