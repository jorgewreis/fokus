<?php

use App\Services\PrefixedUlid;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Sugestões de quem usa o Law e participantes do beta (Jorge, 29/12/2026). O texto original é do autor e da equipe; as
     * outras unidades veem só o título e o texto públicos, escritos no backoffice. O número (SG-0001) sai do id.
     */
    public function up(): void
    {
        Schema::create('law_suggestions', function (Blueprint $table): void {
            $table->bigIncrements('id');
            // Gerado pelo Law a cada envio: repetir o pedido depois de uma falha de rede não duplica a sugestão.
            $table->char('request_id', 36)->charset('ascii')->collation('ascii_bin')->unique('law_suggestions_request_uq');
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('law_organization_id', 64);
            $table->string('law_unit_id', 64);
            $table->char('author_subject', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('kind', 16);
            $table->string('module', 24);
            $table->string('original_title', 120);
            $table->string('original_text', 2000);
            $table->string('page_path', 200)->nullable();
            $table->string('app_version', 64)->nullable();
            $table->string('status', 20)->default('recebida');
            $table->string('public_title', 120)->nullable();
            $table->string('public_text', 1000)->nullable();
            $table->dateTime('published_at')->nullable();
            $table->string('reply', 1000)->nullable();
            $table->string('tracker_url', 300)->nullable();
            $table->unsignedBigInteger('merged_into_id')->nullable();
            // Sobe a cada mudança que o autor precisa saber; o Law avisa uma vez por revisão.
            $table->unsignedInteger('revision')->default(0);
            $table->dateTime('notified_from')->nullable();
            $table->dateTime('status_at');
            $table->dateTime('concluded_at')->nullable();
            $table->char('handled_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->dateTime('created_at');
            $table->foreign('company_id')->references('id')->on('companies')->restrictOnDelete();
            $table->foreign('merged_into_id')->references('id')->on('law_suggestions')->nullOnDelete();
            $table->foreign('handled_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->index(['status', 'id'], 'law_suggestions_status_idx');
            $table->index(['author_subject', 'id'], 'law_suggestions_author_idx');
            $table->index('notified_from', 'law_suggestions_notified_idx');
        });

        Schema::create('law_suggestion_votes', function (Blueprint $table): void {
            $table->unsignedBigInteger('suggestion_id');
            $table->char('voter_subject', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('law_organization_id', 64);
            $table->string('law_unit_id', 64);
            // Preenchida quando o voto veio de uma sugestão unida a esta: desfazer a união retira só esses.
            $table->unsignedBigInteger('merged_from_id')->nullable();
            $table->dateTime('created_at');
            $table->primary(['suggestion_id', 'voter_subject']);
            $table->foreign('suggestion_id')->references('id')->on('law_suggestions')->cascadeOnDelete();
            $table->foreign('merged_from_id')->references('id')->on('law_suggestions')->cascadeOnDelete();
        });

        Schema::create('law_beta_participants', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->date('starts_on');
            $table->date('ends_on');
            $table->dateTime('ended_at')->nullable();
            $table->char('created_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('ended_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->dateTime('created_at');
            $table->foreign('company_id')->references('id')->on('companies')->restrictOnDelete();
            $table->foreign('created_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->foreign('ended_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->index(['ends_on', 'starts_on'], 'law_beta_participants_period_idx');
        });

        Schema::create('law_beta_checkins', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->char('request_id', 36)->charset('ascii')->collation('ascii_bin')->unique('law_beta_checkins_request_uq');
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('law_organization_id', 64);
            $table->string('law_unit_id', 64);
            $table->char('author_subject', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('rating', 16);
            $table->string('comment', 1000)->nullable();
            $table->dateTime('created_at');
            $table->foreign('company_id')->references('id')->on('companies')->restrictOnDelete();
        });

        $permissionId = PrefixedUlid::make('PPM');
        DB::table('platform_permissions')->insert(['id' => $permissionId, 'code' => 'platform.suggestions.manage', 'name' => 'Avaliar sugestões e gerir o beta do Fokus Law', 'created_at' => now(), 'updated_at' => now()]);
        $roleId = DB::table('platform_roles')->where('code', 'superadministrador')->value('id');
        if ($roleId) {
            DB::table('platform_role_permissions')->insert(['platform_role_id' => $roleId, 'platform_permission_id' => $permissionId]);
        }
    }

    public function down(): void
    {
        $permissionId = DB::table('platform_permissions')->where('code', 'platform.suggestions.manage')->value('id');
        if ($permissionId) {
            DB::table('platform_role_permissions')->where('platform_permission_id', $permissionId)->delete();
            DB::table('platform_permissions')->where('id', $permissionId)->delete();
        }
        Schema::dropIfExists('law_beta_checkins');
        Schema::dropIfExists('law_beta_participants');
        Schema::dropIfExists('law_suggestion_votes');
        Schema::dropIfExists('law_suggestions');
    }
};
