<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Registro das sessões do backoffice: quem está conectado, de onde e desde quando. */
class PlatformAdminSessions
{
    private const SESSION_KEY = 'platform_admin_session_id';

    private const RETENTION_DAYS = 30;

    private const SIGNED_OUT = 'saida';

    private const ENDED = 'encerrada';

    private const REVOKED = 'revogada';

    public function __construct(private readonly AuditSanitizer $sanitizer, private readonly PlatformAudit $audit) {}

    /** Registra a sessão atual. O id da sessão do Laravel precisa já ter sido trocado pelo login. */
    public function open(Request $request, PlatformAdmin $admin): void
    {
        $this->close($request);
        $hash = hash('sha256', $request->session()->getId());
        // Requisições simultâneas de uma sessão ainda sem registro gravam uma linha só.
        DB::table('platform_admin_sessions')->insertOrIgnore([
            'id' => PrefixedUlid::make('PAS'), 'platform_admin_id' => $admin->id, 'session_hash' => $hash,
            'ip_address' => $request->ip(), 'user_agent' => mb_substr((string) $this->sanitizer->sanitizeText((string) $request->userAgent()), 0, 500),
            'started_at' => now(), 'last_seen_at' => now(),
        ]);
        $request->session()->put(self::SESSION_KEY, DB::table('platform_admin_sessions')->where('session_hash', $hash)->value('id'));
    }

    /** Anota a atividade, no máximo uma vez por minuto, e devolve false quando a sessão já foi encerrada. */
    public function touch(Request $request, PlatformAdmin $admin): bool
    {
        $id = $request->session()->get(self::SESSION_KEY);
        $session = $id ? DB::table('platform_admin_sessions')->where('id', $id)->where('platform_admin_id', $admin->id)->first(['ended_at', 'last_seen_at']) : null;
        if (! $session) {
            // Sessão aberta antes de o registro existir: passa a constar a partir de agora.
            $this->open($request, $admin);

            return true;
        }
        if ($session->ended_at !== null) {
            return false;
        }
        if (Carbon::parse($session->last_seen_at)->lte(now()->subMinute())) {
            DB::table('platform_admin_sessions')->where('id', $id)->update(['last_seen_at' => now()]);
        }

        return true;
    }

    public function close(Request $request): void
    {
        DB::table('platform_admin_sessions')->where('id', $request->session()->pull(self::SESSION_KEY))->whereNull('ended_at')
            ->update(['ended_at' => now(), 'end_reason' => self::SIGNED_OUT]);
    }

    public function forget(Request $request): void
    {
        $request->session()->forget(self::SESSION_KEY);
    }

    public function isCurrent(Request $request, string $id): bool
    {
        return $request->session()->get(self::SESSION_KEY) === $id;
    }

    /** Encerra todas as sessões de um administrador bloqueado, desativado ou com o acesso alterado. */
    public function revokeAll(string $adminId): void
    {
        $this->active()->where('session.platform_admin_id', $adminId)->update(['ended_at' => now(), 'end_reason' => self::REVOKED]);
    }

    /** Encerra uma sessão aberta; o navegador dela sai do backoffice na próxima requisição. */
    public function end(string $id, PlatformAdmin $actor, Request $request): bool
    {
        return DB::transaction(function () use ($id, $actor, $request): bool {
            $session = $this->active()->where('session.id', $id)->lockForUpdate()->first(['session.platform_admin_id', 'session.ip_address', 'session.started_at']);
            if (! $session) {
                return false;
            }
            DB::table('platform_admin_sessions')->where('id', $id)->update(['ended_at' => now(), 'end_reason' => self::ENDED, 'ended_by_platform_admin_id' => $actor->id]);
            $this->audit->record($actor->id, 'backoffice.admin_session_ended', 'platform_admin', $session->platform_admin_id, metadata: ['session_id' => $id, 'started_at' => $session->started_at], request: $request);

            return true;
        });
    }

    /** @return Collection<int, object> sessões abertas, da atividade mais recente para a mais antiga */
    public function listActive(): Collection
    {
        return $this->active()
            ->join('platform_admins as admin', 'admin.id', '=', 'session.platform_admin_id')
            ->join('platform_roles as role', 'role.id', '=', 'admin.platform_role_id')
            ->orderByDesc('session.last_seen_at')->orderByDesc('session.id')
            ->get(['session.id', 'session.ip_address', 'session.user_agent', 'session.started_at', 'session.last_seen_at', 'admin.id as admin_id', 'admin.name as admin_name', 'role.code as role_code']);
    }

    public function prune(): int
    {
        return DB::table('platform_admin_sessions')->where('last_seen_at', '<', now()->subDays(self::RETENTION_DAYS))->delete();
    }

    /** Sem atividade pelo tempo de vida da sessão, o ExpireIdleDatabaseSession já não a aceita. */
    private function active(): Builder
    {
        return DB::table('platform_admin_sessions as session')->whereNull('session.ended_at')
            ->where('session.last_seen_at', '>', now()->subMinutes((int) config('session.lifetime', 120)));
    }
}
