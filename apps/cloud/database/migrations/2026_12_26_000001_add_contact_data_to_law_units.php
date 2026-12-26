<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Nome público, endereço, cidade e contato do setor, editados pelo Fokus Law e enviados no resumo da unidade. */
    public function up(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->string('public_name', 160)->nullable()->after('institutional_email');
            $table->string('address', 300)->nullable()->after('public_name');
            $table->string('city', 120)->nullable()->after('address');
            $table->string('contact', 200)->nullable()->after('city');
        });
    }

    public function down(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->dropColumn(['public_name', 'address', 'city', 'contact']);
        });
    }
};
