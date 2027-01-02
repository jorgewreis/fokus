<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawCreditSales;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Compra de créditos do WhatsApp pedida no Fokus Law, em Sistema, Assinatura, por credencial de serviço (Jorge, 02/01/2027).
 *
 * O Law informa quem pediu e a unidade; o Cloud confere de novo que a pessoa administra a empresa dona dela. O dinheiro é todo do Cloud.
 */
class LawServiceCreditController extends Controller
{
    private const PERSON_AND_UNIT = [
        'actor_subject' => ['required', 'string', 'max:64'],
        'organization_id' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]{0,63}$/'],
        'unit_id' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]{0,63}$/'],
    ];

    public function show(Request $request, LawCreditSales $sales): JsonResponse
    {
        [$unit] = $this->authorized($request->validate(self::PERSON_AND_UNIT), closing: true);

        return response()->json($sales->forUnit($unit));
    }

    public function buy(Request $request, LawCreditSales $sales): JsonResponse
    {
        $data = $request->validate([...self::PERSON_AND_UNIT, 'credits' => ['required', 'integer'], 'request_id' => ['required', 'uuid']]);
        [$unit, $user] = $this->authorized($data);

        return response()->json(['checkout_url' => $sales->buy($unit, (int) $data['credits'], strtolower($data['request_id']), $user, $request)]);
    }

    public function pack(Request $request, LawCreditSales $sales): JsonResponse
    {
        $data = $request->validate([...self::PERSON_AND_UNIT, 'credits' => ['present', 'nullable', 'integer']]);
        [$unit, $user] = $this->authorized($data, closing: $data['credits'] === null);
        $confirmed = $sales->choosePack($unit, $data['credits'] === null ? null : (int) $data['credits'], $user, $request);

        return response()->json(['confirmed' => $confirmed, 'sales' => $sales->forUnit($unit)]);
    }

    public function refund(Request $request, LawCreditSales $sales): JsonResponse
    {
        $data = $request->validate([...self::PERSON_AND_UNIT, 'order_id' => ['required', 'string', 'regex:/^LCO-[0-9A-HJKMNP-TV-Z]{26}$/']]);
        [$unit, $user] = $this->authorized($data, closing: true);
        $order = $sales->refund($unit, $data['order_id'], $user, $request);

        return response()->json([
            'result' => match ($order->status) {
                LawCreditSales::REFUNDED => 'refunded', LawCreditSales::PAID => 'nothing_left', default => 'in_progress'
            },
            'amount' => $order->refund_amount === null ? null : (float) $order->refund_amount, 'credits' => $order->revoked_credits === null ? null : (int) $order->revoked_credits,
            'sales' => $sales->forUnit($unit),
        ]);
    }

    /**
     * Quem devolve uma compra ou encerra o pacote também pode fazê-lo com a unidade já inativada.
     *
     * @return array{0: object, 1: object} A unidade e a pessoa.
     */
    private function authorized(array $data, bool $closing = false): array
    {
        $units = DB::table('law_units')->where('law_organization_id', $data['organization_id'])->where('law_unit_id', $data['unit_id'])->get();
        $active = $units->where('status', 'ativo');
        $known = $active->isEmpty() && $closing ? $units : $active;
        // Duas unidades do Cloud com a mesma ligação: não dá para saber de quem é o dinheiro.
        $unit = $known->count() === 1 ? $known->first() : null;
        abort_unless($unit, 404, 'Unidade não encontrada no Fokus Cloud.');
        $user = DB::table('company_memberships as membership')->join('users', 'users.id', '=', 'membership.user_id')->join('roles', 'roles.id', '=', 'membership.role_id')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->where('membership.company_id', $unit->company_id)->where('membership.user_id', $data['actor_subject'])->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->where('company.status', 'ativa')->whereNull('company.deleted_at')->where('users.status', 'ativa')->where('roles.code', 'admin')->select('users.id', 'users.email')->first();
        abort_unless($user, 403, 'Apenas o administrador da empresa no Fokus Cloud pode comprar créditos.');

        return [$unit, $user];
    }
}
