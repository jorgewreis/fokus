<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawDatajudSearch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Consulta ao DataJud pedida pelo Fokus Law, por credencial de serviço.
 *
 * A chave do CNJ fica só no Cloud. O Law envia o tribunal da unidade e o número de um processo sem sigilo, regra que ele confere antes de pedir,
 * e recebe o registro público. Nada é gravado aqui.
 */
class LawServiceDatajudController extends Controller
{
    public function search(Request $request, LawDatajudSearch $datajud): JsonResponse
    {
        $data = $request->validate(['process_number' => ['required', 'string', 'regex:/^\d{20}$/'], 'court' => ['nullable', 'string', 'max:160']]);
        $result = $datajud->search($data['process_number'], $data['court'] ?? null);

        return $result['status'] === 200
            ? response()->json(['hits' => ['hits' => $result['hits']]])
            : response()->json(['message' => 'O DataJud não respondeu à consulta.'], $result['status']);
    }
}
