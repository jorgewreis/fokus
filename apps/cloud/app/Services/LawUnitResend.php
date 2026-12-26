<?php

namespace App\Services;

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
        // Além de quem tem lotação no setor, os administradores da empresa e quem teve o acesso retirado sem o Law confirmar.
        $people = $this->people->membershipsToProject($unitId);
        foreach ($people as $membership) {
            if (microtime(true) > $deadline) {
                return false;
            }
            $accepted = $this->people->forMembership((string) $membership, $unitId) > 0 && $accepted;
        }

        return $accepted;
    }
}
