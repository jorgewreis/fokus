<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('oidc_mfa_recovery_requests', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->char('user_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('status', 20)->default('pending');
            $table->timestamp('requested_at');
            $table->timestamp('deadline_at');
            $table->char('decided_by_user_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->char('decided_by_platform_admin_id', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
            $table->foreign('decided_by_platform_admin_id')->references('id')->on('platform_admins')->nullOnDelete();
            $table->index(['user_id', 'status']);
            $table->index(['company_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('oidc_mfa_recovery_requests');
    }
};
