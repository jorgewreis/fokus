<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class CatalogReviewTest extends TestCase
{
    use RefreshDatabase;

    private PlatformAdmin $admin;

    private User $owner;

    private string $law;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->admin = $this->platformAdmin();
        $this->owner = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Responsável Sintético', 'cpf' => '11144477735', 'email' => 'responsavel@example.test',
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $this->law = DB::table('products')->where('code', 'law')->value('id');
    }

    public function test_modules_by_plan_say_what_each_code_unlocks_in_law(): void
    {
        $response = $this->review()->assertOk()->assertJsonPath('product.code', 'law')->assertJsonPath('changes', [])->assertJsonPath('blockers', [])
            ->assertJsonPath('product.sales', 'abertas');
        $modules = collect($response->json('modules'))->keyBy('code');
        $plans = collect($response->json('plans'))->keyBy('code');

        $this->assertSame(['status' => 'reconhecido', 'name' => 'Gestão de Expedições', 'requires' => ['Gestão de Processos']], $modules['expedicoes-vara']['law']);
        $this->assertSame('sem_correspondencia', $modules['audiencias-vara-criminal']['law']['status']);
        // O Law de advocacia ainda vive no portal do Cloud e não usa a lista de módulos do Fokus Law.
        $this->assertSame('portal', $modules['processos-advocacia']['law']['status']);
        $this->assertContains($plans['law-cartorio-criminal']['id'], $modules['expedicoes-cartorio']['plan_ids']);
        $this->assertNotContains($plans['law-advocacia']['id'], $modules['expedicoes-cartorio']['plan_ids']);
        $this->assertSame(['Gestão de Contatos para Varas', 'Gestão de Processos para Varas Criminais'], $modules['reus-vara-criminal']['requires']);
        $this->assertSame('publicado', $modules['expedicoes-vara']['situation']);
        $this->assertGreaterThan(0, count($response->json('law_alerts')));
        $this->assertNull($this->review('lead')->assertOk()->json('modules.0.law'));
    }

    public function test_changes_since_the_last_version_come_with_their_reach(): void
    {
        [$module, $plan, $other] = [$this->module('expedicoes-cartorio'), $this->plan('law-cartorio-criminal'), $this->plan('law-advocacia')];
        $company = $this->subscriber('Comarca Modelo', $plan);
        $this->unit($company);
        $this->unit($company);
        $this->unit($company, linked: false);
        $this->subscriber('Escritório Modelo', $other);
        $this->subscriber('Contrato Encerrado', $plan, 'encerrada');

        $this->edit('modules', $module, ['name' => 'Expedições do Cartório', 'monthly_price' => 25.9]);
        $response = $this->review()->assertOk()->assertJsonPath('product.sales', 'bloqueadas')
            ->assertJsonPath('impact.companies', 1)->assertJsonPath('impact.law_units', 2);

        $changes = collect($response->json('changes'));
        $this->assertSame('alterado', collect($response->json('modules'))->firstWhere('id', $module->id)['situation']);
        $this->assertSame([
            ['field' => 'name', 'from' => 'Gestão de Expedições para Cartórios', 'to' => 'Expedições do Cartório'],
            ['field' => 'monthly_amount', 'from' => 19.9, 'to' => 25.9],
        ], $changes->firstWhere('id', $module->id)['fields']);
        // O preço do plano sem valor próprio é a soma dos módulos: a revisão mostra os planos que mudam junto.
        $this->assertSame(['law-cartorio-civel', 'law-cartorio-criminal'], $changes->where('type', 'plan')->pluck('code')->sort()->values()->all());
        $this->assertSame(2, $response->json('impact.price_changes'));
        // Mudar o nome do módulo não muda a composição do plano.
        $this->assertSame([['monthly_amount'], ['monthly_amount']], $changes->where('type', 'plan')->map(fn (array $change): array => array_column($change['fields'], 'field'))->values()->all());
    }

    public function test_a_plan_that_gains_or_loses_a_module_names_it(): void
    {
        $plan = $this->plan('law-cartorio-criminal');
        DB::table('plan_modules')->where('plan_id', $plan->id)->where('module_id', $this->module('contatos-vara')->id)->delete();

        $fields = collect($this->review()->assertOk()->json('changes'))->firstWhere('id', $plan->id)['fields'];
        $this->assertContains(['field' => 'modules', 'added' => [], 'removed' => ['Gestão de Contatos para Varas']], $fields);
    }

    public function test_a_change_of_plan_audience_is_listed_and_invalidates_the_previous_review(): void
    {
        $plan = $this->plan('law-gestao-expedientes');
        // A versão publicada é anterior ao campo e não traz o público de nenhum plano.
        $publication = DB::table('catalog_publications')->where('product_id', $this->law)->orderByDesc('version')->first();
        $snapshot = json_decode($publication->snapshot, true);
        $snapshot['plans'] = array_map(fn (array $item): array => array_diff_key($item, ['audience' => true]), $snapshot['plans']);
        DB::table('catalog_publications')->where('id', $publication->id)->update(['snapshot' => json_encode($snapshot)]);
        $reviewed = $this->review()->assertOk()->assertJsonPath('changes', [])->json('fingerprint');
        DB::table('plans')->where('id', $plan->id)->update(['audience' => 'judiciario']);

        $review = $this->review()->assertOk();
        $fields = collect($review->json('changes'))->firstWhere('id', $plan->id)['fields'];
        $this->assertSame([['field' => 'audience', 'from' => 'orgao_publico', 'to' => 'judiciario']], $fields);
        $this->assertNotSame($reviewed, $review->json('fingerprint'));
        $this->postJson("/api/backoffice/catalog/{$this->law}/publish", ['fingerprint' => $reviewed])->assertConflict();
    }

    public function test_items_that_enter_or_leave_the_next_version_are_listed(): void
    {
        [$plan, $module] = [$this->plan('law-gestao-audiencias'), $this->module('audiencias-externo')];
        $this->actingAs($this->admin, 'platform')->postJson("/api/backoffice/catalog/plans/{$plan->id}/pause")->assertOk();
        $this->postJson("/api/backoffice/catalog/modules/{$module->id}/pause")->assertOk();

        $response = $this->review()->assertOk();
        $this->assertEqualsCanonicalizing([['plan', $plan->id, 'retirado'], ['module', $module->id, 'retirado']],
            collect($response->json('changes'))->map(fn (array $change): array => [$change['type'], $change['id'], $change['kind']])->all());
        $this->assertSame('retirado', collect($response->json('modules'))->firstWhere('id', $module->id)['situation']);
    }

    public function test_blockers_name_the_item_and_stop_the_publication(): void
    {
        $plan = $this->plan('law-gestao-expedientes');
        $module = $this->module('expedicoes-orgao-publico');
        $this->actingAs($this->admin, 'platform')->postJson("/api/backoffice/catalog/modules/{$module->id}/pause")->assertOk();

        $this->review()->assertOk()->assertJsonPath('blockers.0.item', 'Fokus Law - '.$plan->name)
            ->assertJsonPath('blockers.0.message', 'Plano publicado contém funcionalidade indisponível.');
        $this->postJson("/api/backoffice/catalog/{$this->law}/publish")->assertUnprocessable();
    }

    public function test_law_alerts_point_a_plan_without_the_module_law_requires(): void
    {
        $plan = $this->plan('law-gestao-expedientes');
        DB::table('plan_modules')->where('plan_id', $plan->id)->where('module_id', $this->module('processos-orgao-publico')->id)->delete();

        $alerts = collect($this->review()->assertOk()->json('law_alerts'));
        $this->assertContains(['kind' => 'falta_dependencia', 'plan' => $plan->name, 'module' => 'Gestão de Expedições para Órgãos Públicos', 'requires' => 'Gestão de Processos'], $alerts->all());
        $this->assertTrue($alerts->where('kind', 'sem_correspondencia')->contains('module', 'Gestão de Audiências para Juizados'));
    }

    public function test_publication_is_refused_when_the_catalog_changed_after_the_review(): void
    {
        $module = $this->module('expedicoes-cartorio');
        $this->edit('modules', $module, ['name' => 'Expedições do Cartório']);
        $reviewed = $this->review()->json('fingerprint');
        $this->edit('modules', $module, ['name' => 'Expedições do Cartório Central']);

        $this->postJson("/api/backoffice/catalog/{$this->law}/publish", ['fingerprint' => $reviewed])->assertConflict();
        $this->postJson("/api/backoffice/catalog/{$this->law}/publish", ['fingerprint' => $this->review()->json('fingerprint'), 'reason' => 'Novo nome.'])->assertOk();
        $this->review()->assertJsonPath('changes', [])->assertJsonPath('product.sales', 'abertas')->assertJsonPath('publications.0.reason', 'Novo nome.')
            ->assertJsonPath('publications.0.published_by', 'Equipe Sintética');
    }

    public function test_two_versions_or_the_draft_can_be_compared(): void
    {
        $module = $this->module('expedicoes-cartorio');
        $this->edit('modules', $module, ['name' => 'Expedições do Cartório']);
        $this->actingAs($this->admin, 'platform')->postJson("/api/backoffice/catalog/{$this->law}/publish")->assertOk();
        $this->edit('modules', $module, ['name' => 'Expedições']);

        $compare = fn (string $query) => $this->getJson("/api/backoffice/catalog/{$this->law}/compare?{$query}");
        $name = fn ($response) => collect($response->assertOk()->json('changes'))->firstWhere('id', $module->id)['fields'][0];
        $this->assertSame(['field' => 'name', 'from' => 'Gestão de Expedições para Cartórios', 'to' => 'Expedições do Cartório'], $name($compare('from=1&to=2')));
        $this->assertSame(['field' => 'name', 'from' => 'Expedições do Cartório', 'to' => 'Expedições'], $name($compare('from=2&to=rascunho')));
        $compare('from=1&to=9')->assertNotFound();
        $compare('from=1&to=outra')->assertUnprocessable();
    }

    public function test_reach_of_a_module_or_plan_before_pausing_it(): void
    {
        $plan = $this->plan('law-cartorio-criminal');
        $this->unit($this->subscriber('Comarca Modelo', $plan));

        $impact = fn (string $path) => $this->actingAs($this->admin, 'platform')->getJson("/api/backoffice/catalog/{$path}/impact");
        $impact("plans/{$plan->id}")->assertOk()->assertExactJson(['companies' => 1, 'law_units' => 1]);
        $impact("modules/{$this->module('processos-vara-criminal')->id}")->assertOk()->assertExactJson(['companies' => 1, 'law_units' => 1]);
        $impact("modules/{$this->module('processos-advocacia')->id}")->assertOk()->assertExactJson(['companies' => 0, 'law_units' => 0]);
        $impact('modules/MOD_INEXISTENTE')->assertNotFound();
    }

    public function test_review_requires_the_catalog_permission(): void
    {
        $support = $this->platformAdmin('administrador_comercial');
        DB::table('platform_role_permissions')->where('platform_role_id', $support->platform_role_id)
            ->where('platform_permission_id', DB::table('platform_permissions')->where('code', 'platform.catalog.manage')->value('id'))->delete();

        $this->actingAs($support, 'platform')->getJson('/api/backoffice/catalog/review')->assertForbidden();
        $this->getJson("/api/backoffice/catalog/{$this->law}/compare?from=1&to=rascunho")->assertForbidden();
        $this->getJson("/api/backoffice/catalog/plans/{$this->plan('law-advocacia')->id}/impact")->assertForbidden();
    }

    private function review(string $product = 'law')
    {
        return $this->actingAs($this->admin, 'platform')->getJson("/api/backoffice/catalog/review?product={$product}");
    }

    private function module(string $code): object
    {
        return DB::table('modules')->where('product_id', $this->law)->where('code', $code)->firstOrFail();
    }

    private function plan(string $code): object
    {
        return DB::table('plans')->where('product_id', $this->law)->where('code', $code)->firstOrFail();
    }

    /** Edita como a tela faz: pausa, altera e reativa. */
    private function edit(string $type, object $item, array $data): void
    {
        $this->actingAs($this->admin, 'platform')->postJson("/api/backoffice/catalog/{$type}/{$item->id}/pause")->assertOk();
        $this->patchJson("/api/backoffice/catalog/{$type}/{$item->id}", $data)->assertOk();
        $this->postJson("/api/backoffice/catalog/{$type}/{$item->id}/activate")->assertOk();
    }

    private function subscriber(string $company, object $plan, string $status = 'ativa'): string
    {
        $audit = ['version' => 1, 'created_by' => $this->owner->id, 'updated_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()];
        $companyId = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $companyId, 'document_type' => 'cnpj', 'document_number' => str_pad((string) (DB::table('companies')->count() + 1), 14, '0', STR_PAD_LEFT),
            'legal_name' => $company, 'status' => 'ativa', ...$audit,
        ]);
        $subscription = PrefixedUlid::make('ASS');
        DB::table('subscriptions')->insert([
            'id' => $subscription, 'company_id' => $companyId, 'product_id' => $this->law, 'status' => $status, 'open_company_product' => $status === 'encerrada' ? null : $companyId.'-'.$this->law,
            'billing_cycle' => 'monthly', 'current_period_starts_at' => now()->subMonth(), 'current_period_ends_at' => now()->addMonth(),
            'commercial_snapshot' => json_encode(['plan_id' => $plan->id, 'plan_code' => $plan->code, 'product_id' => $this->law]), ...$audit,
        ]);
        foreach (DB::table('plan_modules')->join('modules', 'modules.id', '=', 'plan_modules.module_id')->where('plan_id', $plan->id)->pluck('modules.name', 'modules.id') as $moduleId => $name) {
            DB::table('subscription_items')->insert([
                'id' => PrefixedUlid::make('ITM'), 'company_id' => $companyId, 'subscription_id' => $subscription, 'module_id' => $moduleId,
                'name_snapshot' => $name, 'quantity' => 1, 'unit_price_snapshot' => 10, 'conditions_snapshot' => '{}', ...$audit,
            ]);
        }

        return $companyId;
    }

    private function unit(string $companyId, bool $linked = true): void
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $companyId, 'name' => 'Vara '.$id, 'status' => 'ativo', 'law_organization_id' => $linked ? 'org' : null,
            'law_unit_id' => $linked ? strtolower($id) : null, 'created_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }
}
