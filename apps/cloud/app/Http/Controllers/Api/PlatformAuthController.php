<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PlatformAdmin;
use App\Services\PlatformAudit;
use App\Services\PlatformSecurity;
use App\Services\PlatformSessionAuthority;
use App\Services\SupportSessionSecurity;
use App\Support\Totp;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class PlatformAuthController extends Controller
{
    public function login(Request $request, PlatformAudit $audit, PlatformSecurity $security)
    {
        $data = $request->validate(['email' => ['required', 'email:rfc'], 'password' => ['required', 'string']]);
        $email = strtolower($data['email']);
        $admin = PlatformAdmin::where('email', $email)->first();

        if ($security->originIsBlocked($request)) {
            $security->recordAttempt($admin, $email, $request, 'origin_locked');
            $audit->record($admin?->id, 'backoffice.login_origin_locked', 'platform_admin', $admin?->id, request: $request, expiresInDays: 30);

            return response()->json(['message' => 'Origem temporariamente bloqueada. Tente novamente mais tarde.'], 429);
        }

        if (! $admin || ! $admin->isAvailableForLogin() || ! Hash::check($data['password'], $admin->password)) {
            $security->recordAttempt($admin, $email, $request, $admin && ! $admin->isAvailableForLogin() ? 'account_locked' : 'password_failed');
            if ($admin && ! $admin->manual_blocked_at && ! $admin->deactivated_at) {
                $security->applyFailurePolicy($admin, $request, $audit);
            }
            $audit->record($admin?->id, 'backoffice.login_failed', 'platform_admin', $admin?->id, request: $request, expiresInDays: 30);

            return $this->denied();
        }

        $security->resetFailures($admin);

        return $this->issueMfa($request, $admin, $audit);
    }

    public function verifyMfa(Request $request, PlatformAudit $audit, PlatformSessionAuthority $authority)
    {
        $data = $request->validate(['code' => ['required', 'digits:6']]);
        $adminId = $request->session()->get('platform_pending_admin_id');
        $pendingUntil = (int) $request->session()->get('platform_pending_until', 0);
        if (! $adminId || $pendingUntil < now()->timestamp) {
            // A etapa da senha vale 10 minutos, como o desafio por e-mail valia antes.
            $request->session()->forget(['platform_pending_admin_id', 'platform_pending_until', 'platform_mfa_attempts']);
            abort(401, 'Inicie o acesso interno novamente.');
        }
        $admin = PlatformAdmin::find($adminId);
        abort_unless($admin && $admin->totp_secret && $admin->isAvailableForLogin(), 401, 'Inicie o acesso interno novamente.');

        $counter = Totp::validCounter(Crypt::decryptString($admin->totp_secret), $data['code']);
        if ($counter !== null) {
            $updated = DB::table('platform_admins')->where('id', $admin->id)
                ->where(fn ($query) => $query->whereNull('totp_last_counter')->orWhere('totp_last_counter', '<', $counter))
                ->update(['totp_enabled_at' => $admin->totp_enabled_at ?: now(), 'totp_last_counter' => $counter, 'updated_at' => now()]);
            if ($updated !== 1) {
                $counter = null; // código já usado nesta janela
            }
        }
        if ($counter === null) {
            $attempts = (int) $request->session()->get('platform_mfa_attempts', 0) + 1;
            if ($attempts >= 5) {
                $request->session()->forget(['platform_pending_admin_id', 'platform_pending_until', 'platform_mfa_attempts']);
            } else {
                $request->session()->put('platform_mfa_attempts', $attempts);
            }
            $audit->record($adminId, 'backoffice.mfa_failed', 'platform_admin', $adminId, request: $request, expiresInDays: 30);

            return response()->json(['message' => 'Código inválido ou expirado.'], 422);
        }

        if (! $admin->totp_enabled_at) {
            $audit->record($admin->id, 'backoffice.mfa_enrolled', 'platform_admin', $admin->id, request: $request, expiresInDays: 30);
        }
        $admin->refresh();
        abort_unless($admin->isAvailableForLogin(), 401, 'Acesso interno indisponível.');
        Auth::guard('platform')->login($admin);
        $request->session()->forget(['platform_pending_admin_id', 'platform_pending_until', 'platform_mfa_attempts']);
        $request->session()->regenerate();
        $authority->activate($request, $admin, Auth::guard('web')->user());
        $admin->forceFill(['last_login_at' => now()])->save();
        $audit->record($admin->id, 'backoffice.login_succeeded', 'platform_admin', $admin->id, request: $request, expiresInDays: 30);

        return response()->json(['admin' => $this->adminPayload($admin)]);
    }

    public function activateInvitation(Request $request, PlatformAudit $audit)
    {
        $data = $request->validate(['token' => ['required', 'string', 'size:64'], 'password' => ['required', 'string', 'min:12', 'confirmed']]);
        $admin = DB::transaction(function () use ($data) {
            $invitation = DB::table('platform_admin_invitations')
                ->where('token_hash', hash('sha256', $data['token']))
                ->whereNull('accepted_at')
                ->where('expires_at', '>', now())
                ->lockForUpdate()
                ->first();
            abort_unless($invitation, 422, 'Convite inválido ou expirado.');

            $admin = PlatformAdmin::lockForUpdate()->findOrFail($invitation->platform_admin_id);
            $admin->forceFill(['password' => Hash::make($data['password']), 'status' => 'ativo', 'email_verified_at' => now()])->save();
            DB::table('platform_admin_invitations')->where('id', $invitation->id)->update(['accepted_at' => now(), 'updated_at' => now()]);

            return $admin;
        });
        $audit->record($admin->id, 'backoffice.admin_invitation_accepted', 'platform_admin', $admin->id, after: ['id' => $admin->id, 'status' => 'ativo'], request: $request);

        return response()->json(['message' => 'Conta interna ativada. Entre com seu e-mail e senha.']);
    }

    public function me(Request $request)
    {
        $admin = Auth::guard('platform')->user();
        abort_unless($admin, 401, 'Acesso interno não autenticado.');

        return response()->json(['admin' => $this->adminPayload($admin)]);
    }

    public function logout(Request $request, PlatformAudit $audit, SupportSessionSecurity $supportSecurity, PlatformSessionAuthority $authority)
    {
        $adminId = Auth::guard('platform')->id();
        $supportSecurity->end($request, 'Sessão encerrada ao sair do Backoffice.');
        $authority->invalidate($request);
        $audit->record($adminId, 'backoffice.logout', request: $request, expiresInDays: 30);
        Auth::guard('platform')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }

    private function issueMfa(Request $request, PlatformAdmin $admin, PlatformAudit $audit)
    {
        $enrolling = ! $admin->totp_enabled_at;
        if (! $admin->totp_secret) {
            // Atualização condicional: logins simultâneos não sobrescrevem a chave já entregue a outro.
            DB::table('platform_admins')->where('id', $admin->id)->whereNull('totp_secret')
                ->update(['totp_secret' => Crypt::encryptString(Totp::generateSecret()), 'updated_at' => now()]);
            $admin->refresh();
        }
        $request->session()->put(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp]);
        $request->session()->forget('platform_mfa_attempts');
        $audit->record($admin->id, 'backoffice.mfa_requested', 'platform_admin', $admin->id, request: $request, expiresInDays: 30);
        $payload = ['mfa_required' => true, 'mfa_method' => $enrolling ? 'enroll' : 'totp', 'message' => $enrolling
            ? 'Primeiro acesso: cadastre a chave abaixo no aplicativo autenticador e digite o código de 6 dígitos.'
            : 'Digite o código de 6 dígitos do aplicativo autenticador.'];
        if ($enrolling) {
            $secret = Crypt::decryptString($admin->totp_secret);
            $payload['secret'] = $secret;
            $payload['otpauth_uri'] = Totp::uri('Fokus Cloud', $admin->email, $secret);
        }
        $response = response()->json($payload);
        if (! $request->cookie('platform_device_id')) {
            $response->withCookie(cookie(
                'platform_device_id',
                Str::random(64),
                60 * 24 * 365,
                config('session.path', '/'),
                config('session.domain'),
                $request->isSecure() || (bool) config('session.secure'),
                true,
                false,
                config('session.same_site', 'lax'),
            ));
        }

        return $response;
    }

    private function denied()
    {
        return response()->json(['message' => 'Credenciais internas inválidas.'], 422);
    }

    private function adminPayload(PlatformAdmin $admin): array
    {
        $admin->loadMissing('role.permissions');

        return ['id' => $admin->id, 'name' => $admin->name, 'email' => $admin->email, 'role' => $admin->role?->code, 'permissions' => $admin->role?->permissions->pluck('code')->values() ?? []];
    }
}
