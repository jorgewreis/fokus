<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\LawAuthorizationService;
use App\Services\LawUnitDeliveries;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Página Hoje do backoffice: o que espera decisão, do prazo mais curto ao mais longo, e os números do dia. */
class TodayOverviewTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/backoffice/dashboard';

    private PlatformAdmin $admin;

    private string $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Carbon::setTestNow(Carbon::parse('2026-12-24 15:00:00', 'UTC'));
        $this->admin = $this->platformAdmin();
        $this->owner = $this->user();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_decisions_from_every_area_come_in_one_list_by_deadline(): void
    {
        $tolerance = $this->subscription('Em Tolerância', 'inadimplente', ['delinquent_at' => now()->subDays(3), 'grace_ends_at' => now()->addDays(4)]);
        $suspended = $this->subscription('Suspensa por Atraso', 'suspensa', ['delinquent_at' => now()->subDays(12), 'grace_ends_at' => now()->subDays(5)]);
        $this->subscription('Aguarda Pagamento', 'aguardando_pagamento');
        $refund = $this->refund($this->subscription('Pede Reembolso', 'ativa'), now()->subDay());
        $company = $this->company('Comarca Sintética');
        $unit = $this->unit($company, '1ª Vara Sintética');
        $this->delivery($company, $unit, 'aceito', now()->subHours(3));
        $recovery = $this->recovery($company, now()->subDays(6));
        $this->recovery($company, now()->subDays(8));
        $ticket = $this->ticket($company, 'Módulo não aparece no menu', now()->subHours(5));
        $this->ticket($company, 'Já resolvido', now()->subDays(2), 'resolvido');

        $response = $this->today()->assertJsonPath('decisions.counts', ['cobranca' => 3, 'law' => 1, 'acessos' => 2])->assertJsonPath('decisions.overdue', 2);

        $this->assertSame(
            [[$suspended['id'], true], [$unit, true], [(string) $recovery, false], [$tolerance['id'], false], [$refund, false], [(string) $ticket, false]],
            array_map(fn (array $item): array => [$item['id'], $item['overdue']], $response->json('decisions.items')),
        );
        [$late, $law, $access, , $refunded, $support] = $response->json('decisions.items');
        $this->assertSame(['cobranca', 'atraso', 'Suspensa por falta de pagamento', 320.0], [$late['area'], $late['kind'], $late['title'], (float) $late['amount']]);
        $this->assertSame(['id' => $suspended['company_id'], 'name' => 'Suspensa por Atraso'], $late['company']);
        $this->assertSame([now()->subDays(12)->toIso8601String(), now()->subDays(5)->toIso8601String()], [$late['since'], $late['due_at']]);
        $this->assertSame(['law', 'unidade', '1ª Vara Sintética', now()->subHours(3)->toIso8601String(), now()->subHours(2)->toIso8601String()], [$law['area'], $law['kind'], $law['note'], $law['since'], $law['due_at']]);
        $this->assertSame(['acessos', 'recuperacao', now()->addDay()->toIso8601String()], [$access['area'], $access['kind'], $access['due_at']]);
        $this->assertStringNotContainsString('Pessoa Sintética', json_encode($access, JSON_UNESCAPED_UNICODE));
        $this->assertNull($refunded['due_at']);
        $this->assertSame(['acessos', 'chamado', 'Módulo não aparece no menu', null], [$support['area'], $support['kind'], $support['note'], $support['due_at']]);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.dashboard_viewed', 'platform_admin_id' => $this->admin->id]);
    }

    public function test_a_long_area_shows_its_first_items_and_counts_all_of_them(): void
    {
        $company = $this->company('Comarca Sintética');
        foreach (range(1, 12) as $day) {
            $this->ticket($company, "Chamado {$day}", now()->subDays($day));
        }
        foreach (range(1, 11) as $day) {
            $this->subscription("Atrasada {$day}", 'inadimplente', ['delinquent_at' => now()->subDays(8 + $day), 'grace_ends_at' => now()->subDays($day)]);
        }

        $response = $this->today()->assertJsonPath('decisions.counts', ['cobranca' => 11, 'law' => 0, 'acessos' => 12])->assertJsonPath('decisions.overdue', 11);

        $items = collect($response->json('decisions.items'));
        $this->assertSame(['cobranca' => 10, 'acessos' => 10], $items->countBy('area')->all());
        $this->assertSame('Atrasada 11', $items->first()['company']['name']);
        $this->assertSame('Chamado 12', $items->firstWhere('area', 'acessos')['note']);
    }

    public function test_a_unit_that_stopped_says_what_did_not_arrive_and_since_when(): void
    {
        $company = $this->company('Comarca Sintética');
        $recent = $this->unit($company, 'Falhou agora');
        $this->delivery($company, $recent, 'aceito', now()->subMinutes(20));
        $this->delivery($company, $recent, 'falhou', now()->subMinutes(5));
        $never = $this->unit($company, 'Nunca enviada');
        $people = $this->unit($company, 'Lotação recusada');
        $this->delivery($company, $people, 'aceito', now()->subMinutes(10));
        $this->delivery($company, $people, 'falhou', now()->subDays(2), LawUnitDeliveries::MEMBERSHIP, $this->member($company, $people));
        $this->unit($company, 'Sem ligação', linked: false);

        $items = collect($this->today()->assertJsonPath('decisions.counts.law', 3)->assertJsonPath('decisions.overdue', 2)->json('decisions.items'))->keyBy('id');

        $this->assertSame(['Plano e módulos sem atualização no Law', false, now()->subMinutes(20)->toIso8601String(), now()->addMinutes(40)->toIso8601String()], $this->summary($items[$recent]));
        $this->assertSame(['Unidade ligada e nunca atualizada no Law', true, null, null], $this->summary($items[$never]));
        $this->assertSame(['Acesso de uma pessoa não chegou ao Law', true, now()->subDays(2)->toIso8601String(), now()->subDays(2)->toIso8601String()], $this->summary($items[$people]));
    }

    public function test_numbers_say_what_changed_this_month_and_what_is_late(): void
    {
        $this->subscription('Antiga', 'ativa', ['created_at' => now()->subMonths(2)], 500);
        $this->subscription('Nova', 'ativa', ['created_at' => now()->subDays(3)], 200);
        // 1º de dezembro às 2h em UTC ainda é 30 de novembro na Bahia.
        $this->subscription('Virada do Mês', 'ativa', ['created_at' => Carbon::parse('2026-12-01 02:00:00', 'UTC')], 100);
        $this->subscription('Em Atraso', 'inadimplente', ['delinquent_at' => now()->subDay(), 'grace_ends_at' => now()->addDays(6)], 640);
        $company = $this->company('Comarca Sintética');
        $this->delivery($company, $this->unit($company, 'Em dia'), 'aceito', now()->subMinutes(10));
        $this->unit($company, 'Parada');
        $this->unit($company, 'Sem ligação', linked: false);
        $removed = $this->company('Removida');
        $this->unit($removed, 'De empresa removida', linked: false);
        DB::table('companies')->where('id', $removed)->update(['deleted_at' => now()]);

        $metrics = $this->today()->json('metrics');

        $this->assertEquals(['mrr' => 800, 'mrr_new' => 200, 'active_subscriptions' => 3, 'new_subscriptions' => 1, 'overdue' => ['amount' => 640, 'count' => 1], 'units' => ['linked' => 2, 'total' => 3, 'stopped' => 1]], $metrics);
    }

    public function test_next_seven_days_bring_renewals_vouchers_and_unanswered_invitations(): void
    {
        $this->subscription('Renova', 'ativa', ['current_period_ends_at' => now()->addDays(3), 'provider_subscription_id' => 'pre-1']);
        $this->subscription('Renova Depois', 'ativa', ['current_period_ends_at' => now()->addDays(8), 'provider_subscription_id' => 'pre-2']);
        foreach ([['ativa', 2], ['ativa', 9], ['ativa', -1], ['suspensa', 2]] as [$status, $days]) {
            $id = PrefixedUlid::make('VCH');
            DB::table('vouchers')->insert(['id' => $id, 'code' => $id, 'name' => 'Voucher sintético', 'discount_type' => 'percentage', 'discount_value' => 10, 'status' => $status,
                'ends_at' => now()->addDays($days), 'created_by_platform_admin_id' => $this->admin->id, 'created_at' => now(), 'updated_at' => now()]);
        }
        $company = $this->company('Comarca Sintética');
        $member = $this->member($company, $this->unit($company, 'Vara'));
        // O segundo convite da mesma pessoa vale no lugar do primeiro; o aceito não conta.
        foreach ([[2, null], [5, null], [3, now()]] as [$days, $accepted]) {
            DB::table('company_invitations')->insert(['id' => PrefixedUlid::make('INV'), 'company_id' => $company, 'membership_id' => $accepted ? $this->member($company, $this->unit($company, 'Outra')) : $member,
                'created_by' => $this->owner, 'expires_at' => now()->addDays($days), 'accepted_at' => $accepted, 'created_at' => now(), 'updated_at' => now()]);
        }
        DB::table('platform_admin_invitations')->insert(['id' => PrefixedUlid::make('PAI'), 'platform_admin_id' => $this->platformAdmin()->id, 'invited_by_platform_admin_id' => $this->admin->id,
            'token_hash' => str_repeat('a', 64), 'expires_at' => now()->addDays(2), 'created_at' => now(), 'updated_at' => now()]);

        $this->today()->assertJsonPath('upcoming', ['renewals' => 1, 'vouchers' => 1, 'company_invitations' => 1, 'admin_invitations' => 1]);
    }

    public function test_services_are_summed_up_and_the_law_answers_for_both_deliveries(): void
    {
        config(['services.mercado_pago.access_token' => null]);
        $company = $this->company('Comarca Sintética');
        $this->unit($company, 'Parada');

        $this->today()->assertJsonPath('services', [
            ['code' => 'law', 'state' => 'atencao'], ['code' => 'mercado_pago', 'state' => 'inativo'], ['code' => 'email', 'state' => 'sem_registro'], ['code' => 'lead_uso', 'state' => 'inativo'], ['code' => 'rotinas', 'state' => 'sem_registro'],
        ]);

        DB::table('platform_health_signals')->insert([
            ['code' => 'email', 'last_run_at' => now(), 'last_success_at' => now(), 'last_failure_at' => null, 'expected_by' => null],
            ['code' => 'law:access-reviews', 'last_run_at' => now(), 'last_success_at' => now(), 'last_failure_at' => null, 'expected_by' => now()->addDay()],
        ]);
        $this->today()->assertJsonPath('services.2.state', 'normal')->assertJsonPath('services.4.state', 'normal');

        DB::table('platform_health_signals')->where('code', 'law:access-reviews')->update(['last_failure_at' => now()->addSecond()]);
        $this->today()->assertJsonPath('services.4.state', 'atencao');

        $this->travel(1)->hours();
        $this->today()->assertJsonPath('services.4.state', 'parado');
    }

    public function test_each_part_follows_the_permission_of_the_page_it_sums_up(): void
    {
        $company = $this->company('Comarca Sintética');
        $this->unit($company, 'Parada');
        $this->ticket($company, 'Chamado', now());
        $this->subscription('Em Atraso', 'inadimplente', ['delinquent_at' => now()->subDay(), 'grace_ends_at' => now()->addDays(6)]);
        $role = PlatformRole::create(['id' => PrefixedUlid::make('PRL'), 'code' => 'leitor-sintetico', 'name' => 'Leitor sintético']);
        $grant = fn (string ...$codes) => $role->permissions()->sync(DB::table('platform_permissions')->whereIn('code', ['platform.access', ...$codes])->pluck('id'));
        $reader = $this->platformAdmin('leitor-sintetico');

        $grant('platform.audit.view_all');
        $this->actingAs($reader, 'platform')->getJson(self::URL)->assertForbidden();

        $grant('platform.dashboard.view');
        $response = $this->today($reader)->assertJsonPath('decisions', ['counts' => [], 'overdue' => 0, 'items' => []])
            ->assertJsonPath('metrics.overdue', null)->assertJsonPath('metrics.units', null)->assertJsonPath('services', null)
            ->assertJsonPath('upcoming', ['renewals' => null, 'vouchers' => null, 'company_invitations' => null, 'admin_invitations' => null]);
        $this->assertSame(1, substr_count($response->getContent(), '"counts":{}'));

        $grant('platform.dashboard.view', 'platform.companies.view');
        $this->today($reader)->assertJsonPath('decisions.counts', ['law' => 1])->assertJsonPath('metrics.units.stopped', 1)->assertJsonPath('metrics.overdue', null);

        $grant('platform.dashboard.view', 'platform.payments.view', 'platform.reconciliation.view');
        $this->today($reader)->assertJsonPath('decisions.counts', ['cobranca' => 0])->assertJsonPath('metrics.overdue', null);

        // Sem a página Cobrança, as assinaturas em atraso ainda contam para quem administra assinaturas.
        $grant('platform.dashboard.view', 'platform.subscriptions.manage');
        $this->today($reader)->assertJsonPath('decisions.counts', ['cobranca' => 1])->assertJsonPath('metrics.overdue.count', 1);
    }

    private function today(?PlatformAdmin $admin = null): TestResponse
    {
        return $this->actingAs($admin ?? $this->admin, 'platform')->getJson(self::URL)->assertOk();
    }

    private function summary(array $item): array
    {
        return [$item['title'], $item['overdue'], $item['since'], $item['due_at']];
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    private function user(): string
    {
        $id = PrefixedUlid::make('USR');
        DB::table('users')->insert(['id' => $id, 'name' => 'Pessoa Sintética', 'cpf' => (string) random_int(10 ** 10, 10 ** 11 - 1), 'email' => strtolower($id).'@example.test', 'password' => 'sintetica', 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function company(string $name): string
    {
        $id = PrefixedUlid::make('CMP');
        DB::table('companies')->insert(['id' => $id, 'document_type' => 'cnpj', 'document_number' => (string) random_int(10 ** 13, 10 ** 14 - 1), 'legal_name' => $name, 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function subscription(string $company, string $status, array $changes = [], float $amount = 320): array
    {
        $companyId = $this->company($company);
        $productId = DB::table('products')->where('code', 'law')->value('id');
        $row = [
            'id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $productId, 'status' => $status, 'open_company_product' => $companyId.'-'.$productId, 'billing_cycle' => 'monthly',
            'current_period_starts_at' => now()->subMonth(), 'current_period_ends_at' => now()->addMonth(), 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial', 'amount' => $amount, 'monthly_amount' => $amount]),
            'version' => 1, 'created_by' => $this->owner, 'updated_by' => $this->owner, 'created_at' => now(), 'updated_at' => now(), ...$changes,
        ];
        DB::table('subscriptions')->insert($row);

        return $row;
    }

    private function refund(array $subscription, \DateTimeInterface $at): string
    {
        [$id, $payment, $stamps] = [PrefixedUlid::make('RFD'), PrefixedUlid::make('PAG'), ['created_at' => $at, 'updated_at' => $at]];
        $keys = ['company_id' => $subscription['company_id'], 'subscription_id' => $subscription['id']];
        DB::table('payments')->insert(['id' => $payment, 'provider' => 'mercado_pago', 'status' => 'aprovado', 'amount' => 320, 'currency' => 'BRL', ...$keys, ...$stamps]);
        DB::table('refund_requests')->insert(['id' => $id, 'payment_id' => $payment, 'requested_by_platform_admin_id' => $this->admin->id, 'reason' => 'Motivo sintético', 'allowed_case' => 'erro_tecnico', 'amount' => 160, 'status' => 'solicitado', 'requested_at' => $at, ...$keys, ...$stamps]);

        return $id;
    }

    private function unit(string $companyId, string $name, bool $linked = true): string
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert(['id' => $id, 'company_id' => $companyId, 'name' => $name, 'status' => 'ativo', 'law_organization_id' => $linked ? 'comarca' : null, 'law_unit_id' => $linked ? strtolower($id) : null, 'created_by' => $this->owner, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function delivery(string $companyId, string $unit, string $status, \DateTimeInterface $at, string $kind = LawUnitDeliveries::SUMMARY, ?string $person = null): void
    {
        Carbon::withTestNow($at, fn () => app(LawUnitDeliveries::class)->record($companyId, $unit, $kind, $status === 'aceito', $status === 'aceito' ? 200 : 500, $person));
    }

    /** Pessoa da empresa lotada na unidade; devolve o vínculo. */
    private function member(string $companyId, string $unit): string
    {
        [$user, $membership] = [$this->user(), PrefixedUlid::make('MBR')];
        $stamps = ['created_by' => $user, 'updated_by' => $user, 'created_at' => now(), 'updated_at' => now()];
        DB::table('company_memberships')->insert(['id' => $membership, 'company_id' => $companyId, 'user_id' => $user, 'role_id' => DB::table('roles')->value('id'), 'status' => 'ativo', 'version' => 1, ...$stamps]);
        DB::table('law_unit_memberships')->insert(['id' => PrefixedUlid::make('LUM'), 'company_id' => $companyId, 'law_unit_id' => $unit, 'company_membership_id' => $membership, 'law_access_role_id' => app(LawAuthorizationService::class)->provisionUnitRoles($companyId, $unit, $user)['unit_admin'], 'status' => 'ativo', ...$stamps]);

        return $membership;
    }

    private function recovery(string $companyId, \DateTimeInterface $at): int
    {
        return DB::table('oidc_mfa_recovery_requests')->insertGetId(['user_id' => $this->owner, 'company_id' => $companyId, 'status' => 'pending', 'requested_at' => $at, 'deadline_at' => Carbon::instance($at)->addDays(7), 'created_at' => $at, 'updated_at' => $at]);
    }

    private function ticket(string $companyId, string $subject, \DateTimeInterface $at, string $status = 'aberto'): int
    {
        return DB::table('support_tickets')->insertGetId(['company_id' => $companyId, 'subject' => $subject, 'status' => $status, 'opened_by_platform_admin_id' => $this->admin->id, 'opened_at' => $at, 'resolved_at' => $status === 'resolvido' ? now() : null]);
    }
}
