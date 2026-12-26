<?php

namespace App\Console\Commands;

use App\Services\LawUnitProjection;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Reenvia ao Fokus Law a lotação e o papel dos vínculos em setores ligados ao Law (REI-791).
 *
 * Serve para recuperar projeções que o Law não recebeu: indisponibilidade no aceite do convite ou a janela
 * de uma publicação em que só um dos lados estava com o protocolo de assinatura novo. O Law grava de forma
 * idempotente, então repetir o envio não altera o resultado.
 */
class ProjectLawMemberships extends Command
{
    protected $signature = 'law:project-memberships {membership? : Id do vínculo (company_memberships.id); sem ele, todos os vínculos ligados ao Law}';

    protected $description = 'Reenvia ao Fokus Law a lotação e o papel dos vínculos em setores ligados.';

    public function handle(LawUnitProjection $projection): int
    {
        $membership = $this->argument('membership');
        $ids = $membership !== null ? [(string) $membership] : DB::table('law_unit_memberships as lum')
            ->join('law_units as unit', 'unit.id', '=', 'lum.law_unit_id')
            ->whereNotNull('unit.law_unit_id')
            ->whereNotNull('unit.law_organization_id')
            ->distinct()
            ->orderBy('lum.company_membership_id')
            ->pluck('lum.company_membership_id')
            ->map(fn ($id): string => (string) $id)
            // Administradores de empresa com setor ligado ao Law entram sem lotação própria.
            ->merge(DB::table('company_memberships as membership')->join('roles as role', 'role.id', '=', 'membership.role_id')
                ->where('role.code', 'admin')->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
                ->whereExists(fn ($query) => $query->from('law_units as unit')->whereColumn('unit.company_id', 'membership.company_id')
                    ->whereNotNull('unit.law_unit_id')->whereNotNull('unit.law_organization_id'))
                ->orderBy('membership.id')->pluck('membership.id')->map(fn ($id): string => (string) $id))
            ->unique()->values()
            ->all();

        $sent = 0;
        foreach ($ids as $id) {
            $sent += $projection->forMembership($id);
        }
        $this->info('Lotações aceitas pelo Law: '.$sent.' (vínculos consultados: '.count($ids).').');

        return self::SUCCESS;
    }
}
