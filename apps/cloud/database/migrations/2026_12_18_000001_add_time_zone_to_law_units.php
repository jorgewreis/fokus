<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->string('time_zone', 64)->default('America/Bahia')->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('law_units', function (Blueprint $table): void {
            $table->dropColumn('time_zone');
        });
    }
};
