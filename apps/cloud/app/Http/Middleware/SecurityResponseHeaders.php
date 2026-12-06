<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SecurityResponseHeaders
{
    public const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests";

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
        if (! $request->is('oauth/authorize', 'oauth/authorize/*')) {
            return self::CSP;
        }
        $parts = parse_url((string) config('services.fokus_oidc.redirect_uri'));
        if (! is_array($parts) || ! isset($parts['scheme'], $parts['host']) || ! in_array($parts['scheme'], ['https', 'http'], true)) {
            return self::CSP;
        }
        $origin = $parts['scheme'].'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '');

        return str_replace("form-action 'self'", "form-action 'self' ".$origin, self::CSP);
    }
}
