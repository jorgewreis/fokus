<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Identidade institucional do setor (REI-836): tribunal, comarca, vara, código do órgão no CNJ, logotipo e e-mail.
     * Opcionais; o resumo da unidade os projeta ao Law, que mostra a marca da unidade e os usa nos documentos.
     */
    public function up(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->string('court_name', 160)->nullable()->after('law_unit_id');
            $table->string('comarca', 120)->nullable()->after('court_name');
            $table->string('court_division', 160)->nullable()->after('comarca');
            $table->string('cnj_organ_code', 16)->nullable()->after('court_division');
            $table->string('logo_url', 500)->nullable()->after('cnj_organ_code');
            $table->string('institutional_email', 200)->nullable()->after('logo_url');
        });
    }

    public function down(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->dropColumn(['court_name', 'comarca', 'court_division', 'cnj_organ_code', 'logo_url', 'institutional_email']);
        });
    }
};
