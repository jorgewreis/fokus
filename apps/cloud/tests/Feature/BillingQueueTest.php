<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class BillingQueueTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private PlatformAdmin $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Carbon::setTestNow('2026-12-24 15:00:00');
        $this->owner = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Responsável Sintético', 'cpf' => '11144477735', 'email' => 'responsavel@example.test',
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $this->admin = $this->platformAdmin();
    }

    public function test_queue_joins_what_is_overdue_divergent_to_refund_and_pending_by_urgency(): void
    {
        $this->subscription('Em Dia', 'ativa');
        $pending = $this->subscription('Aguarda Pagamento', 'aguardando_pagamento');
        $refunded = $this->subscription('Pede Reembolso', 'ativa');
        $refund = $this->refund($refunded, 'solicitado');
        $this->refund($refunded, 'recusado');
        $divergent = $this->alert($this->subscription('Tem Divergência', 'ativa'), 'aberta');
        $this->alert($refunded, 'descartada');
        $suspended = $this->subscription('Suspensa por Atraso', 'suspensa', ['delinquent_at' => now()->subDays(12), 'grace_ends_at' => now()->subDays(5)]);
        $this->subscription('Teste Encerrado', 'suspensa');
        $late = $this->subscription('Em Tolerância', 'inadimplente', ['delinquent_at' => now()->subDays(3), 'grace_ends_at' => now()->addDays(4)]);

        $response = $this->queue()->assertOk()->assertJsonPath('meta.total', 5);

        $this->assertSame([$late['id'], $suspended['id'], $divergent, $refund, $pending['id']], $response->json('data.*.id'));
        $this->assertSame(['atraso', 'atraso', 'divergencia', 'reembolso', 'pendente'], $response->json('data.*.kind'));
        $this->assertSame(['atraso' => 2, 'divergencia' => 1, 'reembolso' => 1, 'pendente' => 1], $response->json('counts'));
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.billing_queue_viewed', 'platform_admin_id' => $this->admin->id]);
    }

    public function test_items_say_what_happened_the_amount_and_the_effect_on_law(): void
    {
        $late = $this->subscription('Em Tolerância', 'inadimplente', ['delinquent_at' => now()->subDays(3), 'grace_ends_at' => now()->addDays(4)]);
        $this->payment($late, 'recusado', 320, now()->subDays(3));
        $this->payment($late, 'recusado', 320, now()->subDay());
        $this->unit($late['company_id'], linked: true);
        $this->unit($late['company_id'], linked: false);
        $divergent = $this->subscription('Tem Divergência', 'ativa');
        $this->alert($divergent, 'em_revisao', $this->payment($divergent, 'recusado', 440));

        $items = $this->queue()->assertOk()->json('data');

        $this->assertSame('Pagamento recusado', $items[0]['title']);
        $this->assertSame(320.0, (float) $items[0]['amount']);
        $this->assertSame(['Fokus Law', 'Essencial'], [$items[0]['product_name'], $items[0]['plan_name']]);
        $this->assertSame(now()->subDay()->toIso8601String(), $items[0]['at']);
        $this->assertSame(['effect' => 'Em tolerância', 'until' => now()->addDays(4)->toIso8601String(), 'units' => 1], $items[0]['law']);
        $this->assertSame('Pagamento divergente', $items[1]['title']);
        $this->assertSame('No Cloud: recusado. No Mercado Pago: aprovado.', $items[1]['note']);
        $this->assertSame(440.0, (float) $items[1]['amount']);
        $this->assertNull($items[1]['law']);
    }

    public function test_refund_and_plan_change_show_the_step_they_are_waiting_for(): void
    {
        $subscription = $this->subscription('Em Dia', 'ativa');
        $this->refund($subscription, 'solicitado', now()->subHours(4));
        $this->refund($subscription, 'aprovado', now()->subHours(3));
        $this->refund($subscription, 'executando', now()->subHours(2));
        DB::table('subscription_changes')->insert([
            'id' => PrefixedUlid::make('CHG'), 'company_id' => $subscription['company_id'], 'subscription_id' => $subscription['id'], 'type' => 'upgrade',
            'status' => 'aguardando_pagamento', 'effective_at' => now(), 'proration_amount' => 55.5, 'before_snapshot' => '{}', 'after_snapshot' => '{}', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $items = $this->queue()->assertOk()->json('data');

        $this->assertSame(['Pedido de reembolso', 'Reembolso aprovado, falta executar', 'Reembolso sem confirmação', 'Mudança de plano'], array_column($items, 'title'));
        $this->assertSame('Erro técnico de cobrança', $items[0]['note']);
        $this->assertSame(55.5, (float) $items[3]['amount']);
    }

    public function test_summary_adds_overdue_renewals_of_the_week_refunds_and_divergences(): void
    {
        $this->subscription('Atraso A', 'inadimplente', ['delinquent_at' => now(), 'grace_ends_at' => now()->addWeek()], 320);
        $this->subscription('Atraso B', 'suspensa', ['delinquent_at' => now()->subDays(9)], 180.5);
        $renewing = $this->subscription('Renova na Semana', 'ativa', ['provider_subscription_id' => 'pre-1', 'current_period_ends_at' => now()->addDays(6)], 900);
        $this->subscription('Renova Depois', 'ativa', ['provider_subscription_id' => 'pre-2', 'current_period_ends_at' => now()->addDays(8)], 900);
        $this->subscription('Sem Cobrança Recorrente', 'ativa', ['current_period_ends_at' => now()->addDays(2)], 900);
        $this->subscription('Vai Encerrar', 'ativa', ['provider_subscription_id' => 'pre-3', 'current_period_ends_at' => now()->addDays(2), 'cancel_at' => now()->addDays(2)], 900);
        $this->refund($renewing, 'solicitado');
        $this->refund($renewing, 'aprovado');
        $this->alert($renewing, 'aberta');

        $summary = $this->queue('?kind=pendente')->assertOk()->assertJsonPath('meta.total', 0)->json('summary');

        $this->assertEquals(['amount' => 500.5, 'count' => 2], $summary['overdue']);
        $this->assertEquals(['amount' => 900, 'count' => 1], $summary['upcoming']);
        $this->assertEquals(['amount' => 160, 'count' => 1], $summary['refunds']);
        $this->assertSame(1, $summary['divergences']);
    }

    public function test_filters_by_kind_and_company_and_paginates(): void
    {
        foreach (range(1, 21) as $number) {
            $this->subscription("Empresa {$number}", 'aguardando_pagamento');
        }
        $this->refund($this->subscription('Outra Pessoa Jurídica', 'ativa'), 'solicitado');

        $this->queue('?kind=reembolso')->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.company_name', 'Outra Pessoa Jurídica')
            ->assertJsonPath('counts.pendente', 21);
        $this->queue('?q=Outra')->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('counts.pendente', 0);
        $this->queue('?page=2')->assertOk()->assertJsonPath('meta.last_page', 2)->assertJsonCount(2, 'data');
        $this->queue('?kind=outro')->assertStatus(422);
    }

    public function test_each_part_requires_the_permission_of_its_own_list(): void
    {
        $subscription = $this->subscription('Em Tolerância', 'inadimplente', ['delinquent_at' => now(), 'grace_ends_at' => now()->addWeek()]);
        $this->refund($subscription, 'solicitado');
        $this->alert($subscription, 'aberta');
        $commercial = $this->platformAdmin('administrador_comercial');
        $revoke = fn (string $code) => DB::table('platform_role_permissions')->where('platform_role_id', $commercial->platform_role_id)
            ->where('platform_permission_id', DB::table('platform_permissions')->where('code', $code)->value('id'))->delete();

        $revoke('platform.refunds.request');
        $revoke('platform.subscriptions.manage');
        $response = $this->queue(admin: $commercial)->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.kind', 'divergencia')
            ->assertJsonPath('summary.refunds', null)->assertJsonPath('summary.overdue', null)->assertJsonPath('summary.upcoming', null);
        $this->assertSame(['divergencia' => 1], $response->json('counts'));
        $this->queue('?kind=reembolso', $commercial)->assertForbidden();

        $revoke('platform.payments.view');
        $this->queue(admin: $commercial)->assertForbidden();
    }

    public function test_export_delivers_the_filtered_queue_as_audited_csv(): void
    {
        $this->subscription('=Fórmula "Perigosa"; SA', 'inadimplente', ['delinquent_at' => now()->subDay(), 'grace_ends_at' => now()->addDays(6)]);
        $this->subscription('Fora do Filtro', 'aguardando_pagamento');

        $response = $this->actingAs($this->admin, 'platform')->get('/api/backoffice/billing/queue/export?kind=atraso')->assertOk()
            ->assertHeader('Content-Type', 'text/csv; charset=utf-8')->assertHeader('Content-Disposition', 'attachment; filename="cobranca-2026-12-24.csv"');

        $lines = explode("\r\n", trim($response->getContent()));
        $this->assertCount(2, $lines);
        $this->assertStringContainsString('Empresa;Produto;Plano;O que houve', $lines[0]);
        $this->assertStringStartsWith('"\'=Fórmula ""Perigosa""; SA";"Fokus Law";"Essencial";"Pagamento recusado"', $lines[1]);
        $this->assertStringContainsString('"320,00"', $lines[1]);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.billing_queue_exported']);
        $this->actingAs($this->admin, 'platform')->getJson('/api/backoffice/dashboard')->assertOk()
            ->assertJsonPath('recent_activity.0.title', 'Fila de cobrança exportada')->assertJsonPath('recent_activity.0.area', 'Cobrança');
    }

    private function queue(string $query = '', ?PlatformAdmin $admin = null)
    {
        return $this->actingAs($admin ?? $this->admin, 'platform')->getJson('/api/backoffice/billing/queue'.$query);
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('senha-interna-123'), 'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    /** Cria uma empresa com uma assinatura do Fokus Law. */
    private function subscription(string $company, string $status, array $changes = [], float $amount = 320): array
    {
        $audit = ['version' => 1, 'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()];
        $companyId = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $companyId, 'document_type' => 'cnpj', 'document_number' => str_pad((string) (DB::table('companies')->count() + 1), 14, '0', STR_PAD_LEFT),
            'legal_name' => $company, 'status' => 'ativa', ...$audit,
        ]);
        $productId = DB::table('products')->where('code', 'law')->value('id');
        $row = [
            'id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $productId, 'status' => $status,
            'open_company_product' => $companyId.'-'.$productId, 'billing_cycle' => 'monthly', 'current_period_starts_at' => now()->subMonth(),
            'current_period_ends_at' => now()->addMonth(), 'commercial_snapshot' => json_encode(['plan_name' => 'Essencial', 'amount' => $amount]), ...$audit, ...$changes,
        ];
        DB::table('subscriptions')->insert($row);

        return $row;
    }

    private function payment(array $subscription, string $status, float $amount = 320, ?Carbon $at = null): string
    {
        $id = PrefixedUlid::make('PAG');
        DB::table('payments')->insert([
            'id' => $id, 'company_id' => $subscription['company_id'], 'subscription_id' => $subscription['id'], 'provider' => 'mercado_pago',
            'status' => $status, 'amount' => $amount, 'currency' => 'BRL', 'created_at' => $at ?? now(), 'updated_at' => $at ?? now(),
        ]);

        return $id;
    }

    private function refund(array $subscription, string $status, ?Carbon $at = null): string
    {
        $id = PrefixedUlid::make('RFD');
        DB::table('refund_requests')->insert([
            'id' => $id, 'company_id' => $subscription['company_id'], 'subscription_id' => $subscription['id'], 'payment_id' => $this->payment($subscription, 'aprovado'),
            'requested_by_platform_admin_id' => $this->admin->id, 'reason' => 'Motivo sintético', 'allowed_case' => 'erro_tecnico', 'amount' => 160,
            'status' => $status, 'requested_at' => $at ?? now(), 'created_at' => $at ?? now(), 'updated_at' => $at ?? now(),
        ]);

        return $id;
    }

    private function alert(array $subscription, string $status, ?string $paymentId = null): string
    {
        $id = PrefixedUlid::make('RCA');
        DB::table('payment_reconciliation_alerts')->insert([
            'id' => $id, 'company_id' => $subscription['company_id'], 'subscription_id' => $subscription['id'], 'payment_id' => $paymentId,
            'fingerprint' => hash('sha256', $id), 'type' => $paymentId ? 'payment_status' : 'subscription_status',
            'internal_status' => 'recusado', 'mercado_pago_status' => 'approved', 'impact' => 'alto', 'status' => $status,
            'opened_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function unit(string $companyId, bool $linked): void
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $companyId, 'name' => 'Vara '.$id, 'status' => 'ativo', 'law_organization_id' => $linked ? 'org' : null,
            'law_unit_id' => $linked ? strtolower($id) : null, 'created_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }
}
