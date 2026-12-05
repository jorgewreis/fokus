<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->text('oidc_totp_secret')->nullable();
            $table->timestamp('oidc_totp_enabled_at')->nullable();
            $table->unsignedBigInteger('oidc_totp_last_counter')->nullable();
        });

        Schema::create('oidc_authorization_codes', function (Blueprint $table): void {
            $table->char('code_hash', 64)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('user_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('client_id', 100);
            $table->string('redirect_uri', 2048);
            $table->string('nonce', 256);
            $table->char('code_challenge', 43)->charset('ascii')->collation('ascii_bin');
            $table->string('mfa_method', 32)->default('totp');
            $table->timestamp('authenticated_at');
            $table->timestamp('expires_at')->index();
            $table->timestamp('consumed_at')->nullable();
            $table->timestamps();
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
        });

        Schema::create('oidc_recovery_codes', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->char('user_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('code_hash', 64)->charset('ascii')->collation('ascii_bin');
            $table->timestamp('used_at')->nullable();
            $table->timestamps();
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
            $table->unique(['user_id', 'code_hash']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('oidc_recovery_codes');
        Schema::dropIfExists('oidc_authorization_codes');
        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn(['oidc_totp_secret', 'oidc_totp_enabled_at', 'oidc_totp_last_counter']);
        });
    }
};
