<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Chamados de suporte. O número do chamado (CH-0001) sai do id e é o que o Law recebe para contar as entradas. */
    public function up(): void
    {
        Schema::create('support_tickets', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->string('subject', 160);
            $table->string('details', 2000)->nullable();
            $table->string('status', 16)->default('aberto');
            $table->string('resolution', 1000)->nullable();
            $table->char('opened_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('resolved_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('opened_at')->useCurrent();
            $table->timestamp('resolved_at')->nullable();
            $table->foreign('company_id')->references('id')->on('companies')->restrictOnDelete();
            $table->foreign('law_unit_id')->references('id')->on('law_units')->nullOnDelete();
            $table->foreign('opened_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->foreign('resolved_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->index(['status', 'id'], 'support_tickets_status_idx');
            $table->index(['company_id', 'status'], 'support_tickets_company_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('support_tickets');
    }
};
