<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawAuthorizationService;
use App\Services\LawUnitSummaryProjection;
use App\Services\PrefixedUlid;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class LawUnitController extends Controller
{
    public function index(Request $request, LawAuthorizationService $authorization)
    {
        $companyId = (string) $request->attributes->get('active_company_id');
        $isAdmin = $authorization->isCompanyAdmin($request);
        $units = $authorization->accessibleUnits($request);

        $activeUnitId = DB::table('law_user_active_units')
            ->where('user_id', $request->user()->id)->where('company_id', $companyId)
            ->value('law_unit_id');
        $activeUnit = $activeUnitId
            ? $units->first(fn ($unit) => $unit->id === $activeUnitId && $unit->status === 'ativo')
            : null;
        if (! $activeUnit) {
            $activeUnitId = null;
            $activeUnits = $units->where('status', 'ativo');
            if ($activeUnits->count() === 1) {
                $activeUnit = $activeUnits->first();
                $activeUnitId = $activeUnit->id;
                DB::table('law_user_active_units')->updateOrInsert(
                    ['user_id' => $request->user()->id, 'company_id' => $companyId],
                    ['law_unit_id' => $activeUnitId, 'created_at' => now(), 'updated_at' => now()],
                );
            }
        }

        return response()->json([
            'units' => $units->map(fn ($unit): array => [
                'id' => (string) $unit->id,
                'name' => (string) $unit->name,
                'status' => (string) $unit->status,
                'time_zone' => (string) ($unit->time_zone ?: 'America/Bahia'),
            ])->values(),
            'active_unit_id' => $activeUnitId ? (string) $activeUnitId : null,
            'active_unit' => $activeUnit ? ['id' => (string) $activeUnit->id, 'name' => (string) $activeUnit->name] : null,
        ]);
    }

    public function store(Request $request, LawAuthorizationService $authorization)
    {
        $companyId = (string) $request->attributes->get('active_company_id');
        $this->authorizeManagement($request);
        $data = $request->validate(['name' => ['required', 'string', 'min:2', 'max:100']]);
        $name = trim($data['name']);
        abort_if(mb_strlen($name) < 2, 422, 'Informe um nome de setor com pelo menos 2 caracteres.');
        abort_if($this->nameExists($companyId, $name), 409, 'Já existe um setor com esse nome nesta empresa.');

        $id = PrefixedUlid::make('LUN');
        DB::transaction(function () use ($companyId, $name, $request, $id, $authorization): void {
            DB::table('law_units')->insert([
                'id' => $id,
                'company_id' => $companyId,
                'name' => $name,
                'status' => 'ativo',
                'time_zone' => 'America/Bahia',
                'created_by' => $request->user()->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $authorization->provisionUnitRoles($companyId, $id, $request->user()->id);
        });

        return response()->json(['id' => $id, 'name' => $name, 'status' => 'ativo'], 201);
    }

    public function update(Request $request, string $unitId, LawUnitSummaryProjection $projection)
    {
        $companyId = (string) $request->attributes->get('active_company_id');
        $this->authorizeManagement($request);
        $unit = DB::table('law_units')->where('id', $unitId)->where('company_id', $companyId)->first();
        abort_unless($unit, 404, 'Setor não encontrado.');
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'min:2', 'max:100'],
            'status' => ['sometimes', Rule::in(['ativo', 'inativo'])],
            // Identidade institucional (REI-836), projetada ao Law no resumo da unidade.
            'court_name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'comarca' => ['sometimes', 'nullable', 'string', 'max:120'],
            'court_division' => ['sometimes', 'nullable', 'string', 'max:160'],
            'cnj_organ_code' => ['sometimes', 'nullable', 'string', 'regex:/^\d{1,16}$/'],
            'logo_url' => ['sometimes', 'nullable', 'string', 'max:500', 'url:https'],
            'institutional_email' => ['sometimes', 'nullable', 'string', 'max:200', 'email'],
            'time_zone' => ['sometimes', 'required', 'string', 'max:64', function (string $attribute, mixed $value, \Closure $fail): void {
                $zones = \DateTimeZone::listIdentifiers(\DateTimeZone::ALL_WITH_BC);
                if ($value !== 'UTC' && ! in_array($value, $zones, true)) {
                    $fail('Selecione um fuso horário IANA válido.');
                }
            }],
        ]);
        $institution = [];
        foreach (self::INSTITUTION_FIELDS as $field) {
            if (array_key_exists($field, $data)) {
                $value = is_string($data[$field]) ? trim($data[$field]) : null;
                $institution[$field] = $value === '' ? null : $value;
            }
        }
        $name = isset($data['name']) ? trim($data['name']) : $unit->name;
        abort_if(mb_strlen($name) < 2, 422, 'Informe um nome de setor com pelo menos 2 caracteres.');
        abort_if($this->nameExists($companyId, $name, $unitId), 409, 'Já existe um setor com esse nome nesta empresa.');
        $status = $data['status'] ?? $unit->status;

        $timeZone = $data['time_zone'] ?? $unit->time_zone ?? 'America/Bahia';
        DB::transaction(function () use ($unitId, $companyId, $name, $status, $institution, $timeZone): void {
            DB::table('law_units')->where('id', $unitId)->where('company_id', $companyId)->update([...$institution, 'name' => $name, 'status' => $status, 'time_zone' => $timeZone, 'updated_at' => now()]);
            if ($status !== 'ativo') {
                DB::table('law_user_active_units')->where('company_id', $companyId)->where('law_unit_id', $unitId)->delete();
            }
        });
        if (array_key_exists('time_zone', $data)) {
            $projection->forUnit($companyId, $unitId);
        }

        return response()->json([...$institution, 'id' => $unitId, 'name' => $name, 'status' => $status, 'time_zone' => $timeZone]);
    }

    /** Campos da identidade institucional do setor (REI-836). */
    private const INSTITUTION_FIELDS = ['court_name', 'comarca', 'court_division', 'cnj_organ_code', 'logo_url', 'institutional_email'];

    public function select(Request $request, LawAuthorizationService $authorization)
    {
        $companyId = (string) $request->attributes->get('active_company_id');
        $data = $request->validate(['unit_id' => ['required', 'string', 'max:30']]);
        $unit = DB::table('law_units')->where('id', $data['unit_id'])->where('company_id', $companyId)->where('status', 'ativo')->first();
        abort_unless($unit, 422, 'Selecione um setor ativo da empresa.');
        if (! $authorization->isCompanyAdmin($request)) {
            abort_unless(DB::table('law_unit_memberships')->where('company_id', $companyId)->where('law_unit_id', $unit->id)
                ->where('company_membership_id', $request->attributes->get('active_membership')->id)->where('status', 'ativo')->whereNull('deleted_at')->exists(),
                403, 'Você não tem acesso a este setor.');
        }

        DB::table('law_user_active_units')->updateOrInsert(
            ['user_id' => $request->user()->id, 'company_id' => $companyId],
            ['law_unit_id' => $unit->id, 'created_at' => now(), 'updated_at' => now()],
        );

        return response()->json(['active_unit_id' => (string) $unit->id]);
    }

    private function authorizeManagement(Request $request): void
    {
        abort_unless($request->attributes->get('active_membership')->role === 'admin', 403, 'Somente o administrador da empresa pode gerenciar os setores.');
    }

    private function nameExists(string $companyId, string $name, ?string $exceptId = null): bool
    {
        return DB::table('law_units')->where('company_id', $companyId)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
            ->when($exceptId, fn ($query) => $query->where('id', '!=', $exceptId))
            ->exists();
    }
}
