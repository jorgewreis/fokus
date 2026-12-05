<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\PlatformAudit;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

/**
 * Recuperação do segundo fator (TOTP) do Fokus Cloud.
 *
 * O usuário pede a recuperação com a senha; somente um administrador da
 * empresa à qual ele pertence pode aprovar. A aprovação revoga o TOTP
 * anterior e os códigos de recuperação ainda não usados, forçando novo
 * cadastro no próximo acesso. O pedido expira após o prazo registrado.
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

        $pending = DB::table('oidc_mfa_recovery_requests')
            ->where('user_id', $user->id)
            ->where('status', 'pending')
            ->where('deadline_at', '>', now())
            ->exists();
        if ($pending) {
            return back()->with('status', 'Já existe um pedido de recuperação em andamento.');
        }

        $requestId = DB::table('oidc_mfa_recovery_requests')->insertGetId([
            'user_id' => $user->id,
            'company_id' => $membership->company_id,
            'status' => 'pending',
            'requested_at' => now(),
            'deadline_at' => now()->addDays(self::DEADLINE_DAYS),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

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

        return back()->with('status', 'Pedido de recuperação registrado. Um administrador da empresa precisa aprovar.');
    }

    public function approve(Request $request, int $recovery): RedirectResponse
    {
        /** @var User $admin */
        $admin = $request->user();

        // Uma sessão de suporte da plataforma age sobre a conta do cliente, mas não pode
        // decidir sobre o segundo fator de outro usuário no lugar do administrador da empresa.
        abort_if($request->session()->has('support_session_id'), 403, 'Ação indisponível durante acesso de suporte.');

        $pedido = DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)->first();
        abort_unless($pedido && $pedido->status === 'pending', 404);

        if (now()->greaterThan($pedido->deadline_at)) {
            DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)
                ->update(['status' => 'expired', 'updated_at' => now()]);

            return back()->with('status', 'O prazo deste pedido expirou.');
        }

        abort_if($pedido->user_id === $admin->id, 403, 'Não é permitido aprovar o próprio pedido.');
        abort_unless($this->isCompanyAdmin((string) $admin->id, (string) $pedido->company_id), 403,
            'Somente o administrador da empresa pode aprovar a recuperação.');

        // O solicitante precisa continuar vinculado à empresa do pedido; se foi removido ou
        // suspenso durante o prazo, o pedido é cancelado sem redefinir o fator dele.
        if (! $this->hasActiveMembership((string) $pedido->user_id, (string) $pedido->company_id)) {
            DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)
                ->update(['status' => 'cancelled', 'updated_at' => now()]);

            return back()->with('status', 'O solicitante não possui mais vínculo ativo com esta empresa. O pedido foi cancelado.');
        }

        DB::transaction(function () use ($recovery, $pedido, $admin, $request): void {
            DB::table('oidc_mfa_recovery_requests')->where('id', $recovery)->update([
                'status' => 'approved',
                'decided_by_user_id' => $admin->id,
                'decided_at' => now(),
                'updated_at' => now(),
            ]);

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
                null,
                'customer.mfa_recovery_approved',
                'mfa_recovery_request',
                (string) $recovery,
                companyId: (string) $pedido->company_id,
                metadata: ['factor' => 'totp', 'status' => 'approved'],
                request: $request,
                actorType: 'customer',
                channel: 'http',
                originContext: 'portal/mfa-recuperacao/aprovar',
            );
        });

        return back()->with('status', 'Recuperação aprovada. O usuário deverá cadastrar um novo fator no próximo acesso.');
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
