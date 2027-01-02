<?php

namespace App\Services;

use Illuminate\Console\Scheduling\Event as ScheduledTask;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Saúde da plataforma: o que cada serviço ligado ao Cloud e cada rotina agendada fez por último, e o que parou.
 *
 * Os envios ao Law, os avisos do Mercado Pago e o uso do Lead já deixam registro próprio e são lidos dele. As rotinas
 * e o e-mail não deixavam: o resultado de cada um é gravado aqui, sem mensagem de erro nem destinatário.
 */
final class PlatformHealth
{
    /** Rotinas de routes/console.php, pelo nome do comando. Um teste exige que as duas listas sejam iguais. */
    public const ROUTINES = [
        'queue:work' => ['Fila de consultas ao DataJud', 'A cada minuto'],
        'law:sync-case-datajud' => ['Consultas ao DataJud', 'A cada 15 minutos'],
        'law:sync-case-djen' => ['Publicações do DJEN', 'A cada 15 minutos'],
        'law:project-unit-summaries' => ['Envio de plano e módulos ao Law', 'A cada 15 minutos'],
        'law:send-notices' => ['Entrega dos avisos no topo do Law', 'A cada 5 minutos'],
        'law:send-message-credits' => ['Entrega dos créditos do WhatsApp ao Law', 'A cada 5 minutos'],
        'law:expire-memberships' => ['Fim do prazo de acesso ao Law', 'A cada hora'],
        'law:access-reviews' => ['Revisão periódica de acessos', 'Uma vez por dia'],
        'law:sync-contact-age-tags' => ['Etiquetas de idade dos contatos', 'Uma vez por dia'],
        'law:prune-expired-contact-imports' => ['Limpeza de importações de contatos', 'A cada 15 minutos'],
        'fokus:reconcile-mercado-pago' => ['Conciliação com o Mercado Pago', 'Uma vez por dia'],
        'fokus:apply-subscription-changes' => ['Mudanças agendadas de contrato', 'A cada hora'],
        'fokus:expire-subscription-tolerance' => ['Fim da tolerância de pagamento', 'A cada hora'],
        'fokus:expire-free-voucher-subscriptions' => ['Fim das assinaturas gratuitas', 'A cada hora'],
        'fokus:expire-voucher-reservations' => ['Reservas de voucher vencidas', 'A cada 5 minutos'],
        'fokus:compensate-checkout-orphans' => ['Cobranças iniciadas sem conclusão', 'A cada 5 minutos'],
        'fokus:expire-support-sessions' => ['Fim das sessões de suporte', 'A cada 5 minutos'],
        'fokus:prune-expired-data' => ['Exclusão de dados com prazo vencido', 'Uma vez por dia'],
    ];

    private const MAIL = 'email';

    private const RETENTION_DAYS = 30;

    /** Folga antes de uma rotina ser dada como parada; o agendador roda a cada minuto. */
    private const GRACE_MINUTES = 15;

    /** O Lead envia o uso uma vez por dia; um dia e meio sem envio indica origem parada. */
    private const USAGE_SILENCE_HOURS = 36;

    public function __construct(private readonly LawUnitDeliveries $deliveries) {}

    /** Nome do comando de uma tarefa agendada, sem o caminho do PHP nem os argumentos. */
    public static function routineCode(ScheduledTask $task): string
    {
        return preg_match('/artisan[\'"]?\s+([\w:-]+)/', (string) $task->command, $found) ? $found[1] : (string) $task->getSummaryForDisplay();
    }

    /** Resultado de uma rotina. O prazo do próximo sinal sai do próprio agendamento, que o site não carrega. */
    public function recordRoutine(ScheduledTask $task, bool $succeeded): void
    {
        $grace = max(self::GRACE_MINUTES, $task->withoutOverlapping ? $task->expiresAt : 0);
        $this->record(self::routineCode($task), $succeeded, fn (): Carbon => Carbon::instance($task->nextRunDate(now()))->utc()->addMinutes($grace));
    }

    public function recordMail(bool $sent): void
    {
        $this->record(self::MAIL, $sent);
    }

    public function prune(): int
    {
        return DB::table('platform_health_failures')->where('occurred_at', '<', now()->subDays(self::RETENTION_DAYS))->delete();
    }

    /** Situação de todos os serviços e rotinas, só com o que já está gravado no Cloud. */
    public function overview(): array
    {
        $signals = DB::table('platform_health_signals')->get()->keyBy('code');
        $failures = DB::table('platform_health_failures')->where('occurred_at', '>=', now()->subDay())->groupBy('code')->selectRaw('code, count(*) as total')->pluck('total', 'code');
        $routines = $signals->only(array_keys(self::ROUTINES));
        $lastRun = $routines->max('last_run_at');

        return [
            'checked_at' => now()->toIso8601String(),
            'scheduler' => [
                'state' => match (true) {
                    $lastRun === null => 'sem_registro',
                    Carbon::parse($lastRun)->lt(now()->subMinutes(self::GRACE_MINUTES)) => 'parado',
                    default => 'normal',
                },
                'last_run_at' => $this->instant($lastRun),
            ],
            'services' => [
                ...$this->deliveries->health(),
                $this->mercadoPago(),
                $this->service(self::MAIL, $this->signalState($signals->get(self::MAIL)), $signals->get(self::MAIL)?->last_success_at, (int) ($failures[self::MAIL] ?? 0)),
                $this->leadUsage(),
            ],
            'routines' => collect(self::ROUTINES)->map(function (array $text, string $code) use ($signals, $failures): array {
                $signal = $signals->get($code);

                return [
                    'code' => $code, 'name' => $text[0], 'schedule' => $text[1], 'state' => $this->signalState($signal),
                    'last_success_at' => $this->instant($signal?->last_success_at), 'last_failure_at' => $this->instant($signal?->last_failure_at),
                    'failures' => (int) ($failures[$code] ?? 0),
                ];
            })->values()->all(),
        ];
    }

