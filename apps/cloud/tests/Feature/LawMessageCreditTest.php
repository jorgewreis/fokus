<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Créditos pré-pagos do WhatsApp: cortesia da equipe, enviada ao Law uma vez só (Jorge, 01/01/2027). */
class LawMessageCreditTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private string $companyId;

    private string $unitId;

    private bool $online = true;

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
        $this->unitId = $this->unit($this->companyId, '1ª Vara Sintética', 'vara-1');
        $this->actingAs($this->platformAdmin(), 'platform');
        Http::fake(fn () => $this->online ? Http::response(['balance' => 50, 'granted' => 50]) : Http::failedConnection('segredo interno'));
    }

    public function test_a_courtesy_is_signed_sent_once_and_audited(): void
    {
        $request = (string) Str::uuid();
        $this->grant(['request_id' => $request])->assertOk()->assertJsonPath('state', 'normal')->assertJsonPath('balance', 50)
            ->assertJsonPath('grants.0.amount', 50)->assertJsonPath('grants.0.reason', 'Período beta')->assertJsonPath('grants.0.delivered', true);
        // A repetição do mesmo pedido e a consulta seguinte não enviam nem concedem de novo.
        $this->grant(['request_id' => $request])->assertOk()->assertJsonCount(1, 'grants');

        // Mudado depois de uma resposta perdida, o pedido não passa por confirmado.
        $this->grant(['request_id' => $request, 'amount' => 100])->assertStatus(409)->assertJsonPath('message', 'A concessão anterior já tinha sido registrada. Confira a lista antes de conceder outra.');

        $row = DB::table('law_message_credit_grants')->sole();
        $this->assertSame(['courtesy', 50, $this->companyId], [$row->origin, (int) $row->amount, $row->company_id]);
        $sent = Http::recorded()->map(fn (array $pair): Request => $pair[0]);
        $this->assertCount(2, $sent);
        [$timestamp, $nonce, $signature] = array_map(fn (string $name): string => $sent[0]->header($name)[0], ['x-fokus-timestamp', 'x-fokus-nonce', 'x-fokus-signature']);
        $body = $sent[0]->data();
        $this->assertSame('http://law.test/internal/message-credits', $sent[0]->url());
        $this->assertSame(['https://cloud.test', 'comarca-modelo/vara-1'], [$body['issuer'], $body['unit']]);
        $this->assertSame(LawInternalSignature::sign(str_repeat('s', 40), $timestamp, $nonce, '/internal/message-credits', ['https://cloud.test', 'comarca-modelo/vara-1', $body['payload']]), $signature);
        $grant = json_decode(base64_decode($body['payload']), true)['grants'];
        $this->assertSame([['id' => $row->id, 'amount' => 50, 'origin' => 'courtesy']], array_map(fn (array $item): array => array_diff_key($item, ['granted_at' => 0]), $grant));
        $this->assertSame([], json_decode(base64_decode($sent[1]->data()['payload']), true)['grants']);

        $event = DB::table('platform_audit_events')->where('action', 'backoffice.law_message_credits_granted')->sole();
        $this->assertSame([$this->unitId, $this->companyId], [$event->entity_id, $event->company_id]);
    }

    public function test_what_the_law_did_not_confirm_is_kept_and_sent_again(): void
    {
        $this->artisan('law:send-message-credits')->assertSuccessful();
        Http::assertNothingSent();
        $this->online = false;
        $this->grant()->assertOk()->assertJsonPath('state', 'sem_resposta')->assertJsonPath('balance', null)->assertJsonPath('grants.0.delivered', false);
        $this->artisan('law:send-message-credits')->assertFailed();
        $this->online = true;
        $this->artisan('law:send-message-credits')->assertSuccessful();
        $this->assertNotNull(DB::table('law_message_credit_grants')->sole()->delivered_at);
        $this->getJson($this->url())->assertOk()->assertJsonPath('balance', 50)->assertJsonPath('grants.0.delivered', true);
    }

    public function test_wrong_amounts_reasons_and_units_are_refused(): void
    {
        // São mais pedidos do que o limite por minuto deixa passar.
        $this->withoutMiddleware(ThrottleRequests::class);
        foreach ([['amount' => 0], ['amount' => -10], ['amount' => 1001], ['amount' => 1.5], ['amount' => null], ['reason' => 'oi'], ['reason' => '     '], ['request_id' => 'repetido']] as $change) {
            $this->grant($change)->assertStatus(422);
        }
        $foreign = $this->unit($this->company('Outra Empresa'), 'Vara de outra empresa', 'vara-2');
        $this->postJson($this->url($foreign), $this->data())->assertNotFound();
        $this->postJson($this->url($this->unit($this->companyId, 'Sem ligação')), $this->data())->assertStatus(422)->assertJsonPath('message', 'Esta unidade ainda não está ligada ao Fokus Law.');
        DB::table('law_units')->where('id', $this->unitId)->update(['status' => 'inativo']);
        $this->grant()->assertStatus(422)->assertJsonPath('message', 'Reative a unidade antes de conceder créditos.');
        $this->assertDatabaseCount('law_message_credit_grants', 0);
        Http::assertNothingSent();
    }

    public function test_granting_requires_managing_companies(): void
    {
        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');
        $this->grant()->assertForbidden();
        $this->assertDatabaseCount('law_message_credit_grants', 0);
    }

    private function data(array $change = []): array
    {
        return [...['request_id' => (string) Str::uuid(), 'amount' => 50, 'reason' => 'Período beta'], ...$change];
    }

    private function grant(array $change = []): TestResponse
    {
        return $this->postJson($this->url(), $this->data($change));
    }

    private function url(?string $unit = null): string
    {
        return "/api/backoffice/companies/{$this->companyId}/law-units/".($unit ?? $this->unitId).'/message-credits';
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
}
