<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Página Hoje: o que espera uma decisão em cada área, do prazo mais curto ao mais longo, e os números do dia.
 *
 * Só lê e resume o que as outras páginas mostram, e cada parte segue a permissão da página que ela resume.
 */
final class TodayOverview
{
    /** Itens de cada área na lista; os demais ficam na página da área. */
    private const PER_AREA = 10;

    private const DAYS_AHEAD = 7;

    /** O que a cobrança tem a decidir. O pagamento pendente espera o cliente, não a equipe. */
    private const BILLING_KINDS = ['atraso', 'divergencia', 'reembolso'];

    private const UNIT_PROBLEMS = [
        LawUnitDeliveries::SUMMARY => 'Plano e módulos sem atualização no Law',
        'nunca_enviada' => 'Unidade ligada e nunca atualizada no Law',
    ];

    public function __construct(private readonly BillingQueue $billing, private readonly LawUnitDeliveries $deliveries, private readonly PlatformHealth $health) {}

    public function for(PlatformAdmin $admin): array
    {
        $granted = $admin->role->permissions()->pluck('code')->flip();
        $may = fn (string $permission): bool => $granted->has("platform.{$permission}");
        $billing = $may('subscriptions.manage') ? $this->billing->summary(['atraso']) : null;
        $stopped = $may('companies.view') ? $this->deliveries->stopped() : null;

        return [
            'metrics' => [...$this->revenue(), 'overdue' => $billing['overdue'] ?? null, 'units' => $stopped ? $this->units($stopped->count()) : null],
            'decisions' => $this->decisions(array_values(array_filter(self::BILLING_KINDS, fn (string $kind): bool => $granted->has(BillingQueue::PERMISSIONS[$kind]))), $stopped, $may('companies.manage')),
            'upcoming' => [
                'renewals' => $billing['upcoming']['count'] ?? null,
                'vouchers' => $may('vouchers.manage') ? DB::table('vouchers')->where('status', 'ativa')->whereBetween('ends_at', $this->ahead())->count() : null,
                'company_invitations' => $may('users.view') ? $this->invitations('company_invitations', 'membership_id') : null,
                'admin_invitations' => $may('security.manage') ? $this->invitations('platform_admin_invitations', 'platform_admin_id') : null,
            ],
            'services' => $may('audit.view_all') ? $this->health->summary() : null,
        ];
    }

    /** @param list<string> $kinds */
    private function decisions(array $kinds, ?Collection $stopped, bool $access): array
    {
        $counts = [];
        $overdue = 0;
        $items = collect();
        if ($kinds) {
            $counts['cobranca'] = $this->billing->query($kinds, '')->count();
            $overdue += $this->billing->query($kinds, '')->where('due_at', '<', now())->count();
            $items->push(...$this->billing->items($this->billing->byDeadline($kinds)->limit(self::PER_AREA)->get())->map(fn (array $item): array => $this->item(
                'cobranca', $item['kind'], $item['id'], $item['title'], $item['note'], [$item['company_id'], $item['company_name']], $item['at'], $item['due_at'], amount: $item['amount'],
            )));
        }
        if ($stopped) {
            $counts['law'] = $stopped->count();
            $overdue += $stopped->where('overdue', true)->count();
            $items->push(...$this->byDeadline($stopped)->take(self::PER_AREA)->map(fn (array $unit): array => $this->item(
                'law', 'unidade', $unit['id'], $this->unitTitle($unit), $unit['name'], [$unit['company_id'], $unit['company_name']], $unit['since'], $unit['due_at'], $unit['overdue'],
            )));
        }
        if ($access) {
            [$recoveries, $tickets] = [$this->recoveries(), $this->tickets()];
            $counts['acessos'] = $recoveries->count() + $tickets->count();
            $items->push(...$this->accessItems($recoveries->orderBy('recovery.deadline_at')->orderBy('recovery.id'), $tickets->orderBy('ticket.opened_at')->orderBy('ticket.id')));
        }

        return ['counts' => (object) $counts, 'overdue' => $overdue, 'items' => $this->byDeadline($items)->all()];
    }

    private function item(string $area, string $kind, string $id, string $title, ?string $note, array $company, ?string $since, ?string $due, ?bool $overdue = null, ?float $amount = null): array
    {
        return [
            'id' => $id, 'area' => $area, 'kind' => $kind, 'title' => $title, 'note' => $note, 'amount' => $amount, 'company' => ['id' => $company[0], 'name' => $company[1]],
            'since' => $since, 'due_at' => $due, 'overdue' => $overdue ?? ($due !== null && Carbon::parse($due)->isPast()),
        ];
    }

    /** Primeiro o que passou do prazo, depois o que vence antes e, sem prazo, o que espera há mais tempo. */
    private function byDeadline(Collection $items): Collection
    {
        return $items->sortBy(fn (array $item): array => [$item['overdue'] ? 0 : 1, $item['due_at'] ?? ($item['overdue'] ? '' : '9999'), $item['since'] ?? '', $item['id']])->values();
    }

    private function unitTitle(array $unit): string
    {
        return self::UNIT_PROBLEMS[$unit['problem']] ?? ($unit['people'] === 1 ? 'Acesso de uma pessoa não chegou ao Law' : "Acesso de {$unit['people']} pessoas não chegou ao Law");
    }

