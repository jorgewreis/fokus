<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use App\Support\LawInternalSignature;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** REI-682: tela do Backoffice que vincula o administrador da plataforma à conta OIDC de suporte ao Fokus Law (ADR-0003). */
class PlatformLawSupportLinkApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
    }

    public function test_superadmin_searches_links_and_unlinks_an_eligible_account(): void
    {
        $super = $this->admin('superadministrador', 'super@example.test');
        $target = $this->admin('administrador_comercial', 'comercial@example.test');
        $eligible = $this->account('Marina Souza', 'marina.souza@example.test');
        $this->account('Marcos Sem Fator', 'marcos@example.test', mfa: false);
        $this->account('Marta Inativa', 'marta@example.test', status: 'bloqueada');

        $found = $this->actingAs($super, 'platform')
            ->getJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support/candidates?q=mar")
            ->assertOk()->json('data');
        $this->assertSame([$eligible], array_column($found, 'id'));

        $this->actingAs($super, 'platform')->getJson("/api/backoffice/directory/users/plataforma/{$target->id}")
            ->assertOk()->assertJsonPath('law_support.linked', false);

        $this->actingAs($super, 'platform')->putJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support", ['user_id' => $eligible])->assertOk();
        $this->assertSame($target->id, DB::table('users')->where('id', $eligible)->value('platform_admin_id'));
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'platform.law_support.linked', 'entity_id' => $eligible, 'platform_admin_id' => $super->id]);

        $this->actingAs($super, 'platform')->getJson("/api/backoffice/directory/users/plataforma/{$target->id}")
            ->assertOk()->assertJsonPath('law_support.linked', true)->assertJsonPath('law_support.account.email', 'marina.souza@example.test');
        $this->actingAs($super, 'platform')->getJson("/api/backoffice/directory/platform-admins/{$super->id}/law-support/candidates?q=mar")
            ->assertOk()->assertJsonCount(0, 'data');

        $this->actingAs($super, 'platform')->deleteJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support")->assertOk();
        $this->assertNull(DB::table('users')->where('id', $eligible)->value('platform_admin_id'));
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'platform.law_support.unlinked', 'entity_id' => $eligible]);
        $this->actingAs($super, 'platform')->deleteJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support")->assertStatus(422);
    }

    public function test_unlinking_or_blocking_the_admin_ends_the_law_support_session(): void
    {
        Http::fake(['*' => Http::response(['status' => 'revoked', 'sessions' => 1], 200)]);
        $secret = str_repeat('s', 40);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => $secret]]);
        $super = $this->admin('superadministrador', 'super@example.test');
        $target = $this->admin('administrador_comercial', 'comercial@example.test');
        $account = $this->account('Marina Souza', 'marina.souza@example.test');
        $link = fn () => $this->actingAs($super, 'platform')->putJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support", ['user_id' => $account])->assertOk();
        $revocations = fn (): int => count(Http::recorded(fn ($request): bool => str_ends_with($request->url(), '/internal/support-revocations')));

        $link();
        $this->assertSame(0, $revocations());

        $this->actingAs($super, 'platform')->deleteJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support")->assertOk();
        $this->assertSame(1, $revocations());
        Http::assertSent(function ($request) use ($secret, $account): bool {
            $expected = LawInternalSignature::sign($secret, $request->header('x-fokus-timestamp')[0], $request->header('x-fokus-nonce')[0],
                '/internal/support-revocations', ['https://cloud.test', $account]);

            return $request->url() === 'http://law.test/internal/support-revocations' && $request['subject'] === $account
                && hash_equals($expected, $request->header('x-fokus-signature')[0]);
        });

        $link();
        $this->actingAs($super, 'platform')->postJson("/api/backoffice/admins/{$target->id}/block", ['reason' => 'Teste de revogação do suporte.'])->assertOk();
        $this->assertSame(2, $revocations());
    }

    public function test_unlinking_still_succeeds_when_the_law_is_unreachable(): void
    {
        Http::fake(['*' => Http::failedConnection()]);
        config(['services.law_api' => ['url' => 'http://law.test', 'issuer' => 'https://cloud.test', 'projection_secret' => str_repeat('s', 40)]]);
        $super = $this->admin('superadministrador', 'super@example.test');
        $target = $this->admin('administrador_comercial', 'comercial@example.test');
        $account = $this->account('Marina Souza', 'marina.souza@example.test');
        $this->actingAs($super, 'platform')->putJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support", ['user_id' => $account])->assertOk();

        $this->actingAs($super, 'platform')->deleteJson("/api/backoffice/directory/platform-admins/{$target->id}/law-support")->assertOk();
        $this->assertNull(DB::table('users')->where('id', $account)->value('platform_admin_id'));
    }

    public function test_refuses_accounts_that_are_not_eligible_or_already_linked_and_blocks_commercial_admins(): void
    {
        $super = $this->admin('superadministrador', 'super@example.test');
        $first = $this->admin('administrador_comercial', 'primeiro@example.test');
        $second = $this->admin('administrador_comercial', 'segundo@example.test');
        $noMfa = $this->account('Sem Fator', 'sem-fator@example.test', mfa: false);
        $eligible = $this->account('Com Fator', 'com-fator@example.test');
        $url = fn (PlatformAdmin $admin): string => "/api/backoffice/directory/platform-admins/{$admin->id}/law-support";

        $this->actingAs($super, 'platform')->putJson($url($first), ['user_id' => $noMfa])->assertStatus(422);
        $this->actingAs($super, 'platform')->putJson($url($first), ['user_id' => 'USR-inexistente'])->assertStatus(422);
        $this->actingAs($super, 'platform')->putJson($url($first), ['user_id' => $eligible])->assertOk();
        $this->actingAs($super, 'platform')->putJson($url($second), ['user_id' => $eligible])->assertStatus(422);
        $this->assertSame($first->id, DB::table('users')->where('id', $eligible)->value('platform_admin_id'));

        $this->actingAs($first, 'platform')->putJson($url($second), ['user_id' => $noMfa])->assertForbidden();
        $this->actingAs($first, 'platform')->getJson($url($second).'/candidates')->assertForbidden();
        $this->actingAs($first, 'platform')->deleteJson($url($first))->assertForbidden();
    }

    private function admin(string $role, string $email): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => 'Admin '.$role, 'email' => $email, 'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now()]);
    }

    private function account(string $name, string $email, bool $mfa = true, string $status = 'ativa'): string
    {
        $id = PrefixedUlid::make('USR');
        DB::table('users')->insert([
            'id' => $id, 'name' => $name, 'cpf' => (string) random_int(10000000000, 99999999999), 'email' => $email,
            'password' => Hash::make('synthetic-password'), 'status' => $status, 'email_verified_at' => now(),
            'oidc_totp_enabled_at' => $mfa ? now() : null, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }
}
