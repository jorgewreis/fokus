<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use App\Support\AuditLabels;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\Finder\Finder;
use Tests\TestCase;

/** Trilha de auditoria do backoffice: ações da equipe e acessos em uma só consulta, com exportação. */
class PlatformAuditTrailTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/backoffice/audit';

    private PlatformAdmin $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Carbon::setTestNow(Carbon::parse('2026-12-24 15:00:00', 'UTC'));
        $this->admin = $this->admin('Marina Sintética');
        $this->actingAs($this->admin, 'platform');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_the_trail_joins_actions_and_accesses_and_leaves_routines_out(): void
    {
        $company = $this->company('Comarca Sintética');
        $user = $this->user('Pessoa Sintética', 'pessoa@example.test');
        $action = $this->event('backoffice.company_updated', 'admin', now()->subMinutes(5), [
            'platform_admin_id' => $this->admin->id, 'company_id' => $company, 'entity_type' => 'company', 'entity_id' => $company, 'reason' => 'Correção do cadastro', 'support_ticket' => 'CH-0142',
            // O estado anterior costuma ser a linha inteira da tabela; o novo, só o que foi enviado.
            'before_masked' => json_encode(['status' => 'ativa', 'trade_name' => 'Antiga', 'legal_name' => 'Comarca Sintética', 'version' => 1]), 'after_masked' => json_encode(['status' => 'ativa', 'trade_name' => 'Nova', 'version' => 2]),
            'ip_address' => '192.0.2.10', 'user_agent' => 'Navegador sintético',
        ]);
        $access = $this->event('customer.login_failed', 'customer', now()->subMinutes(10), ['entity_type' => 'user', 'entity_id' => $user, 'company_id' => $company, 'metadata' => json_encode(['status' => 'failed', 'user_name' => 'Outro nome'])]);
        $this->event('subscription_change_applied', 'system', now()->subMinutes(2));
        $this->event('billing.payment_status_updated', 'gateway', now()->subMinutes(3));

        $response = $this->getJson(self::URL)->assertOk()->assertJsonPath('meta.total', 2)->assertJsonPath('sees_access', true);
        $response->assertJsonPath('data.0', [
            'id' => $action, 'kind' => 'acao', 'title' => 'Cadastro da empresa alterado', 'actor' => 'Marina Sintética', 'actor_type' => 'admin',
            'company' => ['id' => $company, 'name' => 'Comarca Sintética'], 'entity_type' => 'company', 'entity_id' => $company, 'reason' => 'Correção do cadastro', 'ticket' => 'CH-0142',
            'changes' => [['field' => 'trade_name', 'before' => 'Antiga', 'after' => 'Nova']], 'failed' => null,
            'email' => null, 'ip_address' => '192.0.2.10', 'user_agent' => 'Navegador sintético', 'created_at' => '2026-12-24T14:55:00+00:00',
        ]);
        $removed = $this->event('backoffice.plan_deleted', 'admin', now()->subMinutes(15), ['before_masked' => json_encode(['name' => 'Plano sintético'])]);
        $this->assertSame([['field' => 'name', 'before' => 'Plano sintético', 'after' => null]], $this->getJson(self::URL)->json('data.2.changes'), $removed);
        $response->assertJsonPath('data.1.id', $access)->assertJsonPath('data.1.kind', 'acesso')->assertJsonPath('data.1.actor', 'Pessoa Sintética')
            ->assertJsonPath('data.1.email', 'pessoa@example.test')->assertJsonPath('data.1.failed', true)->assertJsonPath('data.1.reason', null);
    }

    public function test_each_profile_sees_only_what_its_permissions_allow(): void
    {
        $commercial = $this->event('backoffice.plan_updated', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id, 'ip_address' => '192.0.2.10', 'user_agent' => 'Navegador sintético']);
        $this->event('backoffice.admin_role_changed', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id]);
        $this->event('backoffice.login_failed', 'anonymous', now()->subHour(), ['metadata' => json_encode(['user_email' => 'alguem@example.test'])]);

        $this->actingAs($this->admin('Comercial', 'administrador_comercial'), 'platform');
        $this->getJson(self::URL)->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $commercial)
            ->assertJsonPath('data.0.ip_address', null)->assertJsonPath('data.0.user_agent', null)->assertJsonPath('sees_access', false);
        $this->getJson(self::URL.'?kind=acessos')->assertForbidden();

        $this->actingAs($this->adminWith(['platform.access', 'platform.audit.view_commercial', 'platform.audit.view_all']), 'platform');
        $this->getJson(self::URL)->assertOk()->assertJsonPath('meta.total', 2)->assertJsonPath('sees_access', false)->assertDontSee('alguem@example.test');
        $this->getJson(self::URL.'?kind=acessos')->assertForbidden();
        $this->get(self::URL.'/export?kind=acessos')->assertForbidden();

        $this->actingAs($this->adminWith(['platform.access']), 'platform');
        $this->getJson(self::URL)->assertForbidden();
        $this->get(self::URL.'/export')->assertForbidden();
    }

    public function test_filters_cover_kind_person_company_result_and_days_in_the_local_time_zone(): void
    {
        $company = $this->company('Comarca 100% Sintética');
        $rename = $this->event('backoffice.company_updated', 'admin', Carbon::parse('2026-12-21 02:30:00', 'UTC'), ['platform_admin_id' => $this->admin->id, 'company_id' => $company]);
        $other = $this->event('backoffice.plan_updated', 'admin', Carbon::parse('2026-12-21 03:30:00', 'UTC'), ['platform_admin_id' => $this->admin('Outra Pessoa')->id]);
        $entered = $this->event('backoffice.login_succeeded', 'admin', Carbon::parse('2026-12-22 12:00:00', 'UTC'), ['platform_admin_id' => $this->admin->id]);
        // O resultado gravado prevalece sobre o nome da ação.
        $refused = $this->event('customer.login_succeeded', 'customer', Carbon::parse('2026-12-22 13:00:00', 'UTC'), ['metadata' => json_encode(['status' => 'failed', 'user_name' => 'Pessoa Removida'])]);
        $locked = $this->event('backoffice.login_origin_locked', 'anonymous', Carbon::parse('2026-12-22 14:00:00', 'UTC'));

        $this->assertFound([$other, $rename], 'kind=acoes');
        $this->assertFound([$locked, $refused, $entered], 'kind=acessos');
        $this->assertFound([$locked, $refused], 'kind=acessos&result=falha');
        $this->assertFound([$entered], 'kind=acessos&result=sucesso');
        $this->assertFound([$entered, $rename], 'q=marina');
        $this->assertFound([$rename], 'q=100%25');
        $this->assertFound([$rename], 'q=cadastro+da+empresa');
        $this->assertFound([$rename], 'to=2026-12-20');
        $this->assertFound([$other], 'from=2026-12-21&to=2026-12-21');
        $this->getJson(self::URL.'?q=%25')->assertJsonPath('meta.total', 1);

        $this->getJson(self::URL.'?from=2026-12-22&to=2026-12-21')->assertStatus(422);
        $this->getJson(self::URL.'?kind=outro')->assertStatus(422);
        $this->getJson(self::URL.'?result=falha')->assertStatus(422);
    }

    public function test_views_are_hidden_unless_asked_and_expired_events_never_appear(): void
    {
        $this->event('backoffice.company_viewed', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id]);
        $this->event('backoffice.plan_updated', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id]);
        $this->event('backoffice.plan_updated', 'admin', now()->subDays(200), ['platform_admin_id' => $this->admin->id, 'expires_at' => now()->subDays(20)]);

        $this->getJson(self::URL)->assertJsonPath('meta.total', 1);
        $this->getJson(self::URL.'?views=1')->assertJsonPath('meta.total', 2);
        $this->getJson(self::URL.'?per_page=5000')->assertJsonPath('meta.per_page', 100);
    }

    public function test_filters_run_before_pagination(): void
    {
        $old = $this->event('backoffice.login_failed', 'anonymous', now()->subDay());
        $rows = [];
        for ($index = 0; $index < 300; $index++) {
            $rows[] = $this->row('backoffice.login_succeeded', 'anonymous', now());
        }
        foreach (array_chunk($rows, 50) as $chunk) {
            DB::table('platform_audit_events')->insert($chunk);
        }
        $this->assertFound([$old], 'kind=acessos&result=falha');
        $this->getJson(self::URL.'?page=16')->assertJsonCount(1, 'data')->assertJsonPath('meta', ['total' => 301, 'current_page' => 16, 'per_page' => 20, 'last_page' => 16]);
    }

    public function test_the_export_follows_the_filters_protects_the_spreadsheet_and_is_audited(): void
    {
        $company = $this->company('=1+1');
        $this->event('backoffice.company_updated', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id, 'company_id' => $company, 'reason' => 'Motivo "sintético"']);
        $this->event('backoffice.plan_updated', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id]);

        $response = $this->get(self::URL.'/export?kind=acoes&q=1%2B1')->assertOk()->assertHeader('content-type', 'text/csv; charset=utf-8')
            ->assertHeader('content-disposition', 'attachment; filename="trilha-de-auditoria-2026-12-24.csv"');
        $this->assertStringContainsString('no-store', $response->headers->get('cache-control'));
        $this->assertSame("\u{FEFF}".implode("\r\n", [
            'Data e hora;Quem;O que aconteceu;Empresa;Motivo;Chamado;Resultado;E-mail;Endereço IP',
            '"24/12/2026 11:00";"Marina Sintética";"Cadastro da empresa alterado";"\'=1+1";"Motivo ""sintético""";"";"";"";""',
        ])."\r\n", $response->getContent());

        $event = DB::table('platform_audit_events')->where('action', 'backoffice.audit_trail_exported')->sole();
        $this->assertSame($this->admin->id, $event->platform_admin_id);
        $metadata = json_decode($event->metadata, true);
        $this->assertSame([1, ['kind', 'q']], [$metadata['rows'], $metadata['filters']]);
        $this->assertStringNotContainsString('1+1', $event->metadata);
    }

    public function test_the_export_keeps_access_data_out_for_other_profiles(): void
    {
        $this->event('backoffice.plan_updated', 'admin', now()->subHour(), ['platform_admin_id' => $this->admin->id, 'ip_address' => '192.0.2.10']);
        $this->actingAs($this->admin('Comercial', 'administrador_comercial'), 'platform');
        $content = $this->get(self::URL.'/export')->assertOk()->getContent();
        $this->assertStringNotContainsString('192.0.2.10', $content);
        $this->assertStringNotContainsString('Endereço IP', $content);
    }

    /** Ação nova sem texto apareceria na tela como código: o teste lê o que o sistema grava. */
    public function test_every_recorded_action_has_a_text(): void
    {
        $found = [];
        foreach (Finder::create()->files()->in(app_path())->name('*.php')->notName('AuditLabels.php') as $file) {
            preg_match_all("/'((?:backoffice|billing|customer|platform\\.law_support)\\.[a-z_.]+[a-z]|usage_(?:credential|ingestion)_[a-z]+|subscription_change_applied)'/", $file->getContents(), $matches);
            $found = [...$found, ...$matches[1]];
        }
        // Prefixos usados só para agrupar ações no painel, e a entidade da credencial de uso.
        $notActions = ['backoffice.login', 'backoffice.payment', 'usage_ingestion_credential', 'usage_ingestion_credentials'];
        $missing = array_filter(array_diff(array_unique($found), $notActions), fn (string $action): bool => ! AuditLabels::has($action));
        $this->assertSame([], array_values($missing));
    }

    private function assertFound(array $ids, string $query): void
    {
        $this->assertSame($ids, array_column($this->getJson(self::URL.'?'.$query)->assertOk()->json('data'), 'id'), $query);
    }

    private function event(string $action, string $actorType, \DateTimeInterface $at, array $extra = []): string
    {
        $row = $this->row($action, $actorType, $at, $extra);
        DB::table('platform_audit_events')->insert($row);

        return $row['id'];
    }

    private function row(string $action, string $actorType, \DateTimeInterface $at, array $extra = []): array
    {
        return ['id' => PrefixedUlid::make('PAD'), 'actor_type' => $actorType, 'action' => $action, 'reason' => 'Não aplicável a esta classe de evento.', 'metadata' => json_encode(['not_applicable' => []]),
            'created_at' => $at, 'expires_at' => Carbon::instance($at)->addDays(180), ...$extra];
    }

    private function company(string $name): string
    {
        $id = PrefixedUlid::make('CMP');
        DB::table('companies')->insert(['id' => $id, 'document_type' => 'cnpj', 'document_number' => (string) random_int(10 ** 13, 10 ** 14 - 1), 'legal_name' => $name, 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function user(string $name, string $email): string
    {
        $id = PrefixedUlid::make('USR');
        DB::table('users')->insert(['id' => $id, 'name' => $name, 'cpf' => (string) random_int(10 ** 10, 10 ** 11 - 1), 'email' => $email, 'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function admin(string $name, string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => $name, 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test', 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now()]);
    }

    private function adminWith(array $permissions): PlatformAdmin
    {
        $code = strtolower(PrefixedUlid::make('PRL'));
        $role = PlatformRole::create(['id' => PrefixedUlid::make('PRL'), 'code' => $code, 'name' => 'Papel sintético']);
        $role->permissions()->sync(DB::table('platform_permissions')->whereIn('code', $permissions)->pluck('id'));

        return $this->admin('Papel Sintético', $code);
    }
}
