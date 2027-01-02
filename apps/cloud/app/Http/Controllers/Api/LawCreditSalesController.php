<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawCreditSales;
use Illuminate\Http\Request;

/** Assinatura no portal: compra, pacote mensal e devolução de créditos do WhatsApp. Só o administrador da empresa. */
class LawCreditSalesController extends Controller
{
    public function show(Request $request, LawCreditSales $sales)
    {
        return response()->json($sales->forCompany($this->company($request)));
    }

    public function buy(Request $request, LawCreditSales $sales)
    {
        $company = $this->company($request);
        $data = $request->validate(['unit_id' => ['required', 'string', 'max:30'], 'credits' => ['required', 'integer'], 'request_id' => ['required', 'uuid']]);

        return response()->json(['checkout_url' => $sales->buy($company, $data['unit_id'], (int) $data['credits'], strtolower($data['request_id']), $request->user(), $request)], 201);
    }

    public function pack(Request $request, LawCreditSales $sales)
    {
        $company = $this->company($request);
        $data = $request->validate(['unit_id' => ['required', 'string', 'max:30'], 'credits' => ['present', 'nullable', 'integer']]);
        $confirmed = $sales->choosePack($company, $data['unit_id'], $data['credits'] === null ? null : (int) $data['credits'], $request->user(), $request);

        return response()->json(['message' => match (true) {
            $data['credits'] !== null => 'Pacote mensal contratado. O valor entra na próxima fatura, e os créditos chegam quando ela for paga.',
            $confirmed => 'Pacote mensal encerrado. A próxima fatura já vem sem ele, e os créditos recebidos continuam valendo.',
            default => 'Pacote mensal encerrado. A retirada do valor da fatura será confirmada pelo Mercado Pago em alguns minutos.',
        }]);
    }

    public function refund(Request $request, string $order, LawCreditSales $sales)
    {
        $result = $sales->refund($this->company($request), $order, $request->user(), $request);

        return response()->json(['message' => match ($result->status) {
            LawCreditSales::REFUNDED => 'Devolvemos R$ '.number_format((float) $result->refund_amount, 2, ',', '.').', o valor de '.number_format((int) $result->revoked_credits, 0, ',', '.').' créditos não usados.',
            LawCreditSales::PAID => 'Todos os créditos desta compra já foram usados. Não há valor a devolver.',
            default => 'Devolução registrada. Os créditos que sobraram saem do saldo, e o valor volta pelo Mercado Pago em alguns minutos.',
        }]);
    }

    private function company(Request $request): string
    {
        abort_unless($request->attributes->get('active_membership')->role === 'admin', 403, 'Apenas o administrador da empresa pode comprar créditos.');

        return (string) $request->attributes->get('active_company_id');
    }
}
