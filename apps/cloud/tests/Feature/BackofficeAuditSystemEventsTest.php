<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Eventos do sistema e números das últimas 24 horas da Auditoria (REI-792).
 *
 * As duas rotas só consultam. Eventos do sistema exigem platform.audit.view_all e mostram só
 * eventos de rotinas internas e do gateway; o resumo segue a permissão de /audit e devolve
 * null em todo número que o perfil não pode ver.
 */
class BackofficeAuditSystemEventsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Carbon::setTestNow(Carbon::parse('2026-12-15 15:00:00', 'UTC'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_system_events_require_view_all_for_every_profile(): void
    {
        $this->actingAs($this->admin('super@example.test'), 'platform')
            ->getJson('/api/backoffice/audit/system-events')->assertOk();
        // view_all sem ser superadministrador basta: a regra da rota é a permissão.
        $this->actingAs($this->roleAdmin('auditor@example.test', ['platform.access', 'platform.audit.view_commercial', 'platform.audit.view_all']), 'platform')
            ->getJson('/api/backoffice/audit/system-events')->assertOk();

        $this->actingAs($this->admin('comercial@example.test', 'administrador_comercial'), 'platform')
            ->getJson('/api/backoffice/audit/system-events')->assertForbidden();
        $this->actingAs($this->roleAdmin('sem-auditoria@example.test', ['platform.access']), 'platform')
            ->getJson('/api/backoffice/audit/system-events')->assertForbidden();
        // Por último: tirar view_all do papel vale para todo superadministrador do teste.
        $this->actingAs($this->superadminWithoutViewAll(), 'platform')
            ->getJson('/api/backoffice/audit/system-events')->assertForbidden();
    }

    public function test_system_events_list_only_system_and_gateway_with_safe_fields(): void
    {
        $admin = $this->admin('super@example.test');
        $system = $this->event('system', 'subscription_change_applied', now()->subHour(), ['origin_channel' => 'scheduler', 'origin_context' => 'fokus:apply-subscription-changes', 'before_masked' => json_encode(['status' => 'ativa']), 'after_masked' => json_encode(['status' => 'suspensa']), 'ip_address' => '198.51.100.7', 'user_agent' => 'Agente sintético', 'metadata' => json_encode(['segredo' => 'nao-mostrar'])]);
        $gateway = $this->event('gateway', 'billing.payment_approved', now()->subMinutes(30), ['origin_channel' => 'webhook', 'origin_context' => '/api/webhooks/mercado-pago', 'correlation_id' => 'REQ-SINTETICO-1']);
        $this->event('admin', 'backoffice.plan_updated', now()->subMinutes(10), ['platform_admin_id' => $admin->id]);
        $this->event('anonymous', 'backoffice.login_failed', now()->subMinutes(5));
        $this->event('customer', 'customer.login_succeeded', now()->subMinutes(4));

        $response = $this->actingAs($admin, 'platform')->getJson('/api/backoffice/audit/system-events')
            ->assertOk()
            ->assertJsonPath('meta.total', 2)
            ->assertJsonPath('meta.current_page', 1)
            ->assertJsonPath('meta.per_page', 20)
            ->assertJsonPath('meta.last_page', 1)
            ->assertJsonPath('data.0.id', $gateway)
            ->assertJsonPath('data.0.actor_type', 'gateway')
            ->assertJsonPath('data.0.correlation_id', 'REQ-SINTETICO-1')
            ->assertJsonPath('data.0.created_at', '2026-12-15T14:30:00+00:00')
            ->assertJsonPath('data.1.id', $system)
            ->assertJsonPath('data.1.origin_channel', 'scheduler');

        // Eventos de administradores, anônimos e clientes nunca entram na lista.
        $this->assertEqualsCanonicalizing(['system', 'gateway'], array_column($response->json('data'), 'actor_type'));
        $this->assertSame(['id', 'action', 'actor_type', 'entity_type', 'entity_id', 'company_id', 'company_name', 'reason', 'origin_channel', 'origin_context', 'correlation_id', 'created_at'], array_keys($response->json('data.1')));
        $body = $response->getContent();
        foreach (['before_masked', 'after_masked', 'metadata', 'ip_address', 'user_agent', 'platform_admin_id', 'nao-mostrar', '198.51.100.7'] as $hidden) {
            $this->assertStringNotContainsString($hidden, $body, $hidden);
        }

        // Filtro de origem: admin não é uma origem aceita.
        $this->getJson('/api/backoffice/audit/system-events?actor_type=gateway')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $gateway);
        $this->getJson('/api/backoffice/audit/system-events?actor_type=system')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $system);
        $this->getJson('/api/backoffice/audit/system-events?actor_type=admin')->assertUnprocessable()->assertJsonValidationErrors('actor_type');
    }

    public function test_system_events_action_filter_treats_wildcards_as_text(): void
    {
        $admin = $this->admin('super@example.test');
        $underscore = $this->event('system', 'sync.a_b', now()->subMinutes(3));
        $this->event('system', 'sync.axb', now()->subMinutes(2));
        $this->event('gateway', 'billing.payment_approved', now()->subMinute());
        // Um evento de administrador com o mesmo trecho não aparece pelo filtro de ação.
        $this->event('admin', 'sync.a_b', now(), ['platform_admin_id' => $admin->id]);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/audit/system-events?action=sync')
            ->assertOk()->assertJsonPath('meta.total', 2);
        $this->getJson('/api/backoffice/audit/system-events?action=SYNC.A_B')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $underscore);
        // "_" e "%" são texto, não curinga.
        $this->getJson('/api/backoffice/audit/system-events?action='.rawurlencode('a_b'))
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $underscore);
        $this->getJson('/api/backoffice/audit/system-events?action='.rawurlencode('%'))
            ->assertOk()->assertJsonPath('meta.total', 0);
        $this->getJson('/api/backoffice/audit/system-events?action='.rawurlencode('sync%b'))
            ->assertOk()->assertJsonPath('meta.total', 0);
        $this->getJson('/api/backoffice/audit/system-events?action='.rawurlencode("' OR 1=1 --"))
            ->assertOk()->assertJsonPath('meta.total', 0);
        $this->getJson('/api/backoffice/audit/system-events?action='.str_repeat('a', 101))
            ->assertUnprocessable()->assertJsonValidationErrors('action');
    }

    public function test_system_events_date_filters_use_display_days(): void
    {
        $admin = $this->admin('super@example.test');
        // 10/12 às 02:30 UTC é 09/12 às 23:30 em America/Bahia.
        $lateNinth = $this->event('system', 'sync.late', Carbon::parse('2026-12-10 02:30:00', 'UTC'));
        $tenth = $this->event('system', 'sync.tenth', Carbon::parse('2026-12-10 15:00:00', 'UTC'));
        $eleventh = $this->event('gateway', 'sync.eleventh', Carbon::parse('2026-12-12 02:59:59', 'UTC'));
        $this->event('gateway', 'sync.twelfth', Carbon::parse('2026-12-12 03:00:00', 'UTC'));

        $ids = fn (string $query): array => array_column($this->actingAs($admin, 'platform')->getJson('/api/backoffice/audit/system-events?'.$query)->assertOk()->json('data'), 'id');
        $this->assertSame([$eleventh, $tenth], $ids('from=2026-12-10&to=2026-12-11'));
        $this->assertSame([$lateNinth], $ids('to=2026-12-09'));
        $this->assertCount(3, $ids('from=2026-12-10'));
        $this->getJson('/api/backoffice/audit/system-events?from=2026-12-11&to=2026-12-10')->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->getJson('/api/backoffice/audit/system-events?from=10/12/2026')->assertUnprocessable()->assertJsonValidationErrors('from');
    }

    public function test_system_events_pagination_is_clamped(): void
    {
        $admin = $this->admin('super@example.test');
        $rows = [];
        for ($i = 0; $i < 105; $i++) {
            $rows[] = $this->eventRow('system', 'sync.batch', now()->subSeconds($i));
        }
        DB::table('platform_audit_events')->insert($rows);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/audit/system-events?per_page=500')
            ->assertOk()->assertJsonPath('meta.per_page', 100)->assertJsonCount(100, 'data')->assertJsonPath('meta.last_page', 2);
        $this->getJson('/api/backoffice/audit/system-events?per_page=0')
            ->assertOk()->assertJsonPath('meta.per_page', 1)->assertJsonCount(1, 'data')->assertJsonPath('meta.total', 105);
        $this->getJson('/api/backoffice/audit/system-events?per_page=-5&page=-2')
            ->assertOk()->assertJsonPath('meta.per_page', 1)->assertJsonPath('meta.current_page', 1);
        $this->getJson('/api/backoffice/audit/system-events?per_page=abc')
            ->assertOk()->assertJsonPath('meta.per_page', 1);
        $this->getJson('/api/backoffice/audit/system-events?per_page=20&page=6')
            ->assertOk()->assertJsonPath('meta.current_page', 6)->assertJsonCount(5, 'data');
    }

    public function test_summary_counts_the_rolling_24_hours_for_the_superadmin(): void
    {
        $admin = $this->admin('super@example.test');
        $inside = now()->subHours(23);
        $outside = now()->subHours(25);
        // Acessos: o mesmo conjunto do Controle de acessos (ações de acesso, retenção vigente).
        $this->event('customer', 'customer.login_succeeded', $inside, ['metadata' => json_encode(['status' => 'success'])]);
        $this->event('anonymous', 'backoffice.login_failed', $inside);
        $this->event('admin', 'backoffice.mfa_failed', $inside, ['platform_admin_id' => $admin->id]);
        $this->event('customer', 'customer.login_failed', $inside, ['metadata' => json_encode(['status' => 'failed'])]);
        $this->event('anonymous', 'backoffice.login_origin_locked', $inside);
        // Status registrado manda: ação com "failed" marcada como sucesso não é falha.
        $this->event('customer', 'customer.login_failed', $inside, ['metadata' => json_encode(['status' => 'success'])]);
        $this->event('admin', 'backoffice.logout', $inside, ['platform_admin_id' => $admin->id]);
        $this->event('customer', 'customer.login_failed', $outside);
        $this->event('customer', 'customer.login_succeeded', $inside, ['expires_at' => now()->subMinute()]);
        // Ações de administradores: comerciais e não comerciais.
        $this->event('admin', 'backoffice.plan_updated', $inside, ['platform_admin_id' => $admin->id]);
        $this->event('admin', 'backoffice.security_role_changed', $inside, ['platform_admin_id' => $admin->id]);
        $this->event('admin', 'backoffice.voucher_created', $outside, ['platform_admin_id' => $admin->id]);
        // Eventos do sistema.
        $this->event('system', 'subscription_change_applied', $inside);
        $this->event('gateway', 'billing.payment_approved', now()->subMinute());
        $this->event('gateway', 'billing.payment_approved', $outside);

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/audit/summary')
            ->assertOk()
            ->assertExactJson(['data' => [
                'accesses' => 7,
                'login_failures' => 4,
                // mfa_failed e logout do administrador também são ações de administrador.
                'admin_actions' => 4,
                'system_events' => 2,
            ], 'meta' => ['window_hours' => 24, 'from' => '2026-12-14T15:00:00+00:00', 'to' => '2026-12-15T15:00:00+00:00']]);
    }

    public function test_summary_returns_null_for_counts_the_profile_cannot_see(): void
    {
        $super = $this->admin('super@example.test');
        $inside = now()->subHours(2);
        $this->event('customer', 'customer.login_failed', $inside);
        $this->event('admin', 'backoffice.plan_updated', $inside, ['platform_admin_id' => $super->id]);
        $this->event('admin', 'backoffice.dashboard_viewed', $inside, ['platform_admin_id' => $super->id]);
        $this->event('admin', 'backoffice.security_role_changed', $inside, ['platform_admin_id' => $super->id]);
        $this->event('system', 'subscription_change_applied', $inside);

        // Comercial: sem acessos (só superadministrador), sem falhas e sem eventos do sistema;
        // só as ações comerciais dos administradores, com o filtro de /audit.
        $this->actingAs($this->admin('comercial@example.test', 'administrador_comercial'), 'platform')->getJson('/api/backoffice/audit/summary')
            ->assertOk()
            ->assertExactJson(['data' => ['accesses' => null, 'login_failures' => null, 'admin_actions' => 2, 'system_events' => null], 'meta' => ['window_hours' => 24, 'from' => '2026-12-14T15:00:00+00:00', 'to' => '2026-12-15T15:00:00+00:00']]);

        // Superadministrador sem view_all: vê os acessos, mas não as falhas nem o resto.
        $this->actingAs($this->superadminWithoutViewAll(), 'platform')->getJson('/api/backoffice/audit/summary')
            ->assertOk()
            ->assertJsonPath('data.accesses', 1)
            ->assertJsonPath('data.login_failures', null)
            ->assertJsonPath('data.admin_actions', 2)
            ->assertJsonPath('data.system_events', null);

        // view_all sem ser superadministrador: tudo, menos os números do Controle de acessos.
        $this->actingAs($this->roleAdmin('auditor@example.test', ['platform.access', 'platform.audit.view_commercial', 'platform.audit.view_all']), 'platform')->getJson('/api/backoffice/audit/summary')
            ->assertOk()
            ->assertJsonPath('data.accesses', null)
            ->assertJsonPath('data.login_failures', null)
            ->assertJsonPath('data.admin_actions', 3)
            ->assertJsonPath('data.system_events', 1);

        // Sem a permissão da auditoria, a rota recusa.
        $this->actingAs($this->roleAdmin('sem-auditoria@example.test', ['platform.access']), 'platform')
            ->getJson('/api/backoffice/audit/summary')->assertForbidden();
    }

    public function test_audit_routes_are_read_only(): void
    {
        $admin = $this->admin('super@example.test');
        foreach (['/api/backoffice/audit/summary', '/api/backoffice/audit/system-events'] as $path) {
            $this->actingAs($admin, 'platform')->postJson($path)->assertStatus(405);
            $this->deleteJson($path)->assertStatus(405);
        }
    }

    private function event(string $actorType, string $action, Carbon $createdAt, array $extra = []): string
    {
        $row = $this->eventRow($actorType, $action, $createdAt, $extra);
        DB::table('platform_audit_events')->insert($row);

        return $row['id'];
    }

    private function eventRow(string $actorType, string $action, Carbon $createdAt, array $extra = []): array
    {
        return [
            'id' => PrefixedUlid::make('PAD'), 'actor_type' => $actorType, 'action' => $action,
            'reason' => 'Teste sintético', 'metadata' => json_encode(['not_applicable' => []]),
            'origin_channel' => 'cli', 'created_at' => $createdAt, 'expires_at' => $createdAt->copy()->addDays(30), ...$extra,
        ];
    }

    private function admin(string $email, string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus', 'email' => $email, 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now()]);
    }

    /** Tira view_all do papel superadministrador inteiro: chame depois de usar outro superadministrador. */
    private function superadminWithoutViewAll(): PlatformAdmin
    {
        $admin = $this->admin('super-sem-view-all@example.test');
        DB::table('platform_role_permissions')->where('platform_role_id', $admin->platform_role_id)
            ->where('platform_permission_id', DB::table('platform_permissions')->where('code', 'platform.audit.view_all')->value('id'))->delete();

        return $admin;
    }

    /** Papel sintético com as permissões dadas, fora dos dois papéis da migração. */
    private function roleAdmin(string $email, array $permissions): PlatformAdmin
    {
        $role = PlatformRole::create(['id' => PrefixedUlid::make('PRL'), 'code' => 'teste_'.md5($email), 'name' => 'Papel de teste']);
        foreach (DB::table('platform_permissions')->whereIn('code', $permissions)->pluck('id') as $permissionId) {
            DB::table('platform_role_permissions')->insert(['platform_role_id' => $role->id, 'platform_permission_id' => $permissionId]);
        }

        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus', 'email' => $email, 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => $role->id, 'email_verified_at' => now()]);
    }
}
