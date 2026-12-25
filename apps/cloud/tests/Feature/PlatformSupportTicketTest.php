<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Página Suporte do backoffice: chamados, entrada no Law a partir deles e pedidos de recuperação do segundo fator. */
class PlatformSupportTicketTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/backoffice/support/tickets';

    private PlatformAdmin $admin;

    private string $companyId;

    private string $unitId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        config([
            'services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)],
            'services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback',
        ]);
        Http::fake(['*/internal/support-ticket-accesses' => Http::response(['limit' => 5, 'accesses' => []])]);
        $this->admin = $this->platformAdmin();
        $this->companyId = $this->company('Comarca Sintética');
        $this->unitId = $this->unit($this->companyId, '2ª Vara Sintética');
        $this->actingAs($this->admin, 'platform');
    }

    public function test_a_ticket_is_opened_for_a_company_and_one_of_its_units(): void
    {
        $id = $this->open(['subject' => 'Expedições não aparece no menu', 'details' => 'A pessoa de CPF 111.444.777-35 não vê o módulo.'])
            ->assertCreated()->assertJsonPath('ticket.code', fn (string $code): bool => preg_match('/^CH-\d{4,}$/', $code) === 1)->json('ticket.id');

        $this->getJson(self::URL)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.subject', 'Expedições não aparece no menu')
            ->assertJsonPath('data.0.status', 'aberto')
            ->assertJsonPath('data.0.company', ['id' => $this->companyId, 'name' => 'Comarca Sintética'])
            ->assertJsonPath('data.0.unit', ['id' => $this->unitId, 'name' => '2ª Vara Sintética', 'linked' => true])
            ->assertJsonMissingPath('data.0.details');
        $this->getJson(self::URL.'/'.$id)->assertOk()
            ->assertJsonPath('ticket.code', $this->code($id))
            ->assertJsonPath('ticket.details', 'A pessoa de CPF [documento/cartão redigido] não vê o módulo.')
            ->assertJsonPath('ticket.opened_by', 'Equipe Sintética')
            ->assertJsonPath('history.0.action', 'backoffice.support_ticket_opened');
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.support_ticket_opened', 'support_ticket' => $this->code($id), 'company_id' => $this->companyId, 'platform_admin_id' => $this->admin->id]);
    }

    public function test_the_unit_must_belong_to_the_company_and_the_company_must_exist(): void
    {
        $other = $this->unit($this->company('Outra Comarca'), 'Vara de outra empresa');

        $this->open(['law_unit_id' => $other])->assertUnprocessable()->assertJsonValidationErrors('law_unit_id');
        $this->open(['company_id' => PrefixedUlid::make('CMP'), 'law_unit_id' => null])->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->open(['subject' => 'Oi'])->assertUnprocessable()->assertJsonValidationErrors('subject');
        $this->assertDatabaseCount('support_tickets', 0);

        $this->open(['law_unit_id' => null])->assertCreated()->assertJsonPath('ticket.unit', null);
    }

    public function test_a_ticket_is_resolved_and_reopened_with_a_record_of_each_step(): void
    {
        $id = $this->open()->json('ticket.id');

        $this->postJson(self::URL."/{$id}/resolve", [])->assertUnprocessable()->assertJsonValidationErrors('resolution');
        $this->postJson(self::URL."/{$id}/resolve", ['resolution' => 'Módulo incluído no plano.'])->assertOk()->assertJsonPath('ticket.status', 'resolvido');
        $this->postJson(self::URL."/{$id}/resolve", ['resolution' => 'De novo, por engano.'])->assertConflict();
        $this->getJson(self::URL)->assertJsonCount(0, 'data');
        $this->getJson(self::URL.'?status=resolvido')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        $this->getJson(self::URL.'/'.$id)->assertJsonPath('ticket.resolution', 'Módulo incluído no plano.')->assertJsonPath('ticket.resolved_by', 'Equipe Sintética');

        $this->postJson(self::URL."/{$id}/reopen", ['reason' => 'O módulo voltou a sumir.'])->assertOk()->assertJsonPath('ticket.status', 'aberto');
        $this->postJson(self::URL."/{$id}/reopen", ['reason' => 'O módulo voltou a sumir.'])->assertConflict();
        $actions = array_column($this->getJson(self::URL.'/'.$id)->json('history'), 'action');
        $this->assertSame(['backoffice.support_ticket_reopened', 'backoffice.support_ticket_resolved', 'backoffice.support_ticket_opened'], $actions);
    }

    public function test_the_list_shows_how_many_law_entries_the_person_already_used(): void
    {
        $account = $this->lawAccount();
        $linked = $this->code($this->open()->json('ticket.id'));
        $noUnit = $this->code($this->open(['law_unit_id' => null])->json('ticket.id'));
        Http::swap(new Factory);
        Http::fake(['*' => Http::response(['limit' => 5, 'accesses' => [
            ['organization_id' => 'comarca-sintetica', 'unit_id' => 'vara-1', 'ticket' => $linked, 'count' => 2],
            ['organization_id' => 'outra-comarca', 'unit_id' => 'vara-1', 'ticket' => $linked, 'count' => 5],
        ]])]);

        $response = $this->getJson(self::URL)->assertOk()->assertJsonPath('law', ['account' => true, 'limit' => 5]);

        $this->assertSame([$noUnit => null, $linked => 2], array_column($response->json('data'), 'law_entries', 'code'));
        Http::assertSentCount(1);
        Http::assertSent(fn ($request): bool => $request->url() === 'http://law.test/internal/support-ticket-accesses'
            && $request->data() === ['issuer' => 'https://cloud.test', 'subject' => $account, 'tickets' => [$linked]]
            && hash_equals(LawInternalSignature::sign(str_repeat('s', 40), $request->header('x-fokus-timestamp')[0], $request->header('x-fokus-nonce')[0],
                '/internal/support-ticket-accesses', ['https://cloud.test', $account, $linked]), $request->header('x-fokus-signature')[0]));
    }

    public function test_the_list_still_opens_when_the_law_does_not_answer(): void
    {
        $this->open();
        $this->getJson(self::URL)->assertOk()->assertJsonPath('law', ['account' => false, 'limit' => null]);

        $this->lawAccount();
        Http::swap(new Factory);
        Http::fake(['*' => Http::failedConnection()]);
        $this->getJson(self::URL)->assertOk()->assertJsonPath('law', ['account' => true, 'limit' => null])->assertJsonPath('data.0.law_entries', null);
    }

    public function test_entering_the_law_records_the_reason_and_keeps_it_out_of_what_the_law_server_logs(): void
    {
        $id = $this->open()->json('ticket.id');
        $enter = fn (string $reason = 'Conferir o módulo do plano') => $this->postJson(self::URL."/{$id}/law-entry", ['reason' => $reason]);

        $enter()->assertUnprocessable()->assertJsonPath('message', 'Sua conta do backoffice não tem uma conta de suporte no Fokus Law. O vínculo é feito em Administradores.');
        $this->lawAccount();
        $enter('Curto')->assertUnprocessable()->assertJsonValidationErrors('reason');
        [$address, $fragment] = explode('#', $enter()->assertOk()->json('url'));

        $this->assertSame('https://law.example.test/auth/support', $address);
        parse_str($fragment, $values);
        $this->assertSame(['organizationId' => 'comarca-sintetica', 'unitId' => 'vara-1', 'ticket' => $this->code($id), 'reason' => 'Conferir o módulo do plano'], $values);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.support_ticket_law_entry', 'support_ticket' => $this->code($id), 'reason' => 'Conferir o módulo do plano', 'platform_admin_id' => $this->admin->id]);
    }

    public function test_entering_the_law_needs_an_open_ticket_with_a_linked_unit_and_a_configured_address(): void
    {
        $this->lawAccount();
        $enter = fn (int $id) => $this->postJson(self::URL."/{$id}/law-entry", ['reason' => 'Conferir o módulo do plano']);
        $noUnit = $this->open(['law_unit_id' => null])->json('ticket.id');
        $enter($noUnit)->assertUnprocessable();
        $enter($this->open(['law_unit_id' => $this->unit($this->companyId, 'Vara sem vínculo', linked: false)])->json('ticket.id'))->assertUnprocessable();
        $ticket = $this->open()->json('ticket.id');
        config(['services.fokus_oidc.redirect_uri' => null]);
        $enter($ticket)->assertServiceUnavailable();
        config(['services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback']);
        $this->postJson(self::URL."/{$ticket}/resolve", ['resolution' => 'Resolvido por telefone.'])->assertOk();
        $enter($ticket)->assertConflict();
        $this->assertDatabaseMissing('platform_audit_events', ['action' => 'backoffice.support_ticket_law_entry']);
    }

    public function test_the_form_lists_active_companies_with_their_units(): void
    {
        $this->company('Empresa Suspensa', 'suspensa');
        $this->unit($this->companyId, 'Vara desativada', status: 'inativo');

        $companies = $this->getJson('/api/backoffice/support/companies')->assertOk()->json('data');

        $this->assertNotContains('Empresa Suspensa', array_column($companies, 'name'));
        $this->assertSame([['id' => $this->unitId, 'name' => '2ª Vara Sintética', 'linked' => true]], collect($companies)->firstWhere('id', $this->companyId)['units']);
    }

    public function test_the_company_file_shows_its_open_tickets(): void
    {
        $open = $this->open()->json('ticket.id');
        $resolved = $this->open()->json('ticket.id');
        $this->postJson(self::URL."/{$resolved}/resolve", ['resolution' => 'Resolvido por telefone.'])->assertOk();
        $other = $this->company('Outra Comarca');
        $this->open(['company_id' => $other, 'law_unit_id' => null])->assertCreated();

        $this->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertOk()
            ->assertJsonPath('support.open', 1)->assertJsonCount(1, 'support.tickets')
            ->assertJsonPath('support.tickets.0.code', $this->code($open))->assertJsonPath('support.tickets.0.unit', '2ª Vara Sintética');

        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform')
            ->getJson("/api/backoffice/companies/{$this->companyId}/record")->assertOk()->assertJsonPath('support', null);
    }

    public function test_the_company_file_says_how_to_enter_law_from_each_unit(): void
    {
        $url = "/api/backoffice/companies/{$this->companyId}/record";
        $this->assertSame([], $this->getJson($url)->assertOk()->assertJsonPath('support.law_account', false)->json('support.by_unit'));
        $this->lawAccount();
        $this->open();
        $latest = $this->open()->json('ticket.id');
        $this->postJson(self::URL.'/'.$this->open()->json('ticket.id').'/resolve', ['resolution' => 'Resolvido por telefone.'])->assertOk();
        $this->open(['law_unit_id' => null])->assertCreated();

        // O chamado aberto mais recente de cada unidade; os resolvidos e os sem unidade não servem para entrar.
        $this->assertSame([$this->unitId => $latest], $this->getJson($url)->assertOk()->assertJsonPath('support.law_account', true)->json('support.by_unit'));

        DB::table('platform_role_permissions')->where('platform_role_id', $this->admin->platform_role_id)
            ->where('platform_permission_id', DB::table('platform_permissions')->where('code', 'platform.law_support')->value('id'))->delete();
        $this->actingAs($this->admin->fresh(), 'platform')->getJson($url)->assertOk()->assertJsonPath('support.law_account', null);
    }

    public function test_support_is_closed_to_the_commercial_role(): void
    {
        $id = $this->open()->json('ticket.id');
        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');

        foreach ([self::URL, self::URL.'/'.$id, '/api/backoffice/support/companies', '/api/backoffice/mfa-recuperacao'] as $url) {
            $this->getJson($url)->assertForbidden();
        }
        $this->open()->assertForbidden();
        $this->postJson(self::URL."/{$id}/law-entry", ['reason' => 'Conferir o módulo do plano'])->assertForbidden();
        $this->postJson('/api/backoffice/mfa-recuperacao/1/recusar', ['reason' => 'Identidade não confirmada.'])->assertForbidden();
    }

    public function test_pending_recoveries_are_listed_without_expired_or_decided_ones(): void
    {
        $pending = $this->recovery($this->member('Servidor Sintético'));
        $this->recovery($this->member('Pedido Vencido'), deadline: now()->subMinute());
        $this->recovery($this->member('Pedido Aprovado'), status: 'approved');

        $this->getJson('/api/backoffice/mfa-recuperacao')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $pending)->assertJsonPath('data.0.person.name', 'Servidor Sintético')
            ->assertJsonPath('data.0.company', ['id' => $this->companyId, 'name' => 'Comarca Sintética'])
            ->assertJsonMissingPath('data.0.person.cpf');
    }

    public function test_a_recovery_is_approved_only_with_a_note_on_how_the_identity_was_checked(): void
    {
        $user = $this->member('Servidor Sintético');
        $id = $this->recovery($user);

        $this->postJson("/api/backoffice/mfa-recuperacao/{$id}/aprovar")->assertUnprocessable()->assertJsonValidationErrors('identity_check');
        $this->assertNotNull(DB::table('users')->where('id', $user)->value('oidc_totp_enabled_at'));
        $this->postJson("/api/backoffice/mfa-recuperacao/{$id}/aprovar", ['identity_check' => 'Ligação para o ramal da unidade.'])->assertOk();
        $this->assertNull(DB::table('users')->where('id', $user)->value('oidc_totp_enabled_at'));
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'customer.mfa_recovery_approved', 'reason' => 'Ligação para o ramal da unidade.']);

        $expired = $this->recovery($this->member('Pedido Vencido'), deadline: now()->subMinute());
        $this->postJson("/api/backoffice/mfa-recuperacao/{$expired}/aprovar", ['identity_check' => 'Ligação para o ramal da unidade.'])->assertConflict();
    }

    public function test_a_refused_recovery_keeps_the_second_factor_and_cannot_be_approved_later(): void
    {
        $user = $this->member('Servidor Sintético');
        $id = $this->recovery($user);
        $refuse = fn (array $data) => $this->postJson("/api/backoffice/mfa-recuperacao/{$id}/recusar", $data);

        $refuse([])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $refuse(['reason' => 'A pessoa não fez este pedido.'])->assertOk();

        $this->assertDatabaseHas('oidc_mfa_recovery_requests', ['id' => $id, 'status' => 'refused', 'decided_by_platform_admin_id' => $this->admin->id]);
        $this->assertNotNull(DB::table('users')->where('id', $user)->value('oidc_totp_enabled_at'));
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'customer.mfa_recovery_refused', 'reason' => 'A pessoa não fez este pedido.', 'company_id' => $this->companyId]);
        $refuse(['reason' => 'A pessoa não fez este pedido.'])->assertNotFound();
        $this->postJson("/api/backoffice/mfa-recuperacao/{$id}/aprovar", ['identity_check' => 'Ligação para o ramal da unidade.'])->assertNotFound();
    }

    /** O número vem do banco: no MySQL ele continua de um teste para o outro, porque desfazer a transação não o devolve. */
    private function code(int $id): string
    {
        return sprintf('CH-%04d', $id);
    }

    private function open(array $data = [])
    {
        return $this->postJson(self::URL, [...['company_id' => $this->companyId, 'law_unit_id' => $this->unitId, 'subject' => 'Dúvida sobre numeração'], ...$data]);
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    private function company(string $name, string $status = 'ativa'): string
    {
        $id = PrefixedUlid::make('CMP');
        DB::table('companies')->insert(['id' => $id, 'document_type' => 'cnpj', 'document_number' => (string) random_int(10 ** 13, 10 ** 14 - 1), 'legal_name' => $name, 'status' => $status, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function unit(string $companyId, string $name, bool $linked = true, string $status = 'ativo'): string
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $companyId, 'name' => $name, 'status' => $status, 'law_organization_id' => $linked ? 'comarca-sintetica' : null,
            'law_unit_id' => $linked ? 'vara-'.DB::table('law_units')->whereNotNull('law_unit_id')->count() + 1 : null, 'created_by' => $this->user('Cadastro'), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function user(string $name, array $attributes = []): string
    {
        $id = PrefixedUlid::make('USR');
        DB::table('users')->insert([
            'id' => $id, 'name' => $name, 'cpf' => (string) random_int(10 ** 10, 10 ** 11 - 1), 'email' => strtolower($id).'@example.test', 'password' => Hash::make('synthetic-password'),
            'status' => 'ativa', 'email_verified_at' => now(), 'oidc_totp_secret' => 'segredo-sintetico', 'oidc_totp_enabled_at' => now(), 'created_at' => now(), 'updated_at' => now(), ...$attributes,
        ]);

        return $id;
    }

    /** Conta OIDC com segundo fator vinculada ao administrador, a que entra no Law em modo suporte. */
    private function lawAccount(): string
    {
        return $this->user('Conta de suporte', ['platform_admin_id' => $this->admin->id]);
    }

    private function member(string $name): string
    {
        $id = $this->user($name);
        $role = DB::table('roles')->where('code', 'member')->value('id') ?? DB::table('roles')->value('id');
        DB::table('company_memberships')->insert(['id' => PrefixedUlid::make('MBR'), 'company_id' => $this->companyId, 'user_id' => $id, 'role_id' => $role, 'status' => 'ativo', 'version' => 1, 'created_by' => $id, 'updated_by' => $id, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function recovery(string $userId, string $status = 'pending', ?\DateTimeInterface $deadline = null): int
    {
        return DB::table('oidc_mfa_recovery_requests')->insertGetId(['user_id' => $userId, 'company_id' => $this->companyId, 'status' => $status, 'requested_at' => now(), 'deadline_at' => $deadline ?? now()->addDays(7), 'created_at' => now(), 'updated_at' => now()]);
    }
}
