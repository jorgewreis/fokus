<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Middleware\EnforcePlatformSessionGeneration;
use App\Mail\FokusLawSystemMail;
use App\Models\PlatformAdmin;
use App\Services\PlatformAdminSessions;
use App\Services\PlatformAudit;
use App\Services\PlatformSecurity;
use App\Services\PlatformSessionAuthority;
use App\Services\PrefixedUlid;
use App\Services\SupportSessionSecurity;
use App\Support\Totp;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class PlatformAuthController extends Controller
{
    /** Códigos do autenticador errados, por conta, que bloqueiam o acesso por 10 minutos. */
    private const MFA_FAILURE_LIMIT = 5;

    private static ?string $dummyPasswordHash = null;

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

        // A senha é sempre conferida, contra um hash fictício quando a conta não existe, para que o
        // tempo de resposta não revele quais e-mails têm conta interna (mesmo padrão do login do cliente).
        $passwordMatches = Hash::check($data['password'], $admin?->password ?: $this->dummyPasswordHash());
        if (! $admin || ! $admin->isAvailableForLogin() || ! $passwordMatches) {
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

    public function verifyMfa(Request $request, PlatformAudit $audit, PlatformSessionAuthority $authority, PlatformSecurity $security, PlatformAdminSessions $sessions)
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
            // O contador é da conta, não da sessão: um novo login não zera as tentativas.
            $security->recordAttempt($admin, $admin->email, $request, 'mfa_failed');
            $audit->record($adminId, 'backoffice.mfa_failed', 'platform_admin', $adminId, request: $request, expiresInDays: 30);
            if ($security->recentMfaFailures($admin) >= self::MFA_FAILURE_LIMIT) {
                $security->lockAfterMfaFailures($admin, $request, $audit);
                $request->session()->forget(['platform_pending_admin_id', 'platform_pending_until', 'platform_mfa_attempts']);

                return response()->json(['message' => 'Muitos códigos inválidos. O acesso foi bloqueado por 10 minutos.'], 429);
            }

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
        $request->session()->put(EnforcePlatformSessionGeneration::SESSION_KEY, $admin->session_generation);
        $sessions->open($request, $admin);
        $authority->activate($request, $admin, Auth::guard('web')->user());
        $admin->forceFill(['last_login_at' => now()])->save();
        $audit->record($admin->id, 'backoffice.login_succeeded', 'platform_admin', $admin->id, request: $request, expiresInDays: 30);

        return response()->json(['admin' => $this->adminPayload($admin)]);
    }

    /**
     * Pedido de redefinição do autenticador pelo próprio administrador. Exige a etapa
     * da senha já validada nesta sessão e envia um link de uso único ao e-mail da conta.
     */
    public function requestMfaReset(Request $request, PlatformAudit $audit)
    {
        $adminId = $request->session()->get('platform_pending_admin_id');
        $pendingUntil = (int) $request->session()->get('platform_pending_until', 0);
        abort_unless($adminId && $pendingUntil >= now()->timestamp, 401, 'Inicie o acesso interno novamente.');
        $admin = PlatformAdmin::find($adminId);
        abort_unless($admin && $admin->totp_enabled_at && $admin->isAvailableForLogin(), 401, 'Inicie o acesso interno novamente.');

        $token = Str::random(64);
        DB::transaction(function () use ($admin, $token, $request, $audit): void {
            DB::table('platform_mfa_reset_tokens')->where('platform_admin_id', $admin->id)->whereNull('used_at')->update(['used_at' => now(), 'updated_at' => now()]);
            DB::table('platform_mfa_reset_tokens')->insert([
                'id' => PrefixedUlid::make('PMR'),
                'platform_admin_id' => $admin->id,
                'token_hash' => hash('sha256', $token),
                'expires_at' => now()->addMinutes(30),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $audit->record($admin->id, 'backoffice.mfa_reset_requested', 'platform_admin', $admin->id, request: $request, expiresInDays: 30);
        });

        try {
            Mail::to($admin->email)->send(new FokusLawSystemMail(
                subjectLine: 'Fokus Cloud: redefinição do autenticador',
                title: 'Redefinir o autenticador',
                intro: 'Foi pedido, com a sua senha, para redefinir o aplicativo autenticador da sua conta interna. Ao abrir o link e confirmar, o autenticador atual deixa de valer, as sessões abertas são encerradas e você cadastra um novo no próximo acesso.',
                preheader: 'Link de uso único, válido por 30 minutos.',
                actionLabel: 'Redefinir meu autenticador',
                actionUrl: rtrim((string) config('app.url'), '/').'/backoffice/redefinir-autenticador?token='.urlencode($token),
                actionExpiryLabel: 'O link vale por 30 minutos e só pode ser usado uma vez.',
                securityTitle: 'Não pediu isto?',
                securityText: ' Ignore esta mensagem e troque sua senha. Sem abrir o link, nada muda.',
            ));
        } catch (\Throwable $exception) {
            report($exception);
        }

        return response()->json(['message' => 'Enviamos um link para '.preg_replace('/^(.).*(@.+)$/', '$1***$2', $admin->email).'. Ele vale por 30 minutos e só pode ser usado uma vez.']);
    }

    public function confirmMfaReset(Request $request, PlatformAudit $audit, PlatformSecurity $security)
    {
        $data = $request->validate(['token' => ['required', 'string', 'size:64']]);
        $ticket = 'RMF-'.now('America/Bahia')->format('Ymd').'-'.strtoupper(Str::random(5));

        $admin = DB::transaction(function () use ($data, $ticket, $request, $audit, $security) {
            $row = DB::table('platform_mfa_reset_tokens')
                ->where('token_hash', hash('sha256', $data['token']))
                ->whereNull('used_at')
                ->where('expires_at', '>', now())
                ->lockForUpdate()
                ->first();
            abort_unless($row, 422, 'Link inválido ou expirado. Peça um novo na tela de acesso.');

            $admin = PlatformAdmin::lockForUpdate()->find($row->platform_admin_id);
            abort_unless($admin && $admin->isAvailableForLogin(), 422, 'Link inválido ou expirado. Peça um novo na tela de acesso.');

            DB::table('platform_mfa_reset_tokens')->where('platform_admin_id', $admin->id)->whereNull('used_at')->update(['used_at' => now(), 'updated_at' => now()]);
            DB::table('platform_admins')->where('id', $admin->id)->update(['totp_secret' => null, 'totp_enabled_at' => null, 'totp_last_counter' => null, 'updated_at' => now()]);
            $security->revokeSessions($admin->id);
            $audit->record(
                $admin->id,
                'backoffice.mfa_self_reset',
                'platform_admin',
                $admin->id,
                reason: 'Redefinição do autenticador pelo próprio administrador, por link enviado ao e-mail da conta.',
                ticket: $ticket,
                metadata: ['factor' => 'totp', 'sessions_revoked' => true],
                request: $request,
            );

            return $admin;
        });

        try {
            Mail::to($admin->email)->send(new FokusLawSystemMail(
                subjectLine: 'Fokus Cloud: autenticador redefinido',
                title: 'Autenticador redefinido',
                intro: 'O aplicativo autenticador da sua conta interna foi redefinido e as sessões abertas foram encerradas. Você cadastrará um novo autenticador no próximo acesso.',
                preheader: 'O autenticador da sua conta interna foi redefinido.',
                securityTitle: 'Não reconhece este pedido?',
                securityText: ' Troque sua senha e avise outro superadministrador imediatamente.',
                details: [['label' => 'SOLICITAÇÃO', 'value' => 'Redefinição do autenticador'], ['label' => 'CHAMADO', 'value' => $ticket]],
            ));
        } catch (\Throwable $exception) {
            report($exception);
        }

        return response()->json(['message' => 'Autenticador redefinido. Entre com e-mail e senha para cadastrar um novo.', 'ticket' => $ticket]);
    }

    public function activateInvitation(Request $request, PlatformAudit $audit, PlatformSecurity $security)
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
        // Quem já tem o autenticador segue direto para o código: acabou de provar a senha e não precisa digitá-la outra vez.
        if ($admin->totp_enabled_at && $admin->isAvailableForLogin()) {
            $security->resetFailures($admin);

            return $this->issueMfa($request, $admin, $audit);
        }

        return response()->json(['message' => 'Conta interna ativada. Entre com seu e-mail e senha.']);
    }

    public function me(Request $request)
    {
        $admin = Auth::guard('platform')->user();
        abort_unless($admin, 401, 'Acesso interno não autenticado.');

        return response()->json(['admin' => $this->adminPayload($admin)]);
    }

    public function logout(Request $request, PlatformAudit $audit, SupportSessionSecurity $supportSecurity, PlatformSessionAuthority $authority, PlatformAdminSessions $sessions)
    {
        $adminId = Auth::guard('platform')->id();
        $supportSecurity->end($request, 'Sessão encerrada ao sair do Backoffice.');
        $authority->invalidate($request);
        $sessions->close($request);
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
            ? 'Primeiro acesso: cadastre o autenticador acima e digite o código de 6 dígitos.'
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

    private function dummyPasswordHash(): string
    {
        return self::$dummyPasswordHash ??= Hash::make(Str::random(40));
    }

    private function denied()
    {
        return response()->json(['message' => 'Credenciais internas inválidas.'], 422);
    }

    private function adminPayload(PlatformAdmin $admin): array
    {
        $admin->loadMissing('role.permissions');

        return ['id' => $admin->id, 'name' => $admin->name, 'email' => $admin->email, 'role' => $admin->role?->code, 'role_name' => $admin->role?->name, 'permissions' => $admin->role?->permissions->pluck('code')->values() ?? []];
    }
}
