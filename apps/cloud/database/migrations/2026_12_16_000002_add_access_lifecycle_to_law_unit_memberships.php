<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Ciclo de vida do acesso (REI-845, E1): tipo de vínculo da lotação, data de término e o registro da suspensão
     * automática. A tabela de políticas permite que o setor mude, por tipo de vínculo, se a data de término é exigida.
     */
    public function up(): void
    {
        Schema::table('law_unit_memberships', function (Blueprint $table): void {
            $table->string('bond_type', 24)->nullable()->after('law_access_role_id');
            $table->date('valid_until')->nullable()->after('bond_type');
            $table->timestamp('suspended_at')->nullable()->after('valid_until');
            $table->string('suspended_reason', 40)->nullable()->after('suspended_at');
            $table->date('expiry_escalated_on')->nullable()->after('suspended_reason');
            $table->index(['status', 'valid_until'], 'law_unit_memberships_expiry_idx');
        });

        Schema::create('law_unit_bond_policies', function (Blueprint $table): void {
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('bond_type', 24);
            $table->boolean('requires_validity');
            $table->char('updated_by', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamps();
            $table->primary(['company_id', 'law_unit_id', 'bond_type']);
            $table->foreign(['company_id', 'law_unit_id'])->references(['company_id', 'id'])->on('law_units')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('law_unit_bond_policies');
        Schema::table('law_unit_memberships', function (Blueprint $table): void {
            $table->dropIndex('law_unit_memberships_expiry_idx');
            $table->dropColumn(['bond_type', 'valid_until', 'suspended_at', 'suspended_reason', 'expiry_escalated_on']);
        });
    }
};
