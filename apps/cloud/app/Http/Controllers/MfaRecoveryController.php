<?php

namespace App\Http\Controllers;

use App\Models\PlatformAdmin;
use App\Models\User;
use App\Services\PlatformAudit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

/**
 * Recuperação do segundo fator (TOTP) do Fokus Cloud.
 *
 * O usuário pede a recuperação com a senha. A aprovação pode ser feita por:
 * - administrador da empresa à qual o solicitante pertence (portal do cliente); ou
 * - administrador da plataforma, autenticado pela própria identidade interna
 *   (rota de backoffice), nunca por sessão de suporte que personifique o cliente.
 *
 * Em ambos os casos a aprovação revoga o TOTP anterior e os códigos de recuperação
 * ainda não usados, e o pedido expira após o prazo registrado.
 */
class MfaRecoveryController extends Controller
{
    public const DEADLINE_DAYS = 7;

    public function request(Request $request): RedirectResponse
    {
        /** @var User $user */
        $user = $request->user();

        $data = $request->validate(['password' => ['required', 'string']]);
        if (! Hash::check($data['password'], (string) $user->password)) {
            throw ValidationException::withMessages(['password' => 'Senha incorreta.']);
        }

        $membership = $this->activeMembership((string) $user->id);
        abort_unless($membership, 422, 'Nenhuma empresa ativa vinculada a esta conta.');

        // A verificação de pedido pendente e a inserção ocorrem sob trava na linha do usuário,
        // para que submissões simultâneas não criem dois pedidos aprováveis separadamente.
        $requestId = DB::transaction(function () use ($user, $membership): ?int {
            DB::table('users')->where('id', $user->id)->lockForUpdate()->first();

            $pending = DB::table('oidc_mfa_recovery_requests')
                ->where('user_id', $user->id)
                ->where('status', 'pending')
                ->where('deadline_at', '>', now())
                ->exists();
            if ($pending) {
                return null;
            }

            return DB::table('oidc_mfa_recovery_requests')->insertGetId([
                'user_id' => $user->id,
                'company_id' => $membership->company_id,
                'status' => 'pending',
                'requested_at' => now(),
                'deadline_at' => now()->addDays(self::DEADLINE_DAYS),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });

        if ($requestId === null) {
            return back()->with('status', 'Já existe um pedido de recuperação em andamento.');
        }

        app(PlatformAudit::class)->record(
            null,
            'customer.mfa_recovery_requested',
            'mfa_recovery_request',
            (string) $requestId,
            companyId: (string) $membership->company_id,
            metadata: ['factor' => 'totp', 'deadline_days' => self::DEADLINE_DAYS],
            request: $request,
            actorType: 'customer',
            channel: 'http',
            originContext: 'conta/mfa/recuperacao',
        );

        return back()->with('status', 'Pedido de recuperação registrado. Um administrador da empresa ou da plataforma precisa aprovar.');
    }

    /** Aprovação pelo administrador da empresa do solicitante (portal do cliente). */
    public function approve(Request $request, int $recovery): RedirectResponse
    {
        /** @var User $admin */
        $admin = $request->user();

        // Uma sessão de suporte personifica o cliente pelo guard web; ela não pode aprovar
        // em nome da empresa. A aprovação pela plataforma usa a identidade interna e não é afetada.
        abort_if($request->session()->has('support_session_id'), 403, 'Ação indisponível durante acesso de suporte.');

        [, $outcome] = $this->decide($request, $recovery, function (object $pedido) use ($admin): ?string {
            abort_if($pedido->user_id === $admin->id, 403, 'Não é permitido aprovar o próprio pedido.');
            abort_unless($this->isCompanyAdmin((string) $admin->id, (string) $pedido->company_id), 403,
                'Somente o administrador da empresa pode aprovar a recuperação.');

            return (string) $admin->id;
        }, ['decided_by_user_id' => (string) $admin->id], 'portal/mfa-recuperacao/aprovar');

        return back()->with('status', $outcome);
    }

    /** Aprovação pelo administrador da plataforma, autenticado pela própria identidade interna. */
    public function approveAsPlatform(Request $request, int $recovery): JsonResponse
    {
        /** @var PlatformAdmin $platformAdmin */
        $platformAdmin = $request->user();
        $data = $request->validate(['identity_check' => ['required', 'string', 'min:10', 'max:500']]);

        [$approved, $outcome] = $this->decide($request, $recovery, fn (object $pedido): ?string => null,
            ['decided_by_platform_admin_id' => (string) $platformAdmin->id], 'backoffice/mfa-recuperacao/aprovar',
            (string) $platformAdmin->id, $data['identity_check']);

        return response()->json(['message' => $outcome], $approved ? 200 : 409);
    }

    /** Pedidos que ainda podem ser decididos, do prazo mais próximo ao mais distante. */
    public function pendingForPlatform(Request $request): JsonResponse
    {
        app(PlatformAudit::class)->record((string) $request->user()->id, 'backoffice.mfa_recoveries_viewed', request: $request);

        return response()->json(['data' => DB::table('oidc_mfa_recovery_requests as recovery')
            ->join('users as user', 'user.id', '=', 'recovery.user_id')
            ->join('companies as company', 'company.id', '=', 'recovery.company_id')
            ->where('recovery.status', 'pending')->where('recovery.deadline_at', '>', now())
            ->orderBy('recovery.deadline_at')->orderBy('recovery.id')->limit(100)
            ->get(['recovery.id', 'recovery.requested_at', 'recovery.deadline_at', 'user.name', 'user.email', 'company.id as company_id', 'company.legal_name'])
            ->map(fn (object $row): array => [
                'id' => (int) $row->id, 'person' => ['name' => $row->name, 'email' => $row->email], 'company' => ['id' => $row->company_id, 'name' => $row->legal_name],
                'requested_at' => Carbon::parse($row->requested_at, 'UTC')->toIso8601String(), 'deadline_at' => Carbon::parse($row->deadline_at, 'UTC')->toIso8601String(),
            ])]);
    }

    /** Recusa pela plataforma: o segundo fator continua como está e a pessoa pode fazer outro pedido. */
    public function refuseAsPlatform(Request $request, int $recovery): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'min:10', 'max:500']]);
        $adminId = (string) $request->user()->id;

        DB::transaction(function () use ($request, $recovery, $data, $adminId): void {
            $companyId = DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)->value('company_id');
            // Condicionada ao pedido pendente, como a aprovação: só uma das duas decisões vale.
            $refused = DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)->where('status', 'pending')
                ->update(['status' => 'refused', 'decided_by_platform_admin_id' => $adminId, 'decided_at' => now(), 'updated_at' => now()]);
            abort_unless($refused === 1, 404, 'Este pedido já foi decidido ou não existe.');
            app(PlatformAudit::class)->record($adminId, 'customer.mfa_recovery_refused', 'mfa_recovery_request', (string) $recovery, companyId: (string) $companyId,
                reason: $data['reason'], metadata: ['factor' => 'totp', 'status' => 'refused', 'decided_by' => 'platform'], request: $request);
        });

        return response()->json(['message' => 'Pedido recusado. O segundo fator da pessoa continua como estava.']);
    }

    /**
     * Fluxo comum de decisão. O callback $authorize valida a autoridade do decisor e
     * retorna o identificador de auditoria do administrador de plataforma, se houver.
     *
     * @return array{bool, string} se a recuperação foi aprovada e o texto para quem decidiu
     */
    private function decide(Request $request, int $recovery, \Closure $authorize, array $decidedBy, string $origin, ?string $platformAdminId = null, ?string $reason = null): array
    {
        $pedido = DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)->first();
        abort_unless($pedido && $pedido->status === 'pending', 404);

        if (now()->greaterThan($pedido->deadline_at)) {
            DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)
                ->update(['status' => 'expired', 'updated_at' => now()]);

            return [false, 'O prazo deste pedido expirou.'];
        }

        $authorize($pedido);

        // O solicitante precisa continuar vinculado à empresa do pedido; se foi removido ou
        // suspenso durante o prazo, o pedido é cancelado sem redefinir o fator dele.
        if (! $this->hasActiveMembership((string) $pedido->user_id, (string) $pedido->company_id)) {
            DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)
                ->update(['status' => 'cancelled', 'updated_at' => now()]);

            return [false, 'O solicitante não possui mais vínculo ativo com esta empresa. O pedido foi cancelado.'];
        }

        $claimed = DB::transaction(function () use ($recovery, $pedido, $decidedBy, $request, $platformAdminId, $origin, $reason): bool {
            // A transição é condicionada ao status pendente: duas aprovações concorrentes não
            // podem ambas redefinir o fator; a segunda encontra zero linhas e nada é alterado.
            $affected = DB::table('oidc_mfa_recovery_requests')
                ->where('id', $recovery)
                ->where('status', 'pending')
                ->update(array_merge([
                    'status' => 'approved',
                    'decided_at' => now(),
                    'updated_at' => now(),
                ], $decidedBy));
            if ($affected !== 1) {
                return false;
            }

            DB::table('users')->where('id', $pedido->user_id)->update([
                'oidc_totp_secret' => null,
                'oidc_totp_enabled_at' => null,
                'oidc_totp_last_counter' => null,
            ]);

            DB::table('oidc_recovery_codes')
                ->where('user_id', $pedido->user_id)
                ->whereNull('used_at')
                ->update(['used_at' => now(), 'updated_at' => now()]);

            app(PlatformAudit::class)->record(
                $platformAdminId,
                'customer.mfa_recovery_approved',
                'mfa_recovery_request',
                (string) $recovery,
                companyId: (string) $pedido->company_id,
                reason: $reason,
                metadata: ['factor' => 'totp', 'status' => 'approved', 'decided_by' => $platformAdminId ? 'platform' : 'company_admin'],
                request: $request,
                actorType: $platformAdminId ? 'platform' : 'customer',
                channel: 'http',
                originContext: $origin,
            );

            return true;
        });

        if (! $claimed) {
            return [false, 'Este pedido já foi decidido por outro administrador.'];
        }

        return [true, 'Recuperação aprovada. O usuário deverá cadastrar um novo fator no próximo acesso.'];
    }

    private function activeMembership(string $userId): ?object
    {
        return DB::table('company_memberships as membership')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->where('membership.user_id', $userId)
            ->where('membership.status', 'ativo')
            ->whereNull('membership.deleted_at')
            ->where('company.status', 'ativa')
            ->whereNull('company.deleted_at')
            ->select('membership.company_id')
            ->first();
    }

    private function hasActiveMembership(string $userId, string $companyId): bool
    {
        return DB::table('company_memberships as membership')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->where('membership.user_id', $userId)
            ->where('membership.company_id', $companyId)
            ->where('membership.status', 'ativo')
            ->whereNull('membership.deleted_at')
            ->where('company.status', 'ativa')
            ->whereNull('company.deleted_at')
            ->exists();
    }

    private function isCompanyAdmin(string $userId, string $companyId): bool
    {
        return DB::table('company_memberships as membership')
            ->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->where('membership.user_id', $userId)
            ->where('membership.company_id', $companyId)
            ->where('membership.status', 'ativo')
            ->whereNull('membership.deleted_at')
            ->where('role.code', 'admin')
            ->exists();
    }
}
