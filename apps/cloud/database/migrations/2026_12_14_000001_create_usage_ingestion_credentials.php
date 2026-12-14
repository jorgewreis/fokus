<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** REI-176: cada origem de métricas de uso tem credencial própria, presa a um produto e, quando definido, a uma empresa. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('usage_ingestion_credentials', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->string('name', 120);
            $table->char('product_id', 30)->charset('ascii')->collation('ascii_bin');
            // Vazio: vale para qualquer empresa com assinatura vigente do produto.
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            // SHA-256 do segredo; o segredo em si só aparece uma vez, na criação ou na rotação.
            $table->char('secret_hash', 64)->charset('ascii')->collation('ascii_bin');
            $table->char('previous_secret_hash', 64)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('previous_expires_at')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
            $table->foreign('product_id')->references('id')->on('products')->restrictOnDelete();
            $table->foreign('company_id')->references('id')->on('companies')->restrictOnDelete();
        });

        Schema::table('usage_snapshots', function (Blueprint $table): void {
            // Origem autenticada da última gravação do snapshot.
            $table->char('credential_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->foreign('credential_id')->references('id')->on('usage_ingestion_credentials')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('usage_snapshots', function (Blueprint $table): void {
            $table->dropForeign(['credential_id']);
            $table->dropColumn('credential_id');
        });
        Schema::dropIfExists('usage_ingestion_credentials');
    }
};
