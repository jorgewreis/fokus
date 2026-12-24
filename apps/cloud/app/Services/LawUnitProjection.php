<?php

namespace App\Services;

use App\Support\LawInternalSignature;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Projeta no Fokus Law a lotação de um vínculo aceito no Cloud, chamando o endpoint interno do law-api.
 * Perfis não listados em ROLE_MAP, ou vínculos com acesso não ativo (inclusive vínculo da empresa removido ou suspenso), são projetados como suspensos.
 * Desde a REI-845 a projeção leva o tipo de vínculo e a data de término; o Law corta o acesso no fim desse dia.
 */
final class LawUnitProjection
{
    /** Caminho da rota na law-api, também assinado. */
    public const PATH = '/internal/unit-projections';

    /** Mapa decidido pela chefia do projeto em 06/12/2026: somente leitura não recebe acesso ao Law. */
    public const ROLE_MAP = [
        'unit_admin' => 'administrator',
        'chief_clerk' => 'lead',
        'operator' => 'server',
    ];

    public function __construct(private readonly LawUnitDeliveries $deliveries) {}

    /** Projeta as lotações do vínculo em setores ligados ao Law, ou só a do setor informado. Retorna quantas foram enviadas. */
    public function forMembership(string $membershipId, ?string $cloudUnitId = null): int
    {
        $settings = config('services.law_api');
        if (empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            Log::warning('Projeção de lotação no Law desativada: configuração ausente.');

            return 0;
        }

        $rows = DB::table('law_unit_memberships as lum')
            ->join('law_units as unit', function ($join): void {
                $join->on('unit.id', '=', 'lum.law_unit_id')->on('unit.company_id', '=', 'lum.company_id');
            })
            ->join('law_access_roles as role', 'role.id', '=', 'lum.law_access_role_id')
            ->join('company_memberships as membership', 'membership.id', '=', 'lum.company_membership_id')
            ->where('lum.company_membership_id', $membershipId)
            ->whereNotNull('unit.law_unit_id')
            ->whereNotNull('unit.law_organization_id')
            ->when($cloudUnitId !== null, fn ($query) => $query->where('unit.id', $cloudUnitId))
            ->get([
                'membership.user_id as subject', 'unit.law_organization_id', 'unit.law_unit_id',
                'role.code as role_code', 'lum.status as status', 'lum.id as id', 'lum.company_id as company_id',
                'lum.law_unit_id as cloud_unit_id', 'lum.company_membership_id as company_membership_id',
                'lum.law_access_role_id as law_access_role_id', 'lum.deleted_at as deleted_at', 'lum.bond_type as bond_type',
                'lum.valid_until as valid_until',
                'membership.status as membership_status', 'membership.deleted_at as membership_deleted_at',
            ]);

        $sent = 0;
        foreach ($rows as $row) {
            $active = $row->status === 'ativo' && $row->membership_status === 'ativo' && $row->membership_deleted_at === null;
            $roleCode = $active ? (self::ROLE_MAP[$row->role_code] ?? null) : null;
            // MySQL e SQLite devolvem a data em formatos diferentes; o Law espera AAAA-MM-DD.
            $row->valid_until = $row->valid_until !== null ? substr((string) $row->valid_until, 0, 10) : null;
            // O último administrador ativo vai sem data de término, para o Law não cortar o acesso (LawAccessLifecycle).
            $membership = (object) ['id' => $row->id, 'status' => $row->status, 'deleted_at' => $row->deleted_at, 'company_membership_id' => $row->company_membership_id,
                'law_access_role_id' => $row->law_access_role_id, 'valid_until' => $row->valid_until, 'law_unit_id' => $row->cloud_unit_id, 'company_id' => $row->company_id];
            $validUntil = $active && app(LawAccessLifecycle::class)->protectedFromExpiry($membership) ? null : $row->valid_until;
            [$accepted, $httpStatus] = $this->send((string) $row->subject, (string) $row->law_organization_id, (string) $row->law_unit_id, $roleCode, $row->bond_type, $validUntil);
            $this->deliveries->record((string) $row->company_id, (string) $row->cloud_unit_id, LawUnitDeliveries::MEMBERSHIP, $accepted, $httpStatus, $membershipId);
            if ($accepted) {
                $sent++;
            }
        }

        return $sent;
    }

    /** @return array{bool, ?int} aceito pelo Law e o código HTTP, nulo quando não houve resposta */
    private function send(string $subject, string $organizationId, string $unitId, ?string $roleCode, ?string $bondType, ?string $validUntil): array
    {
        $settings = config('services.law_api');
        $issuer = (string) $settings['issuer'];
        $headers = LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH,
            [$issuer, $subject, $organizationId, $unitId, $roleCode ?? '-', $bondType ?? '-', $validUntil ?? '-']);

        // O aceite do convite não deve falhar por indisponibilidade do Law: a projeção é refeita por php artisan law:project-memberships.
        try {
            $response = Http::timeout(5)->acceptJson()
                ->withHeaders($headers)
                ->post(rtrim((string) $settings['url'], '/').self::PATH, [
                    'issuer' => $issuer, 'subject' => $subject, 'organization_id' => $organizationId,
                    'unit_id' => $unitId, 'role_code' => $roleCode, 'bond_type' => $bondType, 'valid_until' => $validUntil,
                ]);
        } catch (ConnectionException $exception) {
            Log::error('Projeção de lotação no Law não concluída: Law inacessível.', ['unit_id' => $unitId, 'error' => $exception->getMessage()]);

            return [false, null];
        }

        if (! $response->successful()) {
            Log::error('Projeção de lotação no Law não concluída.', ['status' => $response->status(), 'unit_id' => $unitId]);

            return [false, $response->status()];
        }

        return [true, $response->status()];
    }
}
