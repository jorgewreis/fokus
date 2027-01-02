<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawCreditSales;
use App\Services\LawMessageCredits;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Aba Unidades da empresa: saldo de créditos do WhatsApp no Law, cortesias da equipe e compras do cliente. */
class LawMessageCreditController extends Controller
{
    public function show(Request $request, string $company, string $unit, LawMessageCredits $credits)
    {
        $entity = $this->unit($company, $unit);

        return response()->json([...$credits->forUnit($entity), 'sales' => $this->sales($request, $entity)]);
    }

    public function store(Request $request, string $company, string $unit, LawMessageCredits $credits)
    {
        $entity = $this->unit($company, $unit);
        $data = $request->validate([
            'request_id' => ['required', 'uuid'],
            'amount' => ['required', 'integer', 'min:1', 'max:'.LawMessageCredits::MAX_COURTESY],
            'reason' => ['required', 'string', 'min:5', 'max:300'],
        ], [
            'amount.*' => 'Informe uma quantidade de 1 a '.number_format(LawMessageCredits::MAX_COURTESY, 0, ',', '.').' créditos.',
            'reason.*' => 'Escreva o motivo, com 5 a 300 caracteres.',
        ]);
        abort_if($entity->status !== 'ativo', 422, 'Reative a unidade antes de conceder créditos.');

        $granted = $credits->grant($entity, ['request_id' => $data['request_id'], 'amount' => (int) $data['amount'], 'reason' => trim($data['reason'])], $request->user(), $request);

        return response()->json([...$granted, 'sales' => $this->sales($request, $entity)]);
    }

    /** Valores pagos pelo cliente: só para quem vê pagamentos. Nulo para os demais. */
    private function sales(Request $request, object $unit): ?array
    {
        return $request->user()->hasPermission('platform.payments.view') ? app(LawCreditSales::class)->forBackoffice($unit->id) : null;
    }

    private function unit(string $company, string $unit): object
    {
        $entity = DB::table('law_units as unit')->join('companies as company', 'company.id', '=', 'unit.company_id')->whereNull('company.deleted_at')
            ->where('unit.id', $unit)->where('unit.company_id', $company)->select('unit.*')->first();
        abort_unless($entity, 404, 'Unidade não encontrada nesta empresa.');
        abort_if($entity->law_organization_id === null || $entity->law_unit_id === null, 422, 'Esta unidade ainda não está ligada ao Fokus Law.');

        return $entity;
    }
}
