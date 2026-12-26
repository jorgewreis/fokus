<?php

namespace App\Services;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Histórico dos envios do Cloud ao Fokus Law, por unidade.
 *
 * Os ids são ULIDs, que crescem com o tempo: o maior id de uma unidade é o envio mais recente.
 */
final class LawUnitDeliveries
{
    public const SUMMARY = 'resumo';

    public const MEMBERSHIP = 'lotacao';

    /** Conteúdo do envio de lotação de quem administra o setor só por administrar a empresa, sem lotação própria. */
    public const COMPANY_ADMINISTRATOR = ['company_administrator' => true];

    private const RETENTION_DAYS = 30;

    /** O resumo sai a cada 15 minutos; uma hora sem envio aceito indica rotina parada. */
    private const SILENCE_MINUTES = 60;

    /** Registra o resultado de um envio. Uma falha ao registrar nunca interrompe o envio em si. */
    public function record(string $companyId, string $unitId, string $kind, bool $accepted, ?int $httpStatus = null, ?string $membershipId = null, ?array $content = null): void
    {
        try {
            DB::table('law_unit_deliveries')->insert([
                'id' => PrefixedUlid::make('LDV'), 'company_id' => $companyId, 'law_unit_id' => $unitId,
                'company_membership_id' => $membershipId, 'kind' => $kind, 'status' => $accepted ? 'aceito' : 'falhou',
                'reason' => $accepted ? null : ($httpStatus === null ? 'sem_resposta' : 'recusado'),
                'http_status' => $httpStatus,
                // Do resumo só se guarda o que o Law aceitou. A marca do administrador da empresa fica mesmo sem resposta: o Law
                // pode ter gravado o acesso antes de a resposta se perder, e é a marca que faz a retirada ser enviada depois.
                'content' => $content !== null && ($accepted || $kind === self::MEMBERSHIP) ? json_encode($content, JSON_UNESCAPED_UNICODE) : null,
                'attempted_at' => now(),
            ]);
        } catch (\Throwable $exception) {
            report($exception);
        }
    }

    /** Situação de cada unidade da empresa diante do Law, com os módulos contratados e os já recebidos. */
    public function unitsFor(string $companyId, array $contractedModules): array
    {
        return DB::table('law_units')->where('company_id', $companyId)->orderBy('name')->get()
            ->map(fn (object $unit): array => $this->unitPayload($unit, $contractedModules))->all();
    }

    public function unitPayload(object $unit, array $contractedModules): array
    {
        $linked = $unit->law_organization_id !== null && $unit->law_unit_id !== null;
        $summaries = fn () => DB::table('law_unit_deliveries')->where('law_unit_id', $unit->id)->where('kind', self::SUMMARY)->orderByDesc('id');
        $latest = $summaries()->first();
        $accepted = $summaries()->where('status', 'aceito')->first();
        $pendingPeople = $this->pendingPeople((string) $unit->id);

        $state = match (true) {
            ! $linked => 'sem_vinculo',
            $latest === null => 'sem_envio',
            $latest->status !== 'aceito', $pendingPeople > 0,
            Carbon::parse($latest->attempted_at)->lt(now()->subMinutes(self::SILENCE_MINUTES)) => 'desatualizada',
            default => 'atualizada',
        };

        return [
            'id' => (string) $unit->id,
            'name' => (string) $unit->name,
            'status' => (string) $unit->status,
            'time_zone' => (string) ($unit->time_zone ?: 'America/Bahia'),
            'state' => $state,
            'people' => DB::table('law_unit_memberships as lotacao')
                ->join('company_memberships as membership', 'membership.id', '=', 'lotacao.company_membership_id')
                ->where('lotacao.law_unit_id', $unit->id)->where('lotacao.status', 'ativo')->whereNull('lotacao.deleted_at')
                ->where('membership.status', 'ativo')->whereNull('membership.deleted_at')->count(),
            'pending_people' => $pendingPeople,
            'last_accepted_at' => $this->instant($accepted?->attempted_at),
            'modules' => $linked ? $this->compareModules($contractedModules, $accepted) : [],
            'deliveries' => DB::table('law_unit_deliveries')->where('law_unit_id', $unit->id)->orderByDesc('id')->limit(8)->get()
                ->map(fn (object $row): array => [
                    'id' => (string) $row->id, 'kind' => (string) $row->kind, 'status' => (string) $row->status,
                    'reason' => $row->reason, 'http_status' => $row->http_status === null ? null : (int) $row->http_status,
                    'attempted_at' => $this->instant($row->attempted_at),
                ])->all(),
        ];
    }