    /**
     * A situação de cada serviço em uma palavra, para a página Hoje. O Law responde pelos dois envios, e as rotinas, por todas.
     *
     * @return list<array{code: string, state: string}>
     */
    public function summary(): array
    {
        ['services' => $services, 'scheduler' => $scheduler, 'routines' => $routines] = $this->overview();
        $states = array_column($services, 'state', 'code');
        $law = [$states['law_resumo'], $states['law_lotacao']];

        return collect([
            'law' => in_array('atencao', $law, true) ? 'atencao' : $law[0],
            'mercado_pago' => $states['mercado_pago'], 'email' => $states[self::MAIL], 'lead_uso' => $states['lead_uso'],
            'rotinas' => $scheduler['state'] === 'normal' && in_array('atencao', array_column($routines, 'state'), true) ? 'atencao' : $scheduler['state'],
        ])->map(fn (string $state, string $code): array => ['code' => $code, 'state' => $state])->values()->all();
    }

    /** Uma falha ao registrar nunca interrompe a rotina nem o envio do e-mail. */
    private function record(string $code, bool $succeeded, ?\Closure $expectedBy = null): void
    {
        try {
            $values = ['last_run_at' => now(), $succeeded ? 'last_success_at' : 'last_failure_at' => now(), 'expected_by' => $expectedBy ? $expectedBy() : null];
            DB::table('platform_health_signals')->upsert([['code' => $code, ...$values]], ['code'], array_keys($values));
            if (! $succeeded) {
                DB::table('platform_health_failures')->insert(['id' => PrefixedUlid::make('PHF'), 'code' => $code, 'occurred_at' => now()]);
            }
        } catch (\Throwable $exception) {
            report($exception);
        }
    }

    private function signalState(?object $signal): string
    {
        return match (true) {
            $signal === null => 'sem_registro',
            $signal->last_success_at === null, $signal->last_failure_at !== null && $signal->last_failure_at > $signal->last_success_at,
            $signal->expected_by !== null && Carbon::parse($signal->expected_by)->isPast() => 'atencao',
            default => 'normal',
        };
    }

    /** Avisos de pagamento: conta os que falharam nas últimas 24 horas e ainda não foram resolvidos por um novo aviso. */
    private function mercadoPago(): array
    {
        $events = fn () => DB::table('billing_provider_events')->where('provider', 'mercado_pago');
        $lastSuccess = $events()->whereIn('status', ['processed', 'ignored'])->max('processed_at');
        $stuckSince = now()->subSeconds(BillingWebhookProcessor::PROCESSING_LEASE_SECONDS);
        $failures = $events()->where('created_at', '>=', now()->subDay())
            ->where(fn ($query) => $query->where('status', 'failed')->orWhere(fn ($stuck) => $stuck->whereIn('status', ['received', 'processing'])->where('updated_at', '<', $stuckSince)))->count();
        $active = ! empty(config('services.mercado_pago.access_token')) || $lastSuccess !== null || $failures > 0;

        return $this->service('mercado_pago', ! $active ? 'inativo' : ($failures > 0 ? 'atencao' : 'normal'), $lastSuccess, $failures);
    }

    private function leadUsage(): array
    {
        $credentials = DB::table('usage_ingestion_credentials as credential')->join('products as product', 'product.id', '=', 'credential.product_id')
            ->where('product.code', 'lead')->whereNull('credential.revoked_at')->selectRaw('count(*) as total, max(credential.last_used_at) as last_used_at')->first();
        $denied = DB::table('platform_audit_events')->where('action', 'usage_ingestion_denied')->where('created_at', '>=', now()->subDay())->count();
        $recent = $credentials->last_used_at !== null && Carbon::parse($credentials->last_used_at)->gte(now()->subHours(self::USAGE_SILENCE_HOURS));

        return $this->service('lead_uso', (int) $credentials->total === 0 ? 'inativo' : ($recent && $denied === 0 ? 'normal' : 'atencao'), $credentials->last_used_at, $denied);
    }

    private function service(string $code, string $state, ?string $lastSuccess, int $failures): array
    {
        return ['code' => $code, 'state' => $state, 'last_success_at' => $this->instant($lastSuccess), 'failures' => $failures];
    }

    private function instant(?string $value): ?string
    {
        return $value === null ? null : Carbon::parse($value)->toIso8601String();
    }
}
