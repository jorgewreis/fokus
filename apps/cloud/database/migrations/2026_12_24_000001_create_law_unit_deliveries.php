<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Registro de cada envio do Cloud ao Fokus Law (resumo da unidade e lotação), para a ficha da empresa no
     * backoffice. Guarda só o resultado e, no resumo aceito, plano e módulos: nada de nome, CPF ou texto de erro.
     */
    public function up(): void
    {
        Schema::create('law_unit_deliveries', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('company_membership_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->string('kind', 16);
            $table->string('status', 16);
            $table->string('reason', 32)->nullable();
            $table->unsignedSmallInteger('http_status')->nullable();
            $table->json('content')->nullable();
            $table->timestamp('attempted_at');
            $table->foreign(['company_id', 'law_unit_id'])->references(['company_id', 'id'])->on('law_units')->cascadeOnDelete();
            $table->index(['law_unit_id', 'kind', 'status', 'id'], 'law_unit_deliveries_latest_idx');
            $table->index('attempted_at', 'law_unit_deliveries_attempted_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('law_unit_deliveries');
    }
};
