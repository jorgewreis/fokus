<?php

namespace App\Providers;

use App\Mail\Transport\ObservedMailManager;
use App\Services\PlatformHealth;
use App\Support\LikeSearch;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Console\Events\ScheduledBackgroundTaskFinished;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // Cada e-mail deixa na página Saúde só se saiu ou não.
        $this->app->extend('mail.manager', fn ($manager, $app) => new ObservedMailManager($app, fn (bool $sent) => $app->make(PlatformHealth::class)->recordMail($sent)));
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Busca por trecho em várias colunas, com % e _ do termo tratados como texto.
        // As colunas vêm sempre do código, nunca da requisição.
        QueryBuilder::macro('whereAnyContains', function (array $columns, string $term, bool $caseInsensitive = false) {
            $pattern = LikeSearch::contains($caseInsensitive ? mb_strtolower($term) : $term);

            /** @var QueryBuilder $this */
            return $this->where(function (QueryBuilder $query) use ($columns, $pattern, $caseInsensitive): void {
                foreach ($columns as $column) {
                    $query->orWhereRaw(($caseInsensitive ? "LOWER({$column})" : $column).' LIKE ? '.LikeSearch::ESCAPE, [$pattern]);
                }
            });
        });

        // Resultado das rotinas agendadas para a página Saúde. Com código de saída, a falha já veio em "Finished".
        $record = static fn (object $event, bool $succeeded) => app(PlatformHealth::class)->recordRoutine($event->task, $succeeded);
        Event::listen(ScheduledTaskFinished::class, static fn (ScheduledTaskFinished $event) => $event->task->exitCode === null ?: $record($event, $event->task->exitCode === 0));
        Event::listen(ScheduledBackgroundTaskFinished::class, static fn (ScheduledBackgroundTaskFinished $event) => $record($event, $event->task->exitCode === 0));
        Event::listen(ScheduledTaskFailed::class, static fn (ScheduledTaskFailed $event) => $event->task->exitCode !== null ?: $record($event, false));

        // Keep provider retries possible while bounding work from one source.
        // Todos os pedidos de compra chegam do servidor do Law: o limite é de cada pessoa na unidade dela, e não do servidor.
        RateLimiter::for('law-service-credits', static fn (Request $request): Limit => Limit::perMinute(40)->by(hash('sha256', json_encode([
            $request->input('actor_subject'), $request->input('organization_id'), $request->input('unit_id'),
        ]) ?: '')));
        RateLimiter::for('mercado-pago-webhook', static fn (Request $request): Limit => Limit::perMinute((int) config('services.mercado_pago.webhook_rate_limit', 300))
            ->by('mercado-pago-webhook:'.$request->ip())
        );

        // The production schema uses MySQL's binary ASCII collation for
        // prefixed ULID identifiers. Register the equivalent comparator when
        // the feature suite runs against its isolated SQLite memory database.
        if (DB::connection()->getDriverName() === 'sqlite') {
            $pdo = DB::connection()->getPdo();
            $pdo->sqliteCreateCollation('ascii_bin', static fn (string $left, string $right): int => strcmp($left, $right));
        }
    }
}
