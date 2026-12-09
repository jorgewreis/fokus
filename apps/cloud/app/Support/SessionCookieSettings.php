<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * Production Cloud needs a parent-domain session cookie so MFA/login state
 * survives apex, www and other fokuscloud hosts. The __Host- prefix forbids
 * Domain, so a configured SESSION_DOMAIN switches to __Secure- while keeping
 * Secure, path=/ and HTTPS-only semantics.
 */
final class SessionCookieSettings
{
    /**
     * @return array{cookie: string, domain: string|null}
     */
    public static function resolve(?string $appEnv, mixed $sessionDomain, ?string $sessionCookie, ?string $appName): array
    {
        $domain = self::normalizeDomain($sessionDomain);
        $production = $appEnv === 'production';

        if ($production) {
            return [
                'cookie' => $domain === null ? '__Host-fokuscloud-session' : '__Secure-fokuscloud-session',
                'domain' => $domain,
            ];
        }

        return [
            'cookie' => $sessionCookie ?: Str::slug((string) ($appName ?: 'laravel')).'-session',
            'domain' => $domain,
        ];
    }

    public static function normalizeDomain(mixed $sessionDomain): ?string
    {
        if ($sessionDomain === null || $sessionDomain === '' || $sessionDomain === 'null' || $sessionDomain === false) {
            return null;
        }

        $domain = strtolower(trim((string) $sessionDomain));
        if ($domain === '' || $domain === 'null' || $domain === 'host') {
            return null;
        }

        return $domain;
    }
}
