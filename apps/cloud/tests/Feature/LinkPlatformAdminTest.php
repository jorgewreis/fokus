<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class LinkPlatformAdminTest extends TestCase
{
    use RefreshDatabase;

    public function test_command_links_only_an_active_mfa_account_and_can_unlink(): void
    {
        $adminId = 'PAD'.str_repeat('L', 27);
        DB::table('platform_admins')->insert([
            'id' => $adminId, 'name' => 'Admin', 'email' => 'admin-link@example.test', 'password' => Hash::make('synthetic-password'),
            'status' => 'ativo', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $userId = 'USR'.str_repeat('L', 27);
        DB::table('users')->insert([
            'id' => $userId, 'name' => 'Conta', 'cpf' => '52998224725', 'email' => 'conta-link@example.test',
            'password' => Hash::make('synthetic-password'), 'status' => 'ativa', 'email_verified_at' => now(),
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->artisan('fokus:link-platform-admin', ['admin_email' => 'admin-link@example.test', 'user_email' => 'conta-link@example.test'])->assertFailed();
        $this->assertNull(DB::table('users')->where('id', $userId)->value('platform_admin_id'));

        DB::table('users')->where('id', $userId)->update(['oidc_totp_enabled_at' => now()]);
        $this->artisan('fokus:link-platform-admin', ['admin_email' => 'admin-link@example.test', 'user_email' => 'conta-link@example.test'])->assertSuccessful();
        $this->assertSame($adminId, DB::table('users')->where('id', $userId)->value('platform_admin_id'));

        $this->artisan('fokus:link-platform-admin', ['admin_email' => 'admin-link@example.test', 'user_email' => 'conta-link@example.test', '--unlink' => true])->assertSuccessful();
        $this->assertNull(DB::table('users')->where('id', $userId)->value('platform_admin_id'));
    }
}
