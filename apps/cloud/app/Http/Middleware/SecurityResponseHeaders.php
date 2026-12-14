<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SecurityResponseHeaders
{
    public const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests";

    /**
     * Backoffice pages run only same-origin script files: no inline script, no
     * third-party script and no analytics. Inline style stays allowed until the
     * shell redesign (REI-792) removes the style attributes the dashboard and
     * the shared components still write; see docs/07-security/access-control-policy.md.
     */
    public const BACKOFFICE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests";

    /**
     * The CSP for a page that submits a form whose response redirects to another origin: browsers apply
     * form-action to every hop of that redirect, so the registered callback origin must be allowed too.
     */
    public static function withFormAction(?string $origin): string
    {
        return $origin === null ? self::CSP : str_replace("form-action 'self'", "form-action 'self' ".$origin, self::CSP);
    }

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'SAMEORIGIN');
        $response->headers->set('Referrer-Policy', 'same-origin');
        $response->headers->set('Content-Security-Policy', self::policyFor($request));

        if (app()->environment('production')) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000');
        }

        return $response;
    }

    /**
     * The OIDC verification forms answer with a redirect to the registered client callback.
     * Browsers apply form-action to that redirect, so only these pages also allow the
     * callback's origin; every other page keeps form-action limited to 'self'.
     */
    public static function policyFor(Request $request): string
    {
        if ($request->is('backoffice', 'backoffice/*')) {
            return self::BACKOFFICE_CSP;
        }
        if (! $request->is('oauth/authorize', 'oauth/authorize/*')) {
            return self::CSP;
        }
        $origins = self::callbackOrigins();
        if ($origins === []) {
            return self::CSP;
        }

        return str_replace("form-action 'self'", "form-action 'self' ".implode(' ', $origins), self::CSP);
    }

    /**
     * Origens de todas as URLs de retorno registradas: o cliente padrão e os clientes adicionais
     * (FOKUS_OIDC_EXTRA_CLIENTS). Cada uma pode ser o destino do redirecionamento após o formulário.
     *
     * @return list<string>
     */
    public static function callbackOrigins(): array
    {
        $uris = [(string) config('services.fokus_oidc.redirect_uri')];
        $extra = config('services.fokus_oidc.extra_clients', []);
        if (is_array($extra)) {
            foreach ($extra as $uri) {
                if (is_string($uri)) {
                    $uris[] = $uri;
                }
            }
        }

        $origins = [];
        foreach ($uris as $uri) {
            $parts = parse_url($uri);
            if (! is_array($parts) || ! isset($parts['scheme'], $parts['host']) || ! in_array($parts['scheme'], ['https', 'http'], true)) {
                continue;
            }
            $origins[$parts['scheme'].'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '')] = true;
        }

        return array_keys($origins);
    }
}