    /** Unidades ligadas ao Law, de empresas que ainda existem, por nome. */
    public function linkedUnits(): Collection
    {
        return DB::table('law_units as unit')->join('companies as company', 'company.id', '=', 'unit.company_id')->whereNull('company.deleted_at')
            ->whereNotNull('unit.law_organization_id')->whereNotNull('unit.law_unit_id')->orderBy('unit.name')->orderBy('unit.id')
            ->get(['unit.id', 'unit.name', 'unit.company_id', 'unit.law_organization_id', 'unit.law_unit_id', 'company.legal_name as company_name']);
    }

    /** @return list<string> unidades ligadas com o resumo ou a lotação de alguém parados */
    public function stoppedUnits(): array
    {
        return array_values(array_unique([...$this->stoppedSummaries(), ...$this->stoppedMemberships()]));
    }

    /**
     * Cada unidade parada, com o que não chegou ao Law, desde quando e até quando deveria ter chegado.
     *
     * @return Collection<int, array{id: string, name: string, company_id: string, company_name: string, problem: string, people: int, since: ?string, due_at: ?string, overdue: bool}>
     */
    public function stopped(): Collection
    {
        $summaries = $this->stoppedSummaries();
        $accepted = DB::table('law_unit_deliveries')->whereIn('law_unit_id', $summaries)->where('kind', self::SUMMARY)->where('status', 'aceito')->groupBy('law_unit_id')->selectRaw('law_unit_id, max(attempted_at) as at')->pluck('at', 'law_unit_id');
        $people = $this->peopleWaiting();

        return $this->linkedUnits()->whereIn('id', [...$summaries, ...$people->keys()])->map(function (object $unit) use ($summaries, $accepted, $people): array {
            $plan = in_array($unit->id, $summaries, true);
            $since = $plan ? $accepted->get($unit->id) : $people[$unit->id]->min();
            $due = $since === null ? null : Carbon::parse($since)->addMinutes($plan ? self::SILENCE_MINUTES : 0);

            return [
                'id' => (string) $unit->id, 'name' => (string) $unit->name, 'company_id' => (string) $unit->company_id, 'company_name' => (string) $unit->company_name,
                'problem' => $plan ? ($since === null ? 'nunca_enviada' : self::SUMMARY) : self::MEMBERSHIP, 'people' => $people->get($unit->id)?->count() ?? 0,
                'since' => $this->instant($since), 'due_at' => $due?->toIso8601String(), 'overdue' => $due === null || $due->isPast(),
            ];
        })->values();
    }

