<?php

namespace App\Services;

use App\Mail\FokusLawSystemMail;
use App\Support\LawBondTypes;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Validade do acesso ao Law (REI-845, E1). O Cloud decide; o Law aplica (corta o acesso no fim do último dia, no fuso
 * da unidade) e recebe a data pela projeção da lotação.
 *
 * A rotina horária suspende as lotações vencidas e registra a suspensão. Ela nunca suspende o último administrador
 * ativo do setor: mantém o acesso, avisa o administrador da empresa uma vez por dia e projeta a lotação sem data de
 * término, para o Law também não cortar. Quando outro administrador aparece, a próxima execução suspende normalmente.
 */
final class LawAccessLifecycle
{
    public const EXPIRED_REASON = 'validade_vencida';

    public function __construct(private readonly LawAuthorizationService $authorization, private readonly LawUnitProjection $projection)
    {
    }

    /**
     * Dia civil de comparação. O padrão é o fuso mais a oeste do país, para que o último dia já tenha terminado em
     * qualquer unidade quando o Cloud suspende. O corte exato no fuso de cada unidade é feito pelo Law.
     */
    public function today(): string
    {
        return CarbonImmutable::now((string) config('services.law_api.expiry_time_zone', 'America/Rio_Branco'))->toDateString();
    }

    /** Recusa tipo desconhecido, data no passado e vínculo que exige data sem ela. */
    public function assertValid(string $companyId, string $unitId, ?string $bondType, ?string $validUntil): void
    {
        abort_if($bondType !== null && ! in_array($bondType, LawBondTypes::TYPES, true), 422, 'Tipo de vínculo inválido.');
        abort_if($validUntil !== null && $validUntil <= $this->today(), 422, 'A data de término do acesso precisa ser futura.');
        abort_if($validUntil === null && LawBondTypes::requiresValidity($companyId, $unitId, $bondType), 422, 'Este tipo de vínculo exige data de término do acesso.');
    }

    /** O último administrador ativo do setor não tem data de término no Law (ver a classe). */
    public function protectedFromExpiry(object $membership): bool
    {
        return $membership->valid_until !== null
            && $this->authorization->isLastUnitAdmin($membership, (string) $membership->law_unit_id, (string) $membership->company_id);
    }

    /** @return array{suspended: int, kept: int, reprojected: int} */
    public function run(): array
    {
        $today = $this->today();
        $result = ['suspended' => 0, 'kept' => 0, 'reprojected' => 0];
        $expired = DB::table('law_unit_memberships')->where('status', 'ativo')->whereNull('deleted_at')
            ->whereNotNull('valid_until')->where('valid_until', '<', $today)->orderBy('id')->get();
        foreach ($expired as $membership) {
            if ($this->protectedFromExpiry($membership)) {
                $this->escalate($membership, $today);
                $this->projection->forMembership((string) $membership->company_membership_id);
                $result['kept']++;

                continue;
            }
            $updated = DB::table('law_unit_memberships')->where('id', $membership->id)->where('version', $membership->version)->update([
                'status' => 'suspenso', 'suspended_at' => now(), 'suspended_reason' => self::EXPIRED_REASON,
                'version' => $membership->version + 1, 'updated_at' => now(),
            ]);
            if (! $updated) {
                continue;
            }
            app(AuditRecorder::class)->company((string) $membership->company_id, null, 'law_unit_membership', (string) $membership->id, 'suspend',
                ['status' => 'ativo', 'valid_until' => (string) $membership->valid_until],
                ['status' => 'suspenso', 'valid_until' => (string) $membership->valid_until, 'law_unit_id' => (string) $membership->law_unit_id],
                reason: 'Validade do acesso vencida.', actorType: 'system', channel: 'scheduler');
            $this->projection->forMembership((string) $membership->company_membership_id);
            $result['suspended']++;
        }

        // Quem vence hoje ou amanhã é projetado de novo: protege o último administrador antes do corte no Law e devolve a
        // data a quem deixou de ser o último.
        $soon = DB::table('law_unit_memberships')->where('status', 'ativo')->whereNull('deleted_at')
            ->whereBetween('valid_until', [$today, CarbonImmutable::parse($today)->addDay()->toDateString()])
            ->distinct()->pluck('company_membership_id');
        foreach ($soon as $membershipId) {
            $result['reprojected'] += $this->projection->forMembership((string) $membershipId) > 0 ? 1 : 0;
        }

        return $result;
    }

    private function escalate(object $membership, string $today): void
    {
        if ((string) $membership->expiry_escalated_on === $today) {
            return;
        }
        DB::table('law_unit_memberships')->where('id', $membership->id)->update(['expiry_escalated_on' => $today]);
        app(AuditRecorder::class)->company((string) $membership->company_id, null, 'law_unit_membership', (string) $membership->id, 'expiry_kept',
            ['status' => 'ativo', 'valid_until' => (string) $membership->valid_until], ['status' => 'ativo', 'law_unit_id' => (string) $membership->law_unit_id],
            reason: 'Último administrador ativo do setor: acesso mantido e administração da empresa avisada.', actorType: 'system', channel: 'scheduler');

        $unitName = (string) DB::table('law_units')->where('id', $membership->law_unit_id)->value('name');
        $admins = DB::table('company_memberships as membership')
            ->join('roles', 'roles.id', '=', 'membership.role_id')
            ->join('users', 'users.id', '=', 'membership.user_id')
            ->where('membership.company_id', $membership->company_id)->where('roles.code', 'admin')
            ->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->pluck('users.email')->filter()->values()->all();
        if ($admins === []) {
            Log::warning('Último administrador do setor com acesso vencido e sem administrador da empresa para avisar.', ['law_unit_id' => $membership->law_unit_id]);

            return;
        }
        $date = CarbonImmutable::parse((string) $membership->valid_until)->format('d/m/Y');
        Mail::to($admins)->send(new FokusLawSystemMail(
            subjectLine: 'Fokus Law: setor sem outro administrador',
            title: 'Acesso de administração vencido',
            intro: "O acesso do último administrador ativo do setor {$unitName} venceu em {$date}. Para o setor não ficar sem administração, o acesso foi mantido. Renove a data de término ou indique outro administrador no portal.",
            preheader: 'O acesso do último administrador do setor venceu e foi mantido.',
            details: [['label' => 'SETOR', 'value' => $unitName], ['label' => 'VENCIMENTO', 'value' => $date]],
        ));
    }
}