    /** Pedidos que ainda podem ser decididos: os que passam do prazo caducam. O nome da pessoa fica na página Suporte. */
    private function recoveries(): Builder
    {
        return DB::table('oidc_mfa_recovery_requests as recovery')->join('companies as company', 'company.id', '=', 'recovery.company_id')
            ->where('recovery.status', 'pending')->where('recovery.deadline_at', '>', now());
    }

    private function tickets(): Builder
    {
        return DB::table('support_tickets as ticket')->join('companies as company', 'company.id', '=', 'ticket.company_id')->where('ticket.status', SupportTickets::OPEN);
    }

    private function accessItems(Builder $recoveries, Builder $tickets): Collection
    {
        $company = ['company.id as company_id', 'company.legal_name as company_name'];

        return $recoveries->limit(self::PER_AREA)->get(['recovery.id', 'recovery.requested_at', 'recovery.deadline_at', ...$company])
            ->map(fn (object $row): array => $this->item('acessos', 'recuperacao', (string) $row->id, 'Recuperação do segundo fator', 'Pessoa sem acesso à própria conta', [$row->company_id, $row->company_name], $this->instant($row->requested_at), $this->instant($row->deadline_at)))
            ->concat($tickets->limit(self::PER_AREA)->get(['ticket.id', 'ticket.subject', 'ticket.opened_at', ...$company])
                ->map(fn (object $row): array => $this->item('acessos', 'chamado', (string) $row->id, 'Chamado de suporte aberto', $row->subject, [$row->company_id, $row->company_name], $this->instant($row->opened_at), null)))
            ->take(self::PER_AREA);
    }

    private function units(int $stopped): array
    {
        $total = DB::table('law_units as unit')->join('companies as company', 'company.id', '=', 'unit.company_id')->whereNull('company.deleted_at')->count();

        return ['linked' => $this->deliveries->linkedUnits()->count(), 'total' => $total, 'stopped' => $stopped];
    }

    /** Pessoas cujo convite mais recente, ainda sem aceite, vence nos próximos dias. */
    private function invitations(string $table, string $person): int
    {
        return DB::query()->fromSub(
            DB::table($table)->whereNull('accepted_at')->groupBy($person)->selectRaw("{$person} as person, max(expires_at) as expires_at"), 'invitation',
        )->whereBetween('expires_at', $this->ahead())->count();
    }

    /** Receita mensal das assinaturas ativas e a parte que começou neste mês, contado no horário da Bahia. */
    private function revenue(): array
    {
        $month = now('America/Bahia')->startOfMonth()->utc();
        $result = ['mrr' => 0.0, 'mrr_new' => 0.0, 'active_subscriptions' => 0, 'new_subscriptions' => 0];
        // A single statement gives the subscription and its redemptions one database
        // snapshot even when an enclosing transaction uses READ COMMITTED. Decode the
        // original JSON in PHP so historic value types retain their prior semantics.
        $rows = DB::table('subscriptions as subscription')
            ->leftJoin('voucher_redemptions as redemption', 'redemption.subscription_id', '=', 'subscription.id')
            ->where('subscription.status', 'ativa')
            ->orderBy('subscription.id')
            ->select([
                'subscription.id', 'subscription.created_at', 'subscription.commercial_snapshot',
                'redemption.snapshot as redemption_snapshot', 'redemption.benefit_ends_at',
            ]);
        $connection = $rows->getConnection();
        $pdo = in_array($connection->getDriverName(), ['mysql', 'mariadb'], true) ? $connection->getReadPdo() : null;
        $buffered = $pdo?->getAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY);
        $current = null;
        $isFree = false;
        $accumulate = function () use (&$current, &$isFree, &$result, $month): void {
            if ($current === null) {
                return;
            }
            $amount = $isFree ? 0.0 : (float) ((json_decode((string) $current->commercial_snapshot, true) ?: [])['monthly_amount'] ?? 0);
            $isNew = Carbon::parse($current->created_at)->gte($month);
            $result['active_subscriptions']++;
            $result['mrr'] += $amount;
            $result['new_subscriptions'] += $isNew ? 1 : 0;
            $result['mrr_new'] += $isNew ? $amount : 0;
        };
        try {
            $pdo?->setAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
            foreach ($rows->cursor() as $row) {
                if ($current === null || $current->id !== $row->id) {
                    $accumulate();
                    $current = $row;
                    $isFree = false;
                }
                if (! $isFree) {
                    $snapshot = json_decode((string) $row->redemption_snapshot, true) ?: [];
                    $isFree = ($snapshot['discount_type'] ?? null) === 'trial_free'
                        && $row->benefit_ends_at
                        && now()->lt($row->benefit_ends_at);
                }
            }
            $accumulate();
        } finally {
            $pdo?->setAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, $buffered);
        }

        return [...$result, 'mrr' => round($result['mrr'], 2), 'mrr_new' => round($result['mrr_new'], 2)];
    }

    /** @return array{Carbon, Carbon} */
    private function ahead(): array
    {
        return [now(), now()->addDays(self::DAYS_AHEAD)];
    }

    private function instant(string $value): string
    {
        return Carbon::parse($value)->toIso8601String();
    }
}