    /** Os dois envios ao Law no quadro de saúde: último aceito, falhas em 24 horas e as unidades que pararam. */
    public function health(): array
    {
        $linked = $this->linkedUnits();
        $failures = DB::table('law_unit_deliveries')->where('attempted_at', '>=', now()->subDay())->where('status', '!=', 'aceito')->groupBy('kind')->selectRaw('kind, count(*) as total')->pluck('total', 'kind');
        $service = function (string $kind, array $stopped) use ($linked, $failures): array {
            // O maior id de cada unidade é o envio mais recente; ler só esses evita varrer os 30 dias de histórico.
            $accepted = DB::table('law_unit_deliveries')->where('kind', $kind)->where('status', 'aceito')->groupBy('law_unit_id')->selectRaw('MAX(id) as id')->pluck('id');
            $units = $linked->whereIn('id', $stopped);

            return [
                'code' => "law_{$kind}",
                'state' => $linked->isEmpty() ? 'inativo' : ($units->isEmpty() ? 'normal' : 'atencao'),
                'last_success_at' => $this->instant(DB::table('law_unit_deliveries')->whereIn('id', $accepted)->max('attempted_at')),
                'failures' => (int) ($failures[$kind] ?? 0),
                'units' => ['total' => $units->count(), 'first' => $units->take(3)->map(fn (object $unit): array => ['id' => (string) $unit->id, 'name' => (string) $unit->name, 'company_id' => (string) $unit->company_id])->values()->all()],
            ];
        };

        return [$service(self::SUMMARY, $this->stoppedSummaries()), $service(self::MEMBERSHIP, $this->stoppedMemberships())];
    }

    /** Unidades ligadas cujo último resumo não foi aceito, ou que passaram do prazo sem envio. */
    private function stoppedSummaries(): array
    {
        $latest = DB::table('law_unit_deliveries')->where('kind', self::SUMMARY)->groupBy('law_unit_id')->selectRaw('MAX(id) as id')->pluck('id');
        $current = DB::table('law_unit_deliveries')->whereIn('id', $latest)->where('status', 'aceito')->where('attempted_at', '>=', now()->subMinutes(self::SILENCE_MINUTES))->pluck('law_unit_id');

        return $this->linkedUnits()->pluck('id')->diff($current)->values()->all();
    }

    private function stoppedMemberships(): array
    {
        return DB::table('law_unit_deliveries as delivery')->joinSub($this->latestByPerson(), 'latest', 'latest.id', '=', 'delivery.id')
            ->where('delivery.status', '!=', 'aceito')->distinct()->pluck('delivery.law_unit_id')->all();
    }

    /** @return Collection<string, Collection<string, string>> por unidade, desde quando a lotação de cada pessoa é recusada sem um aceite depois */
    private function peopleWaiting(): Collection
    {
        return $this->existingPeople()->whereIn('envio.law_unit_id', $this->stoppedMemberships())->orderBy('envio.id')
            ->get(['envio.law_unit_id', 'envio.company_membership_id', 'envio.status', 'envio.attempted_at'])->groupBy('law_unit_id')
            ->map(fn (Collection $unit): Collection => $unit->groupBy('company_membership_id')
                ->map(fn (Collection $person): ?string => $person->reduce(fn (?string $since, object $row): ?string => $row->status === 'aceito' ? null : ($since ?? $row->attempted_at)))
                ->filter());
    }

    /** Apaga envios vencidos, menos o último envio e o último resumo aceito de cada unidade e pessoa. */
    public function prune(): int
    {
        $summaries = DB::table('law_unit_deliveries')->where('kind', self::SUMMARY)->groupBy('law_unit_id')->selectRaw('MAX(id) as id')->pluck('id');
        $people = $this->latestByPerson()->pluck('id');
        // De quem administrou o setor só por administrar a empresa fica o último envio aceito ou marcado: é ele que diz, quando a pessoa
        // deixa de administrar, se ainda há um acesso a retirar no Law. Os demais envios de lotação seguem o prazo comum.
        $implicit = DB::table('law_unit_deliveries as envio')->where('envio.kind', self::MEMBERSHIP)
            ->where(fn (Builder $query) => $query->where('envio.status', 'aceito')->orWhereNotNull('envio.content'))
            ->whereExists(fn (Builder $query) => $query->from('law_unit_deliveries as marca')->whereColumn('marca.law_unit_id', 'envio.law_unit_id')
                ->whereColumn('marca.company_membership_id', 'envio.company_membership_id')->where('marca.kind', self::MEMBERSHIP)->whereNotNull('marca.content'))
            ->groupBy('envio.law_unit_id', 'envio.company_membership_id')->selectRaw('MAX(envio.id) as id')->pluck('id');
        $people = $people->merge($implicit);
        $accepted = DB::table('law_unit_deliveries')->where('kind', self::SUMMARY)->where('status', 'aceito')->groupBy('law_unit_id')->selectRaw('MAX(id) as id')->pluck('id');

        return DB::table('law_unit_deliveries')->where('attempted_at', '<', now()->subDays(self::RETENTION_DAYS))
            ->whereNotIn('id', $summaries->merge($accepted)->merge($people)->unique()->values())->delete();
    }

