<?php

namespace App\Services;

use App\Mail\FokusLawSystemMail;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/**
 * Revisão semestral de acessos (REI-845, E4, Decisões 5 e 6). A rotina diária abre, no primeiro dia em que roda em
 * cada semestre, uma campanha por setor com um item por lotação ativa e prazo de 15 dias. Quem administra o setor
 * confirma, altera o perfil ou revoga cada acesso; perfis elevados não revisam o próprio. Vencido o prazo, a campanha
 * escala para a administração da empresa e os acessos pendentes ficam como estão.
 */
final class LawAccessReviews
{
    public const DUE_DAYS = 15;

    /** Perfis que não podem revisar o próprio acesso. */
    public const ELEVATED_ROLES = ['unit_admin', 'chief_clerk'];

    public const DECISIONS = ['confirmar', 'alterar', 'revogar'];

    public function __construct(private readonly LawAuthorizationService $authorization, private readonly LawUnitProjection $projection) {}

    public static function periodOf(CarbonImmutable $day): string
    {
        return $day->year.'-S'.($day->month <= 6 ? 1 : 2);
    }

    /** @return array{opened: int, escalated: int} */
    public function run(CarbonImmutable $today): array
    {
        $period = self::periodOf($today);
        $opened = 0;
        $units = DB::table('law_units')->where('status', 'ativo')->get(['id', 'company_id']);
        foreach ($units as $unit) {
            $opened += $this->open((string) $unit->company_id, (string) $unit->id, $period, $today) ? 1 : 0;
        }

        $escalated = 0;
        $late = DB::table('law_access_reviews')->where('status', 'aberta')->where('due_on', '<', $today->toDateString())->get();
        foreach ($late as $review) {
            $this->escalate($review);
            $escalated++;
        }

        return ['opened' => $opened, 'escalated' => $escalated];
    }

    private function open(string $companyId, string $unitId, string $period, CarbonImmutable $today): bool
    {
        if (DB::table('law_access_reviews')->where('company_id', $companyId)->where('law_unit_id', $unitId)->where('period', $period)->exists()) {
            return false;
        }
        $members = DB::table('law_unit_memberships as lum')
            ->join('law_access_roles as role', 'role.id', '=', 'lum.law_access_role_id')
            ->where('lum.company_id', $companyId)->where('lum.law_unit_id', $unitId)
            ->where('lum.status', 'ativo')->whereNull('lum.deleted_at')
            ->get(['lum.id', 'lum.company_membership_id', 'role.code as role_code']);
        if ($members->isEmpty()) {
            return false;
        }
        $reviewId = PrefixedUlid::make('LAR');
        DB::transaction(function () use ($reviewId, $companyId, $unitId, $period, $today, $members): void {
            DB::table('law_access_reviews')->insert([
                'id' => $reviewId, 'company_id' => $companyId, 'law_unit_id' => $unitId, 'period' => $period, 'status' => 'aberta',
                'due_on' => $today->addDays(self::DUE_DAYS)->toDateString(), 'created_at' => now(), 'updated_at' => now(),
            ]);
            foreach ($members as $member) {
                DB::table('law_access_review_items')->insert([
                    'id' => PrefixedUlid::make('LRI'), 'review_id' => $reviewId, 'law_unit_membership_id' => $member->id,
                    'company_membership_id' => $member->company_membership_id, 'role_code' => $member->role_code,
                    'elevated' => in_array($member->role_code, self::ELEVATED_ROLES, true), 'created_at' => now(), 'updated_at' => now(),
                ]);
            }
            app(AuditRecorder::class)->company($companyId, null, 'law_access_review', $reviewId, 'create', null,
                ['period' => $period, 'items' => $members->count(), 'law_unit_id' => $unitId], reason: 'Revisão semestral de acessos.', actorType: 'system', channel: 'scheduler');
        });

        return true;
    }

    private function escalate(object $review): void
    {
        $pending = DB::table('law_access_review_items')->where('review_id', $review->id)->whereNull('decision')->count();
        DB::table('law_access_reviews')->where('id', $review->id)->update(['status' => 'escalada', 'escalated_at' => now(), 'updated_at' => now()]);
        app(AuditRecorder::class)->company((string) $review->company_id, null, 'law_access_review', (string) $review->id, 'escalate',
            ['status' => 'aberta'], ['status' => 'escalada', 'pending' => $pending],
            reason: 'Prazo da revisão vencido: acessos pendentes mantidos e administração da empresa avisada.', actorType: 'system', channel: 'scheduler');
        $admins = DB::table('company_memberships as membership')->join('roles', 'roles.id', '=', 'membership.role_id')
            ->join('users', 'users.id', '=', 'membership.user_id')->where('membership.company_id', $review->company_id)
            ->where('roles.code', 'admin')->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->pluck('users.email')->filter()->values()->all();
        if ($admins === []) {
            return;
        }
        $unitName = (string) DB::table('law_units')->where('id', $review->law_unit_id)->value('name');
        Mail::to($admins)->send(new FokusLawSystemMail(
            subjectLine: 'Fokus Law: revisão de acessos atrasada',
            title: 'Revisão de acessos atrasada',
            intro: "A revisão semestral de acessos do setor {$unitName} passou do prazo com {$pending} acesso(s) sem decisão. Os acessos pendentes continuam como estão até alguém revisá-los.",
            preheader: 'A revisão semestral de acessos passou do prazo.',
            details: [['label' => 'SETOR', 'value' => $unitName], ['label' => 'PENDENTES', 'value' => (string) $pending]],
        ));
    }

