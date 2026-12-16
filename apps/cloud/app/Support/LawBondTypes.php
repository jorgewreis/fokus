<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * Tipos de vínculo da lotação no Law (REI-845, Decisão 3). A mesma lista está em packages/contracts (LAW_BOND_TYPES),
 * conferida por teste da law-api. Os temporários exigem data de término, a menos que o setor tenha mudado isso.
 */
final class LawBondTypes
{
    public const TYPES = ['effective', 'commissioned', 'intern', 'resident', 'seconded', 'volunteer', 'outsourced'];

    public const TEMPORARY = ['intern', 'resident', 'seconded', 'volunteer', 'outsourced'];

    public static function requiresValidity(string $companyId, string $unitId, ?string $bondType): bool
    {
        if ($bondType === null) {
            return false;
        }
        $override = DB::table('law_unit_bond_policies')->where('company_id', $companyId)->where('law_unit_id', $unitId)
            ->where('bond_type', $bondType)->value('requires_validity');

        return $override !== null ? (bool) $override : in_array($bondType, self::TEMPORARY, true);
    }
}
