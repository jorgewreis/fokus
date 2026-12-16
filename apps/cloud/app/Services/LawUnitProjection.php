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

    /** Projeta todas as lotações do vínculo que possuem setor ligado ao Law. Retorna quantas foram enviadas. */
    public function forMembership(string $membershipId): int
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
            ->get([
                'membership.user_id as subject', 'unit.law_organization_id', 'unit.law_unit_id',
                'role.code as role_code', 'lum.status as status',
                'membership.status as membership_status', 'membership.deleted_at as membership_deleted_at',
            ]);

        $sent = 0;
        foreach ($rows as $row) {
            $active = $row->status === 'ativo' && $row->membership_status === 'ativo' && $row->membership_deleted_at === null;
            $roleCode = $active ? (self::ROLE_MAP[$row->role_code] ?? null) : null;
            if ($this->send((string) $row->subject, (string) $row->law_organization_id, (string) $row->law_unit_id, $roleCode)) {
                $sent++;
            }
        }

        return $sent;
    }

    private function send(string $subject, string $organizationId, string $unitId, ?string $roleCode): bool
    {
        $settings = config('services.law_api');
        $issuer = (string) $settings['issuer'];
        $headers = LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, [$issuer, $subject, $organizationId, $unitId, $roleCode ?? '-']);

        // O aceite do convite não deve falhar por indisponibilidade do Law: a projeção é refeita por php artisan law:project-memberships.
        try {
            $response = Http::timeout(5)->acceptJson()
                ->withHeaders($headers)
                ->post(rtrim((string) $settings['url'], '/').self::PATH, [
                    'issuer' => $issuer, 'subject' => $subject, 'organization_id' => $organizationId,
                    'unit_id' => $unitId, 'role_code' => $roleCode,
                ]);
        } catch (ConnectionException $exception) {
            Log::error('Projeção de lotação no Law não concluída: Law inacessível.', ['unit_id' => $unitId, 'error' => $exception->getMessage()]);

            return false;
        }

        if (! $response->successful()) {
            Log::error('Projeção de lotação no Law não concluída.', ['status' => $response->status(), 'unit_id' => $unitId]);

            return false;
        }

        return true;
    }
}