    /** Registra a decisão de um item. `alterar` exige o perfil novo; `revogar` suspende a lotação. */
    public function decide(Request $request, object $review, object $item, string $decision, ?string $roleId, ?string $note): void
    {
        abort_unless(in_array($decision, self::DECISIONS, true), 422, 'Decisão inválida.');
        abort_if($review->status === 'concluida', 422, 'Esta revisão já foi concluída.');
        $subjectUserId = DB::table('company_memberships')->where('id', $item->company_membership_id)->value('user_id');
        $companyId = (string) $review->company_id;
        $unitId = (string) $review->law_unit_id;

        DB::transaction(function () use ($request, $review, $item, $decision, $roleId, $note, $companyId, $unitId, $subjectUserId): void {
            $lockedItem = DB::table('law_access_review_items')->where('id', $item->id)->lockForUpdate()->first();
            abort_unless($lockedItem, 404, 'Item de revisão não encontrado.');
            abort_if($lockedItem->decision !== null, 409, 'Este acesso já foi revisado.');
            $membership = DB::table('law_unit_memberships')->where('id', $lockedItem->law_unit_membership_id)->lockForUpdate()->first();
            abort_unless($membership, 404, 'Lotação não encontrada.');
            $currentRole = (string) DB::table('law_access_roles')->where('id', $membership->law_access_role_id)->value('code');
            $currentlyElevated = in_array($currentRole, self::ELEVATED_ROLES, true);
            abort_if(($lockedItem->elevated || $currentlyElevated) && $subjectUserId === $request->user()->id, 403, 'Perfis elevados não revisam o próprio acesso. Peça a outra pessoa da administração.');
            $changes = null;
            if ($decision === 'revogar' && $membership->status === 'ativo') {
                abort_if($this->authorization->isLastUnitAdmin($membership, $unitId, $companyId), 422, 'O setor precisa manter ao menos um administrador ativo.');
                $changes = ['status' => 'suspenso', 'suspended_at' => now(), 'suspended_reason' => 'revisao_de_acesso'];
            }
            if ($decision === 'alterar') {
                $role = DB::table('law_access_roles')->where('id', $roleId)->where('company_id', $companyId)->where('law_unit_id', $unitId)->first();
                abort_unless($role, 422, 'Selecione o perfil novo.');
                abort_unless($this->authorization->actorMayAssignRole($request, $role, $unitId), 403, 'Você não pode atribuir esse perfil neste setor.');
                if ($role->code !== 'unit_admin') {
                    abort_if($this->authorization->isLastUnitAdmin($membership, $unitId, $companyId), 422, 'O setor precisa manter ao menos um administrador ativo.');
                }
                $changes = ['law_access_role_id' => $role->id];
            }
            if ($changes !== null) {
                DB::table('law_unit_memberships')->where('id', $membership->id)
                    ->update([...$changes, 'version' => $membership->version + 1, 'updated_by' => $request->user()->id, 'updated_at' => now()]);
            }
            DB::table('law_access_review_items')->where('id', $item->id)->update([
                'decision' => $decision, 'decided_by' => $request->user()->id, 'decided_at' => now(),
                'note' => $note !== null ? mb_substr(trim($note), 0, 500) : null, 'updated_at' => now(),
            ]);
            app(AuditRecorder::class)->company($companyId, $request->user()->id, 'law_access_review_item', (string) $item->id, 'update',
                ['decision' => null, 'status' => $membership->status, 'role_id' => $membership->law_access_role_id],
                ['decision' => $decision, 'status' => $changes['status'] ?? $membership->status, 'role_id' => $changes['law_access_role_id'] ?? $membership->law_access_role_id],
                reason: $note !== null && trim($note) !== '' ? trim($note) : 'Revisão semestral de acessos.', request: $request);
            if (! DB::table('law_access_review_items')->where('review_id', $review->id)->whereNull('decision')->exists()) {
                DB::table('law_access_reviews')->where('id', $review->id)->update(['status' => 'concluida', 'closed_at' => now(), 'updated_at' => now()]);
            }
        });
        if ($decision !== 'confirmar') {
            $this->projection->forMembership((string) $item->company_membership_id);
        }
    }
}
