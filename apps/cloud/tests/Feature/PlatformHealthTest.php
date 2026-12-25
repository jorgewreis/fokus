<?php

namespace Tests\Feature;

use App\Mail\FokusLawSystemMail;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\LawAuthorizationService;
use App\Services\LawUnitDeliveries;
use App\Services\PlatformHealth;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Illuminate\Console\Events\ScheduledBackgroundTaskFinished;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Console\Scheduling\Event as ScheduledTask;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\TransportInterface;
use Symfony\Component\Mime\RawMessage;
use Tests\TestCase;

/** Página Saúde do backoffice: serviços ligados à plataforma, rotinas agendadas e filas do Law por unidade. */
class PlatformHealthTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/backoffice/health';

    private PlatformAdmin $admin;

    private string $companyId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        Carbon::setTestNow(Carbon::parse('2026-12-24 15:00:30', 'UTC'));
        $this->admin = $this->platformAdmin();
        $this->companyId = $this->company('Comarca Sintética');
        $this->actingAs($this->admin, 'platform');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_health_requires_the_full_audit_permission_and_resending_requires_managing_companies(): void
    {
        $this->getJson(self::URL)->assertOk()->assertJsonPath('can_resend', true);

        $this->actingAs($this->platformAdmin('administrador_comercial'), 'platform');
        $this->getJson(self::URL)->assertForbidden();
        $this->getJson(self::URL.'/law')->assertForbidden();
        $this->postJson(self::URL.'/law-units/resend')->assertForbidden();

        $role = PlatformRole::create(['id' => PrefixedUlid::make('PRL'), 'code' => 'auditor-sintetico', 'name' => 'Auditor sintético']);
        $role->permissions()->sync(DB::table('platform_permissions')->whereIn('code', ['platform.access', 'platform.audit.view_all'])->pluck('id'));
        $this->actingAs($this->platformAdmin('auditor-sintetico'), 'platform');
        $this->getJson(self::URL)->assertOk()->assertJsonPath('can_resend', false);
        $this->postJson(self::URL.'/law-units/resend')->assertForbidden();
    }

    public function test_law_deliveries_name_the_units_that_stopped(): void
    {
        $healthy = $this->unit('1ª Vara Sintética');
        $refused = $this->unit('2ª Vara Sintética');
        $silent = $this->unit('3ª Vara Sintética');
        $this->unit('Vara sem ligação', linked: false);
        $this->delivery($healthy, 'aceito', now()->subMinutes(10));
        $this->delivery($refused, 'aceito', now()->subMinutes(40));
        $this->delivery($refused, 'falhou', now()->subMinutes(25));
        $this->delivery($refused, 'falhou', now()->subMinutes(10));
        $this->delivery($silent, 'aceito', now()->subHours(3));
        $this->delivery($silent, 'falhou', now()->subDays(2));
        $this->delivery($healthy, 'aceito', now()->subMinutes(5), LawUnitDeliveries::MEMBERSHIP);

        $response = $this->getJson(self::URL)->assertOk();

        $summary = $this->service($response, 'law_resumo');
        $this->assertSame('atencao', $summary['state']);
        $this->assertSame(2, $summary['failures']);
        $this->assertSame(now()->subMinutes(10)->toIso8601String(), $summary['last_success_at']);
        $this->assertSame(['total' => 2, 'first' => [
            ['id' => $refused, 'name' => '2ª Vara Sintética', 'company_id' => $this->companyId],
            ['id' => $silent, 'name' => '3ª Vara Sintética', 'company_id' => $this->companyId],
        ]], $summary['units']);
        $people = $this->service($response, 'law_lotacao');
        $this->assertSame(['normal', 0, 0], [$people['state'], $people['failures'], $people['units']['total']]);
    }

    public function test_a_membership_the_law_refused_keeps_the_unit_listed_until_it_is_accepted(): void
    {
        $unit = $this->unit('1ª Vara Sintética');
        $person = $this->member($unit);
        $this->delivery($unit, 'falhou', now()->subDays(3), LawUnitDeliveries::MEMBERSHIP, $person);

        $before = $this->service($this->getJson(self::URL), 'law_lotacao');
        $this->assertSame(['atencao', 0, 1], [$before['state'], $before['failures'], $before['units']['total']]);

        $this->delivery($unit, 'aceito', now(), LawUnitDeliveries::MEMBERSHIP, $person);
        $this->assertSame('normal', $this->service($this->getJson(self::URL), 'law_lotacao')['state']);
    }

    public function test_services_never_used_are_shown_as_inactive_instead_of_healthy(): void
    {
        config(['services.mercado_pago.access_token' => null]);
        $response = $this->getJson(self::URL)->assertOk();

        foreach (['law_resumo' => 'inativo', 'law_lotacao' => 'inativo', 'mercado_pago' => 'inativo', 'email' => 'sem_registro', 'lead_uso' => 'inativo'] as $code => $state) {
            $this->assertSame($state, $this->service($response, $code)['state'], $code);
        }
        $response->assertJsonPath('scheduler', ['state' => 'sem_registro', 'last_run_at' => null]);
    }

    public function test_payment_notices_count_only_the_ones_still_unresolved(): void
    {
        config(['services.mercado_pago.access_token' => 'sintetico']);
        $this->paymentNotice('processed', now()->subMinutes(5));
        $this->assertSame('normal', $this->service($this->getJson(self::URL), 'mercado_pago')['state']);

        $this->paymentNotice('failed', now()->subHours(2));
        $this->paymentNotice('failed', now()->subDays(2));
        // Reservado há mais tempo do que dura o processamento: ficou pelo caminho.
        $this->paymentNotice('processing', now()->subHour());
        $service = $this->service($this->getJson(self::URL), 'mercado_pago');
        $this->assertSame(['atencao', 2], [$service['state'], $service['failures']]);
        $this->assertSame(now()->subMinutes(5)->toIso8601String(), $service['last_success_at']);
    }

    public function test_lead_usage_expects_one_delivery_a_day(): void
    {
        $credential = $this->usageCredential(now()->subHours(12));
        $this->assertSame('normal', $this->service($this->getJson(self::URL), 'lead_uso')['state']);
        DB::table('usage_ingestion_credentials')->where('id', $credential)->update(['last_used_at' => now()->subHours(40)]);
        $this->assertSame('atencao', $this->service($this->getJson(self::URL), 'lead_uso')['state']);
        DB::table('usage_ingestion_credentials')->where('id', $credential)->update(['revoked_at' => now()]);
        $this->assertSame('inativo', $this->service($this->getJson(self::URL), 'lead_uso')['state']);
    }

    public function test_each_mail_records_only_whether_it_left(): void
    {
        $mail = fn () => Mail::to('pessoa@example.test')->send(new FokusLawSystemMail('Assunto sintético', 'Título', 'Texto', 'Prévia'));
        config(['mail.default' => 'array']);
        $mail();
        $service = $this->service($this->getJson(self::URL), 'email');
        $this->assertSame(['normal', 0, now()->toIso8601String()], [$service['state'], $service['failures'], $service['last_success_at']]);

        Mail::extend('sintetico-fora', fn () => $this->brokenTransport());
        config(['mail.default' => 'fora', 'mail.mailers.fora' => ['transport' => 'sintetico-fora']]);
        $this->travel(5)->minutes();
        try {
            $mail();
            $this->fail('A falha do envio precisa continuar chegando a quem enviou.');
        } catch (TransportException) {
            // Esperado: o registro não esconde a falha.
        }
        $service = $this->service($this->getJson(self::URL), 'email');
        $this->assertSame(['atencao', 1], [$service['state'], $service['failures']]);
        $stored = json_encode([DB::table('platform_health_signals')->get(), DB::table('platform_health_failures')->get()]);
        $this->assertStringNotContainsString('example.test', $stored);
        $this->assertStringNotContainsString('segredo-sintetico', $stored);
    }

    public function test_every_scheduled_routine_has_a_name_and_reports_its_result(): void
    {
        $tasks = app(Schedule::class)->events();
        $this->assertNotEmpty($tasks);
        $codes = array_map(PlatformHealth::routineCode(...), $tasks);
        $this->assertEqualsCanonicalizing(array_keys(PlatformHealth::ROUTINES), $codes);

        foreach ($tasks as $task) {
            $task->exitCode = 0;
            event($task->runInBackground ? new ScheduledBackgroundTaskFinished($task) : new ScheduledTaskFinished($task, 0.1));
        }
        $response = $this->getJson(self::URL)->assertOk()->assertJsonCount(count($codes), 'routines')
            ->assertJsonPath('scheduler', ['state' => 'normal', 'last_run_at' => now()->toIso8601String()]);
        $this->assertSame(['normal'], array_values(array_unique(array_column($response->json('routines'), 'state'))));
    }

    public function test_a_failed_routine_asks_for_attention_until_it_succeeds(): void
    {
        $task = $this->task('fokus:reconcile-mercado-pago');
        $task->exitCode = 1;
        event(new ScheduledTaskFinished($task, 0.1));
        // O Laravel avisa a mesma falha duas vezes: no fim da execução e como falha.
        event(new ScheduledTaskFailed($task, new \RuntimeException('segredo-sintetico'), 0.1));
        $routine = $this->routine('fokus:reconcile-mercado-pago');
        $this->assertSame(['atencao', 1, null], [$routine['state'], $routine['failures'], $routine['last_success_at']]);
        $this->assertSame(now()->toIso8601String(), $routine['last_failure_at']);

        $this->travel(1)->minutes();
        $task->exitCode = 0;
        event(new ScheduledTaskFinished($task, 0.1));
        $this->assertSame(['normal', 1], [$this->routine('fokus:reconcile-mercado-pago')['state'], $this->routine('fokus:reconcile-mercado-pago')['failures']]);
    }

    public function test_a_routine_that_could_not_start_is_a_failure_and_a_skipped_one_is_not(): void
    {
        $task = $this->task('law:sync-case-djen');
        $task->exitCode = null;
        event(new ScheduledTaskFailed($task, new \RuntimeException('Processo não iniciado'), 0.1));
        $this->assertSame(1, $this->routine('law:sync-case-djen')['failures']);

        $skipped = $this->task('law:sync-case-datajud');
        $skipped->exitCode = null;
        $skipped->skippedBecauseOverlapping = true;
        event(new ScheduledTaskFinished($skipped, 0.1));
        $this->assertSame('sem_registro', $this->routine('law:sync-case-datajud')['state']);
    }

    public function test_a_silent_routine_and_a_stopped_scheduler_ask_for_attention(): void
    {
        foreach (['queue:work', 'fokus:expire-support-sessions', 'fokus:prune-expired-data'] as $code) {
            $task = $this->task($code);
            $task->exitCode = 0;
            event($task->runInBackground ? new ScheduledBackgroundTaskFinished($task) : new ScheduledTaskFinished($task, 0.1));
        }
        $this->travel(12)->minutes();
        $this->assertSame('normal', $this->routine('fokus:expire-support-sessions')['state']);
        $this->travel(28)->minutes();
        $this->getJson(self::URL)->assertJsonPath('scheduler.state', 'parado');
        $this->assertSame('atencao', $this->routine('fokus:expire-support-sessions')['state']);
        $this->assertSame('normal', $this->routine('fokus:prune-expired-data')['state']);
        $this->travel(3)->days();
        $this->assertSame('atencao', $this->routine('fokus:prune-expired-data')['state']);
    }

    public function test_a_daily_routine_asks_for_attention_on_the_first_run_it_misses(): void
    {
        $task = $this->task('law:access-reviews');
        $task->exitCode = 0;
        $run = Carbon::instance($task->nextRunDate());
        $this->travelTo($run->copy()->addSeconds(30));
        event(new ScheduledTaskFinished($task, 0.1));

        // A tolerância é a mesma da trava contra execução dupla: 60 minutos.
        $this->travelTo($run->copy()->addDay()->addMinutes(59));
        $this->assertSame('normal', $this->routine('law:access-reviews')['state']);
        $this->travelTo($run->copy()->addDay()->addMinutes(61));
        $this->assertSame('atencao', $this->routine('law:access-reviews')['state']);
    }

    public function test_recording_never_interrupts_the_routine_and_old_failures_are_pruned(): void
    {
        $task = $this->task('law:expire-memberships');
        $task->exitCode = 1;
        event(new ScheduledTaskFinished($task, 0.1));
        $this->travel(31)->days();
        event(new ScheduledTaskFinished($task, 0.1));
        $this->artisan('fokus:prune-expired-data')->assertSuccessful();
        $this->assertDatabaseCount('platform_health_failures', 1);

        DB::statement('DROP TABLE platform_health_failures');
        event(new ScheduledTaskFinished($task, 0.1));
        $this->assertTrue(true, 'O registro falhou sem interromper o agendador.');
    }

    public function test_the_law_queue_is_shown_by_unit_with_numbers_only(): void
    {
        $waiting = $this->unit('2ª Vara Sintética');
        $calm = $this->unit('1ª Vara Sintética');
        $this->unit('Vara sem ligação', linked: false);
        Http::fake(['*/internal/unit-consultation-status' => Http::response(['worker_enabled' => true, 'units' => [
            ['unit' => 'comarca-sintetica/vara-1', 'waiting' => 64, 'failed' => 9, 'oldest_waiting_at' => '2026-12-24T12:00:30.000Z'],
            ['unit' => 'comarca-sintetica/vara-2', 'waiting' => 4, 'failed' => 0, 'oldest_waiting_at' => '2026-12-24T14:58:30.000Z'],
        ]])]);

        $this->getJson(self::URL.'/law')->assertOk()->assertExactJson([
            'state' => 'normal', 'worker_enabled' => true, 'total' => 2, 'units' => [
                ['id' => $waiting, 'name' => '2ª Vara Sintética', 'company_id' => $this->companyId, 'company_name' => 'Comarca Sintética', 'waiting' => 64, 'failed' => 9, 'oldest_waiting_at' => '2026-12-24T12:00:30.000Z'],
                ['id' => $calm, 'name' => '1ª Vara Sintética', 'company_id' => $this->companyId, 'company_name' => 'Comarca Sintética', 'waiting' => 4, 'failed' => 0, 'oldest_waiting_at' => '2026-12-24T14:58:30.000Z'],
            ],
        ]);
        Http::assertSent(function ($request): bool {
            $units = ['comarca-sintetica/vara-1', 'comarca-sintetica/vara-2'];
            $expected = LawInternalSignature::sign(str_repeat('s', 40), $request->header('x-fokus-timestamp')[0], $request->header('x-fokus-nonce')[0], '/internal/unit-consultation-status', ['https://cloud.test', implode(',', $units)]);

            return $request['units'] === $units && $request->header('x-fokus-signature')[0] === $expected;
        });
    }

    public function test_the_law_answer_says_whether_it_is_up_without_breaking_the_page(): void
    {
        $this->getJson(self::URL.'/law')->assertOk()->assertExactJson(['state' => 'sem_unidade', 'worker_enabled' => null, 'total' => 0, 'units' => []]);

        $this->unit('1ª Vara Sintética');
        $answer = function (mixed $response): string {
            Http::swap(new Factory);
            Http::fake(['*' => $response]);

            return $this->getJson(self::URL.'/law')->assertOk()->assertJsonPath('units', [])->json('state');
        };
        $this->assertSame('sem_resposta', $answer(Http::failedConnection()));
        $this->assertSame('recusado', $answer(Http::response(['error' => 'invalid'], 401)));
        $this->assertSame('recusado', $answer(Http::response(['worker_enabled' => true, 'units' => 'texto'])));
        config(['services.law_api.url' => null]);
        $this->assertSame('sem_configuracao', $answer(Http::response([])));
        Http::assertNothingSent();
    }

    public function test_resending_all_starts_with_the_stopped_units_and_is_audited(): void
    {
        $healthy = $this->unit('1ª Vara Sintética');
        $stopped = $this->unit('2ª Vara Sintética');
        $this->delivery($healthy, 'aceito', now()->subMinute());
        $this->delivery($stopped, 'falhou', now()->subMinute());
        $order = [];
        Http::fake(function ($request) use (&$order) {
            $order[] = $request['unit_id'];

            return Http::response(['accepted' => true], $request['unit_id'] === 'vara-1' ? 500 : 200);
        });

        $this->postJson(self::URL.'/law-units/resend')->assertOk()
            ->assertExactJson(['accepted' => 1, 'refused' => 1, 'remaining' => 0]);

        $this->assertSame(['vara-2', 'vara-1'], $order);
        $event = DB::table('platform_audit_events')->where('action', 'backoffice.law_units_resent')->first();
        $this->assertSame($this->admin->id, $event->platform_admin_id);
        $this->assertSame([1, 1, 0], array_values(array_intersect_key(json_decode($event->metadata, true), array_flip(['accepted', 'refused', 'remaining']))));
    }

    public function test_resending_without_units_or_configuration_explains_why(): void
    {
        $this->postJson(self::URL.'/law-units/resend')->assertStatus(422);
        $this->unit('1ª Vara Sintética');
        config(['services.law_api.projection_secret' => null]);
        $this->postJson(self::URL.'/law-units/resend')->assertStatus(503);
    }

    private function service($response, string $code): array
    {
        return collect($response->json('services'))->firstWhere('code', $code);
    }

    private function routine(string $code): array
    {
        return collect($this->getJson(self::URL)->json('routines'))->firstWhere('code', $code);
    }

    private function task(string $code): ScheduledTask
    {
        return collect(app(Schedule::class)->events())->first(fn (ScheduledTask $task): bool => PlatformHealth::routineCode($task) === $code);
    }

    private function brokenTransport(): TransportInterface
    {
        return new class implements TransportInterface
        {
            public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
            {
                throw new TransportException('Servidor fora do ar, segredo-sintetico');
            }

            public function __toString(): string
            {
                return 'sintetico-fora';
            }
        };
    }

    private function delivery(string $unit, string $status, \DateTimeInterface $at, string $kind = LawUnitDeliveries::SUMMARY, ?string $person = null): void
    {
        Carbon::withTestNow($at, fn () => app(LawUnitDeliveries::class)->record($this->companyId, $unit, $kind, $status === 'aceito', $status === 'aceito' ? 200 : 500, $person));
    }

    private function paymentNotice(string $status, \DateTimeInterface $at): void
    {
        DB::table('billing_provider_events')->insert(['id' => PrefixedUlid::make('BPE'), 'provider' => 'mercado_pago', 'event_key' => hash('sha256', PrefixedUlid::make('KEY')), 'status' => $status,
            'processed_at' => $status === 'processed' ? $at : null, 'created_at' => $at, 'updated_at' => $at]);
    }

    private function usageCredential(\DateTimeInterface $usedAt): string
    {
        $id = PrefixedUlid::make('UIC');
        $product = DB::table('products')->where('code', 'lead')->value('id');
        DB::table('usage_ingestion_credentials')->insert(['id' => $id, 'name' => 'Lead sintético', 'product_id' => $product, 'secret_hash' => str_repeat('a', 64), 'last_used_at' => $usedAt, 'created_at' => now()->subDays(9), 'updated_at' => now()]);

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

    private function unit(string $name, bool $linked = true): string
    {
        $id = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $id, 'company_id' => $this->companyId, 'name' => $name, 'status' => 'ativo', 'law_organization_id' => $linked ? 'comarca-sintetica' : null,
            'law_unit_id' => $linked ? 'vara-'.DB::table('law_units')->whereNotNull('law_unit_id')->count() + 1 : null, 'created_by' => $this->user(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    private function user(): string
    {
        $id = PrefixedUlid::make('USR');
        DB::table('users')->insert(['id' => $id, 'name' => 'Pessoa Sintética', 'cpf' => (string) random_int(10 ** 10, 10 ** 11 - 1), 'email' => strtolower($id).'@example.test', 'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    /** Pessoa da empresa lotada na unidade; devolve o vínculo. */
    private function member(string $unit): string
    {
        $user = $this->user();
        $membership = PrefixedUlid::make('MBR');
        $stamps = ['created_by' => $user, 'updated_by' => $user, 'created_at' => now(), 'updated_at' => now()];
        DB::table('company_memberships')->insert(['id' => $membership, 'company_id' => $this->companyId, 'user_id' => $user, 'role_id' => DB::table('roles')->value('id'), 'status' => 'ativo', 'version' => 1, ...$stamps]);
        DB::table('law_unit_memberships')->insert(['id' => PrefixedUlid::make('LUM'), 'company_id' => $this->companyId, 'law_unit_id' => $unit, 'company_membership_id' => $membership, 'law_access_role_id' => app(LawAuthorizationService::class)->provisionUnitRoles($this->companyId, $unit, $user)['unit_admin'], 'status' => 'ativo', ...$stamps]);

        return $membership;
    }
}
