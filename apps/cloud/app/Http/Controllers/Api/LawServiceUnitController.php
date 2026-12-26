<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawUnitSummaryProjection;
use App\Support\LawUnitInstitution;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Dados institucionais do setor alterados pelo Fokus Law, por credencial de serviço.
 *
 * O Law informa quem pediu (actor_subject) e o Cloud confere de novo, com a mesma regra do portal: só o administrador da
 * empresa dona do setor. O Cloud continua dono do dado; o resumo atualizado volta ao Law no mesmo pedido.
 */
class LawServiceUnitController extends Controller
{
    public function update(Request $request, LawUnitSummaryProjection $projection): JsonResponse
    {
        $data = $request->validate([
            'actor_subject' => ['required', 'string', 'max:64'],
            'organization_id' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]{0,63}$/'],
            'unit_id' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]{0,63}$/'],
        ] + LawUnitInstitution::rules());
        $values = LawUnitInstitution::values($data);
        abort_if($values === [], 422, 'Nenhum dado foi informado.');

        $unit = DB::table('law_units')->where('law_organization_id', $data['organization_id'])
            ->where('law_unit_id', $data['unit_id'])->where('status', 'ativo')->first(['id', 'company_id']);
        abort_unless($unit, 404, 'Setor não encontrado.');
        $isAdmin = DB::table('company_memberships as membership')
            ->join('users', 'users.id', '=', 'membership.user_id')
            ->join('roles', 'roles.id', '=', 'membership.role_id')
            ->where('membership.company_id', $unit->company_id)->where('membership.user_id', $data['actor_subject'])
            ->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->where('users.status', 'ativa')->where('roles.code', 'admin')->exists();
        abort_unless($isAdmin, 403, 'Somente o administrador da empresa no Fokus Cloud pode alterar estes dados.');

        DB::table('law_units')->where('id', $unit->id)->update([...$values, 'updated_at' => now()]);

        return response()->json(['projected' => $projection->forUnit((string) $unit->company_id, (string) $unit->id)]);
    }
}
