<?php

namespace Tests\Feature;

use App\Http\Controllers\OidcController;
use App\Models\User;
use App\Services\LawAuthorizationService;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Escolha da unidade do Law no Cloud, depois do autenticador, e a etapa do autenticador sem repetir a senha. */
class OidcUnitChoiceTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'JBSWY3DPEHPK3PXP';

    private const RETURN_PAGE = '<meta http-equiv="refresh" content="0;url=https://law.example.test/auth/callback?code=';

    private string $keyPath;

    private User $user;

    private string $companyId;

    private string $membershipId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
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
        $this->user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Pessoa Sintética', 'cpf' => '52998224725', 'email' => 'unidade@example.test',
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $this->user->forceFill(['oidc_totp_secret' => Crypt::encryptString(self::SECRET), 'oidc_totp_enabled_at' => now()])->save();
        $this->companyId = PrefixedUlid::make('COM');
        DB::table('companies')->insert([
            'id' => $this->companyId, 'document_type' => 'cpf', 'document_number' => '52998224725',
            'legal_name' => 'Comarca Sintética', 'status' => 'ativa', 'version' => 1,
            'created_by' => $this->user->id, 'updated_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->membershipId = PrefixedUlid::make('MEM');
        DB::table('company_memberships')->insert([
            'id' => $this->membershipId, 'company_id' => $this->companyId, 'user_id' => $this->user->id,
            'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'version' => 1,
            'created_by' => $this->user->id, 'updated_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    protected function tearDown(): void
    {
        @unlink($this->keyPath);
        parent::tearDown();
    }

    public function test_totp_step_skips_the_password_right_after_login_and_asks_it_later(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $auth = $this->authorizationRequest();

        $page = $this->actingAs($this->user)->withSession(['oidc_authorization_request' => $auth, 'cloud_password_verified_at' => now()->timestamp])
            ->get('/oauth/authorize');
        $page->assertOk()->assertDontSee('name="password"', false);

        $this->actingAs($this->user)->withSession(['oidc_authorization_request' => $auth, 'cloud_password_verified_at' => now()->timestamp])
            ->post('/oauth/authorize/verify', ['code' => $this->totp(0)])
            ->assertOk()->assertHeaderMissing('Location')->assertSee(self::RETURN_PAGE, false);

        $this->actingAs($this->user)->withSession(['oidc_authorization_request' => $auth, 'cloud_password_verified_at' => now()->subMinutes(11)->timestamp])
            ->post('/oauth/authorize/verify', ['code' => $this->totp(1)])
            ->assertStatus(422);
    }

    public function test_single_unit_goes_straight_to_law_with_the_unit_in_the_token(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');

        $response = $this->actingAs($this->user)
            ->withSession(['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp])
            ->post('/oauth/authorize/verify', ['code' => $this->totp(0)]);

        $claims = $this->claimsFromReturn($response);
        $this->assertSame(['organization_id' => 'tjba', 'unit_id' => 'vara-1'], $claims['fokus_law_unit']);
    }

    public function test_company_administrator_reaches_a_linked_unit_without_an_assignment_of_their_own(): void
    {
        DB::table('law_units')->insert([
            'id' => PrefixedUlid::make('LUN'), 'company_id' => $this->companyId, 'name' => 'Cartório Sintético', 'status' => 'ativo',
            'law_organization_id' => 'tjba', 'law_unit_id' => 'vara-9',
            'created_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $verify = fn (int $step) => $this->actingAs($this->user)
            ->withSession(['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp])
            ->post('/oauth/authorize/verify', ['code' => $this->totp($step)]);

        $claims = $this->claimsFromReturn($verify(0));
        $this->assertSame(['organization_id' => 'tjba', 'unit_id' => 'vara-9'], $claims['fokus_law_unit']);

        // Quem não administra a empresa e não tem lotação segue sem unidade no token.
        DB::table('company_memberships')->where('id', $this->membershipId)->update(['role_id' => DB::table('roles')->where('code', 'usuario')->value('id')]);
        $this->flushSession();
        $this->assertArrayNotHasKey('fokus_law_unit', $this->claimsFromReturn($verify(1)));
    }

    public function test_several_units_show_only_the_account_units_and_the_choice_reaches_the_token(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $this->lawUnit('2ª Vara Criminal', 'vara-2', 'chief_clerk');
        $this->lawUnit('Setor sem Law', null, 'operator');
        $this->lawUnit('Somente leitura', 'vara-3', 'viewer');

        $page = $this->actingAs($this->user)
            ->withSession(['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp])
            ->post('/oauth/authorize/verify', ['code' => $this->totp(0)]);
        $page->assertOk()->assertSee('Onde você quer entrar?')->assertSee('1ª Vara Criminal')->assertSee('2ª Vara Criminal')
            ->assertDontSee('Setor sem Law')->assertDontSee('Somente leitura');

        $this->post('/oauth/authorize/unit', ['unit' => 'tjba|vara-3'])->assertStatus(422);

        $chosen = $this->post('/oauth/authorize/unit', ['unit' => 'tjba|vara-2']);
        $chosen->assertCookie('fokus_law_unit');
        $claims = $this->claimsFromReturn($chosen);
        $this->assertSame(['organization_id' => 'tjba', 'unit_id' => 'vara-2'], $claims['fokus_law_unit']);

        $this->post('/oauth/authorize/unit', ['unit' => 'tjba|vara-2'])->assertStatus(400);
    }

    public function test_unit_choice_is_bound_to_the_verified_account_and_slow_choices_verify_again(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $this->lawUnit('2ª Vara Criminal', 'vara-2', 'chief_clerk');
        $other = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Outra Pessoa', 'cpf' => '11144477735', 'email' => 'outra@example.test',
            'password' => Hash::make('SenhaSegura!2026'), 'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $session = ['oidc_unit_choice' => ['auth' => $this->authorizationRequest(), 'user_id' => $this->user->id, 'at' => now()->timestamp]];
        $this->actingAs($other)->withSession($session)->post('/oauth/authorize/unit', ['unit' => 'tjba|vara-2'])->assertStatus(401);

        $session['oidc_unit_choice']['at'] = now()->subSeconds(46)->timestamp;
        $this->actingAs($this->user)->withSession($session + ['cloud_password_verified_at' => now()->timestamp])
            ->post('/oauth/authorize/unit', ['unit' => 'tjba|vara-2'])->assertRedirect('/oauth/authorize');
        $again = $this->post('/oauth/authorize/verify', ['code' => $this->totp(0)]);
        $claims = $this->claimsFromReturn($again);
        $this->assertSame(['organization_id' => 'tjba', 'unit_id' => 'vara-2'], $claims['fokus_law_unit']);
    }

    public function test_code_copied_with_a_space_or_hyphen_is_accepted(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $code = $this->totp(0);
        $session = ['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp];

        $this->actingAs($this->user)->withSession($session)
            ->post('/oauth/authorize/verify', ['code' => ' '.substr($code, 0, 3).' '.substr($code, 3).' '])
            ->assertOk()->assertSee(self::RETURN_PAGE, false);
    }

    public function test_same_session_can_send_the_same_code_again_but_another_session_cannot(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $auth = $this->authorizationRequest();
        $code = $this->totp(0);
        $session = ['oidc_authorization_request' => $auth, 'cloud_password_verified_at' => now()->timestamp];

        $this->actingAs($this->user)->withSession($session)
            ->post('/oauth/authorize/verify', ['code' => $code])->assertOk()->assertSee(self::RETURN_PAGE, false);
        // O Law devolveu a pessoa ao Cloud: nova autorização na mesma sessão reaproveita o autenticador recém-confirmado.
        $this->get('/oauth/authorize?'.http_build_query($auth))->assertRedirectContains('https://law.example.test/auth/callback?code=');
        // Reenvio do mesmo código na mesma sessão (duplo envio, botão Voltar) continua aceito.
        $this->withSession(['oidc_authorization_request' => $auth])
            ->post('/oauth/authorize/verify', ['code' => $code])->assertOk()->assertSee(self::RETURN_PAGE, false);

        // Outra sessão com o mesmo código continua recusada (replay), e a página volta com a mensagem e o formulário.
        $this->flushSession();
        $this->actingAs($this->user)->withSession($session)
            ->post('/oauth/authorize/verify', ['code' => $code])
            ->assertStatus(422)->assertSee('Este código já foi usado', false)->assertSee('name="code"', false);
    }

    public function test_wrong_missing_or_malformed_code_comes_back_on_the_same_page_with_a_message(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $auth = $this->authorizationRequest();
        $session = ['oidc_authorization_request' => $auth, 'cloud_password_verified_at' => now()->timestamp];
        $wrong = $this->totp(0) === '000000' ? '111111' : '000000';

        $this->actingAs($this->user)->withSession($session)
            ->post('/oauth/authorize/verify', ['code' => $wrong])
            ->assertStatus(422)->assertSee('Código inválido ou expirado', false)->assertSee('name="code"', false);
        $this->post('/oauth/authorize/verify', [])->assertStatus(422)->assertSee('Digite o código', false);
        $this->post('/oauth/authorize/verify', ['code' => ['x']])->assertStatus(422)->assertSee('Digite o código', false);
        $this->assertSame($auth, session('oidc_authorization_request'), 'a autorização pendente não se perde no erro');
        $this->assertDatabaseHas('users', ['id' => $this->user->id, 'oidc_totp_last_counter' => null]);
    }

    public function test_wrong_password_comes_back_on_the_same_page_and_asks_it_again(): void
    {
        $session = ['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->subMinutes(11)->timestamp];

        $this->actingAs($this->user)->withSession($session)
            ->post('/oauth/authorize/verify', ['code' => $this->totp(0), 'password' => 'senha-errada'])
            ->assertStatus(422)->assertSee('Senha incorreta', false)->assertSee('name="password"', false);
        $this->assertDatabaseHas('users', ['id' => $this->user->id, 'oidc_totp_last_counter' => null]);
    }

    public function test_the_accepted_code_does_not_survive_a_new_login_in_the_session(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $code = $this->totp(0);
        $this->actingAs($this->user)->withSession(['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp])
            ->post('/oauth/authorize/verify', ['code' => $code])->assertOk()->assertSee(self::RETURN_PAGE, false);
        $this->assertNotNull(session(OidcController::TOTP_ACCEPTED_KEY));

        $this->postJson('/api/auth/login', ['cpf' => '52998224725', 'password' => 'SenhaSegura!2026'])->assertOk();
        $this->assertNull(session(OidcController::TOTP_ACCEPTED_KEY));
    }

    /** Empresa escolhida na tela de login (24/12/2026): o Law oferece só as unidades dela, e só naquela entrada. */
    public function test_company_chosen_at_login_limits_the_units_once(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');
        $second = $this->secondCompanyWithUnit('Escritório Sintético', 'escritorio-1');
        $session = ['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp];

        $response = $this->actingAs($this->user)
            ->withSession([...$session, 'oidc_login_company' => ['user_id' => $this->user->id, 'company_id' => $second]])
            ->post('/oauth/authorize/verify', ['code' => $this->totp(0)]);
        $response->assertOk()->assertSessionMissing('oidc_login_company');
        $this->assertSame(['organization_id' => 'tjba', 'unit_id' => 'escritorio-1'], $this->claimsFromReturn($response)['fokus_law_unit']);

        $this->actingAs($this->user)->withSession($session)->post('/oauth/authorize/verify', ['code' => $this->totp(1)])
            ->assertOk()->assertSee('Onde você quer entrar?')->assertSee('1ª Vara Criminal')->assertSee('Escritório Sintético');
    }

    public function test_company_without_a_law_unit_warns_instead_of_opening_another_one(): void
    {
        $this->lawUnit('1ª Vara Criminal', 'vara-1', 'operator');

        $this->actingAs($this->user)
            ->withSession(['oidc_authorization_request' => $this->authorizationRequest(), 'cloud_password_verified_at' => now()->timestamp,
                'oidc_login_company' => ['user_id' => $this->user->id, 'company_id' => PrefixedUlid::make('EMP')]])
            ->post('/oauth/authorize/verify', ['code' => $this->totp(0)])
            ->assertOk()->assertSee('Sua conta não tem unidade do Fokus Law na empresa escolhida.')->assertSee('1ª Vara Criminal');
        $this->assertDatabaseCount('oidc_authorization_codes', 0);
    }

    private function secondCompanyWithUnit(string $name, string $lawUnitId): string
    {
        [$companyId, $membershipId] = [$this->companyId, $this->membershipId];
        $this->companyId = $second = PrefixedUlid::make('COM');
        $this->membershipId = PrefixedUlid::make('MEM');
        $stamps = ['created_by' => $this->user->id, 'updated_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now()];
        DB::table('companies')->insert(['id' => $second, 'document_type' => 'cnpj', 'document_number' => '11222333000181', 'legal_name' => $name, 'status' => 'ativa', 'version' => 1, ...$stamps]);
        DB::table('company_memberships')->insert(['id' => $this->membershipId, 'company_id' => $second, 'user_id' => $this->user->id,
            'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'version' => 1, ...$stamps]);
        $this->lawUnit($name, $lawUnitId, 'operator');
        [$this->companyId, $this->membershipId] = [$companyId, $membershipId];

        return $second;
    }

    private function lawUnit(string $name, ?string $lawUnitId, string $role): void
    {
        $unitId = PrefixedUlid::make('LUN');
        DB::table('law_units')->insert([
            'id' => $unitId, 'company_id' => $this->companyId, 'name' => $name, 'status' => 'ativo',
            'law_organization_id' => $lawUnitId ? 'tjba' : null, 'law_unit_id' => $lawUnitId,
            'created_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $roles = app(LawAuthorizationService::class)->provisionUnitRoles($this->companyId, $unitId, $this->user->id);
        DB::table('law_unit_memberships')->insert([
            'id' => PrefixedUlid::make('LUM'), 'company_id' => $this->companyId, 'law_unit_id' => $unitId,
            'company_membership_id' => $this->membershipId, 'law_access_role_id' => $roles[$role], 'status' => 'ativo', 'version' => 1,
            'created_by' => $this->user->id, 'updated_by' => $this->user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /** @return array<string, string> */
    private function authorizationRequest(): array
    {
        return ['response_type' => 'code', 'client_id' => 'fokus-law-web', 'redirect_uri' => 'https://law.example.test/auth/callback',
            'scope' => 'openid', 'state' => str_repeat('s', 32), 'nonce' => str_repeat('n', 32),
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', str_repeat('v', 43), true)), '+/', '-_'), '='),
            'code_challenge_method' => 'S256'];
    }

    /** @return array<string, mixed> */
    private function claimsFromReturn(TestResponse $page): array
    {
        // Depois de um formulário, o Cloud responde com uma página que segue sozinha para o Law, e não com um redirecionamento.
        $page->assertOk();
        $this->assertSame(1, preg_match('/<meta http-equiv="refresh" content="0;url=([^"]+)">/', (string) $page->getContent(), $match));
        parse_str((string) parse_url(html_entity_decode($match[1], ENT_QUOTES), PHP_URL_QUERY), $query);
        $response = $this->postJson('/api/oauth/token', ['grant_type' => 'authorization_code', 'code' => $query['code'], 'client_id' => 'fokus-law-web',
            'redirect_uri' => 'https://law.example.test/auth/callback', 'code_verifier' => str_repeat('v', 43)])->assertOk();

        return json_decode(base64_decode(strtr(explode('.', $response->json('id_token'))[1], '-_', '+/')), true);
    }

    /** Código TOTP de uma janela de 30 s a partir de agora (cada código só vale uma vez). */
    private function totp(int $step): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        foreach (str_split(self::SECRET) as $character) {
            $bits .= str_pad(decbin(strpos($alphabet, $character)), 5, '0', STR_PAD_LEFT);
        }
        $secret = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $secret .= chr(bindec($byte));
            }
        }
        $counter = intdiv(now()->timestamp, 30) + $step;
        $digest = hash_hmac('sha1', pack('N*', 0).pack('N*', $counter), $secret, true);
        $offset = ord($digest[19]) & 0x0F;
        $value = ((ord($digest[$offset]) & 0x7F) << 24) | ((ord($digest[$offset + 1]) & 0xFF) << 16)
            | ((ord($digest[$offset + 2]) & 0xFF) << 8) | (ord($digest[$offset + 3]) & 0xFF);

        return str_pad((string) ($value % 1_000_000), 6, '0', STR_PAD_LEFT);
    }
}
