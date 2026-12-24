<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Sessões do backoffice, para a página Sessões listar quem está conectado e encerrar uma delas.
     * A tabela sessions não serve: o user_id dela é do guard web. Do id da sessão fica só o resumo.
     */
    public function up(): void
    {
        Schema::create('platform_admin_sessions', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('platform_admin_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('session_hash', 64)->charset('ascii')->collation('ascii_bin')->unique();
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 500)->nullable();
            $table->timestamp('started_at')->useCurrent();
            $table->timestamp('last_seen_at')->useCurrent();
            $table->timestamp('ended_at')->nullable();
            $table->string('end_reason', 16)->nullable();
            $table->char('ended_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->foreign('platform_admin_id')->references('id')->on('platform_admins')->cascadeOnDelete();
            $table->foreign('ended_by_platform_admin_id')->references('id')->on('platform_admins')->nullOnDelete();
            $table->index(['ended_at', 'last_seen_at'], 'platform_admin_sessions_active_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('platform_admin_sessions');
    }
};
