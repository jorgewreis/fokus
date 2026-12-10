<?php

namespace App\Http\Controllers;

use App\Models\PlatformAdmin;
use App\Models\User;
use App\Services\PlatformAudit;
use App\Support\BrazilianDocuments;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class OidcController extends Controller
{
    private function issuer(): string
    {
        return rtrim((string) config('services.fokus_oidc.issuer'), '/');
    }

    public function metadata(): Response
    {
        abort_if($this->issuer() === '', 503);

        return response()->json([
            'issuer' => $this->issuer(),
            'authorization_endpoint' => $this->issuer().'/oauth/authorize',
            'token_endpoint' => $this->issuer().'/api/oauth/token',
            'jwks_uri' => $this->issuer().'/api/oauth/jwks.json',
            'response_types_supported' => ['code'],
            'subject_types_supported' => ['public'],
            'id_token_signing_alg_values_supported' => ['RS256'],
            'scopes_supported' => ['openid'],
            'code_challenge_methods_supported' => ['S256'],
            'token_endpoint_auth_methods_supported' => ['none'],
        ])->header('Cache-Control', 'public, max-age=300');
    }

    public function jwks(): Response
    {
        $details = openssl_pkey_get_details($this->privateKey());
        abort_unless(is_array($details) && isset($details['rsa']['n'], $details['rsa']['e']), 503);

        return response()->json(['keys' => [[
            'kty' => 'RSA', 'use' => 'sig', 'alg' => 'RS256', 'kid' => $this->keyId(),
            'n' => $this->base64url($details['rsa']['n']), 'e' => $this->base64url($details['rsa']['e']),
        ]]])->header('Cache-Control', 'public, max-age=300');
    }

    public function authorize(Request $request): Response
    {
        $hasAuthorizationParameters = $request->query->has('response_type');
        $pending = $hasAuthorizationParameters ? null : $request->session()->pull('oidc_authorization_request');
        $data = is_array($pending) ? $pending : $request->validate([
            'response_type' => ['required', 'in:code'], 'client_id' => ['required', 'string'],
            'redirect_uri' => ['required', 'url'], 'scope' => ['required', 'in:openid'],
            'state' => ['required', 'string', 'min:16', 'max:256'], 'nonce' => ['required', 'string', 'min:16', 'max:256'],
            'code_challenge' => ['required', 'regex:/^[A-Za-z0-9_-]{43}$/'],
            'code_challenge_method' => ['required', 'in:S256'],
        ]);
        if ($hasAuthorizationParameters) {
            $request->session()->forget(['oidc_authorization_request', 'oidc_mfa_method', 'oidc_authenticated_at', 'oidc_recovery_codes_display']);
        }
        $registeredRedirect = $this->registeredRedirectUri($data['client_id']);
        abort_unless($registeredRedirect !== null && hash_equals($registeredRedirect, $data['redirect_uri']), 400);
        $redirect = parse_url($data['redirect_uri']);
        $loopback = in_array($redirect['host'] ?? '', ['127.0.0.1', 'localhost', '::1'], true);
        abort_unless(($redirect['scheme'] ?? '') === 'https' || ($loopback && ($redirect['scheme'] ?? '') === 'http'), 400);
        abort_if($this->issuer() === '', 503);

        $user = Auth::guard('web')->user();
        if (! $user || $user->status !== 'ativa' || ! $user->email_verified_at) {
            $request->session()->put('oidc_authorization_request', $data);

            return redirect('/entrar');
        }
        $request->session()->put('oidc_authorization_request', $data);
        if (! $user->oidc_totp_enabled_at) {
            $secret = $user->oidc_totp_secret ? Crypt::decryptString($user->oidc_totp_secret) : $this->base32(random_bytes(20));
            $user->forceFill(['oidc_totp_secret' => Crypt::encryptString($secret)])->save();
            $issuerLabel = parse_url($this->issuer(), PHP_URL_HOST) ?: 'fokuscloud.com.br';
            $uri = 'otpauth://totp/'.rawurlencode($issuerLabel.':'.$user->email).'?'.http_build_query(['secret' => $secret, 'issuer' => $issuerLabel, 'digits' => 6, 'period' => 30]);

            return $this->verificationPage(
                'Ative a verificação em duas etapas',
                'Cadastre o Fokus Cloud no seu aplicativo autenticador e confirme com a senha e o código gerado.',
                '<div class="law-totp" data-totp-secret="'.e($secret).'" data-totp-uri="'.e($uri).'"><p class="law-totp-fallback">Chave: <code>'.e($secret).'</code></p></div>',
            );
        }

        return $this->verificationPage('Confirme sua identidade', 'Digite novamente sua senha e o código do aplicativo autenticador.');
    }

    public function verifyTotp(Request $request): Response
    {
        $data = $request->validate(['code' => ['required', 'string', 'min:6', 'max:64'], 'password' => ['required', 'string']]);
        $user = Auth::guard('web')->user();
        abort_unless($user && $user->status === 'ativa' && $user->email_verified_at, 401);
        $auth = $request->session()->get('oidc_authorization_request');
        abort_unless(is_array($auth), 400);
        abort_unless(Hash::check($data['password'], $user->password), 422, 'Credenciais inválidas.');
        $secret = Crypt::decryptString((string) $user->oidc_totp_secret);
        $wasEnabled = (bool) $user->oidc_totp_enabled_at;
        $counter = preg_match('/^[0-9]{6}$/', $data['code']) ? $this->validTotpCounter($secret, $data['code']) : null;
        $method = $counter === null ? 'recovery-code' : 'totp';
        if ($counter !== null) {
            $codes = DB::transaction(function () use ($counter, $user, $wasEnabled, $request): array {
                $updated = DB::table('users')->where('id', $user->id)
                    ->where(function ($query) use ($counter): void {
                        $query->whereNull('oidc_totp_last_counter')->orWhere('oidc_totp_last_counter', '<', $counter);
                    })->update(['oidc_totp_enabled_at' => $user->oidc_totp_enabled_at ?: now(), 'oidc_totp_last_counter' => $counter]);
                abort_unless($updated === 1, 422, 'Código já utilizado.');
                if ($wasEnabled) {
                    return [];
                }

                $codes = [];
                foreach (range(1, 10) as $_) {
                    $plain = strtoupper($this->base64url(random_bytes(10)));
                    $codes[] = $plain;
                    DB::table('oidc_recovery_codes')->insert(['user_id' => $user->id, 'code_hash' => hash('sha256', $plain), 'created_at' => now(), 'updated_at' => now()]);
                }
                app(PlatformAudit::class)->record(
                    null,
                    'customer.mfa_activated',
                    'user',
                    $user->id,
                    metadata: ['factor' => 'totp', 'status' => 'activated'],
                    request: $request,
                    actorType: 'customer',
                    channel: 'http',
                    originContext: 'oauth/authorize/verify',
                );

                return $codes;
            });
        } else {
            $used = DB::table('oidc_recovery_codes')->where('user_id', $user->id)
                ->where('code_hash', hash('sha256', strtoupper(trim($data['code']))))->whereNull('used_at')
                ->update(['used_at' => now()]);
            abort_unless($wasEnabled && $used === 1, 422, 'Código inválido ou já utilizado.');
        }
        $request->session()->forget('oidc_authorization_request');
        $request->session()->put('oidc_authenticated_at', now()->timestamp);
        if (! $wasEnabled) {
            $request->session()->put(['oidc_recovery_codes_display' => $codes, 'oidc_authorization_request' => $auth, 'oidc_mfa_method' => 'totp']);

            return $this->recoveryCodesPage($codes);
        }
        $request->session()->put('oidc_mfa_method', $method);

        return $this->issueCode($auth, $user);
    }

    public function continueAfterRecoveryCodes(Request $request): Response
    {
        $codes = $request->session()->pull('oidc_recovery_codes_display');
        $auth = $request->session()->pull('oidc_authorization_request');
        abort_unless(is_array($codes) && is_array($auth), 400);
        if (now()->timestamp - (int) $request->session()->get('oidc_authenticated_at', 0) > 45) {
            $request->session()->put('oidc_authorization_request', $auth);

            return $this->verificationPage('Confirme sua identidade novamente', 'Como demorou para guardar os códigos, confirme a senha e o código do autenticador para continuar.');
        }

        return $this->issueCode($auth, Auth::guard('web')->user());
    }

    public function token(Request $request): Response
    {
        abort_unless($request->input('grant_type') === 'authorization_code', 400);
        $input = $request->validate([
            'code' => ['required', 'string', 'max:128'], 'client_id' => ['required', 'string'],
            'redirect_uri' => ['required', 'url'], 'code_verifier' => ['required', 'regex:/^[A-Za-z0-9._~-]{43,128}$/'],
        ]);
        abort_unless($this->registeredRedirectUri($input['client_id']) !== null, 400);
        $token = DB::transaction(function () use ($input) {
            $row = DB::table('oidc_authorization_codes')->where('code_hash', hash('sha256', $input['code']))->lockForUpdate()->first();
            if (! $row || $row->consumed_at || now()->greaterThan($row->expires_at)
                || $row->client_id !== $input['client_id'] || ! hash_equals($row->redirect_uri, $input['redirect_uri'])
                || ! hash_equals($row->code_challenge, $this->base64url(hash('sha256', $input['code_verifier'], true)))) {
                return null;
            }
            DB::table('oidc_authorization_codes')->where('code_hash', $row->code_hash)->update(['consumed_at' => now()]);

            return $row;
        });
        abort_unless($token, 400, 'Código inválido ou expirado.');
        $user = User::find($token->user_id);
        abort_unless($user && $user->status === 'ativa' && $user->email_verified_at && $user->oidc_totp_enabled_at, 401);
        abort_unless(BrazilianDocuments::cpf((string) $user->cpf), 401, 'CPF cadastrado inválido.');
        $now = time();
        $claims = [
            'iss' => $this->issuer(), 'sub' => (string) $user->id, 'aud' => $input['client_id'],
            'iat' => $now, 'exp' => $now + 90, 'auth_time' => strtotime($token->authenticated_at), 'nonce' => $token->nonce,
            'jti' => Str::random(48), 'email_verified' => true, 'acr' => 'urn:fokus:loa:2',
            'amr' => $token->mfa_method === 'recovery-code' ? ['pwd', 'mfa'] : ['pwd', 'otp'],
            'fokus_mfa_method' => $token->mfa_method,
            // Identity-linking claim sourced from the dedicated Cloud account field.
            // It is not evidence that the civil identity was independently verified.
            'cpf' => BrazilianDocuments::digits((string) $user->cpf),
        ];
        // ADR-0003: marca de suporte só para administrador da plataforma ativo, vinculado a esta conta, com permissão.
        if ($this->hasLawSupportAuthority($user)) {
            $claims['fokus_platform_support'] = true;
        }
        $name = trim(mb_substr(trim((string) $user->name), 0, 160));
        if ($name !== '') {
            $claims['name'] = $name;
        }
        $header = ['alg' => 'RS256', 'typ' => 'JWT', 'kid' => $this->keyId()];
        $unsigned = $this->base64url(json_encode($header, JSON_THROW_ON_ERROR)).'.'.$this->base64url(json_encode($claims, JSON_THROW_ON_ERROR));
        openssl_sign($unsigned, $signature, $this->privateKey(), OPENSSL_ALGO_SHA256);

        return response()->json(['access_token' => Str::random(64), 'token_type' => 'Bearer', 'expires_in' => 90,
            'id_token' => $unsigned.'.'.$this->base64url($signature)])->header('Cache-Control', 'no-store');
    }

    private function hasLawSupportAuthority(User $user): bool
    {
        if (! $user->platform_admin_id) {
            return false;
        }
        $admin = PlatformAdmin::find($user->platform_admin_id);

        return $admin !== null && $admin->isAvailableForLogin() && $admin->hasPermission('platform.law_support');
    }

    /** Retorna a URL de retorno registrada para o cliente, ou null se o cliente não for conhecido. */
    private function registeredRedirectUri(string $clientId): ?string
    {
        if ($clientId === config('services.fokus_oidc.client_id')) {
            $uri = (string) config('services.fokus_oidc.redirect_uri');

            return $uri !== '' ? $uri : null;
        }

        $extra = config('services.fokus_oidc.extra_clients', []);
        $uri = is_array($extra) ? ($extra[$clientId] ?? null) : null;

        return is_string($uri) && $uri !== '' ? $uri : null;
    }

    private function issueCode(array $data, User $user): Response
    {
        $code = $this->base64url(random_bytes(32));
        DB::table('oidc_authorization_codes')->insert([
            'code_hash' => hash('sha256', $code), 'user_id' => $user->id, 'client_id' => $data['client_id'],
            'redirect_uri' => $data['redirect_uri'], 'nonce' => $data['nonce'], 'code_challenge' => $data['code_challenge'],
            'mfa_method' => session('oidc_mfa_method', 'totp'),
            'authenticated_at' => now()->setTimestamp((int) session('oidc_authenticated_at', now()->timestamp)),
            'expires_at' => now()->addMinute(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return redirect()->away($data['redirect_uri'].'?'.http_build_query(['code' => $code, 'state' => $data['state']]));
    }

    private function privateKey()
    {
        $path = config('services.fokus_oidc.private_key_path');
        abort_unless(is_string($path) && is_file($path) && ($key = openssl_pkey_get_private(file_get_contents($path))), 503, 'OIDC signing key is unavailable.');

        return $key;
    }

    private function privateHtml(string $html): Response
    {
        return response($html)->header('Cache-Control', 'no-store, private')->header('Referrer-Policy', 'no-referrer')->header('X-Frame-Options', 'DENY');
    }

    private function verificationPage(string $title, string $description, string $before = ''): Response
    {
        $form = $before.'<form method="post" action="/oauth/authorize/verify" class="law-recovery-form" data-login-leave>'
            .'<input type="hidden" name="_token" value="'.e(csrf_token()).'">'
            .'<label class="form-field" for="totp-password"><span class="fs-form-label">Senha</span>'
            .'<input class="fs-form-control" id="totp-password" name="password" type="password" autocomplete="current-password" required></label>'
            .'<label class="form-field" for="totp-code"><span class="fs-form-label">Código do autenticador ou de recuperação</span>'
            .'<input class="fs-form-control law-totp-code" id="totp-code" name="code" autocomplete="one-time-code" inputmode="text" maxlength="64" placeholder="000000" required></label>'
            .'<button class="fs-btn fs-btn-primary law-submit" type="submit">Confirmar e continuar '.$this->arrowIcon().'</button></form>'
            .'<div class="law-login-foot"><span class="law-login-security">Perdeu o celular? Use um código de recuperação.</span></div>';

        return $this->authCardPage('Verificação | Fokus Cloud', 'Verificação em duas etapas', $title, $description, $form);
    }

    private function recoveryCodesPage(array $codes): Response
    {
        $list = implode('', array_map(fn ($code) => '<li><code>'.e($code).'</code></li>', $codes));
        $body = '<ol class="law-recovery-codes">'.$list.'</ol>'
            .'<form method="post" action="/oauth/authorize/continue" class="law-recovery-form" data-login-leave>'
            .'<input type="hidden" name="_token" value="'.e(csrf_token()).'">'
            .'<button class="fs-btn fs-btn-primary law-submit" type="submit">Guardei os códigos e continuar '.$this->arrowIcon().'</button></form>';

        return $this->authCardPage('Códigos de recuperação | Fokus Cloud', 'Verificação em duas etapas', 'Guarde seus códigos de recuperação',
            'Cada código pode ser usado uma vez, se você perder acesso ao aplicativo autenticador. Esta tela aparece somente agora.', $body);
    }

    /** Mesmo card de vidro da tela /entrar (auth/entrar.css), para as etapas do autenticador. */
    private function authCardPage(string $documentTitle, string $kicker, string $title, string $description, string $body): Response
    {
        return $this->privateHtml('<!doctype html><html lang="pt-BR"><head><meta name="robots" content="noindex, nofollow"><meta charset="utf-8">'
            .'<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#1b1028"><title>'.e($documentTitle).'</title>'
            .'<link rel="stylesheet" href="/assets/css/shared/fokus.css?v=20261123-fokus-styles-3-0-0">'
            .'<link rel="stylesheet" href="/marketing/products/fokus-law.css?v=20261013-law-horizontal-overflow-v1">'
            .'<link rel="stylesheet" href="/auth/checkout.css?v=20261014-shared-register-consent-links-v2">'
            .'<link rel="stylesheet" href="/auth/recuperar-senha.css?v=20261014-shared-auth-card-v1">'
            .'<link rel="stylesheet" href="/auth/entrar.css?v=20261210-login-vidro-roxo-v2"></head>'
            .'<body class="shared-register-page law-checkout-page law-recovery-page law-login-page"><main class="checkout-wrap">'
            .'<section class="auth-card law-login-card law-checkout-card law-recovery-card law-login-glass" aria-labelledby="auth-step-title">'
            .'<a class="law-checkout-brand law-login-brand" href="/"><span class="law-login-logo" aria-hidden="true">F</span>FOKUS CLOUD</a>'
            .'<div class="card-heading law-login-heading"><p class="section-kicker">'.e($kicker).'</p>'
            .'<h1 class="fs-card-title" id="auth-step-title">'.e($title).'</h1><p class="card-description">'.e($description).'</p></div>'
            .$body.'</section></main>'
            .'<script src="/assets/js/libs/qrcode-generator.js"></script>'
            .'<script src="/assets/js/platform-totp-enroll.js?v=20261210-totp-enroll1"></script>'
            .'<script src="/auth/verificacao.js?v=20261210-login-vidro-roxo-v1"></script></body></html>');
    }

    private function arrowIcon(): string
    {
        return '<img class="law-login-arrow" src="/assets/icons/Keyboard-Arrow-Right--Streamline-Ultimate.png" alt="" aria-hidden="true" width="18" height="18">';
    }

    private function keyId(): string
    {
        return (string) config('services.fokus_oidc.key_id', 'fokus-cloud-2026-01');
    }

    private function base64url(string $value): string
    {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }

    private function base32(string $bytes): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        $output = '';
        foreach (str_split($bytes) as $byte) {
            $bits .= str_pad(decbin(ord($byte)), 8, '0', STR_PAD_LEFT);
        }
        foreach (str_split($bits, 5) as $chunk) {
            $output .= $alphabet[bindec(str_pad($chunk, 5, '0'))];
        }

        return $output;
    }

    private function validTotpCounter(string $secret, string $code): ?int
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        foreach (str_split(strtoupper($secret)) as $char) {
            $index = strpos($alphabet, $char);
            if ($index === false) {
                return null;
            } $bits .= str_pad(decbin($index), 5, '0', STR_PAD_LEFT);
        }
        $binary = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $binary .= chr(bindec($byte));
            }
        }
        for ($counter = intdiv(time(), 30) - 1; $counter <= intdiv(time(), 30) + 1; $counter++) {
            $hash = hash_hmac('sha1', pack('N2', 0, $counter), $binary, true);
            $offset = ord($hash[19]) & 15;
            $value = ((ord($hash[$offset]) & 127) << 24) | (ord($hash[$offset + 1]) << 16) | (ord($hash[$offset + 2]) << 8) | ord($hash[$offset + 3]);
            if (hash_equals(str_pad((string) ($value % 1000000), 6, '0', STR_PAD_LEFT), $code)) {
                return $counter;
            }
        }

        return null;
    }
}
