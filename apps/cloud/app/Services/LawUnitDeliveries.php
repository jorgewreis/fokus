<?php

namespace App\Services;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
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
                'content' => $accepted && $content !== null ? json_encode($content, JSON_UNESCAPED_UNICODE) : null,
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

    /** Apaga envios vencidos, menos o último envio e o último resumo aceito de cada unidade e pessoa. */
    public function prune(): int
    {
        $summaries = DB::table('law_unit_deliveries')->where('kind', self::SUMMARY)->groupBy('law_unit_id')->selectRaw('MAX(id) as id')->pluck('id');
        $people = $this->latestByPerson()->pluck('id');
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

    /** Último envio de cada lotação que ainda existe; a de uma pessoa já apagada do Cloud não tem mais como ser reenviada. */
    private function latestByPerson(): Builder
    {
        return DB::table('law_unit_deliveries as envio')->where('envio.kind', self::MEMBERSHIP)
            ->whereExists(fn (Builder $query) => $query->from('law_unit_memberships as lotacao')
                ->whereColumn('lotacao.law_unit_id', 'envio.law_unit_id')->whereColumn('lotacao.company_membership_id', 'envio.company_membership_id'))
            ->groupBy('envio.law_unit_id', 'envio.company_membership_id')->selectRaw('MAX(envio.id) as id');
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
