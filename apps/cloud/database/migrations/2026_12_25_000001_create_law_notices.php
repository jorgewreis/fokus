<?php

use App\Services\PrefixedUlid;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Avisos escritos pela equipe para a faixa do topo do Law, e a permissão de publicá-los. Empresa nula: todas. */
    public function up(): void
    {
        Schema::create('law_notices', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->string('kind', 16);
            $table->string('message', 240);
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->dateTime('starts_at');
            $table->dateTime('ends_at');
            $table->dateTime('ended_at')->nullable();
            $table->char('created_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('ended_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->dateTime('created_at');
            // O conteúdo que o Law aceitou por último; diferente do atual, o envio é refeito.
            $table->char('delivered_hash', 64)->nullable();
            $table->dateTime('delivered_at')->nullable();
            $table->foreign('company_id')->references('id')->on('companies')->restrictOnDelete();
            $table->foreign('created_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->foreign('ended_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->index('ends_at', 'law_notices_ends_idx');
        });

        $permissionId = PrefixedUlid::make('PPM');
        DB::table('platform_permissions')->insert(['id' => $permissionId, 'code' => 'platform.notices.manage', 'name' => 'Publicar avisos no Fokus Law', 'created_at' => now(), 'updated_at' => now()]);
        $roleId = DB::table('platform_roles')->where('code', 'superadministrador')->value('id');
        if ($roleId) {
            DB::table('platform_role_permissions')->insert(['platform_role_id' => $roleId, 'platform_permission_id' => $permissionId]);
        }
    }

    public function down(): void
    {
        $permissionId = DB::table('platform_permissions')->where('code', 'platform.notices.manage')->value('id');
        if ($permissionId) {
            DB::table('platform_role_permissions')->where('platform_permission_id', $permissionId)->delete();
            DB::table('platform_permissions')->where('id', $permissionId)->delete();
        }
        Schema::dropIfExists('law_notices');
    }
};
