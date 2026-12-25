<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Avisos do Cloud na faixa do topo do Law: escrever, publicar, encerrar e refazer o envio que o Law não confirmou. */
class LawNoticeTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/backoffice/law-notices';

    private const LAW = 'http://law.test/internal/platform-notices';

    private string $companyId;

    private string $creator;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        // 25/12/2026 às 09:00 na Bahia.
        $this->travelTo('2026-12-25 12:00:00');
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        $this->lawAnswers(204);
        $this->creator = PrefixedUlid::make('USR');
        DB::table('users')->insert(['id' => $this->creator, 'name' => 'Cadastro', 'cpf' => '12345678909', 'email' => 'cadastro@example.test', 'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);
        $this->companyId = $this->company('Comarca Sintética');
        $this->unit($this->companyId, 'vara-1');
        $this->unit($this->companyId, 'vara-2');
        $this->unit($this->companyId, null);
        $this->actingAs($this->platformAdmin(), 'platform');
    }

    public function test_a_notice_for_everyone_goes_signed_to_law_and_is_listed_and_audited(): void
    {
        $id = $this->publish(['message' => "  O sistema fica fora do ar\nhoje, das 22h às 23h. "])->assertCreated()
            ->assertJsonPath('notice.state', 'no_ar')->assertJsonPath('notice.awaiting_law', false)->assertJsonPath('notice.company', null)
            ->assertJsonPath('notice.message', 'O sistema fica fora do ar hoje, das 22h às 23h.')
            ->assertJsonPath('notice.starts_at', '2026-12-25T12:00:00+00:00')->assertJsonPath('notice.ends_at', '2026-12-26T02:00:00+00:00')->json('notice.id');

        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) use ($id): bool {
            $fields = ['https://cloud.test', $id, 'manutencao', '1798200000000', '1798250400000', '*', 'O sistema fica fora do ar hoje, das 22h às 23h.'];

            return $request->url() === self::LAW
                && $request->data() === ['issuer' => $fields[0], 'id' => $id, 'kind' => 'manutencao', 'starts_at' => 1798200000000, 'ends_at' => 1798250400000, 'units' => null, 'message' => $fields[6]]
                && hash_equals(LawInternalSignature::sign(str_repeat('s', 40), $request->header('x-fokus-timestamp')[0], $request->header('x-fokus-nonce')[0], '/internal/platform-notices', $fields), $request->header('x-fokus-signature')[0]);
        });
        $this->getJson(self::URL)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id)->assertJsonPath('data.0.created_by', 'Equipe Sintética')->assertJsonPath('meta.total', 1);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.law_notice_published', 'entity_type' => 'law_notice', 'entity_id' => $id]);
    }

    public function test_a_notice_for_one_company_reaches_only_its_linked_units(): void
    {
        $this->unit($this->company('Outra Comarca'), 'vara-9');

        $this->publish(['company_id' => $this->companyId, 'starts_at' => '2026-12-26T08:00', 'ends_at' => '2026-12-26T10:00'])->assertCreated()
            ->assertJsonPath('notice.state', 'agendado')->assertJsonPath('notice.company', ['id' => $this->companyId, 'name' => 'Comarca Sintética']);
        Http::assertSent(fn (Request $request): bool => $request['units'] === ['comarca-sintetica/vara-1', 'comarca-sintetica/vara-2'] && $request['starts_at'] === 1798282800000);

        $this->publish(['company_id' => $this->company('Sem ligação')])->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->assertDatabaseCount('law_notices', 1);
    }

    public function test_the_content_and_the_period_are_checked(): void
    {
        $this->withoutMiddleware(ThrottleRequests::class);
        foreach ([
            'message' => ['curto', str_repeat('a', 241), null], 'kind' => ['propaganda', null], 'company_id' => ['CMP_INEXISTENTE'],
            'starts_at' => ['amanhã'], 'ends_at' => [null, '2026-12-25T08:59', '2027-01-25T09:01'],
        ] as $field => $values) {
            foreach ($values as $value) {
                $this->publish([$field => $value])->assertUnprocessable()->assertJsonValidationErrors($field);
            }
        }
        $this->publish(['starts_at' => '2026-12-25T21:00', 'ends_at' => '2026-12-25T20:00'])->assertUnprocessable()->assertJsonValidationErrors('ends_at');
        $this->assertDatabaseCount('law_notices', 0);
        Http::assertNothingSent();
    }

    public function test_a_fourth_notice_in_the_same_period_is_refused_because_law_shows_three(): void
    {
        $this->withoutMiddleware(ThrottleRequests::class);
        $this->publish()->assertCreated();
        $this->publish()->assertCreated();
        $third = $this->publish(['company_id' => $this->companyId])->assertCreated()->json('notice.id');

        $this->publish()->assertConflict();
        // Outra empresa não vê o aviso da primeira, e fora do período a faixa já está livre.
        $other = $this->company('Outra Comarca');
        $this->unit($other, 'vara-9');
        $this->publish(['company_id' => $other])->assertCreated();
        $this->publish(['starts_at' => '2026-12-26T08:00', 'ends_at' => '2026-12-26T10:00'])->assertCreated();
        $this->postJson(self::URL."/{$third}/end")->assertOk();
        $this->publish(['company_id' => $this->companyId])->assertCreated();
        // Um aviso em cada empresa não enche a faixa de ninguém.
        foreach (['vara-20', 'vara-21', 'vara-22'] as $unit) {
            $company = $this->company("Comarca {$unit}");
            $this->unit($company, $unit);
            $this->publish(['company_id' => $company, 'starts_at' => '2026-12-28T08:00', 'ends_at' => '2026-12-28T10:00'])->assertCreated();
        }
        $this->publish(['starts_at' => '2026-12-28T08:00', 'ends_at' => '2026-12-28T10:00'])->assertCreated();
    }

    public function test_ending_a_notice_takes_it_off_the_air_once(): void
    {
        $id = $this->publish()->json('notice.id');
        $this->travel(5)->minutes();

        $this->postJson(self::URL."/{$id}/end")->assertOk()->assertJsonPath('notice.state', 'encerrado')->assertJsonPath('notice.ends_at', '2026-12-25T12:05:00+00:00')->assertJsonPath('notice.awaiting_law', false);
        Http::assertSent(fn (Request $request): bool => $request['id'] === $id && $request['ends_at'] === 1798200300000);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.law_notice_ended', 'entity_id' => $id]);

        $this->postJson(self::URL."/{$id}/end")->assertConflict();
        $this->postJson(self::URL.'/LNT_INEXISTENTE/end')->assertNotFound();
        Http::assertSentCount(2);
    }

    public function test_a_notice_law_did_not_confirm_is_sent_again_until_it_is(): void
    {
        $this->lawAnswers(500);
        $id = $this->publish()->assertCreated()->assertJsonPath('notice.awaiting_law', true)->json('notice.id');
        $this->artisan('law:send-notices')->assertFailed();
        $this->assertDatabaseHas('law_notices', ['id' => $id, 'delivered_at' => null]);

        $this->lawAnswers(204);
        $this->artisan('law:send-notices')->assertSuccessful();
        $this->getJson(self::URL)->assertJsonPath('data.0.awaiting_law', false);
        $this->artisan('law:send-notices')->assertSuccessful();
        Http::assertSentCount(1);
    }

    public function test_only_what_can_still_be_on_screen_is_sent_again(): void
    {
        $ended = $this->publish()->json('notice.id');
        $this->lawAnswers(500);
        // O Law ainda mostra o aviso encerrado aqui: segue pendente, mesmo depois do fim.
        $this->postJson(self::URL."/{$ended}/end")->assertOk()->assertJsonPath('notice.awaiting_law', true);
        $this->travel(1)->days();
        $this->artisan('law:send-notices')->assertFailed();

        // Passado o período, o aviso que nunca chegou não tem mais o que mostrar.
        $this->lawAnswers(204);
        $this->artisan('law:send-notices')->assertSuccessful();
        $this->lawAnswers(500);
        $this->publish(['ends_at' => '2026-12-26T23:00'])->assertCreated()->assertJsonPath('notice.awaiting_law', true);
        $this->travel(1)->days();
        $this->getJson(self::URL)->assertJsonPath('data.0.state', 'encerrado')->assertJsonPath('data.0.awaiting_law', false);
        $this->artisan('law:send-notices')->assertSuccessful();
    }

    public function test_a_unit_linked_later_receives_the_notice_of_its_company(): void
    {
        $this->publish(['company_id' => $this->companyId])->assertCreated();
        $this->unit($this->companyId, 'vara-3');

        $this->artisan('law:send-notices')->assertSuccessful();

        Http::assertSentCount(2);
        Http::assertSent(fn (Request $request): bool => $request['units'] === ['comarca-sintetica/vara-1', 'comarca-sintetica/vara-2', 'comarca-sintetica/vara-3']);
    }

    public function test_only_who_may_publish_reads_or_changes_the_notices(): void
    {
        $id = $this->publish()->json('notice.id');
        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');

        $this->getJson(self::URL)->assertForbidden();
        $this->getJson(self::URL.'/companies')->assertForbidden();
        $this->publish()->assertForbidden();
        $this->postJson(self::URL."/{$id}/end")->assertForbidden();
        $this->assertDatabaseHas('law_notices', ['id' => $id, 'ended_at' => null]);
    }

    public function test_the_form_offers_only_companies_with_a_unit_in_law(): void
    {
        $this->company('Sem ligação');

        $this->getJson(self::URL.'/companies')->assertOk()->assertExactJson(['data' => [['id' => $this->companyId, 'name' => 'Comarca Sintética', 'units' => 2]]]);
    }

    /** Aviso para todas, a partir de agora e até as 23h na Bahia, salvo o que o teste mudar. */
    private function publish(array $change = []): TestResponse
    {
        return $this->postJson(self::URL, ['kind' => 'manutencao', 'message' => 'Manutenção sintética hoje às 22h.', 'company_id' => null, 'starts_at' => null, 'ends_at' => '2026-12-25T23:00', ...$change]);
    }

    private function lawAnswers(int $status): void
    {
        Http::swap(new Factory);
        Http::fake([self::LAW => Http::response(null, $status)]);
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

    private function unit(string $companyId, ?string $lawUnit): void
    {
        DB::table('law_units')->insert(['id' => PrefixedUlid::make('LUN'), 'company_id' => $companyId, 'name' => $lawUnit ?? 'Vara sem ligação', 'status' => 'ativo',
            'law_organization_id' => $lawUnit ? 'comarca-sintetica' : null, 'law_unit_id' => $lawUnit, 'created_by' => $this->creator, 'created_at' => now(), 'updated_at' => now()]);
    }
}
