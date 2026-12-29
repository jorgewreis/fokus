<?php

namespace Tests\Feature;

use App\Http\Middleware\VerifyLawServiceSignature;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\LawSuggestions;
use App\Services\PrefixedUlid;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Sugestões de quem usa o Law: envio e consulta pelo canal de serviço, triagem no backoffice e participantes do beta. */
class LawSuggestionTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/backoffice/law-suggestions';

    private string $companyId;

    private string $ana;

    private string $bia;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->withoutMiddleware(ThrottleRequests::class);
        // 29/12/2026 às 09:00 na Bahia.
        $this->travelTo('2026-12-29 12:00:00');
        config(['services.law_api.service_secret' => str_repeat('s', 40)]);
        $this->ana = $this->person('Ana Sintética', '12345678909');
        $this->bia = $this->person('Bia Sintética', '11144477735');
        $this->companyId = $this->company('Comarca Sintética');
        $this->unit($this->companyId, 'vara-1');
        $this->unit($this->company('Outra Comarca'), 'vara-9');
        $this->actingAs($this->platformAdmin(), 'platform');
    }

    public function test_a_suggestion_is_saved_once_and_only_its_author_sees_it_before_publication(): void
    {
        $request = (string) Str::uuid();
        $id = $this->suggest(['request_id' => $request])->assertCreated()
            ->assertJsonPath('suggestion.code', fn (string $code): bool => preg_match('/^SG-\d{4,}$/', $code) === 1)->assertJsonPath('suggestion.status', 'recebida')->assertJsonPath('suggestion.votes', 1)
            ->assertJsonPath('suggestion.mine', true)->assertJsonPath('suggestion.published', false)->json('suggestion.id');
        // O mesmo envio, repetido depois de uma falha de rede, devolve a mesma sugestão.
        $this->suggest(['request_id' => $request])->assertCreated()->assertJsonPath('suggestion.id', $id);
        $this->assertDatabaseCount('law_suggestions', 1);

        $this->browse(['view' => 'minhas'])->assertOk()->assertJsonPath('data.0.title', 'Pauta por semana')->assertJsonPath('meta.total', 1);
        $this->browse(['view' => 'todas', 'actor_subject' => $this->bia, 'unit_id' => 'vara-9'])->assertOk()->assertJsonCount(0, 'data');
        $this->law('vote', ['id' => $id, 'wanted' => '1', 'actor_subject' => $this->bia])->assertNotFound();
    }

    public function test_case_numbers_and_cpf_are_refused_on_the_way_in_and_on_publication(): void
    {
        foreach (['Veja o processo 8000123-45.2026.8.05.0103.', 'O processo 80001234520268050103 sumiu.', 'O CPF 123.456.789-09 não abre.', 'CPF 12345678909 recusado.'] as $text) {
            $this->suggest(['text' => $text])->assertUnprocessable();
        }
        // Telefone e protocolo não são CPF válido.
        $id = $this->suggest(['text' => 'O telefone 73999990000 aparece cortado na tela.'])->assertCreated()->json('suggestion.id');
        $this->decide($id, ['published' => true, 'public_text' => 'Aconteceu no processo 8000123-45.2026.8.05.0103.'])->assertUnprocessable()->assertJsonValidationErrors('public_text');
        $this->assertDatabaseCount('law_suggestions', 1);
        $this->assertDatabaseHas('law_suggestions', ['id' => $id, 'published_at' => null]);
    }

    public function test_the_team_rewrites_the_text_and_the_others_never_see_the_original(): void
    {
        $id = $this->suggest(['title' => 'Pauta da Maria', 'text' => 'A Maria da 1ª Vara precisa da pauta por semana.'])->json('suggestion.id');

        $this->getJson(self::URL)->assertOk()->assertJsonPath('data.0.author', 'Ana Sintética')->assertJsonPath('data.0.original.title', 'Pauta da Maria')->assertJsonPath('counts.recebida', 1);
        $this->decide($id, ['status' => 'planejada', 'published' => true, 'public_title' => 'Pauta por semana', 'public_text' => 'Mostrar a pauta de uma semana inteira.', 'reply' => 'Entra na próxima etapa.', 'tracker_url' => 'https://linear.app/fokus/issue/REI-1'])
            ->assertOk()->assertJsonPath('suggestion.published', true)->assertJsonPath('suggestion.handled_by', 'Equipe Sintética');

        $others = $this->browse(['view' => 'todas', 'actor_subject' => $this->bia, 'unit_id' => 'vara-9'])->assertOk()
            ->assertJsonPath('data.0.title', 'Pauta por semana')->assertJsonPath('data.0.mine', false)->assertJsonPath('data.0.original', null)->assertJsonPath('data.0.reply', 'Entra na próxima etapa.');
        foreach (['Maria', 'Ana Sintética', 'linear.app', 'vara-1', $this->ana] as $private) {
            $this->assertStringNotContainsString($private, (string) $others->getContent());
        }
        // Nem pela busca: o texto original só é procurado para o autor.
        $this->browse(['view' => 'todas', 'search' => 'Maria', 'actor_subject' => $this->bia])->assertJsonCount(0, 'data');
        $this->browse(['view' => 'minhas', 'search' => 'Maria'])->assertJsonPath('data.0.original.title', 'Pauta da Maria');
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.law_suggestion_decided', 'entity_id' => (string) $id]);
    }

    public function test_a_rejection_needs_a_reason_and_publication_needs_a_text(): void
    {
        $id = $this->suggest()->json('suggestion.id');

        $this->decide($id, ['status' => 'rejeitada', 'reply' => null])->assertUnprocessable()->assertJsonValidationErrors('reply');
        $this->decide($id, ['published' => true, 'public_title' => null, 'public_text' => null])->assertUnprocessable()->assertJsonValidationErrors(['public_title', 'public_text']);
        $this->decide($id, ['status' => 'repetida'])->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->decide($id, ['tracker_url' => 'javascript:alert(1)'])->assertUnprocessable()->assertJsonValidationErrors('tracker_url');
        $this->decide($id, ['status' => 'rejeitada', 'reply' => 'O tribunal não oferece esse dado.'])->assertOk()->assertJsonPath('suggestion.status', 'rejeitada');
        $this->browse(['view' => 'minhas'])->assertJsonPath('data.0.reply', 'O tribunal não oferece esse dado.');
        $this->decide(999, [])->assertNotFound();
    }

    public function test_each_person_counts_once_and_the_author_already_counts(): void
    {
        $id = $this->publish();

        $this->law('vote', ['id' => $id, 'wanted' => '1'])->assertConflict();
        $bia = ['id' => $id, 'actor_subject' => $this->bia, 'unit_id' => 'vara-9'];
        $this->law('vote', [...$bia, 'wanted' => '1'])->assertOk()->assertJsonPath('suggestion.votes', 2)->assertJsonPath('suggestion.wanted', true);
        $this->law('vote', [...$bia, 'wanted' => '1'])->assertOk()->assertJsonPath('suggestion.votes', 2);
        $this->law('vote', [...$bia, 'wanted' => '0'])->assertOk()->assertJsonPath('suggestion.votes', 1)->assertJsonPath('suggestion.wanted', false);
        $this->decide($id, ['status' => 'concluida', 'published' => true])->assertOk();
        $this->law('vote', [...$bia, 'wanted' => '1'])->assertConflict();
        $this->browse(['view' => 'novidades', 'actor_subject' => $this->bia])->assertJsonPath('data.0.id', $id);
    }

    public function test_repeated_suggestions_are_joined_and_can_be_separated(): void
    {
        $main = $this->publish();
        $repeated = $this->suggest(['actor_subject' => $this->bia, 'unit_id' => 'vara-9'])->json('suggestion.id');

        $this->postJson(self::URL."/{$repeated}/merge", ['into' => LawSuggestions::code($main)])->assertOk()->assertJsonPath('suggestion.status', 'repetida')->assertJsonPath('suggestion.merged_into', LawSuggestions::code($main));
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 2);
        $this->browse(['view' => 'minhas', 'actor_subject' => $this->bia])->assertJsonPath('data.0.merged_into', LawSuggestions::code($main));
        $this->postJson(self::URL."/{$repeated}/merge", ['into' => (string) $main])->assertConflict();
        $this->postJson(self::URL."/{$main}/merge", ['into' => (string) $repeated])->assertConflict();
        $this->postJson(self::URL."/{$main}/merge", ['into' => (string) $main])->assertUnprocessable();

        $this->decide($repeated, ['status' => 'em_analise'])->assertOk()->assertJsonPath('suggestion.merged_into', null);
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 1);
    }

    public function test_undoing_a_merge_keeps_the_votes_that_do_not_come_from_it(): void
    {
        $main = $this->publish();
        $bia = ['actor_subject' => $this->bia, 'unit_id' => 'vara-9'];
        $first = $this->suggest($bia)->json('suggestion.id');
        $second = $this->suggest($bia)->json('suggestion.id');
        foreach ([$first, $second] as $repeated) {
            $this->postJson(self::URL."/{$repeated}/merge", ['into' => (string) $main])->assertOk();
        }
        // Bia ainda conta pela segunda; sem nenhuma das duas, deixa de contar.
        $this->decide($first, ['status' => 'em_analise'])->assertOk();
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 2);
        $this->decide($second, ['status' => 'em_analise'])->assertOk();
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 1);

        // O voto que ela mesma deu antes da união fica.
        $this->law('vote', ['id' => $main, 'wanted' => '1', ...$bia])->assertOk();
        $this->postJson(self::URL."/{$first}/merge", ['into' => (string) $main])->assertOk();
        $this->decide($first, ['status' => 'em_analise'])->assertOk();
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 2);
    }

    public function test_separating_a_suggestion_from_a_chain_takes_only_its_own_people(): void
    {
        $caio = $this->person('Caio Sintético', '52998224725');
        $main = $this->publish();
        $middle = $this->suggest(['actor_subject' => $this->bia, 'unit_id' => 'vara-9'])->json('suggestion.id');
        $first = $this->suggest(['actor_subject' => $caio])->json('suggestion.id');
        $this->postJson(self::URL."/{$first}/merge", ['into' => (string) $middle])->assertOk();
        $this->postJson(self::URL."/{$middle}/merge", ['into' => (string) $main])->assertOk();
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 3);
        $this->getJson(self::URL."/{$first}")->assertJsonPath('suggestion.merged_into', LawSuggestions::code($main));

        $this->decide($first, ['status' => 'em_analise'])->assertOk();
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 2);
        $this->decide($middle, ['status' => 'em_analise'])->assertOk()->assertJsonPath('suggestion.votes', 1);
        $this->getJson(self::URL."/{$main}")->assertJsonPath('suggestion.votes', 1);
    }

    public function test_a_suggestion_unpublished_during_a_vote_never_shows_the_original(): void
    {
        $id = $this->publish();
        // A equipe retira a publicação logo depois de o voto ser gravado.
        DB::listen(function (QueryExecuted $query) use ($id): void {
            if (str_contains($query->sql, 'insert') && str_contains($query->sql, 'law_suggestion_votes')) {
                DB::table('law_suggestions')->where('id', $id)->update(['published_at' => null]);
            }
        });

        $answer = $this->law('vote', ['id' => $id, 'wanted' => '1', 'actor_subject' => $this->bia, 'unit_id' => 'vara-9'])->assertNotFound();

        $this->assertStringNotContainsString('Quero ver a pauta', (string) $answer->getContent());
    }

    public function test_law_receives_each_change_with_who_to_warn(): void
    {
        $id = $this->publish();
        $this->law('vote', ['id' => $id, 'wanted' => '1', 'actor_subject' => $this->bia, 'unit_id' => 'vara-9']);
        // Só mostrar a todos não muda a situação: ninguém é avisado.
        $this->law('sync', [], false)->assertOk()->assertJsonPath('changes', []);

        $this->decide($id, ['status' => 'em_desenvolvimento', 'published' => true])->assertOk();
        $this->law('sync', [], false)->assertJsonPath('changes.0', ['id' => $id, 'code' => LawSuggestions::code($id), 'kind' => 'melhoria', 'status' => 'em_desenvolvimento', 'revision' => 1,
            'author' => ['subject' => $this->ana, 'organization_id' => 'comarca-sintetica', 'unit_id' => 'vara-1'], 'voters' => []]);
        $this->decide($id, ['status' => 'concluida', 'published' => true])->assertOk();
        $this->law('sync', [], false)->assertJsonPath('changes.0.revision', 2)->assertJsonPath('changes.0.voters.0.subject', $this->bia);
        // O Law pede as seguintes a partir da última que recebeu.
        $this->law('sync', ['after' => (string) $id], false)->assertJsonPath('changes', [])->assertJsonPath('more', false);
        $this->travel(4)->days();
        $this->law('sync', [], false)->assertJsonPath('changes', []);
    }

    public function test_the_beta_reaches_the_units_of_the_company_and_receives_opinions(): void
    {
        $this->postJson(self::URL.'/beta', ['company_id' => $this->company('Sem ligação'), 'starts_on' => '2026-12-29', 'ends_on' => '2027-03-29'])->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->postJson(self::URL.'/beta', ['company_id' => $this->companyId, 'starts_on' => '2026-12-29', 'ends_on' => '2026-12-28'])->assertUnprocessable()->assertJsonValidationErrors('ends_on');
        $this->postJson(self::URL.'/beta', ['company_id' => $this->companyId, 'starts_on' => '2026-12-29', 'ends_on' => '2028-12-29'])->assertUnprocessable()->assertJsonValidationErrors('ends_on');
        $this->postJson(self::URL.'/beta', ['company_id' => $this->companyId, 'starts_on' => '2026-12-29', 'ends_on' => '2027-03-29'])->assertCreated();
        $this->postJson(self::URL.'/beta', ['company_id' => $this->companyId, 'starts_on' => '2026-12-29', 'ends_on' => '2027-03-29'])->assertConflict();
        $this->law('sync', [], false)->assertJsonPath('beta', [['organization_id' => 'comarca-sintetica', 'unit_id' => 'vara-1', 'starts_on' => '2026-12-29', 'ends_on' => '2027-03-29']]);

        $opinion = ['request_id' => (string) Str::uuid(), 'rating' => 'pode_melhorar', 'comment' => 'A pauta podia abrir mais rápido.'];
        $this->law('checkin', [...$opinion, 'comment' => null])->assertNoContent();
        // O comentário chega depois, com o mesmo identificador, e completa a mesma opinião.
        $this->law('checkin', $opinion)->assertNoContent();
        $this->law('checkin', [...$opinion, 'request_id' => (string) Str::uuid(), 'actor_subject' => $this->bia, 'unit_id' => 'vara-9'])->assertConflict();
        $this->law('checkin', [...$opinion, 'request_id' => (string) Str::uuid(), 'comment' => 'CPF 12345678909'])->assertUnprocessable();
        $participant = $this->getJson(self::URL.'/beta')->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.comment', 'A pauta podia abrir mais rápido.')->assertJsonPath('data.0.author', 'Ana Sintética')->assertJsonPath('participants.0.state', 'ativo')
            ->assertJsonCount(2, 'companies')->json('participants.0.id');

        $this->postJson(self::URL."/beta/{$participant}/end")->assertOk();
        $this->postJson(self::URL."/beta/{$participant}/end")->assertConflict();
        $this->law('sync', [], false)->assertJsonPath('beta', []);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.law_beta_ended', 'entity_id' => (string) $participant]);
    }

    public function test_the_service_channel_and_the_backoffice_refuse_who_may_not_enter(): void
    {
        $this->postJson('/api/internal/law/suggestions/sync')->assertUnauthorized();
        $this->suggest(['unit_id' => 'vara-inexistente'])->assertNotFound();
        $this->suggest(['actor_subject' => 'USR_INEXISTENTE'])->assertForbidden();
        DB::table('users')->where('id', $this->bia)->update(['status' => 'bloqueada']);
        $this->suggest(['actor_subject' => $this->bia])->assertForbidden();

        $id = $this->suggest()->json('suggestion.id');
        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');
        $this->getJson(self::URL)->assertForbidden();
        $this->getJson(self::URL.'/beta')->assertForbidden();
        $this->decide($id, ['status' => 'planejada'])->assertForbidden();
        $this->assertDatabaseHas('law_suggestions', ['id' => $id, 'status' => 'recebida']);
    }

    public function test_one_person_sends_at_most_ten_a_day(): void
    {
        for ($sent = 0; $sent < 10; $sent++) {
            $this->suggest()->assertCreated();
        }
        $this->suggest()->assertConflict();
        $this->suggest(['actor_subject' => $this->bia])->assertCreated();
        $this->travel(25)->hours();
        $this->suggest()->assertCreated();
    }

    private function suggest(array $change = []): TestResponse
    {
        return $this->law('create', ['request_id' => (string) Str::uuid(), 'kind' => 'melhoria', 'module' => 'expedicoes', 'title' => 'Pauta por semana', 'text' => 'Quero ver a pauta de uma semana inteira.', 'page_path' => null, 'app_version' => null, ...$change]);
    }

    private function publish(): int
    {
        $id = $this->suggest()->json('suggestion.id');
        $this->decide($id, ['published' => true])->assertOk();

        return $id;
    }

    private function browse(array $filters): TestResponse
    {
        return $this->law('list', $filters);
    }

    private function decide(int $id, array $change): TestResponse
    {
        return $this->postJson(self::URL."/{$id}/decide", ['status' => 'recebida', 'published' => false, 'public_title' => 'Pauta por semana', 'public_text' => 'Mostrar a pauta de uma semana inteira.', 'reply' => null, 'tracker_url' => null, ...$change]);
    }

    /** Pedido assinado como o do Law, em nome de Ana na vara-1, salvo o que o teste mudar. */
    private function law(string $action, array $data, bool $withActor = true): TestResponse
    {
        $path = "/api/internal/law/suggestions/{$action}";
        $body = json_encode([...($withActor ? ['organization_id' => 'comarca-sintetica', 'unit_id' => 'vara-1', 'actor_subject' => $this->ana] : []), ...$data], JSON_THROW_ON_ERROR | JSON_FORCE_OBJECT);
        $timestamp = (string) (int) round(microtime(true) * 1000);
        $nonce = Str::random(32);

        return $this->call('POST', $path, server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_FOKUS_TIMESTAMP' => $timestamp, 'HTTP_X_FOKUS_NONCE' => $nonce,
            'HTTP_X_FOKUS_SIGNATURE' => VerifyLawServiceSignature::signature(str_repeat('s', 40), $timestamp, $nonce, 'POST', $path, $body),
        ], content: $body);
    }

    private function person(string $name, string $cpf): string
    {
        $id = PrefixedUlid::make('USR');
        DB::table('users')->insert(['id' => $id, 'name' => $name, 'cpf' => $cpf, 'email' => strtolower($id).'@example.test', 'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function platformAdmin(string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Sintética', 'email' => strtolower(PrefixedUlid::make('PAD')).'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now(),
        ]);
    }

    private function company(string $name): string
    {
        $id = PrefixedUlid::make('CMP');
        DB::table('companies')->insert(['id' => $id, 'document_type' => 'cnpj', 'document_number' => (string) random_int(10 ** 13, 10 ** 14 - 1), 'legal_name' => $name, 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function unit(string $companyId, string $lawUnit): void
    {
        DB::table('law_units')->insert(['id' => PrefixedUlid::make('LUN'), 'company_id' => $companyId, 'name' => $lawUnit, 'status' => 'ativo', 'law_organization_id' => 'comarca-sintetica', 'law_unit_id' => $lawUnit, 'created_by' => $this->ana, 'created_at' => now(), 'updated_at' => now()]);
    }
}
