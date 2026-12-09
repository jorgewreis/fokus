<?php

use App\Services\PrefixedUlid;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ADR-0003: vínculo explícito entre o administrador da plataforma e uma conta OIDC com MFA,
 * e a permissão que autoriza o claim de suporte no Fokus Law.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->char('platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable()->unique();
            $table->foreign('platform_admin_id')->references('id')->on('platform_admins')->nullOnDelete();
        });

        $permissionId = PrefixedUlid::make('PPM');
        DB::table('platform_permissions')->insert([
            'id' => $permissionId, 'code' => 'platform.law_support', 'name' => 'Suporte ao Fokus Law',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $roleId = DB::table('platform_roles')->where('code', 'superadministrador')->value('id');
        if ($roleId) {
            DB::table('platform_role_permissions')->insert(['platform_role_id' => $roleId, 'platform_permission_id' => $permissionId]);
        }
    }

    public function down(): void
    {
        $permissionId = DB::table('platform_permissions')->where('code', 'platform.law_support')->value('id');
        if ($permissionId) {
            DB::table('platform_role_permissions')->where('platform_permission_id', $permissionId)->delete();
            DB::table('platform_permissions')->where('id', $permissionId)->delete();
        }
        Schema::table('users', function (Blueprint $table): void {
            $table->dropForeign(['platform_admin_id']);
            $table->dropColumn('platform_admin_id');
        });
    }
};
