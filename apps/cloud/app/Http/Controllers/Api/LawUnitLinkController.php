<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawUnitDeliveries;
use App\Services\LawUnitDirectory;
use App\Services\LawUnitResend;
use App\Services\LawUnitSummaryProjection;
use App\Services\PlatformAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Aba Unidades da empresa: escolher a unidade do Law que corresponde a uma do Cloud e ligar as duas. */
class LawUnitLinkController extends Controller
{
    public function show(string $company, string $unit, LawUnitDirectory $directory)
    {
        $this->unit($company, $unit);

        return response()->json($directory->free());
    }

    public function store(Request $request, string $company, string $unit, LawUnitDirectory $directory, LawUnitResend $resend, LawUnitDeliveries $deliveries, LawUnitSummaryProjection $summary, PlatformAudit $audit)
    {
        $entity = $this->unit($company, $unit);
        $chosen = $request->validate(['law_unit' => ['required', 'string', 'max:129']], ['law_unit.*' => 'Escolha a unidade do Law.'])['law_unit'];
        abort_if($entity->status !== 'ativo', 422, 'Reative a unidade antes de ligá-la ao Law.');

        // A lista é pedida de novo: a unidade escolhida pode ter sido desativada no Law depois de aparecer na tela.
        ['state' => $state, 'units' => $units] = $directory->all();
        abort_if($state !== 'normal', 503, match ($state) {
            'sem_configuracao' => 'O envio ao Fokus Law não está configurado neste ambiente.',
            'recusado' => 'O Law recusou a consulta das unidades. Nada foi alterado.',
            default => 'O Law não respondeu. Nada foi alterado; tente de novo em alguns minutos.',
        });
        $lawUnit = collect($units)->firstWhere('id', $chosen);
        abort_unless($lawUnit, 422, 'O Law não tem mais esta unidade ativa. Escolha outra.');

        $directory->link($unit, $chosen);
        // Registrada antes do envio: a ligação vale mesmo se o Law recusar os primeiros dados.
        $audit->record($request->user()->id, 'backoffice.law_unit_linked', 'law_unit', $unit, $company, metadata: ['law_unit' => $chosen, 'law_unit_name' => $lawUnit['name']], request: $request);
        $accepted = $resend->send($company, $unit, microtime(true) + LawUnitResend::SECONDS);

        return response()->json(['accepted' => $accepted, 'unit' => $deliveries->unitPayload($this->unit($company, $unit), $summary->subscription($company)['modules'])]);
    }

    private function unit(string $company, string $unit): object
    {
        $entity = DB::table('law_units as unit')->join('companies as company', 'company.id', '=', 'unit.company_id')->whereNull('company.deleted_at')
            ->where('unit.id', $unit)->where('unit.company_id', $company)->select('unit.*')->first();
        abort_unless($entity, 404, 'Unidade não encontrada nesta empresa.');

        return $entity;
    }
}
