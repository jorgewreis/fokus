<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Saúde da plataforma: uma linha por rotina agendada (e uma para o e-mail) com o último resultado, e as falhas
     * uma a uma, só para contá-las. Nenhuma das duas guarda mensagem de erro, destinatário ou conteúdo.
     */
    public function up(): void
    {
        Schema::create('platform_health_signals', function (Blueprint $table): void {
            $table->string('code', 80)->charset('ascii')->collation('ascii_bin')->primary();
            $table->timestamp('last_run_at')->nullable();
            $table->timestamp('last_success_at')->nullable();
            $table->timestamp('last_failure_at')->nullable();
            $table->timestamp('expected_by')->nullable();
        });
        Schema::create('platform_health_failures', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->string('code', 80)->charset('ascii')->collation('ascii_bin');
            $table->timestamp('occurred_at')->useCurrent();
            $table->index(['occurred_at', 'code'], 'platform_health_failures_recent_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('platform_health_failures');
        Schema::dropIfExists('platform_health_signals');
    }
};
