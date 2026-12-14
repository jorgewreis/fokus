<?php

namespace App\Providers;

use App\Support\LikeSearch;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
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

        // Keep provider retries possible while bounding work from one source.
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
