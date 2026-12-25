<?php

namespace Tests\Feature;

use App\Mail\FokusLawSystemMail;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PlatformSecurity;
use App\Services\PrefixedUlid;
use App\Support\Totp;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** Área Equipe e acessos do backoffice: administradores, papéis e sessões. */
class PlatformTeamTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        Mail::fake();
    }

    public function test_login_opens_a_listed_session_and_logout_closes_it(): void
    {
        $admin = $this->admin('Ana Souza');
        $this->signIn($admin);

        $session = DB::table('platform_admin_sessions')->sole();
        $this->assertSame($admin->id, $session->platform_admin_id);
        $this->assertSame('Navegador de teste', $session->user_agent);

        $this->getJson('/api/backoffice/admins/sessions')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $session->id)
            ->assertJsonPath('data.0.admin', ['id' => $admin->id, 'name' => 'Ana Souza', 'role' => 'superadministrador'])
            ->assertJsonPath('data.0.current', true)
            ->assertJsonMissingPath('data.0.session_hash');

        $this->postJson('/api/backoffice/auth/logout')->assertNoContent();
        $this->assertSame('saida', DB::table('platform_admin_sessions')->where('id', $session->id)->whereNotNull('ended_at')->value('end_reason'));
    }

    public function test_signing_in_again_in_the_same_browser_replaces_the_previous_session(): void
    {
        $this->signIn($this->admin());
        $first = DB::table('platform_admin_sessions')->value('id');
        $this->signIn($this->admin());

        $this->assertNotNull(DB::table('platform_admin_sessions')->where('id', $first)->value('ended_at'));
        $this->getJson('/api/backoffice/admins/sessions')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_a_session_opened_before_the_register_existed_is_listed_once(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/auth/me')->assertOk();
        $this->getJson('/api/backoffice/admins/sessions')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.current', true);
    }

    public function test_ending_a_session_signs_out_only_that_browser(): void
    {
        $target = $this->admin();
        $this->signIn($target);
        $session = DB::table('platform_admin_sessions')->sole();
        $browser = session()->all();
        $other = $this->sessionRow($target);

        $super = $this->admin();
        $this->flushSession();
        $this->actingAs($super, 'platform')->postJson("/api/backoffice/admins/sessions/{$session->id}/end")->assertOk();
        $this->assertDatabaseHas('platform_admin_sessions', ['id' => $session->id, 'end_reason' => 'encerrada', 'ended_by_platform_admin_id' => $super->id]);
        $this->assertDatabaseHas('platform_admin_sessions', ['id' => $other, 'ended_at' => null]);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.admin_session_ended', 'entity_type' => 'platform_admin', 'entity_id' => $target->id, 'platform_admin_id' => $super->id]);
        $this->postJson("/api/backoffice/admins/sessions/{$session->id}/end")->assertNotFound();

        $this->flushSession();
        $this->actingAs($target, 'platform')->withSession($browser)->getJson('/api/backoffice/auth/me')->assertUnauthorized();
        $this->assertGuest('platform');
    }

    public function test_the_current_session_ends_by_signing_out_and_not_from_the_list(): void
    {
        $admin = $this->admin();
        $this->signIn($admin);
        $id = DB::table('platform_admin_sessions')->value('id');

        $this->postJson("/api/backoffice/admins/sessions/{$id}/end")->assertUnprocessable();
        $this->getJson('/api/backoffice/auth/me')->assertOk();
    }

    public function test_revoking_an_admin_closes_every_session_and_idle_ones_leave_the_list(): void
    {
        $target = $this->admin();
        $open = $this->sessionRow($target);
        $idle = $this->sessionRow($target, now()->subMinutes((int) config('session.lifetime') + 1));
        $this->actingAs($this->admin(), 'platform');

        $listed = fn (): array => collect($this->getJson('/api/backoffice/admins/sessions')->assertOk()->json('data'))->where('admin.id', $target->id)->pluck('id')->all();
        $this->assertSame([$open], $listed());

        app(PlatformSecurity::class)->revokeSessions($target->id);
        $this->assertSame([], $listed());
        $this->assertDatabaseHas('platform_admin_sessions', ['id' => $open, 'end_reason' => 'revogada']);
        $this->assertDatabaseHas('platform_admin_sessions', ['id' => $idle, 'ended_at' => null]);
    }

    public function test_activity_is_recorded_at_most_once_a_minute(): void
    {
        $this->freezeSecond();
        $this->signIn($this->admin());
        $start = now()->toDateTimeString();
        $seen = fn (): string => DB::table('platform_admin_sessions')->value('last_seen_at');

        $this->travel(30)->seconds();
        $this->getJson('/api/backoffice/auth/me')->assertOk();
        $this->assertSame($start, $seen());

        $this->travel(31)->seconds();
        $this->getJson('/api/backoffice/auth/me')->assertOk();
        $this->assertSame(now()->toDateTimeString(), $seen());
    }

    public function test_old_sessions_are_pruned_after_thirty_days(): void
    {
        $admin = $this->admin();
        $kept = $this->sessionRow($admin, now()->subDays(29));
        $this->sessionRow($admin, now()->subDays(31));

        $this->artisan('fokus:prune-expired-data')->assertSuccessful();
        $this->assertSame([$kept], DB::table('platform_admin_sessions')->pluck('id')->all());
    }

    public function test_roles_show_what_each_one_can_do_and_who_holds_it(): void
    {
        $this->admin();
        $this->admin(role: 'administrador_comercial');
        $this->admin(role: 'administrador_comercial')->forceFill(['deactivated_at' => now()])->save();
        PlatformAdmin::where('email', 'not like', '%@equipe.test')->delete();

        $response = $this->actingAs(PlatformAdmin::whereRelation('role', 'code', 'superadministrador')->first(), 'platform')->getJson('/api/backoffice/admins/roles')->assertOk();
        $this->assertSame(['administrador_comercial' => 1, 'superadministrador' => 1], collect($response->json('roles'))->pluck('admins', 'code')->sortKeys()->all());

        $permissions = collect($response->json('permissions'))->pluck('roles', 'code');
        $this->assertSame(['superadministrador'], $permissions['platform.security.manage']);
        $this->assertEqualsCanonicalizing(['administrador_comercial', 'superadministrador'], $permissions['platform.companies.view']);
        $this->assertCount(DB::table('platform_permissions')->count(), $permissions);
    }

    public function test_admin_list_shows_invitation_second_factor_and_law_support(): void
    {
        $super = $this->admin('Bruna Lima');
        $super->forceFill(['totp_enabled_at' => now()])->save();
        $this->actingAs($super, 'platform')->postJson('/api/backoffice/admins/invitations', ['name' => 'Caio Reis', 'email' => 'caio@equipe.test', 'role' => 'administrador_comercial'])->assertCreated();

        $admins = collect($this->getJson('/api/backoffice/admins')->assertOk()->json('admins'))->keyBy('name');
        $this->assertTrue($admins['Bruna Lima']['mfa_enabled']);
        $this->assertTrue($admins['Bruna Lima']['is_self']);
        $this->assertFalse($admins['Bruna Lima']['law_support']);
        $this->assertFalse($admins['Bruna Lima']['awaiting_activation']);
        $this->assertNull($admins['Bruna Lima']['invitation_expires_at']);
        $this->assertFalse($admins['Caio Reis']['is_self']);
        $this->assertTrue($admins['Caio Reis']['awaiting_activation']);
        $this->assertNotNull($admins['Caio Reis']['invitation_expires_at']);
    }

    public function test_a_new_invitation_replaces_the_previous_link_until_it_is_accepted(): void
    {
        $this->actingAs($this->admin(), 'platform')->postJson('/api/backoffice/admins/invitations', ['name' => 'Caio Reis', 'email' => 'caio@equipe.test', 'role' => 'administrador_comercial'])->assertCreated();
        $invited = PlatformAdmin::where('email', 'caio@equipe.test')->first();
        $first = $this->lastInvitationToken();
        $this->travel(25)->hours();

        $this->postJson("/api/backoffice/admins/{$invited->id}/invitation")->assertOk();
        $second = $this->lastInvitationToken();
        $this->assertNotSame($first, $second);
        $this->assertDatabaseHas('platform_audit_events', ['action' => 'backoffice.admin_invitation_resent', 'entity_id' => $invited->id]);

        $password = ['password' => 'SenhaInterna!2026', 'password_confirmation' => 'SenhaInterna!2026'];
        $this->postJson('/api/backoffice/auth/activate-invitation', ['token' => $first, ...$password])->assertUnprocessable();
        $this->postJson('/api/backoffice/auth/activate-invitation', ['token' => $second, ...$password])->assertOk();
        $this->postJson("/api/backoffice/admins/{$invited->id}/invitation")->assertUnprocessable();
    }

    public function test_security_events_name_who_acted(): void
    {
        $target = $this->admin();
        $this->actingAs($this->admin('Bruna Lima'), 'platform')->postJson("/api/backoffice/admins/{$target->id}/block", ['reason' => 'Notebook perdido.'])->assertOk();

        $this->getJson("/api/backoffice/admins/{$target->id}/security-events")->assertOk()
            ->assertJsonPath('events.0.action', 'backoffice.admin_blocked')
            ->assertJsonPath('events.0.actor_name', 'Bruna Lima');
    }

    public function test_only_security_managers_reach_the_team_area(): void
    {
        $target = $this->admin();
        $session = $this->sessionRow($target);
        $this->actingAs($this->admin(role: 'administrador_comercial'), 'platform');

        $this->getJson('/api/backoffice/admins/sessions')->assertForbidden();
        $this->postJson("/api/backoffice/admins/sessions/{$session}/end")->assertForbidden();
        $this->getJson('/api/backoffice/admins/roles')->assertForbidden();
        $this->postJson("/api/backoffice/admins/{$target->id}/invitation")->assertForbidden();
    }

    public function test_directory_can_be_limited_to_one_kind_of_account(): void
    {
        $this->actingAs($this->admin('Zélia Interna'), 'platform');
        $types = fn (string $query): array => collect($this->getJson("/api/backoffice/directory/users?per_page=100{$query}")->assertOk()->json('data'))->pluck('type')->unique()->values()->all();

        $this->assertContains('plataforma', $types(''));
        $this->assertNotContains('plataforma', $types('&type=empresa'));
        $this->assertSame(['plataforma'], $types('&type=plataforma'));
        $this->getJson('/api/backoffice/directory/users?type=outro')->assertUnprocessable();
    }

    private function admin(string $name = 'Equipe Fokus', string $role = 'superadministrador'): PlatformAdmin
    {
        return PlatformAdmin::create(['id' => PrefixedUlid::make('PAD'), 'name' => $name, 'email' => 'conta'.PlatformAdmin::count().'@equipe.test', 'password' => 'SenhaInterna!2026', 'status' => 'ativo', 'platform_role_id' => PlatformRole::where('code', $role)->value('id'), 'email_verified_at' => now()]);
    }

    /** Conclui a segunda etapa do acesso, como quem digita o código do autenticador. */
    private function signIn(PlatformAdmin $admin): void
    {
        $secret = Totp::generateSecret();
        $admin->forceFill(['totp_secret' => Crypt::encryptString($secret)])->save();
        $this->withSession(['platform_pending_admin_id' => $admin->id, 'platform_pending_until' => now()->addMinutes(10)->timestamp])
            ->withHeader('User-Agent', 'Navegador de teste')
            ->postJson('/api/backoffice/auth/verify-mfa', ['code' => Totp::codeAt($secret)])->assertOk();
    }

    private function sessionRow(PlatformAdmin $admin, ?\DateTimeInterface $seen = null): string
    {
        $id = PrefixedUlid::make('PAS');
        DB::table('platform_admin_sessions')->insert(['id' => $id, 'platform_admin_id' => $admin->id, 'session_hash' => hash('sha256', $id), 'started_at' => $seen ?? now(), 'last_seen_at' => $seen ?? now()]);

        return $id;
    }

    private function lastInvitationToken(): string
    {
        $mail = Mail::sent(FokusLawSystemMail::class)->last();

        return (string) str($mail->actionUrl)->after('token=');
    }
}
