<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\PrefixedUlid;
use App\Services\UsageIngestionCredentials;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class UsageSnapshotController extends Controller
{
    public const MAX_METRICS = 32;

    public function store(Request $request, UsageIngestionCredentials $credentials)
    {
        $credential = $credentials->authenticate($request->header('X-Fokus-Usage-Key'), $request->header('X-Fokus-Usage-Secret'));
        abort_unless($credential, 401, 'Integração de uso não autenticada.');
        $counter = ['required', 'integer', 'min:0', 'max:4294967295'];
        $data = $request->validate([
            'company_id' => ['required', 'string', 'size:30'], 'product_code' => ['required', 'in:law,lead'],
            'reported_on' => ['required', 'date_format:Y-m-d'], 'active_users' => $counter, 'licensed_seats' => $counter,
            'used_seats' => $counter, 'key_records' => ['required', 'integer', 'min:0'], 'last_activity_at' => ['nullable', 'date'],
            'metrics' => ['nullable', 'array', 'max:'.self::MAX_METRICS, $this->aggregateMetrics(...)],
        ]);
        abort_if($data['used_seats'] > $data['licensed_seats'], 422, 'Assentos usados não podem exceder os licenciados.');
        $reason = $credentials->denialReason($credential, $data['product_code'], $data['company_id']);
        if ($reason !== null) {
            $credentials->recordDenial($credential, $data['product_code'], $data['company_id'], $reason, $request);
            abort(403, 'Credencial sem autorização para esta empresa ou produto.');
        }
        $values = [
            'active_users' => $data['active_users'], 'licensed_seats' => $data['licensed_seats'], 'used_seats' => $data['used_seats'],
            'key_records' => $data['key_records'], 'last_activity_at' => $data['last_activity_at'] ?? null,
            'metrics' => isset($data['metrics']) ? json_encode($data['metrics']) : null, 'credential_id' => $credential->id, 'updated_at' => now(),
        ];
        DB::table('usage_snapshots')->upsert(
            [['id' => PrefixedUlid::make('USG'), 'company_id' => $data['company_id'], 'product_id' => $credential->product_id,
                'reported_on' => $data['reported_on'], ...$values, 'created_at' => now()]],
            ['company_id', 'product_id', 'reported_on'],
            array_keys($values),
        );
        $credentials->markUsed($credential->id);

        return response()->json(['message' => 'Uso consolidado.'], 201);
    }

    /** Métricas agregadas: chave curta em snake_case e valor numérico ou booleano. */
    private function aggregateMetrics(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_array($value) || array_is_list($value) && $value !== []) {
            $fail('As métricas devem ser um objeto de pares nome e valor.');

            return;
        }
        foreach ($value as $key => $metric) {
            if (! is_string($key) || ! preg_match('/^[a-z][a-z0-9_]{0,63}$/', $key)) {
                $fail('Nome de métrica inválido: use até 64 letras minúsculas, números e sublinhado.');

                return;
            }
            if (! is_int($metric) && ! is_float($metric) && ! is_bool($metric)) {
                $fail('Cada métrica deve ser um número ou um valor verdadeiro ou falso.');

                return;
            }
        }
    }
}