    /** Pessoas cuja última lotação enviada não foi aceita pelo Law. */
    private function pendingPeople(string $unitId): int
    {
        $latest = $this->latestByPerson()->where('envio.law_unit_id', $unitId);

        return DB::table('law_unit_deliveries as delivery')->joinSub($latest, 'latest', 'latest.id', '=', 'delivery.id')
            ->where('delivery.status', '!=', 'aceito')->count();
    }

    /** Último envio de cada lotação. */
    private function latestByPerson(): Builder
    {
        return $this->existingPeople()->groupBy('envio.law_unit_id', 'envio.company_membership_id')->selectRaw('MAX(envio.id) as id');
    }

    /**
     * Envios de lotação que ainda existe; a de uma pessoa já apagada do Cloud não tem mais como ser reenviada. Conta também
     * quem administra o setor só por administrar a empresa, sem lotação: o administrador ativo e quem já foi aceito assim no Law.
     */
    private function existingPeople(): Builder
    {
        return DB::table('law_unit_deliveries as envio')->where('envio.kind', self::MEMBERSHIP)
            ->where(fn (Builder $people) => $people
                ->whereExists(fn (Builder $query) => $query->from('law_unit_memberships as lotacao')
                    ->whereColumn('lotacao.law_unit_id', 'envio.law_unit_id')->whereColumn('lotacao.company_membership_id', 'envio.company_membership_id'))
                ->orWhereExists(fn (Builder $query) => $query->from('company_memberships as vinculo')->join('roles as papel', 'papel.id', '=', 'vinculo.role_id')
                    ->whereColumn('vinculo.id', 'envio.company_membership_id')->where('papel.code', 'admin')->where('vinculo.status', 'ativo')->whereNull('vinculo.deleted_at'))
                ->orWhereExists(fn (Builder $query) => $query->from('law_unit_deliveries as marca')->join('company_memberships as dono', 'dono.id', '=', 'marca.company_membership_id')
                    ->whereColumn('marca.law_unit_id', 'envio.law_unit_id')->whereColumn('marca.company_membership_id', 'envio.company_membership_id')
                    ->where('marca.kind', self::MEMBERSHIP)->whereNotNull('marca.content')));
    }

    /** Compara o contrato atual com o último resumo que o Law aceitou. */
    private function compareModules(array $contracted, ?object $accepted): array
    {
        $received = array_column(json_decode((string) ($accepted?->content ?? ''), true)['modules'] ?? [], null, 'code');
        $contracted = array_column($contracted, null, 'code');
        $modules = [];
        foreach ($contracted as $code => $module) {
            $same = isset($received[$code]) && ($received[$code]['status'] ?? null) === $module['status'];
            $modules[] = ['code' => (string) $code, 'name' => $module['name'], 'status' => $module['status'], 'state' => $same ? 'recebido' : 'aguardando'];
        }
        foreach (array_diff_key($received, $contracted) as $code => $module) {
            $modules[] = ['code' => (string) $code, 'name' => $module['name'], 'status' => $module['status'], 'state' => 'a_retirar'];
        }

        return $modules;
    }

    private function instant(?string $value): ?string
    {
        return $value === null ? null : Carbon::parse($value)->toIso8601String();
    }
}
