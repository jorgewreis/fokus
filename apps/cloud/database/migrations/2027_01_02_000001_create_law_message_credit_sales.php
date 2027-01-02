<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Venda de créditos do WhatsApp às unidades do Law (Jorge, 02/01/2027). Só acrescenta tabelas. */
    public function up(): void
    {
        // Pacote mensal: soma-se à fatura da assinatura. Um pacote por unidade de cada vez.
        Schema::create('law_message_credit_packs', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('subscription_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->unsignedInteger('credits');
            $table->decimal('amount', 10, 2);
            $table->char('created_by_user_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->dateTime('created_at');
            // Quando o Mercado Pago confirmou o valor novo da fatura, com e sem o pacote. Nulo: a rotina refaz o envio.
            $table->dateTime('billed_at')->nullable();
            $table->dateTime('ended_at')->nullable();
            $table->dateTime('unbilled_at')->nullable();
            $table->foreign(['company_id', 'law_unit_id'], 'law_credit_pack_unit_fk')->references(['company_id', 'id'])->on('law_units')->restrictOnDelete();
            $table->foreign('subscription_id', 'law_credit_pack_subscription_fk')->references('id')->on('subscriptions')->restrictOnDelete();
            $table->index(['subscription_id', 'ended_at'], 'law_credit_pack_subscription_idx');
        });

        // Cada compra: a recarga avulsa e cada fatura paga com pacote. Paga, vira uma concessão no Law, com o identificador grant_id.
        Schema::create('law_message_credit_orders', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('kind', 16);
            $table->unsignedInteger('credits');
            $table->decimal('amount', 10, 2);
            $table->string('status', 24);
            // Gerado pela tela: repetir o pedido abre o mesmo pagamento.
            $table->char('request_id', 36)->charset('ascii')->collation('ascii_bin')->nullable()->unique('law_credit_order_request_uq');
            // Fatura e pacote de origem: a mesma fatura nunca credita duas vezes.
            $table->string('invoice_key', 180)->charset('ascii')->collation('ascii_bin')->nullable()->unique('law_credit_order_invoice_uq');
            $table->string('provider_preference_id', 128)->nullable();
            $table->string('checkout_url', 1000)->nullable();
            $table->string('provider_payment_id', 128)->nullable();
            $table->char('created_by_user_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->dateTime('created_at');
            $table->dateTime('checked_at')->nullable();
            $table->dateTime('paid_at')->nullable();
            $table->char('grant_id', 30)->charset('ascii')->collation('ascii_bin')->nullable()->unique('law_credit_order_grant_uq');
            $table->dateTime('expires_at')->nullable();
            $table->dateTime('delivered_at')->nullable();
            // Devolução: o Law retira o que sobrou e diz quanto era; só então o dinheiro volta.
            $table->dateTime('revoke_requested_at')->nullable();
            $table->unsignedInteger('revoked_credits')->nullable();
            $table->decimal('refund_amount', 10, 2)->nullable();
            $table->dateTime('refund_attempted_at')->nullable();
            // Cada recusa do Mercado Pago pede outra chave na tentativa seguinte.
            $table->unsignedInteger('refund_refusals')->default(0);
            $table->string('provider_refund_id', 128)->nullable();
            $table->dateTime('refunded_at')->nullable();
            $table->foreign(['company_id', 'law_unit_id'], 'law_credit_order_unit_fk')->references(['company_id', 'id'])->on('law_units')->restrictOnDelete();
            $table->index(['law_unit_id', 'id'], 'law_credit_order_unit_idx');
            $table->index(['status', 'created_at'], 'law_credit_order_status_idx');
            $table->index('provider_payment_id', 'law_credit_order_payment_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('law_message_credit_orders');
        Schema::dropIfExists('law_message_credit_packs');
    }
};
