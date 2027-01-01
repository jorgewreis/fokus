<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class OidcProtocolTest extends TestCase
{
    use RefreshDatabase;

    private string $keyPath;

    protected function setUp(): void
    {
        parent::setUp();
        $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]);
        openssl_pkey_export($key, $privateKey);
        $this->keyPath = tempnam(sys_get_temp_dir(), 'fokus-oidc-');
        file_put_contents($this->keyPath, $privateKey);
        config([
            'services.fokus_oidc.issuer' => 'https://cloud.example.test',
            'services.fokus_oidc.client_id' => 'fokus-law-web',
            'services.fokus_oidc.redirect_uri' => 'https://law.example.test/auth/callback',
            'services.fokus_oidc.private_key_path' => $this->keyPath,
            'services.fokus_oidc.key_id' => 'test-key',
        ]);
    }

    protected function tearDown(): void
    {
        @unlink($this->keyPath);
        parent::tearDown();
    }

    public function test_metadata_publishes_code_flow_and_pkce_contract(): void
    {
        $this->get('/.well-known/openid-configuration')
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-cache, private')
            ->assertJsonPath('issuer', 'https://cloud.example.test')
            ->assertJsonPath('authorization_endpoint', 'https://cloud.example.test/oauth/authorize')
            ->assertJsonPath('code_challenge_methods_supported.0', 'S256')
            ->assertJsonPath('id_token_signing_alg_values_supported.0', 'RS256');
    }

    public function test_registered_extra_client_gets_its_own_redirect_and_unknown_clients_are_refused(): void
    {
        config(['services.fokus_oidc.extra_clients' => ['fokus-vara-web' => 'https://dev.vara.example.test/oidc_callback.php']]);
        $base = ['response_type' => 'code', 'scope' => 'openid', 'state' => str_repeat('s', 32),
            'nonce' => str_repeat('n', 32), 'code_challenge' => str_repeat('c', 43), 'code_challenge_method' => 'S256'];

        $this->get('/oauth/authorize?'.http_build_query($base + ['client_id' => 'fokus-vara-web',
            'redirect_uri' => 'https://dev.vara.example.test/oidc_callback.php']))
            ->assertRedirect();

        $this->get('/oauth/authorize?'.http_build_query($base + ['client_id' => 'fokus-vara-web',
            'redirect_uri' => 'https://law.example.test/auth/callback']))
            ->assertStatus(400);

        $this->get('/oauth/authorize?'.http_build_query($base + ['client_id' => 'cliente-desconhecido',
            'redirect_uri' => 'https://dev.vara.example.test/oidc_callback.php']))
            ->assertStatus(400);
    }

    public function test_jwks_exposes_only_the_public_signing_key(): void
    {
        $response = $this->getJson('/api/oauth/jwks.json')->assertOk()->assertHeader('Cache-Control', 'no-cache, private');
        $this->assertSame('test-key', $response->json('keys.0.kid'));
        $this->assertSame('RSA', $response->json('keys.0.kty'));
        $this->assertArrayNotHasKey('d', $response->json('keys.0'));
    }

    public function test_jwks_publishes_rotation_keys_for_verification_only(): void
    {
        $next = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]);
        $nextPath = tempnam(sys_get_temp_dir(), 'fokus-oidc-next-');
        file_put_contents($nextPath, openssl_pkey_get_details($next)['key']);
        config(['services.fokus_oidc.published_public_keys' => [
            'next-key' => $nextPath, 'test-key' => $nextPath, 'missing-key' => '/nao/existe.pem',
        ]]);

        try {
            $keys = $this->getJson('/api/oauth/jwks.json')->assertOk()->json('keys');
        } finally {
            @unlink($nextPath);
        }

        // A chave de assinatura vem primeiro; a adicional entra só com a parte pública; kid repetido e arquivo ausente ficam de fora.
        $this->assertSame(['test-key', 'next-key'], array_column($keys, 'kid'));
        $this->assertArrayNotHasKey('d', $keys[1]);
        $this->assertSame(rtrim(strtr(base64_encode(openssl_pkey_get_details($next)['rsa']['n']), '+/', '-_'), '='), $keys[1]['n']);
    }

    public function test_authorization_rejects_unregistered_redirect_uri(): void
    {
        $this->get('/oauth/authorize?'.http_build_query([
            'response_type' => 'code', 'client_id' => 'fokus-law-web',
            'redirect_uri' => 'https://attacker.example/callback', 'scope' => 'openid',
            'state' => str_repeat('s', 32), 'nonce' => str_repeat('n', 32),
            'code_challenge' => str_repeat('c', 43), 'code_challenge_method' => 'S256',
        ]))->assertBadRequest();
    }

    public function test_unauthenticated_authorization_preserves_the_valid_request_for_login_resume(): void
    {
        $this->withSession(['oidc_authorization_request' => ['redirect_uri' => 'https://old.example/callback']])
            ->get('/oauth/authorize?'.http_build_query([
                'response_type' => 'code', 'client_id' => 'fokus-law-web',
                'redirect_uri' => 'https://law.example.test/auth/callback', 'scope' => 'openid',
                'state' => str_repeat('s', 32), 'nonce' => str_repeat('n', 32),
                'code_challenge' => str_repeat('c', 43), 'code_challenge_method' => 'S256',
            ]))->assertRedirect('/entrar');

        $this->assertSame('https://law.example.test/auth/callback', session('oidc_authorization_request.redirect_uri'));
    }

    public function test_authorization_pages_let_forms_redirect_to_the_registered_callback_only(): void
    {
        $policy = $this->get('/oauth/authorize')->headers->get('Content-Security-Policy');
        $this->assertStringContainsString("form-action 'self' https://law.example.test;", $policy);

        $this->assertStringContainsString("form-action 'self';", $this->get('/entrar')->headers->get('Content-Security-Policy'));

        config(['services.fokus_oidc.extra_clients' => ['fokus-vara-web' => 'https://dev.vara.example.test/oidc_callback.php']]);
        $this->assertStringContainsString(
            "form-action 'self' https://law.example.test https://dev.vara.example.test;",
            $this->get('/oauth/authorize')->headers->get('Content-Security-Policy')
        );
        $this->assertStringContainsString("form-action 'self';", $this->get('/entrar')->headers->get('Content-Security-Policy'));
    }

    public function test_token_endpoint_checks_pkce_and_consumes_authorization_code_once(): void
    {
        $userId = 'USR'.str_repeat('A', 27);
        DB::table('users')->insert([
            'id' => $userId, 'name' => 'Synthetic OIDC User', 'cpf' => '52998224725', 'email' => 'oidc@example.test',
            'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'email_verified_at' => now(),
            'oidc_totp_secret' => encrypt('JBSWY3DPEHPK3PXP'), 'oidc_totp_enabled_at' => now(),
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $code = str_repeat('c', 43);
        $verifier = str_repeat('v', 43);
        $challenge = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
        DB::table('oidc_authorization_codes')->insert([
            'code_hash' => hash('sha256', $code), 'user_id' => $userId, 'client_id' => 'fokus-law-web',
            'redirect_uri' => 'https://law.example.test/auth/callback', 'nonce' => str_repeat('n', 32),
            'code_challenge' => $challenge, 'mfa_method' => 'totp', 'authenticated_at' => now(),
            'expires_at' => now()->addMinute(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $payload = ['grant_type' => 'authorization_code', 'code' => $code, 'client_id' => 'fokus-law-web',
            'redirect_uri' => 'https://law.example.test/auth/callback', 'code_verifier' => $verifier];

        $response = $this->postJson('/api/oauth/token', $payload)->assertOk()->assertJsonStructure(['id_token', 'access_token', 'token_type']);
        $claims = json_decode(base64_decode(strtr(explode('.', $response->json('id_token'))[1], '-_', '+/')), true);
        $this->assertSame('Synthetic OIDC User', $claims['name']);
        $this->assertSame('52998224725', $claims['cpf']);
        $this->assertSame('oidc@example.test', $claims['email']);
        $this->postJson('/api/oauth/token', $payload)->assertBadRequest();
    }

    public function test_support_claim_is_issued_only_to_a_linked_active_admin_with_the_law_support_permission(): void
    {
        $roleId = 'PRL'.str_repeat('S', 27);
        $permissionId = DB::table('platform_permissions')->where('code', 'platform.law_support')->value('id');
        DB::table('platform_roles')->insert(['id' => $roleId, 'code' => 'suporte_law_teste', 'name' => 'Suporte', 'created_at' => now(), 'updated_at' => now()]);
        DB::table('platform_role_permissions')->insert(['platform_role_id' => $roleId, 'platform_permission_id' => $permissionId]);
        $adminId = 'PAD'.str_repeat('S', 27);
        DB::table('platform_admins')->insert([
            'id' => $adminId, 'name' => 'Suporte', 'email' => 'suporte@example.test', 'password' => Hash::make('synthetic-password'),
            'status' => 'ativo', 'platform_role_id' => $roleId, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $userId = 'USR'.str_repeat('S', 27);
        DB::table('users')->insert([
            'id' => $userId, 'name' => 'Synthetic Support', 'cpf' => '52998224725', 'email' => 'support@example.test',
            'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'email_verified_at' => now(),
            'oidc_totp_secret' => encrypt('JBSWY3DPEHPK3PXP'), 'oidc_totp_enabled_at' => now(),
            'platform_admin_id' => $adminId, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->assertTrue($this->tokenClaimsFor($userId, 'a')['fokus_platform_support'] ?? false);

        DB::table('platform_admins')->where('id', $adminId)->update(['manual_blocked_at' => now()]);
        $this->assertArrayNotHasKey('fokus_platform_support', $this->tokenClaimsFor($userId, 'b'));

        DB::table('platform_admins')->where('id', $adminId)->update(['manual_blocked_at' => null]);
        DB::table('platform_role_permissions')->where('platform_role_id', $roleId)->delete();
        $this->assertArrayNotHasKey('fokus_platform_support', $this->tokenClaimsFor($userId, 'c'));
        // REI-791, I5: com a autoridade restaurada, outro cliente OIDC do mesmo emissor não recebe a marca.
        DB::table('platform_role_permissions')->insert(['platform_role_id' => $roleId, 'platform_permission_id' => $permissionId]);
        config(['services.fokus_oidc.extra_clients' => ['vara-legado' => 'https://vara.example.test/callback']]);
        $otherClient = $this->tokenClaimsFor($userId, 'd', 'vara-legado', 'https://vara.example.test/callback');
        $this->assertArrayNotHasKey('fokus_platform_support', $otherClient);
        // O e-mail da conta também é só do Law.
        $this->assertArrayNotHasKey('email', $otherClient);
        $this->assertTrue($this->tokenClaimsFor($userId, 'e')['fokus_platform_support'] ?? false);
    }

    /** @return array<string, mixed> */
    private function tokenClaimsFor(string $userId, string $seed, string $clientId = 'fokus-law-web', string $redirectUri = 'https://law.example.test/auth/callback'): array
    {
        $code = str_repeat($seed, 43);
        $verifier = str_repeat('v', 43);
        $challenge = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
        DB::table('oidc_authorization_codes')->insert([
            'code_hash' => hash('sha256', $code), 'user_id' => $userId, 'client_id' => $clientId,
            'redirect_uri' => $redirectUri, 'nonce' => str_repeat('n', 32),
            'code_challenge' => $challenge, 'mfa_method' => 'totp', 'authenticated_at' => now(),
            'expires_at' => now()->addMinute(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $response = $this->postJson('/api/oauth/token', ['grant_type' => 'authorization_code', 'code' => $code, 'client_id' => $clientId,
            'redirect_uri' => $redirectUri, 'code_verifier' => $verifier])->assertOk();

        return json_decode(base64_decode(strtr(explode('.', $response->json('id_token'))[1], '-_', '+/')), true);
    }

    public function test_initial_totp_activation_is_audited_without_recording_secrets_or_codes(): void
    {
        $userId = 'USR'.str_repeat('B', 27);
        $secret = 'JBSWY3DPEHPK3PXP';
        DB::table('users')->insert([
            'id' => $userId, 'name' => 'Synthetic MFA User', 'cpf' => '12345678902', 'email' => 'mfa@example.test',
            'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'email_verified_at' => now(),
            'oidc_totp_secret' => Crypt::encryptString($secret), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $counter = intdiv(now()->timestamp, 30);
        $binarySecret = $this->decodeBase32($secret);
        $digest = hash_hmac('sha1', pack('N*', 0).pack('N*', $counter), $binarySecret, true);
        $offset = ord($digest[19]) & 0x0F;
        $value = ((ord($digest[$offset]) & 0x7F) << 24) | ((ord($digest[$offset + 1]) & 0xFF) << 16)
            | ((ord($digest[$offset + 2]) & 0xFF) << 8) | (ord($digest[$offset + 3]) & 0xFF);
        $code = str_pad((string) ($value % 1_000_000), 6, '0', STR_PAD_LEFT);

        $response = $this->actingAs(User::findOrFail($userId))
            ->withSession(['oidc_authorization_request' => ['client_id' => 'fokus-law-web']])
            ->post('/oauth/authorize/verify', ['password' => 'synthetic-password', 'code' => $code]);

        $response->assertOk()->assertSee('Guarde seus códigos de recuperação');
        $event = DB::table('platform_audit_events')->where('action', 'customer.mfa_activated')->first();
        $this->assertNotNull($event);
        $this->assertSame($userId, $event->entity_id);
        $this->assertSame('customer', $event->actor_type);
        $this->assertStringNotContainsString($secret, $event->metadata);
        $this->assertStringNotContainsString($code, $event->metadata);
    }

    public function test_recent_authenticator_confirmation_is_reused_by_a_new_authorization_request_of_the_same_session(): void
    {
        // Relógio parado: a comparação abaixo é em segundos e falhava quando o segundo virava no meio do teste.
        $this->freezeSecond();
        $user = $this->mfaUser('USR'.str_repeat('C', 27), '12345678903');
        $query = $this->authorizationQuery();

        $reused = $this->actingAs($user)
            ->withSession(['oidc_authenticated_at' => now()->subMinutes(5)->timestamp, 'oidc_authenticated_user' => (string) $user->id, 'oidc_mfa_method' => 'totp'])
            ->get('/oauth/authorize?'.http_build_query($query));

        $reused->assertRedirect();
        $this->assertStringStartsWith('https://law.example.test/auth/callback?code=', (string) $reused->headers->get('Location'));
        $this->assertSame(now()->subMinutes(5)->timestamp, (int) strtotime((string) DB::table('oidc_authorization_codes')->value('authenticated_at')));
    }

    public function test_authenticator_is_asked_again_when_confirmation_is_old_or_from_another_account(): void
    {
        $user = $this->mfaUser('USR'.str_repeat('D', 27), '12345678904');
        $query = $this->authorizationQuery();

        $old = $this->actingAs($user)
            ->withSession(['oidc_authenticated_at' => now()->subMinutes(31)->timestamp, 'oidc_authenticated_user' => (string) $user->id, 'oidc_mfa_method' => 'totp'])
            ->get('/oauth/authorize?'.http_build_query($query));
        $old->assertOk()->assertSee('Confirme sua identidade');

        $other = $this->actingAs($user)
            ->withSession(['oidc_authenticated_at' => now()->timestamp, 'oidc_authenticated_user' => 'USR'.str_repeat('Z', 27), 'oidc_mfa_method' => 'totp'])
            ->get('/oauth/authorize?'.http_build_query($query));
        $other->assertOk()->assertSee('Confirme sua identidade');
        $this->assertSame(0, DB::table('oidc_authorization_codes')->count());
    }

    public function test_continue_after_recovery_codes_is_rate_limited(): void
    {
        $user = $this->mfaUser('usr_continue_throttle', '11144477735');

        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->actingAs($user)->post('/oauth/authorize/continue')->assertStatus(400);
        }
        $this->actingAs($user)->post('/oauth/authorize/continue')->assertStatus(429);
    }

    private function mfaUser(string $id, string $cpf): User
    {
        DB::table('users')->insert([
            'id' => $id, 'name' => 'Synthetic MFA User', 'cpf' => $cpf, 'email' => $id.'@example.test',
            'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'email_verified_at' => now(),
            'oidc_totp_secret' => Crypt::encryptString('JBSWY3DPEHPK3PXP'), 'oidc_totp_enabled_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /** @return array<string, string> */
    private function authorizationQuery(): array
    {
        return [
            'response_type' => 'code', 'client_id' => 'fokus-law-web', 'redirect_uri' => 'https://law.example.test/auth/callback',
            'scope' => 'openid', 'state' => str_repeat('s', 20), 'nonce' => str_repeat('n', 20),
            'code_challenge' => str_repeat('A', 43), 'code_challenge_method' => 'S256',
        ];
    }

    private function decodeBase32(string $secret): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        foreach (str_split($secret) as $character) {
            $bits .= str_pad(decbin(strpos($alphabet, $character)), 5, '0', STR_PAD_LEFT);
        }
        $bytes = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $bytes .= chr(bindec($byte));
            }
        }

        return $bytes;
    }
}
