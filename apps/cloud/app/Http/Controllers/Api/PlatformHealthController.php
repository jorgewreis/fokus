<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawUnitConsultations;
use App\Services\LawUnitDeliveries;
use App\Services\LawUnitResend;
use App\Services\LawUnitSummaryProjection;
use App\Services\PlatformAudit;
use App\Services\PlatformHealth;
use Illuminate\Http\Request;

/** Página Saúde: a situação gravada no Cloud, a resposta do Law na hora e o reenvio de todas as unidades. */
class PlatformHealthController extends Controller
{
    public function index(Request $request, PlatformHealth $health)
    {
        return response()->json([...$health->overview(), 'can_resend' => $request->user()->hasPermission('platform.companies.manage')]);
    }

    /** Separada da situação geral para a página não esperar o Law. */
    public function law(LawUnitDeliveries $deliveries, LawUnitConsultations $consultations)
    {
        $linked = $deliveries->linkedUnits();
        if ($linked->isEmpty()) {
            return response()->json(['state' => 'sem_unidade', 'worker_enabled' => null, 'total' => 0, 'units' => []]);
        }
        $asked = $linked->sortBy(fn (object $unit): string => $this->lawCode($unit))->take(LawUnitConsultations::MAX_UNITS);
        $answer = $consultations->forUnits($asked->map($this->lawCode(...))->values()->all());
        $units = $asked->filter(fn (object $unit): bool => isset($answer['units'][$this->lawCode($unit)]))
            ->map(fn (object $unit): array => [
                'id' => (string) $unit->id, 'name' => (string) $unit->name, 'company_id' => (string) $unit->company_id, 'company_name' => (string) $unit->company_name,
                ...$answer['units'][$this->lawCode($unit)],
            ])->sortBy([['failed', 'desc'], ['waiting', 'desc'], ['name', 'asc']])->values()->all();

        return response()->json(['state' => $answer['state'], 'worker_enabled' => $answer['worker_enabled'], 'total' => $linked->count(), 'units' => $units]);
    }

    /** Reenvia ao Law todas as unidades ligadas, começando pelas que pararam, até o prazo da requisição. */
    public function resend(Request $request, LawUnitDeliveries $deliveries, LawUnitSummaryProjection $summary, LawUnitResend $resend, PlatformAudit $audit)
    {
        $units = $deliveries->linkedUnits();
        abort_if($units->isEmpty(), 422, 'Nenhuma unidade está ligada ao Fokus Law.');
        abort_unless($summary->enabled(), 503, 'O envio ao Fokus Law não está configurado neste ambiente.');

        $stopped = array_flip($deliveries->stoppedUnits());
        $deadline = microtime(true) + LawUnitResend::SECONDS;
        $result = ['accepted' => 0, 'refused' => 0, 'remaining' => 0];
        foreach ($units->sortBy(fn (object $unit): int => isset($stopped[$unit->id]) ? 0 : 1) as $unit) {
            $outcome = microtime(true) > $deadline ? 'remaining' : ($resend->send((string) $unit->company_id, (string) $unit->id, $deadline) ? 'accepted' : 'refused');
            $result[$outcome]++;
        }
        $audit->record($request->user()->id, 'backoffice.law_units_resent', metadata: $result, request: $request);

        return response()->json($result);
    }

    private function lawCode(object $unit): string
    {
        return $unit->law_organization_id.'/'.$unit->law_unit_id;
    }
}
