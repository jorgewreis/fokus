<?php

namespace App\Http\Controllers;

use App\Models\PlatformAdmin;
use App\Models\User;
use App\Services\LawUnitProjection;
use App\Services\PlatformAudit;
use App\Support\BrazilianDocuments;
use App\Support\Totp;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class OidcController extends Controller
{
    /** A senha digitada no /entrar vale para a etapa do autenticador por este tempo, em segundos. */
    private const PASSWORD_REUSE_SECONDS = 600;

    /**
     * Prazo para escolher a unidade depois do autenticador, em segundos; passado o prazo, o autenticador é pedido de
     * novo e a escolha feita é mantida.
     */
    private const UNIT_CHOICE_SECONDS = 45;

    /**
     * Tempo em que o código do autenticador já confirmado vale para novos pedidos de acesso da mesma sessão (decisão de
     * 14/12/2026). O Law aceita auth_time até esse limite (MAX_AUTHENTICATION_AGE_SECONDS, em packages/auth): mudar os dois juntos.
     */
    private const MFA_REUSE_SECONDS = 1800;

    /** Última unidade escolhida neste dispositivo; só marca a opção, nunca pula a escolha. */
    private const UNIT_COOKIE = 'fokus_law_unit';

    /**
     * Sistema em que a pessoa entrou por último (law ou lead). Define para que lado o cartão e a foto
     * vão ao abrir o /entrar. Não é segredo nem credencial: o script da página lê o valor, por isso o
     * cookie não é HttpOnly nem cifrado (ver bootstrap/app.php).
     */
    public const SYSTEM_COOKIE = 'fokus_sistema';

    /**
     * As páginas que o Law consulta para conferir o login não podem ficar em cache compartilhado: em produção, o PageSpeed
     * do servidor web guardava a resposta já compactada e a devolvia ilegível, o que derruba o login (25/12/2026). O Law
     * guarda as chaves por 5 minutos por conta própria.
     */
    private const NOT_SHARED = 'no-cache, private';

    /** Último código do autenticador aceito nesta sessão (usuário e contador), para reenvios legítimos do mesmo código. */
    public const TOTP_ACCEPTED_KEY = 'oidc_totp_accepted';

    private const ROLE_LABELS = ['unit_admin' => 'Administrador', 'chief_clerk' => 'Chefia', 'operator' => 'Servidor'];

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
        ])->header('Cache-Control', self::NOT_SHARED);
    }

    public function jwks(): Response
    {
        $details = openssl_pkey_get_details($this->privateKey());
        abort_unless(is_array($details) && isset($details['rsa']['n'], $details['rsa']['e']), 503);
        $keys = [$this->publicJwk($this->keyId(), $details)];

        // Rotação (REI-791, I8): chaves só de verificação, publicadas antes e depois da troca da chave de assinatura.
        // Uma chave adicional ilegível sai da lista com aviso no log, sem derrubar o login.
        foreach (config('services.fokus_oidc.published_public_keys', []) as $kid => $path) {
            if ($kid === $this->keyId() || count($keys) >= 8) {
                continue;
            }
            $public = is_file($path) ? openssl_pkey_get_public((string) file_get_contents($path)) : false;
            $extra = $public ? openssl_pkey_get_details($public) : false;
            if (! is_array($extra) || ($extra['type'] ?? null) !== OPENSSL_KEYTYPE_RSA || ! isset($extra['rsa']['n'], $extra['rsa']['e'])) {
                Log::warning('Chave pública adicional do OIDC ignorada: arquivo ausente ou inválido.', ['kid' => $kid]);

                continue;
            }
            $keys[] = $this->publicJwk((string) $kid, $extra);
        }

        return response()->json(['keys' => $keys])->header('Cache-Control', self::NOT_SHARED);
    }

    /** @param  array{rsa: array{n: string, e: string}}  $details */
    private function publicJwk(string $kid, array $details): array
    {
        return [
            'kty' => 'RSA', 'use' => 'sig', 'alg' => 'RS256', 'kid' => $kid,
            'n' => $this->base64url($details['rsa']['n']), 'e' => $this->base64url($details['rsa']['e']),
        ];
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
        $user = Auth::guard('web')->user();
        // Um novo pedido de acesso (ex.: o Law aberto dentro do site da Vara) reaproveita o autenticador confirmado há
        // pouco nesta mesma sessão e pela mesma conta; fora disso, a confirmação recomeça.
        $reuseMfa = $hasAuthorizationParameters && $user && $this->mfaRecentlyConfirmed($request, $user);
        if ($hasAuthorizationParameters) {
            $request->session()->forget(['oidc_authorization_request', 'oidc_recovery_codes_display']);
            if (! $reuseMfa) {
                $request->session()->forget(['oidc_mfa_method', 'oidc_authenticated_at', 'oidc_authenticated_user']);
            }
        }
        $registeredRedirect = $this->registeredRedirectUri($data['client_id']);
        abort_unless($registeredRedirect !== null && hash_equals($registeredRedirect, $data['redirect_uri']), 400);
        $redirect = parse_url($data['redirect_uri']);
        $loopback = in_array($redirect['host'] ?? '', ['127.0.0.1', 'localhost', '::1'], true);
        abort_unless(($redirect['scheme'] ?? '') === 'https' || ($loopback && ($redirect['scheme'] ?? '') === 'http'), 400);
        abort_if($this->issuer() === '', 503);

        if (! $user || $user->status !== 'ativa' || ! $user->email_verified_at) {
            $request->session()->put('oidc_authorization_request', $data);

            return redirect('/entrar');
        }
        if ($reuseMfa) {
            return $this->finishAuthorization($request, $data, $user);
        }
        $request->session()->put('oidc_authorization_request', $data);

        return $this->authenticatorPage($request, $user);
    }

    /**
     * Etapa do autenticador: cadastro (primeira vez) ou confirmação do código. Quando a pessoa erra, a própria
     * página volta com a mensagem, sem perder a autorização pendente nem cair numa tela de erro em branco.
     */
    private function authenticatorPage(Request $request, User $user, ?string $error = null): Response
    {
        $askPassword = ! $this->passwordRecentlyVerified($request);
        if (! $user->oidc_totp_enabled_at) {
            $secret = $user->oidc_totp_secret ? Crypt::decryptString($user->oidc_totp_secret) : Totp::generateSecret();
            $user->forceFill(['oidc_totp_secret' => Crypt::encryptString($secret)])->save();
            $issuerLabel = parse_url($this->issuer(), PHP_URL_HOST) ?: 'fokuscloud.com.br';
            $uri = 'otpauth://totp/'.rawurlencode($issuerLabel.':'.$user->email).'?'.http_build_query(['secret' => $secret, 'issuer' => $issuerLabel, 'digits' => 6, 'period' => 30]);

            return $this->verificationPage(
                'Ative a verificação em duas etapas',
                'Cadastre o Fokus Cloud no seu aplicativo autenticador e confirme com o código gerado.',
                '<div class="law-totp" data-totp-secret="'.e($secret).'" data-totp-uri="'.e($uri).'"><p class="law-totp-fallback">Chave: <code>'.e($secret).'</code></p></div>',
                $askPassword,
                $error,
            );
        }

        return $askPassword
            ? $this->verificationPage('Confirme sua identidade', 'Digite sua senha e o código do aplicativo autenticador.', '', true, $error)
            : $this->verificationPage('Confirme sua identidade', 'Digite o código do aplicativo autenticador.', '', false, $error);
    }

    private function retryAuthenticator(Request $request, User $user, string $message): Response
    {
        return $this->authenticatorPage($request, $user, $message)->setStatusCode(422);
    }

    public function verifyTotp(Request $request): Response
    {
        $user = Auth::guard('web')->user();
        abort_unless($user && $user->status === 'ativa' && $user->email_verified_at, 401);
        $auth = $request->session()->get('oidc_authorization_request');
        abort_unless(is_array($auth), 400);
        // Aplicativos mostram o código como "123 456" e o copiar/colar leva o espaço junto: sem tirá-lo, o código
        // certo era tratado como código de recuperação e recusado.
        $raw = $request->input('code');
        $raw = is_string($raw) ? trim($raw) : '';
        if ($raw === '' || mb_strlen($raw) > 64) {
            return $this->retryAuthenticator($request, $user, 'Digite o código de 6 dígitos do aplicativo autenticador ou um código de recuperação.');
        }
        // A senha acabou de ser conferida no /entrar; só é pedida de novo quando esse login ficou para trás.
        if (! $this->passwordRecentlyVerified($request)) {
            $password = $request->input('password');
            if (! is_string($password) || $password === '' || ! Hash::check($password, $user->password)) {
                return $this->retryAuthenticator($request, $user, 'Senha incorreta. Digite a senha da sua conta e o código.');
            }
            $request->session()->put('cloud_password_verified_at', now()->timestamp);
        }
        $secret = Crypt::decryptString((string) $user->oidc_totp_secret);
        $wasEnabled = (bool) $user->oidc_totp_enabled_at;
        $digits = preg_replace('/[\s-]+/u', '', $raw);
        $counter = preg_match('/^[0-9]{6}$/', (string) $digits) ? Totp::validCounter($secret, (string) $digits) : null;
        $method = $counter === null ? 'recovery-code' : 'totp';
        $codes = [];
        if ($counter !== null) {
            $accepted = $request->session()->get(self::TOTP_ACCEPTED_KEY);
            $sameSessionRetry = is_array($accepted) && ($accepted['user_id'] ?? null) === (string) $user->id && ($accepted['counter'] ?? null) === $counter;
            $codes = DB::transaction(function () use ($counter, $user, $wasEnabled, $sameSessionRetry): ?array {
                $updated = DB::table('users')->where('id', $user->id)
                    ->where(function ($query) use ($counter): void {
                        $query->whereNull('oidc_totp_last_counter')->orWhere('oidc_totp_last_counter', '<', $counter);
                    })->update(['oidc_totp_enabled_at' => $user->oidc_totp_enabled_at ?: now(), 'oidc_totp_last_counter' => $counter]);
                if ($updated !== 1) {
                    // O mesmo código, na mesma sessão que já o usou com sucesso (duplo envio, botão Voltar, retorno do
                    // Law pedindo o autenticador de novo), não é um replay: outra sessão com o código continua recusada.
                    return $sameSessionRetry ? [] : null;
                }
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
                    request: request(),
                    actorType: 'customer',
                    channel: 'http',
                    originContext: 'oauth/authorize/verify',
                );

                return $codes;
            });
            if ($codes === null) {
                return $this->retryAuthenticator($request, $user, 'Este código já foi usado. Aguarde o próximo código do aplicativo, que muda a cada 30 segundos, e tente de novo.');
            }
            $request->session()->put(self::TOTP_ACCEPTED_KEY, ['user_id' => (string) $user->id, 'counter' => $counter]);
            // Reenvio no cadastro, antes de a pessoa confirmar que guardou os códigos: mostra de novo os mesmos códigos.
            $pendingCodes = $request->session()->get('oidc_recovery_codes_display');
            if ($sameSessionRetry && $wasEnabled && is_array($pendingCodes) && $pendingCodes !== []) {
                return $this->recoveryCodesPage($pendingCodes);
            }
        } else {
            $recovery = strtoupper((string) preg_replace('/\s+/u', '', $raw));
            $used = $wasEnabled ? DB::table('oidc_recovery_codes')->where('user_id', $user->id)
                ->where('code_hash', hash('sha256', $recovery))->whereNull('used_at')
                ->update(['used_at' => now()]) : 0;
            if ($used !== 1) {
                return $this->retryAuthenticator($request, $user, 'Código inválido ou expirado. Confira o código no aplicativo e tente de novo.');
            }
        }
        $request->session()->forget('oidc_authorization_request');
        $request->session()->put(['oidc_authenticated_at' => now()->timestamp, 'oidc_authenticated_user' => (string) $user->id]);
        if (! $wasEnabled && $codes !== []) {
            $request->session()->put(['oidc_recovery_codes_display' => $codes, 'oidc_authorization_request' => $auth, 'oidc_mfa_method' => 'totp']);

            return $this->recoveryCodesPage($codes);
        }
        $request->session()->put('oidc_mfa_method', $method);

        return $this->finishAuthorization($request, $auth, $user);
    }

    public function continueAfterRecoveryCodes(Request $request): Response
    {
        $codes = $request->session()->pull('oidc_recovery_codes_display');
        $auth = $request->session()->pull('oidc_authorization_request');
        abort_unless(is_array($codes) && is_array($auth), 400);
        if (now()->timestamp - (int) $request->session()->get('oidc_authenticated_at', 0) > 45) {
            $request->session()->put('oidc_authorization_request', $auth);

            return $this->verificationPage('Confirme sua identidade novamente', 'Como demorou para guardar os códigos, confirme o código do autenticador para continuar.',
                '', ! $this->passwordRecentlyVerified($request));
        }

        return $this->finishAuthorization($request, $auth, Auth::guard('web')->user());
    }

    /** Recebe a unidade escolhida, confere de novo as lotações da conta e emite o código com ela. */
    public function chooseUnit(Request $request): Response
    {
        $pending = $request->session()->pull('oidc_unit_choice');
        abort_unless(is_array($pending) && is_array($pending['auth'] ?? null), 400);
        $user = Auth::guard('web')->user();
        abort_unless($user && $user->status === 'ativa' && $user->email_verified_at, 401);
        // A escolha pertence a quem passou pelo autenticador; outra conta na mesma sessão recomeça a verificação.
        abort_unless(hash_equals((string) ($pending['user_id'] ?? ''), (string) $user->id), 401);
        $units = $this->lawUnitsFor($user);
        $unit = collect($units)->firstWhere('key', (string) $request->input('unit'));
        if (now()->timestamp - (int) ($pending['at'] ?? 0) > self::UNIT_CHOICE_SECONDS) {
            $request->session()->put('oidc_authorization_request', $pending['auth']);
            if ($unit) {
                $request->session()->put('oidc_unit_selected', ['user_id' => (string) $user->id, 'key' => $unit['key']]);
            }

            return redirect('/oauth/authorize');
        }
        if (! $unit) {
            $request->session()->put('oidc_unit_choice', $pending);

            return $this->unitChoicePage($request, $units, 'Escolha uma das unidades da lista.')->setStatusCode(422);
        }

        return $this->issueCode($pending['auth'], $user, $unit)
            ->withCookie(cookie(self::UNIT_COOKIE, $unit['key'], 60 * 24 * 365, '/oauth', null, $request->isSecure(), true, false, 'lax'));
    }

    /** O autenticador foi confirmado por esta conta, nesta sessão, há menos de 30 min, sem códigos de recuperação pendentes. */
    private function mfaRecentlyConfirmed(Request $request, User $user): bool
    {
        $at = (int) $request->session()->get('oidc_authenticated_at', 0);

        return $user->oidc_totp_enabled_at !== null
            && $at > 0 && now()->timestamp - $at <= self::MFA_REUSE_SECONDS
            && hash_equals((string) $request->session()->get('oidc_authenticated_user', ''), (string) $user->id)
            && $request->session()->has('oidc_mfa_method')
            && ! $request->session()->has('oidc_recovery_codes_display');
    }

    private function passwordRecentlyVerified(Request $request): bool
    {
        $verifiedAt = (int) $request->session()->get('cloud_password_verified_at', 0);

        return $verifiedAt > 0 && now()->timestamp - $verifiedAt <= self::PASSWORD_REUSE_SECONDS;
    }

    /**
     * Depois do autenticador: o Fokus Law recebe a unidade escolhida aqui, onde as lotações são cadastradas.
     * Com uma só unidade (ou nenhuma, que o Law recusa com a própria mensagem), segue direto.
     */
    private function finishAuthorization(Request $request, array $auth, User $user): Response
    {
        if (($auth['client_id'] ?? null) !== config('services.fokus_oidc.client_id')) {
            return $this->issueCode($auth, $user);
        }
        $units = $this->lawUnitsFor($user);
        // Empresa escolhida na tela de login: vale uma vez, para não prender a sessão a ela.
        $login = $request->session()->pull('oidc_login_company');
        if ($units && is_array($login) && ($login['user_id'] ?? null) === (string) $user->id) {
            $inCompany = array_values(array_filter($units, fn (array $unit): bool => $unit['company_id'] === ($login['company_id'] ?? null)));
            if (! $inCompany) {
                $this->rememberUnitChoice($request, $auth, $user);

                return $this->unitChoicePage($request, $units, 'Sua conta não tem unidade do Fokus Law na empresa escolhida. Escolha uma destas.');
            }
            $units = $inCompany;
        }
        if (count($units) <= 1) {
            return $this->issueCode($auth, $user, $units[0] ?? null);
        }
        // Escolha feita antes de o autenticador ser pedido de novo por demora: vale se ainda estiver na lista.
        $selected = $request->session()->pull('oidc_unit_selected');
        $remembered = is_array($selected) && ($selected['user_id'] ?? null) === (string) $user->id
            ? collect($units)->firstWhere('key', (string) ($selected['key'] ?? '')) : null;
        if ($remembered) {
            return $this->issueCode($auth, $user, $remembered);
        }
        $this->rememberUnitChoice($request, $auth, $user);

        return $this->unitChoicePage($request, $units);
    }

    private function rememberUnitChoice(Request $request, array $auth, User $user): void
    {
        $request->session()->put('oidc_unit_choice', ['auth' => $auth, 'user_id' => (string) $user->id, 'at' => now()->timestamp]);
    }

    /**
     * Lotações ativas da conta em setores ligados ao Law, com perfil que dá acesso ao Law.
     *
     * @return list<array{key: string, company_id: string, organization_id: string, unit_id: string, unit_name: string, company_name: string, role: string}>
     */
    private function lawUnitsFor(User $user): array
    {
        $rows = DB::table('law_unit_memberships as lum')
            ->join('law_units as unit', function ($join): void {
                $join->on('unit.id', '=', 'lum.law_unit_id')->on('unit.company_id', '=', 'lum.company_id');
            })
            ->join('law_access_roles as role', 'role.id', '=', 'lum.law_access_role_id')
            ->join('company_memberships as membership', 'membership.id', '=', 'lum.company_membership_id')
            ->join('companies as company', 'company.id', '=', 'lum.company_id')
            ->where('membership.user_id', $user->id)->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->where('lum.status', 'ativo')->whereNull('lum.deleted_at')
            ->where('unit.status', 'ativo')->whereNotNull('unit.law_organization_id')->whereNotNull('unit.law_unit_id')
            ->where('company.status', 'ativa')->whereNull('company.deleted_at')
            ->whereIn('role.code', array_keys(LawUnitProjection::ROLE_MAP))
            ->orderBy('company.legal_name')->orderBy('unit.name')->limit(50)
            ->get(['lum.company_id', 'unit.law_organization_id', 'unit.law_unit_id', 'unit.name as unit_name', 'company.legal_name as company_name', 'role.code as role_code']);

        // O administrador da empresa entra em todos os setores dela sem lotação própria; onde tiver lotação, vale a lotação.
        $administered = DB::table('company_memberships as membership')
            ->join('roles as company_role', 'company_role.id', '=', 'membership.role_id')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->join('law_units as unit', 'unit.company_id', '=', 'membership.company_id')
            ->where('membership.user_id', $user->id)->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->where('company_role.code', 'admin')
            ->where('unit.status', 'ativo')->whereNotNull('unit.law_organization_id')->whereNotNull('unit.law_unit_id')
            ->where('company.status', 'ativa')->whereNull('company.deleted_at')
            ->whereNotExists(fn ($query) => $query->from('law_unit_memberships as own')
                ->whereColumn('own.law_unit_id', 'unit.id')->whereColumn('own.company_membership_id', 'membership.id'))
            ->orderBy('company.legal_name')->orderBy('unit.name')->limit(50)
            ->get(['membership.company_id', 'unit.law_organization_id', 'unit.law_unit_id', 'unit.name as unit_name', 'company.legal_name as company_name', DB::raw("'unit_admin' as role_code")]);

        $units = [];
        foreach ($rows->concat($administered) as $row) {
            $key = $row->law_organization_id.'|'.$row->law_unit_id;
            $units[$key] ??= [
                'key' => $key, 'company_id' => (string) $row->company_id, 'organization_id' => (string) $row->law_organization_id, 'unit_id' => (string) $row->law_unit_id,
                'unit_name' => (string) $row->unit_name, 'company_name' => (string) $row->company_name,
                'role' => self::ROLE_LABELS[$row->role_code] ?? 'Servidor',
            ];
        }

        return array_values($units);
    }

    /** @param  list<array{key: string, unit_name: string, company_name: string, role: string}>  $units */
    private function unitChoicePage(Request $request, array $units, ?string $error = null): Response
    {
        $last = (string) $request->cookie(self::UNIT_COOKIE, '');
        $keys = array_column($units, 'key');
        $selected = in_array($last, $keys, true) ? $last : $keys[0];
        $groups = [];
        foreach ($units as $unit) {
            $groups[$unit['company_name']][] = $unit;
        }
        $list = '';
        foreach ($groups as $company => $items) {
            $list .= '<p class="law-unit-group">'.e($company).'</p>';
            foreach ($items as $unit) {
                $list .= '<label class="law-unit-option"><input type="radio" name="unit" value="'.e($unit['key']).'"'.($unit['key'] === $selected ? ' checked' : '').'>'
                    .'<span class="law-unit-avatar" aria-hidden="true">'.e($this->unitInitials($unit['unit_name'])).'</span>'
                    .'<span class="law-unit-text"><span class="law-unit-name">'.e($unit['unit_name']).'</span><span class="law-unit-role">'.e($unit['role']).'</span></span>'
                    .($unit['key'] === $last ? '<span class="law-unit-last">Último acesso</span>' : '').'</label>';
            }
        }
        $body = '<form method="post" action="/oauth/authorize/unit" class="law-recovery-form law-unit-form" data-login-leave>'
            .'<input type="hidden" name="_token" value="'.e(csrf_token()).'">'
            .'<fieldset class="law-unit-list"><legend class="law-visually-hidden">Unidades</legend>'.$list.'</fieldset>'
            .($error ? '<p class="form-message law-recovery-message" data-state="error" role="alert">'.e($error).'</p>' : '')
            .'<button class="fs-btn fs-btn-primary law-submit" type="submit">Continuar</button></form>'
            .'<div class="law-login-foot"><span class="law-login-security">Sua última escolha fica marcada neste dispositivo.</span></div>';

        return $this->authCardPage('Escolha a unidade | Fokus Cloud', 'Acesso confirmado', 'Onde você quer entrar?',
            'Mostramos apenas as unidades do Fokus Law a que sua conta está vinculada.', $body);
    }

    private function unitInitials(string $name): string
    {
        if (preg_match('/^\s*(\d+\s*[ªº]?)/u', $name, $match)) {
            return preg_replace('/\s+/u', '', $match[1]);
        }
        $words = array_filter(preg_split('/\s+/u', $name) ?: [], fn ($word) => mb_strlen($word) > 2);
        $initials = implode('', array_map(fn ($word) => mb_strtoupper(mb_substr($word, 0, 1)), array_slice(array_values($words), 0, 2)));

        return $initials !== '' ? $initials : mb_strtoupper(mb_substr($name, 0, 2));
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
        // ADR-0003: marca de suporte só para administrador da plataforma ativo, vinculado a esta conta, com permissão,
        // e só no token do próprio Law: os demais clientes OIDC não precisam saber quem é da plataforma (REI-791, I5).
        if ($input['client_id'] === config('services.fokus_oidc.client_id')) {
            // Jorge, 01/01/2027: os avisos do Law vão ao e-mail do cadastro, já confirmado aqui. Os demais clientes não o recebem.
            $claims['email'] = mb_strtolower(trim((string) $user->email));
            if ($this->hasLawSupportAuthority($user)) {
                $claims['fokus_platform_support'] = true;
            }
        }
        if ($token->law_organization_id && $token->law_unit_id) {
            $claims['fokus_law_unit'] = ['organization_id' => $token->law_organization_id, 'unit_id' => $token->law_unit_id];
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

    /** @param  array{organization_id: string, unit_id: string}|null  $unit */
    private function issueCode(array $data, User $user, ?array $unit = null): Response
    {
        $code = $this->base64url(random_bytes(32));
        DB::table('oidc_authorization_codes')->insert([
            'code_hash' => hash('sha256', $code), 'user_id' => $user->id, 'client_id' => $data['client_id'],
            'redirect_uri' => $data['redirect_uri'], 'nonce' => $data['nonce'], 'code_challenge' => $data['code_challenge'],
            'mfa_method' => session('oidc_mfa_method', 'totp'),
            'law_organization_id' => $unit['organization_id'] ?? null, 'law_unit_id' => $unit['unit_id'] ?? null,
            'authenticated_at' => now()->setTimestamp((int) session('oidc_authenticated_at', now()->timestamp)),
            'expires_at' => now()->addMinute(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        $target = $data['redirect_uri'].'?'.http_build_query(['code' => $code, 'state' => $data['state']]);
        // Depois de um formulário, o navegador aplica form-action a cada redirecionamento, e o servidor web de produção
        // substitui a política desta página pela geral, que só permite a própria origem: o retorno ao sistema era bloqueado
        // e a pessoa ficava parada na tela do código (26/12/2026). Uma página que segue sozinha não depende dessa regra.
        $response = request()->isMethod('GET') ? redirect()->away($target) : $this->continuePage($target);
        // O cliente OIDC principal é o Fokus Law: entrar por ele faz o /entrar abrir no lado do Law da próxima vez.
        if ($data['client_id'] === config('services.fokus_oidc.client_id')) {
            $response->withCookie(cookie(self::SYSTEM_COOKIE, 'law', 60 * 24 * 365, '/', null, request()->isSecure(), false, false, 'lax'));
        }

        return $response;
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

    private function verificationPage(string $title, string $description, string $before = '', bool $askPassword = true, ?string $error = null): Response
    {
        $form = $before.'<form method="post" action="/oauth/authorize/verify" class="law-recovery-form" data-login-leave>'
            .'<input type="hidden" name="_token" value="'.e(csrf_token()).'">'
            .($askPassword ? '<label class="form-field" for="totp-password"><span class="fs-form-label">Senha</span>'
            .'<input class="fs-form-control" id="totp-password" name="password" type="password" autocomplete="current-password" required></label>' : '')
            .'<label class="form-field" for="totp-code"><span class="fs-form-label">Código do autenticador ou de recuperação</span>'
            .'<input class="fs-form-control law-totp-code" id="totp-code" name="code" autocomplete="one-time-code" inputmode="text" maxlength="64" placeholder="000000" required></label>'
            .($error ? '<p class="form-message law-recovery-message" data-state="error" role="alert">'.e($error).'</p>' : '')
            .'<button class="fs-btn fs-btn-primary law-submit" type="submit">Confirmar e continuar</button></form>'
            .'<div class="law-login-foot"><span class="law-login-security">Perdeu o celular? Use um código de recuperação.</span></div>';

        return $this->authCardPage('Verificação | Fokus Cloud', 'Verificação em duas etapas', $title, $description, $form);
    }

    private function continuePage(string $target): Response
    {
        return $this->authCardPage('Entrando | Fokus Cloud', 'Acesso confirmado', 'Entrando…', 'Você será levado ao sistema em instantes.',
            '<p><a class="fs-btn fs-btn-primary law-submit" href="'.e($target).'">Continuar</a></p>',
            '<meta http-equiv="refresh" content="0;url='.e($target).'">');
    }

    private function recoveryCodesPage(array $codes): Response
    {
        $list = implode('', array_map(fn ($code) => '<li><code>'.e($code).'</code></li>', $codes));
        $body = '<ol class="law-recovery-codes">'.$list.'</ol>'
            .'<form method="post" action="/oauth/authorize/continue" class="law-recovery-form" data-login-leave>'
            .'<input type="hidden" name="_token" value="'.e(csrf_token()).'">'
            .'<button class="fs-btn fs-btn-primary law-submit" type="submit">Guardei os códigos e continuar</button></form>';

        return $this->authCardPage('Códigos de recuperação | Fokus Cloud', 'Verificação em duas etapas', 'Guarde seus códigos de recuperação',
            'Cada código pode ser usado uma vez, se você perder acesso ao aplicativo autenticador. Esta tela aparece somente agora.', $body);
    }

    /** Mesmo card de vidro da tela /entrar (auth/entrar.css), para as etapas do autenticador. */
    private function authCardPage(string $documentTitle, string $kicker, string $title, string $description, string $body, string $head = ''): Response
    {
        return $this->privateHtml('<!doctype html><html lang="pt-BR"><head><meta name="robots" content="noindex, nofollow"><meta charset="utf-8">'
            .'<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#1b1028"><title>'.e($documentTitle).'</title>'.$head
            .'<link rel="stylesheet" href="/assets/css/shared/fokus.css?v=20261123-fokus-styles-3-0-0">'
            .'<link rel="stylesheet" href="/marketing/products/fokus-law.css?v=20261013-law-horizontal-overflow-v1">'
            .'<link rel="stylesheet" href="/auth/checkout.css?v=20261014-shared-register-consent-links-v2">'
            .'<link rel="stylesheet" href="/auth/recuperar-senha.css?v=20261014-shared-auth-card-v1">'
            .'<link rel="stylesheet" href="/auth/entrar.css?v=20261210-lead-azul-v2"></head>'
            .'<body class="shared-register-page law-checkout-page law-recovery-page law-login-page"><main class="checkout-wrap">'
            .'<section class="auth-card law-login-card law-checkout-card law-recovery-card law-login-glass" aria-labelledby="auth-step-title">'
            .'<a class="law-checkout-brand law-login-brand" href="/"><span class="law-login-logo" aria-hidden="true">F</span>FOKUS CLOUD</a>'
            .'<div class="card-heading law-login-heading"><p class="section-kicker">'.e($kicker).'</p>'
            .'<h1 class="fs-card-title" id="auth-step-title">'.e($title).'</h1><p class="card-description">'.e($description).'</p></div>'
            .$body.'</section></main>'
            .'<script src="/assets/js/libs/qrcode-generator.js"></script>'
            .'<script src="/assets/js/platform-totp-enroll.js?v=20261210-totp-enroll1"></script>'
            .'<script src="/auth/verificacao.js?v=20261211-voltar-cache-v1"></script></body></html>');
    }

    private function keyId(): string
    {
        return (string) config('services.fokus_oidc.key_id', 'fokus-cloud-2026-01');
    }

    private function base64url(string $value): string
    {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }
}
