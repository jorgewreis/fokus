<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/** Reenvio manual ao Fokus Law do resumo e das lotações de uma unidade. O Law grava de forma idempotente. */
final class LawUnitResend
{
    /** Cada envio espera até 5 segundos; o prazo evita prender a tela quando o Law fica lento no meio. */
    public const SECONDS = 20;

    public function __construct(private readonly LawUnitSummaryProjection $summary, private readonly LawUnitProjection $people) {}

    /** Verdadeiro só quando o Law aceitou o resumo e todas as lotações antes do prazo. */
    public function send(string $companyId, string $unitId, float $deadline): bool
    {
        if (! $this->summary->forUnit($companyId, $unitId)) {
            return false;
        }
        $accepted = true;
        // Além de quem tem lotação no setor, os administradores da empresa, que entram nele sem lotação própria.
        $administrators = DB::table('company_memberships as membership')->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->where('membership.company_id', $companyId)->where('role.code', 'admin')->where('membership.status', 'ativo')
            ->whereNull('membership.deleted_at')->pluck('membership.id');
        $people = DB::table('law_unit_memberships')->where('law_unit_id', $unitId)->distinct()->pluck('company_membership_id')
            ->merge($administrators)->unique()->values();
        foreach ($people as $membership) {
            if (microtime(true) > $deadline) {
                return false;
            }
            $accepted = $this->people->forMembership((string) $membership, $unitId) > 0 && $accepted;
        }

        return $accepted;
    }
}
