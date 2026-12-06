<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Chaves do setor no Law (organização e unidade), usadas para projetar a lotação no aceite do convite.
     * Ficam vazias até o setor ser vinculado explicitamente; setores sem vínculo não são projetados.
     */
    public function up(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->string('law_organization_id', 64)->nullable()->after('name');
            $table->string('law_unit_id', 64)->nullable()->after('law_organization_id');
        });
    }

    public function down(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->dropColumn(['law_organization_id', 'law_unit_id']);
        });
    }
};
