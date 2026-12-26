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
 * O administrador da empresa entra em todos os setores sem lotação própria: nos setores ligados ao Law onde ele não tem
 * lotação, segue como administrador da unidade (decisão do Jorge de 25/12/2026). Quem deixa de administrar a empresa é suspenso neles.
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

        $sent = $this->forCompanyAdministrator($membershipId, $cloudUnitId, $rows->pluck('cloud_unit_id')->all());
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

    /**
     * Vínculos a reenviar nos setores ligados ao Law (ou em um só): quem tem lotação, os administradores ativos da empresa e
     * quem já foi aceito no Law como administrador da empresa, para que a retirada de um ex-administrador seja repetida se o Law não a recebeu.
     *
     * @return list<string>
     */
    public function membershipsToProject(?string $cloudUnitId = null): array
    {
        $units = DB::table('law_units')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')
            ->when($cloudUnitId !== null, fn ($query) => $query->where('id', $cloudUnitId))->get(['id', 'company_id']);
        if ($units->isEmpty()) {
            return [];
        }
        $unitIds = $units->pluck('id')->all();
        $assigned = DB::table('law_unit_memberships')->whereIn('law_unit_id', $unitIds)->distinct()->pluck('company_membership_id');
        $administrators = DB::table('company_memberships as membership')->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->whereIn('membership.company_id', $units->pluck('company_id')->unique()->all())->where('role.code', 'admin')
            ->where('membership.status', 'ativo')->whereNull('membership.deleted_at')->pluck('membership.id');
        // Quem teve como último envio aceito a administração dada por administrar a empresa: ou ainda administra, ou a retirada
        // não chegou ao Law. Só vínculos que ainda existem: o de uma pessoa apagada do Cloud não tem mais como ser reenviado.
        $latest = DB::table('law_unit_deliveries as delivery')->join('company_memberships as membership', 'membership.id', '=', 'delivery.company_membership_id')
            ->whereIn('delivery.law_unit_id', $unitIds)->where('delivery.kind', LawUnitDeliveries::MEMBERSHIP)
            ->where(fn ($query) => $query->where('delivery.status', 'aceito')->orWhereNotNull('delivery.content'))
            ->groupBy('delivery.law_unit_id', 'delivery.company_membership_id')->selectRaw('MAX(delivery.id) as id')->pluck('id');
        $accepted = DB::table('law_unit_deliveries')->whereIn('id', $latest)->whereNotNull('content')->distinct()->pluck('company_membership_id');

        return $assigned->merge($administrators)->merge($accepted)->map(fn ($id): string => (string) $id)->unique()->sort()->values()->all();
    }

    /**
     * Setores ligados ao Law em que o vínculo não tem lotação: o administrador ativo da empresa segue como administrador da
     * unidade; quem já foi enviado assim e deixou de administrar (ou foi suspenso) segue suspenso. Os demais não são enviados.
     *
     * @param  list<string>  $unitsWithAssignment
     */
    private function forCompanyAdministrator(string $membershipId, ?string $cloudUnitId, array $unitsWithAssignment): int
    {
        $membership = DB::table('company_memberships as membership')
            ->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->where('membership.id', $membershipId)
            ->first(['membership.user_id', 'membership.company_id', 'membership.status', 'membership.deleted_at', 'role.code as role_code',
                'company.status as company_status', 'company.deleted_at as company_deleted_at']);
        if ($membership === null) {
            return 0;
        }
        $administers = $membership->role_code === 'admin' && $membership->status === 'ativo' && $membership->deleted_at === null
            && $membership->company_status === 'ativa' && $membership->company_deleted_at === null;
        $units = DB::table('law_units')->where('company_id', $membership->company_id)
            ->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')
            ->when($cloudUnitId !== null, fn ($query) => $query->where('id', $cloudUnitId))
            ->whereNotIn('id', $unitsWithAssignment)
            ->orderBy('id')->get(['id', 'status', 'law_organization_id', 'law_unit_id']);

        $sent = 0;
        foreach ($units as $unit) {
            $role = $administers && $unit->status === 'ativo' ? 'administrator' : null;
            // Sem perfil a enviar, só fala com o Law se o último envio aceito deste vínculo ao setor foi a administração dada por
            // este caminho (marcada no conteúdo do envio): é a retirada do acesso, repetida até o Law confirmar.
            if ($role === null) {
                // Conta também a administração enviada sem resposta: o Law pode tê-la gravado antes de a resposta se perder.
                $last = DB::table('law_unit_deliveries')->where('law_unit_id', $unit->id)->where('company_membership_id', $membershipId)
                    ->where('kind', LawUnitDeliveries::MEMBERSHIP)->where(fn ($query) => $query->where('status', 'aceito')->orWhereNotNull('content'))
                    ->orderByDesc('id')->value('content');
                if ($last === null) {
                    continue;
                }
            }
            [$accepted, $httpStatus] = $this->send((string) $membership->user_id, (string) $unit->law_organization_id, (string) $unit->law_unit_id, $role, null, null);
            $this->deliveries->record((string) $membership->company_id, (string) $unit->id, LawUnitDeliveries::MEMBERSHIP, $accepted, $httpStatus, $membershipId,
                $role !== null ? LawUnitDeliveries::COMPANY_ADMINISTRATOR : null);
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
