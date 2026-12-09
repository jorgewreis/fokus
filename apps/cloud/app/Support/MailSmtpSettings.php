<?php

namespace App\Support;

/**
 * CloudPanel and some shell exports inject the literal words null/empty into
 * MAIL_* variables. Dotenv converts those tokens; panel env often does not.
 * Laravel then passes scheme "null" to Symfony Mailer, which rejects it with
 * UnsupportedSchemeException and the admin MFA catch returns HTTP 503.
 */
final class MailSmtpSettings
{
    /**
     * @return array{scheme: string|null, username: string|null, password: string|null, from_address: string, from_name: string}
     */
    public static function resolve(
        mixed $scheme,
        mixed $username,
        mixed $password,
        mixed $fromAddress,
        mixed $fromName,
        string $defaultFromAddress = 'suporte@fokuscloud.com.br',
        string $defaultFromName = 'Fokus Cloud',
    ): array {
        return [
            'scheme' => self::scheme($scheme),
            'username' => self::optionalString($username),
            'password' => self::optionalString($password),
            'from_address' => self::optionalString($fromAddress) ?: $defaultFromAddress,
            'from_name' => self::optionalString($fromName) ?: $defaultFromName,
        ];
    }

    public static function scheme(mixed $value): ?string
    {
        $scheme = self::optionalString($value);
        if ($scheme === null) {
            return null;
        }

        $scheme = strtolower($scheme);
        if ($scheme === 'tls' || $scheme === 'starttls') {
            return 'smtp';
        }

        if ($scheme === 'ssl') {
            return 'smtps';
        }

        if ($scheme === 'smtp' || $scheme === 'smtps') {
            return $scheme;
        }

        // Unknown tokens (including the literal "null" when it slips past optionalString)
        // must not reach Symfony; null lets Laravel pick smtp/smtps from the port.
        return null;
    }

    public static function optionalString(mixed $value): ?string
    {
        if ($value === null || $value === false) {
            return null;
        }

        $value = trim((string) $value);
        if ($value === '' || strcasecmp($value, 'null') === 0 || strcasecmp($value, 'empty') === 0) {
            return null;
        }

        return $value;
    }
}
