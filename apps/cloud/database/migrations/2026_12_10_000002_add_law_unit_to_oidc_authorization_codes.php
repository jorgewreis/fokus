<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Unidade do Law escolhida no Cloud depois do autenticador. Vai no id_token como fokus_law_unit;
     * o Law só a aceita se ela estiver entre as lotações projetadas para a conta.
     */
    public function up(): void
    {
        Schema::table('oidc_authorization_codes', function (Blueprint $table): void {
            $table->string('law_organization_id', 64)->nullable()->after('mfa_method');
            $table->string('law_unit_id', 64)->nullable()->after('law_organization_id');
        });
    }

    public function down(): void
    {
        Schema::table('oidc_authorization_codes', function (Blueprint $table): void {
            $table->dropColumn(['law_organization_id', 'law_unit_id']);
        });
    }
};
