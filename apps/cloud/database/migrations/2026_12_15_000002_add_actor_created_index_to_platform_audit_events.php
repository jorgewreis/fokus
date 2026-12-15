<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('platform_audit_events', function (Blueprint $table): void {
            // Eventos do sistema e contagens da Auditoria filtram por actor_type e período.
            $table->index(['actor_type', 'created_at'], 'pae_actor_created_idx');
        });
    }

    public function down(): void
    {
        Schema::table('platform_audit_events', function (Blueprint $table): void {
            $table->dropIndex('pae_actor_created_idx');
        });
    }
};
