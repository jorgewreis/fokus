<?php

namespace App\Services;

use App\Support\LawInternalSignature;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/** Unidades ativas do Fokus Law, pelo nome, e a ligação de uma unidade do Cloud a uma delas. */
final class LawUnitDirectory
{
    public const PATH = '/internal/unit-directory';

    /**
     * @return array{state: string, units: list<array{id: string, name: string, organization: string, people: int}>}
     */
    public function all(): array
    {
        $settings = config('services.law_api');
        if (empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            return ['state' => 'sem_configuracao', 'units' => []];
        }
        $issuer = (string) $settings['issuer'];
        try {
            $response = Http::timeout(5)->acceptJson()->withHeaders(LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, [$issuer]))
                ->post(rtrim((string) $settings['url'], '/').self::PATH, ['issuer' => $issuer]);
        } catch (ConnectionException $exception) {
            Log::warning('Unidades do Law não consultadas: Law inacessível.', ['error' => $exception->getMessage()]);

            return ['state' => 'sem_resposta', 'units' => []];
        }
        if (! $response->successful() || ! is_array($response->json('units'))) {
            Log::warning('Consulta das unidades recusada pelo Law.', ['status' => $response->status()]);

            return ['state' => 'recusado', 'units' => []];
        }

        return ['state' => 'normal', 'units' => array_map(fn (array $unit): array => [
            'id' => (string) $unit['unit'], 'name' => (string) $unit['name'], 'organization' => (string) $unit['organization'], 'people' => (int) $unit['people'],
        ], array_values($response->json('units')))];
    }

    /** Só as unidades do Law que nenhuma unidade do Cloud usa, e quantas já estão em uso. */
    public function free(): array
    {
        ['state' => $state, 'units' => $units] = $this->all();
        $taken = DB::table('law_units')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->get(['law_organization_id', 'law_unit_id'])
            ->mapWithKeys(fn (object $unit): array => ["{$unit->law_organization_id}/{$unit->law_unit_id}" => true]);
        $free = array_values(array_filter($units, fn (array $unit): bool => ! $taken->has($unit['id'])));

        return ['state' => $state, 'linked' => count($units) - count($free), 'units' => $free];
    }

    /** Uma unidade do Law serve a uma só do Cloud, e uma ligação feita não é trocada por aqui. */
    public function link(string $unit, string $lawUnit): void
    {
        [$organization, $code] = explode('/', $lawUnit, 2);
        DB::transaction(function () use ($unit, $organization, $code): void {
            // Uma leitura só, com bloqueio, para dois pedidos ao mesmo tempo não ligarem a mesma unidade do Law.
            $rows = DB::table('law_units')->where('id', $unit)
                ->orWhere(fn ($query) => $query->where('law_organization_id', $organization)->where('law_unit_id', $code))
                ->orderBy('id')->lockForUpdate()->get(['id', 'law_unit_id']);
            abort_if($rows->firstWhere('id', $unit)?->law_unit_id !== null, 409, 'Esta unidade já está ligada ao Law.');
            abort_if($rows->contains(fn (object $row): bool => $row->id !== $unit), 409, 'Esta unidade do Law já está ligada a outra unidade do Cloud.');
            DB::table('law_units')->where('id', $unit)->update(['law_organization_id' => $organization, 'law_unit_id' => $code, 'updated_at' => now()]);
        }, 3);
    }
}
