<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class PlatformSecurity
{
    public function deviceHash(Request $request): string
    {
        return hash('sha256', $request->cookie('platform_device_id') ?: 'missing:'.$request->userAgent());
    }

    public function emailHash(string $email): string
    {
        return hash('sha256', strtolower(trim($email)));
    }

    public function recordAttempt(?PlatformAdmin $admin, string $email, Request $request, string $outcome): void
    {
        DB::table('platform_login_attempts')->insert(['id' => PrefixedUlid::make('PLA'), 'platform_admin_id' => $admin?->id, 'email_hash' => $this->emailHash($email), 'ip_address' => $request->ip(), 'device_hash' => $this->deviceHash($request), 'outcome' => $outcome, 'created_at' => now()]);
    }

    public function originIsBlocked(Request $request): bool
    {
        return DB::table('platform_login_attempts')->where('created_at', '>=', now()->subMinutes(10))->whereIn('outcome', ['password_failed', 'account_locked'])->where(fn ($query) => $query->where('ip_address', $request->ip())->orWhere('device_hash', $this->deviceHash($request)))->distinct('email_hash')->count('email_hash') >= 5;
    }

    public function applyFailurePolicy(PlatformAdmin $admin, Request $request, PlatformAudit $audit): void
    {
        $now = now();
        // As falhas com a senha antiga deixam de contar quando a pessoa cria outra pelo link de uso único.
        $newPasswordAt = DB::table('platform_admin_invitations')->where('platform_admin_id', $admin->id)->max('accepted_at');
        $failures = fn () => DB::table('platform_login_attempts')->where('platform_admin_id', $admin->id)->where('outcome', 'password_failed')
            ->when($newPasswordAt, fn ($query) => $query->where('created_at', '>=', $newPasswordAt));
        $recentFailures = $failures()->where('created_at', '>=', $now->copy()->subMinutes(10))->get();
        $count = $recentFailures->count();
        $admin->forceFill(['failed_login_count' => $count, 'failed_login_window_started_at' => $recentFailures->min('created_at') ?: $now])->save();
        $dailyFailures = $failures()->where('created_at', '>=', $now->copy()->subDay())->count();

        if ($dailyFailures >= 5) {
            $admin->forceFill(['manual_blocked_at' => $now, 'blocked_reason' => 'Cinco falhas de autenticação interna em 24 horas.', 'locked_until' => null])->save();
            $audit->record($admin->id, 'backoffice.account_manually_blocked', 'platform_admin', $admin->id, reason: $admin->blocked_reason, after: $this->maskedAdmin($admin), request: $request);
            $this->revokeSessions($admin->id);
        } elseif ($count >= 3) {
            $admin->forceFill(['locked_until' => $now->copy()->addMinutes(10)])->save();
            $audit->record($admin->id, 'backoffice.account_temporarily_locked', 'platform_admin', $admin->id, reason: 'Três falhas em dez minutos.', after: $this->maskedAdmin($admin), request: $request);
        }
    }

    public function recentMfaFailures(PlatformAdmin $admin): int
    {
        return DB::table('platform_login_attempts')->where('platform_admin_id', $admin->id)->where('outcome', 'mfa_failed')
            ->where('created_at', '>=', now()->subMinutes(10))->count();
    }

    public function lockAfterMfaFailures(PlatformAdmin $admin, Request $request, PlatformAudit $audit): void
    {
        $admin->forceFill(['locked_until' => now()->addMinutes(10)])->save();
        $audit->record($admin->id, 'backoffice.account_temporarily_locked', 'platform_admin', $admin->id, reason: 'Cinco códigos do autenticador inválidos em dez minutos.', after: $this->maskedAdmin($admin), request: $request);
    }

    public function resetFailures(PlatformAdmin $admin): void
    {
        $admin->forceFill(['failed_login_count' => 0, 'failed_login_window_started_at' => null, 'locked_until' => null])->save();
    }

    /**
     * Encerra todas as sessões do administrador, inclusive as abertas em
     * outros navegadores. A coluna sessions.user_id guarda o id do guard web,
     * então apagar por ela não alcança a sessão do backoffice; a geração é o
     * que invalida de fato: EnforcePlatformSessionGeneration recusa qualquer
     * sessão cuja geração gravada no login seja diferente da atual.
     */
    public function revokeSessions(string $adminId): void
    {
        DB::table('platform_admins')->where('id', $adminId)->increment('session_generation');
        app(PlatformAdminSessions::class)->revokeAll($adminId);
        $authoritySessionIds = app(PlatformSessionAuthority::class)->revokeForAdmin($adminId);
        if ($authoritySessionIds !== []) {
            DB::table(config('session.table', 'sessions'))->whereIn('id', $authoritySessionIds)->delete();
        }
        DB::table('sessions')->where('user_id', $adminId)->delete();
        // A sessão de suporte aberta no Law com a conta vinculada também cai (REI-791, I4).
        app(LawSupportRevocation::class)->afterCommitForAdmin($adminId);
    }

    public function maskedAdmin(PlatformAdmin $admin): array
    {
        return ['id' => $admin->id, 'email' => preg_replace('/^(.{2}).+(@.+)$/', '$1***$2', $admin->email), 'role_id' => $admin->platform_role_id, 'status' => $admin->status, 'locked_until' => $admin->locked_until?->toIso8601String(), 'manual_blocked_at' => $admin->manual_blocked_at?->toIso8601String(), 'deactivated_at' => $admin->deactivated_at?->toIso8601String()];
    }
}
