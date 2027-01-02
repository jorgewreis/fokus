<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Créditos pré-pagos do WhatsApp concedidos às unidades do Law (Jorge, 01/01/2027). O saldo e o consumo ficam no Law. */
    public function up(): void
    {
        Schema::create('law_message_credit_grants', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            // Gerado pela tela: repetir o pedido depois de uma falha de rede não concede de novo.
            $table->char('request_id', 36)->charset('ascii')->collation('ascii_bin')->unique('law_message_credit_request_uq');
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('origin', 16);
            $table->unsignedInteger('amount');
            $table->string('reason', 300);
            $table->char('created_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->dateTime('created_at');
            // Nulo até o Law confirmar; a rotina law:send-message-credits refaz o envio.
            $table->dateTime('delivered_at')->nullable();
            $table->foreign(['company_id', 'law_unit_id'])->references(['company_id', 'id'])->on('law_units')->restrictOnDelete();
            $table->foreign('created_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->index(['law_unit_id', 'id'], 'law_message_credit_unit_idx');
            $table->index('delivered_at', 'law_message_credit_delivered_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('law_message_credit_grants');
    }
};
