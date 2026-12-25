<?php

namespace App\Http\Middleware;

use App\Models\PlatformAdmin;
use App\Services\PlatformAdminSessions;
use App\Services\PlatformSessionAuthority;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Recusa a sessão de backoffice aberta antes da última revogação do
 * administrador (bloqueio, desativação, troca de papel ou de e-mail,
 * redefinição do autenticador) e a que foi encerrada na página Sessões.
 *
 * Roda no grupo web antes de EnsureSupportSession: ao sair do guard platform,
 * uma sessão de suporte aberta por esse administrador também é encerrada.
 */
class EnforcePlatformSessionGeneration
{
    public const SESSION_KEY = 'platform_session_generation';

    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->hasSession()) {
            return $next($request);
        }

        $admin = Auth::guard('platform')->user();
        if ($admin instanceof PlatformAdmin) {
            // Sessões abertas antes desta coluna existir não têm a chave e valem
            // como geração 0, que é o valor de quem nunca teve sessão revogada.
            $recorded = (int) $request->session()->get(self::SESSION_KEY, 0);

            // Lida do banco a cada request: a revogação pode ter ocorrido em
            // outra requisição depois que o guard carregou o administrador.
            $current = (int) DB::table('platform_admins')->where('id', $admin->id)->value('session_generation');

            $sessions = app(PlatformAdminSessions::class);
            if ($recorded !== $current || ! $sessions->touch($request, $admin)) {
                app(PlatformSessionAuthority::class)->invalidate($request);
                Auth::guard('platform')->logout();
                $request->session()->forget(self::SESSION_KEY);
                $sessions->forget($request);
                $request->session()->regenerateToken();
            }
        }

        return $next($request);
    }
}
