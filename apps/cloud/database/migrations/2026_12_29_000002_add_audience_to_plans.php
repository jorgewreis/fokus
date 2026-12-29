<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Público a que o plano do Fokus Law se destina (advocacia, judiciário ou órgão público). Antes, o site deduzia o
 * público procurando "judici" no nome do plano; o preenchimento abaixo grava essa mesma dedução, para que nenhuma
 * coluna da comparação de planos mude com a migração. A partir daqui o público é escolhido no cadastro do plano.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('plans', function (Blueprint $table): void {
            $table->string('audience', 32)->nullable()->after('segment');
        });

        $products = DB::table('products')->whereIn('code', ['fokus-law', 'law'])->pluck('id')->all();
        foreach (DB::table('plans')->whereIn('product_id', $products)->get(['id', 'name', 'segment']) as $plan) {
            $codes = DB::table('plan_modules')->join('modules', 'modules.id', '=', 'plan_modules.module_id')
                ->where('plan_modules.plan_id', $plan->id)->pluck('modules.code')->all();
            $audience = match (true) {
                $plan->segment === 'advocacia' => 'advocacia',
                preg_match('/judici/iu', implode(' ', [(string) $plan->name, ...array_map('strval', $codes)])) === 1 => 'judiciario',
                default => 'orgao_publico',
            };
            DB::table('plans')->where('id', $plan->id)->update(['audience' => $audience]);
        }
    }

    public function down(): void
    {
        Schema::table('plans', function (Blueprint $table): void {
            $table->dropColumn('audience');
        });
    }
};
