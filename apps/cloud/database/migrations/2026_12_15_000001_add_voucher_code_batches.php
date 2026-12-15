<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Lote de códigos individuais de voucher (REI-798). Tudo aditivo: nenhuma
 * coluna existente muda. O código em claro nunca é gravado; só o digest
 * SHA-256, o número de série e os 4 últimos símbolos.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('vouchers', function (Blueprint $table): void {
            $table->enum('code_mode', ['single', 'batch'])->default('single')->after('code');
        });

        Schema::create('voucher_code_batches', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('voucher_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->unsignedInteger('quantity');
            $table->string('prefix', 6)->charset('ascii')->collation('ascii_bin');
            $table->enum('status', ['aguardando_confirmacao', 'ativo', 'revogado', 'descartado'])->default('aguardando_confirmacao');
            $table->text('reason')->nullable();
            $table->char('file_sha256', 64)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->char('created_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('activated_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('activated_at')->nullable();
            $table->char('revoked_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
            $table->foreign('voucher_id')->references('id')->on('vouchers')->restrictOnDelete();
            $table->foreign('created_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->foreign('activated_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->foreign('revoked_by_platform_admin_id')->references('id')->on('platform_admins')->restrictOnDelete();
            $table->index(['voucher_id', 'status'], 'voucher_code_batches_voucher_status_idx');
        });

        Schema::create('voucher_codes', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('batch_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('voucher_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->unsignedInteger('serial');
            $table->char('code_hash', 64)->charset('ascii')->collation('ascii_bin')->unique('voucher_codes_code_hash_unique');
            $table->unsignedTinyInteger('hash_version')->default(1);
            $table->char('code_hint', 4)->charset('ascii')->collation('ascii_bin');
            $table->enum('status', ['disponivel', 'resgatado', 'revogado'])->default('disponivel');
            $table->char('redeemed_company_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('redeemed_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
            $table->foreign('batch_id')->references('id')->on('voucher_code_batches')->restrictOnDelete();
            $table->foreign('voucher_id')->references('id')->on('vouchers')->restrictOnDelete();
            $table->foreign('redeemed_company_id')->references('id')->on('companies')->restrictOnDelete();
            $table->unique(['batch_id', 'serial'], 'voucher_codes_batch_serial_unique');
            // Decisão D3 (padrão): uma empresa resgata no máximo um código de cada lote.
            $table->unique(['batch_id', 'redeemed_company_id'], 'voucher_codes_batch_company_unique');
            $table->index(['voucher_id', 'status'], 'voucher_codes_voucher_status_idx');
        });

        Schema::table('voucher_redemption_reservations', function (Blueprint $table): void {
            $table->char('voucher_code_id', 30)->charset('ascii')->collation('ascii_bin')->nullable()->after('voucher_id');
            $table->index(['voucher_code_id', 'status'], 'voucher_reservations_code_status_idx');
            $table->foreign('voucher_code_id', 'voucher_reservations_voucher_code_id_foreign')->references('id')->on('voucher_codes')->restrictOnDelete();
        });

        Schema::table('voucher_redemptions', function (Blueprint $table): void {
            // Uso único: vários NULL são aceitos, então o código compartilhado não é afetado.
            $table->char('voucher_code_id', 30)->charset('ascii')->collation('ascii_bin')->nullable()->after('voucher_id');
            $table->unique('voucher_code_id', 'voucher_redemptions_voucher_code_unique');
            $table->foreign('voucher_code_id', 'voucher_redemptions_voucher_code_id_foreign')->references('id')->on('voucher_codes')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        if (DB::table('voucher_codes')->exists() || DB::table('vouchers')->where('code_mode', 'batch')->exists()) {
            throw new RuntimeException('Há vouchers de lote ou códigos gerados; a reversão apagaria resgates. Corrija para frente.');
        }

        Schema::table('voucher_redemptions', function (Blueprint $table): void {
            $table->dropForeign('voucher_redemptions_voucher_code_id_foreign');
            $table->dropUnique('voucher_redemptions_voucher_code_unique');
            $table->dropColumn('voucher_code_id');
        });

        Schema::table('voucher_redemption_reservations', function (Blueprint $table): void {
            $table->dropForeign('voucher_reservations_voucher_code_id_foreign');
            $table->dropIndex('voucher_reservations_code_status_idx');
            $table->dropColumn('voucher_code_id');
        });

        Schema::dropIfExists('voucher_codes');
        Schema::dropIfExists('voucher_code_batches');

        Schema::table('vouchers', function (Blueprint $table): void {
            $table->dropColumn('code_mode');
        });
    }
};
