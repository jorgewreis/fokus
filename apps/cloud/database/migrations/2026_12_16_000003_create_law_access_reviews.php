<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Revisão semestral de acessos do Law (REI-845, E4). Uma campanha por setor e semestre, com um item por lotação
     * ativa. O prazo vencido escala para a administração da empresa e não muda o acesso de quem ficou pendente.
     */
    public function up(): void
    {
        Schema::create('law_access_reviews', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('company_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('period', 8);
            $table->string('status', 16)->default('aberta');
            $table->date('due_on');
            $table->timestamp('escalated_at')->nullable();
            $table->timestamp('closed_at')->nullable();
            $table->timestamps();
            $table->unique(['company_id', 'law_unit_id', 'period'], 'law_access_reviews_period_unique');
            $table->index(['status', 'due_on'], 'law_access_reviews_due_idx');
            $table->foreign(['company_id', 'law_unit_id'])->references(['company_id', 'id'])->on('law_units')->cascadeOnDelete();
        });

        Schema::create('law_access_review_items', function (Blueprint $table): void {
            $table->char('id', 30)->charset('ascii')->collation('ascii_bin')->primary();
            $table->char('review_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('law_unit_membership_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->char('company_membership_id', 30)->charset('ascii')->collation('ascii_bin');
            $table->string('role_code', 32);
            $table->boolean('elevated')->default(false);
            $table->string('decision', 16)->nullable();
            $table->char('decided_by', 30)->charset('ascii')->collation('ascii_bin')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->string('note', 500)->nullable();
            $table->timestamps();
            $table->unique(['review_id', 'law_unit_membership_id'], 'law_access_review_items_unique');
            $table->foreign('review_id')->references('id')->on('law_access_reviews')->cascadeOnDelete();
            $table->foreign('decided_by')->references('id')->on('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('law_access_review_items');
        Schema::dropIfExists('law_access_reviews');
    }
};
