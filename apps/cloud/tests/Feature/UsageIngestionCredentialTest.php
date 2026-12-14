<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\UsageSnapshotController;
use App\Services\PrefixedUlid;
use App\Services\UsageIngestionCredentials;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** REI-176: métricas de uso só entram com credencial identificada, do produto certo e para empresa autorizada. */
class UsageIngestionCredentialTest extends TestCase
{
    use RefreshDatabase;

    private UsageIngestionCredentials $credentials;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->credentials = app(UsageIngestionCredentials::class);
    }

    public function test_credential_writes_and_updates_the_snapshot_of_a_subscribed_company(): void
    {
        $company = $this->company('11222333000181', ['law' => 'ativa']);
        $credential = $this->credentials->create('law', 'Fokus Law DEV');

        $this->send($credential, $this->payload($company))->assertCreated();
        $this->send($credential, $this->payload($company, ['active_users' => 4, 'used_seats' => 4]))->assertCreated();

        $snapshots = DB::table('usage_snapshots')->where('company_id', $company)->get();
        $this->assertCount(1, $snapshots);
        $this->assertSame(4, (int) $snapshots[0]->active_users);
        $this->assertSame($credential['id'], $snapshots[0]->credential_id);
        $this->assertSame(['tasks_open' => 4, 'datajud_enabled' => true], json_decode($snapshots[0]->metrics, true));
        $this->assertNotNull(DB::table('usage_ingestion_credentials')->where('id', $credential['id'])->value('last_used_at'));
    }

    public function test_credential_of_one_product_cannot_write_the_other_product(): void
    {
        $company = $this->company('11222333000181', ['law' => 'ativa', 'lead' => 'ativa']);
        $credential = $this->credentials->create('law', 'Fokus Law DEV');

        $this->send($credential, $this->payload($company, ['product_code' => 'lead']))->assertForbidden();

        $this->assertSame(0, DB::table('usage_snapshots')->count());
        $this->assertDenied($credential['id'], 'product_mismatch', $company);
    }

    public function test_credential_scoped_to_a_company_cannot_write_another_company(): void
    {
        $own = $this->company('11222333000181', ['law' => 'ativa']);
        $other = $this->company('11444777000161', ['law' => 'ativa']);
        $credential = $this->credentials->create('law', 'Instalação da Vara', $own);

        $this->send($credential, $this->payload($other))->assertForbidden();
        $this->send($credential, $this->payload($own))->assertCreated();

        $this->assertSame([$own], DB::table('usage_snapshots')->pluck('company_id')->all());
        $this->assertDenied($credential['id'], 'company_out_of_scope', $other);
    }

    public function test_company_without_a_reporting_subscription_is_refused_without_revealing_whether_it_exists(): void
    {
        $cancelled = $this->company('11222333000181', ['law' => 'cancelada']);
        $credential = $this->credentials->create('law', 'Fokus Law DEV');

        $this->send($credential, $this->payload($cancelled))->assertForbidden()
            ->assertJsonPath('message', 'Credencial sem autorização para esta empresa ou produto.');
        $this->send($credential, $this->payload(PrefixedUlid::make('EMP')))->assertForbidden()
            ->assertJsonPath('message', 'Credencial sem autorização para esta empresa ou produto.');

        $this->assertSame(0, DB::table('usage_snapshots')->count());
        $this->assertDenied($credential['id'], 'no_reporting_subscription', $cancelled);
        $this->assertSame(1, DB::table('platform_audit_events')->where('action', 'usage_ingestion_denied')->whereNull('company_id')->count());
    }

    public function test_requests_without_an_identified_active_credential_are_refused(): void
    {
        $company = $this->company('11222333000181', ['law' => 'ativa']);
        $credential = $this->credentials->create('law', 'Fokus Law DEV');
        $payload = $this->payload($company);

        $this->postJson('/api/integrations/usage', $payload)->assertUnauthorized();
        $this->withHeader('X-Fokus-Usage-Secret', $credential['secret'])->postJson('/api/integrations/usage', $payload)->assertUnauthorized();
        $this->send(['id' => $credential['id'], 'secret' => str_repeat('0', 64)], $payload)->assertUnauthorized();
        $this->send(['id' => 'UIC-qualquer', 'secret' => $credential['secret']], $payload)->assertUnauthorized();

        $this->credentials->revoke($credential['id']);
        $this->send($credential, $payload)->assertUnauthorized();
        $this->assertSame(0, DB::table('usage_snapshots')->count());
    }

    public function test_rotation_keeps_the_previous_secret_only_inside_the_window(): void
    {
        $company = $this->company('11222333000181', ['law' => 'ativa']);
        $credential = $this->credentials->create('law', 'Fokus Law DEV');
        $newSecret = $this->credentials->rotate($credential['id'], 1);
        $rotated = ['id' => $credential['id'], 'secret' => $newSecret];

        $this->send($credential, $this->payload($company))->assertCreated();
        $this->send($rotated, $this->payload($company))->assertCreated();

        $this->travel(61)->minutes();
        $this->send($credential, $this->payload($company))->assertUnauthorized();
        $this->send($rotated, $this->payload($company))->assertCreated();

        $immediate = $this->credentials->rotate($credential['id'], 0);
        $this->send($rotated, $this->payload($company))->assertUnauthorized();
        $this->send(['id' => $credential['id'], 'secret' => $immediate], $this->payload($company))->assertCreated();
    }

    public function test_metrics_payload_has_explicit_limits(): void
    {
        $company = $this->company('11222333000181', ['law' => 'ativa']);
        $credential = $this->credentials->create('law', 'Fokus Law DEV');
        $tooMany = [];
        for ($index = 0; $index <= UsageSnapshotController::MAX_METRICS; $index++) {
            $tooMany['metric_'.$index] = $index;
        }

        foreach ([$tooMany, ['nested' => ['a' => 1]], ['Bad-Key' => 1], ['label' => 'texto livre'], [1, 2, 3]] as $metrics) {
            $this->send($credential, $this->payload($company, ['metrics' => $metrics]))->assertUnprocessable();
        }
        $this->send($credential, $this->payload($company, ['active_users' => 4294967296]))->assertUnprocessable();
        $this->assertSame(0, DB::table('usage_snapshots')->count());

        $this->send($credential, $this->payload($company, ['metrics' => ['tasks_open' => 4, 'average_age_days' => 2.5]]))->assertCreated();
    }

    public function test_command_creates_rotates_and_revokes_credentials_and_records_each_step(): void
    {
        $company = $this->company('11222333000181', ['law' => 'ativa']);

        $this->assertSame(0, Artisan::call('usage:credentials', ['action' => 'create', '--product' => 'law', '--name' => 'Fokus Law DEV', '--company' => $company]));
        $output = Artisan::output();
        $this->assertMatchesRegularExpression('/Credencial criada: (UIC-[0-9A-Z]{26})/', $output);
        preg_match('/Credencial criada: (UIC-[0-9A-Z]{26})/', $output, $id);
        preg_match('/Segredo .*: ([0-9a-f]{64})/', $output, $secret);
        $stored = DB::table('usage_ingestion_credentials')->where('id', $id[1])->first();
        $this->assertSame(hash('sha256', $secret[1]), $stored->secret_hash);
        $this->assertSame($company, $stored->company_id);

        $this->assertSame(0, Artisan::call('usage:credentials', ['action' => 'rotate', '--id' => $id[1], '--grace' => 2]));
        $this->assertStringContainsString('segue aceito por 2 h', Artisan::output());
        $this->assertSame(0, Artisan::call('usage:credentials', ['action' => 'list']));
        $this->assertStringContainsString('Fokus Law DEV', Artisan::output());
        $this->assertSame(0, Artisan::call('usage:credentials', ['action' => 'revoke', '--id' => $id[1]]));
        $this->assertNotNull(DB::table('usage_ingestion_credentials')->where('id', $id[1])->value('revoked_at'));

        $this->assertSame(1, Artisan::call('usage:credentials', ['action' => 'create', '--product' => 'inexistente', '--name' => 'X']));
        $this->assertSame(1, Artisan::call('usage:credentials', ['action' => 'rotate', '--id' => $id[1]]));
        $this->assertSame(1, Artisan::call('usage:credentials', ['action' => 'rotate', '--id' => $id[1], '--grace' => 500]));

        $actions = DB::table('platform_audit_events')->where('entity_id', $id[1])->pluck('action')->all();
        $this->assertEqualsCanonicalizing(['usage_credential_created', 'usage_credential_rotated', 'usage_credential_revoked'], $actions);
        $this->assertStringNotContainsString($secret[1], (string) DB::table('platform_audit_events')->where('entity_id', $id[1])->get()->toJson());
    }

    /** @param array{id: string, secret: string} $credential */
    private function send(array $credential, array $payload)
    {
        return $this->withHeaders(['X-Fokus-Usage-Key' => $credential['id'], 'X-Fokus-Usage-Secret' => $credential['secret']])
            ->postJson('/api/integrations/usage', $payload);
    }

    private function payload(string $companyId, array $overrides = []): array
    {
        return [
            'company_id' => $companyId, 'product_code' => 'law', 'reported_on' => '2026-12-14', 'active_users' => 3,
            'licensed_seats' => 5, 'used_seats' => 3, 'key_records' => 120, 'last_activity_at' => '2026-12-14T10:00:00-03:00',
            'metrics' => ['tasks_open' => 4, 'datajud_enabled' => true], ...$overrides,
        ];
    }

    /** @param array<string, string> $subscriptions código do produto => status da assinatura */
    private function company(string $document, array $subscriptions): string
    {
        $companyId = PrefixedUlid::make('EMP');
        DB::table('companies')->insert(['id' => $companyId, 'document_type' => 'cnpj', 'document_number' => $document, 'legal_name' => 'Empresa '.$document, 'status' => 'ativa', 'version' => 1, 'created_at' => now(), 'updated_at' => now()]);
        foreach ($subscriptions as $code => $status) {
            $productId = DB::table('products')->where('code', $code)->value('id');
            DB::table('subscriptions')->insert([
                'id' => PrefixedUlid::make('ASS'), 'company_id' => $companyId, 'product_id' => $productId, 'status' => $status,
                'open_company_product' => in_array($status, UsageIngestionCredentials::REPORTING_SUBSCRIPTION_STATUSES, true) ? $companyId.'-'.$productId : null,
                'version' => 1, 'billing_cycle' => 'monthly', 'current_period_starts_at' => now(), 'current_period_ends_at' => now()->addMonth(),
                'created_by' => 'SYS-USAGE-TEST', 'updated_by' => 'SYS-USAGE-TEST', 'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        return $companyId;
    }

    private function assertDenied(string $credentialId, string $reason, string $companyId): void
    {
        $event = DB::table('platform_audit_events')->where('action', 'usage_ingestion_denied')->where('entity_id', $credentialId)->where('company_id', $companyId)->first();
        $this->assertNotNull($event, 'recusa não registrada na auditoria');
        $this->assertSame('gateway', $event->actor_type);
        $this->assertSame($reason, json_decode($event->metadata, true)['reason']);
    }
}
