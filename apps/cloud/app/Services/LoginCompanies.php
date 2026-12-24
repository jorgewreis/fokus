<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Empresas mostradas na tela de login, antes da senha, separadas por sistema (decisão de Jorge, 24/12/2026).
 * A lista é pública e completa enquanto houver poucas empresas; acima de 10, o modelo deve ser revisto.
 */
class LoginCompanies
{
    private const PRODUCTS = ['law' => ['law', 'fokus-law'], 'lead' => ['lead', 'fokus-lead']];

    /** @return array{law: list<array{id: string, name: string}>, lead: list<array{id: string, name: string}>} */
    public function bySystem(): array
    {
        return array_map(fn (array $codes): array => $this->using($codes), self::PRODUCTS);
    }

    /**
     * @param  list<string>  $codes
     * @return list<array{id: string, name: string}>
     */
    private function using(array $codes): array
    {
        return DB::table('subscriptions as subscription')
            ->join('products as product', 'product.id', '=', 'subscription.product_id')
            ->join('companies as company', 'company.id', '=', 'subscription.company_id')
            ->whereIn('product.code', $codes)
            ->where(fn ($query) => SubscriptionAccess::usable($query))
            ->where('company.status', 'ativa')->whereNull('company.deleted_at')
            ->orderByDesc('subscription.created_at')
            ->get(['company.id', 'company.document_type', 'company.display_name', 'company.legal_name', 'subscription.public_name'])
            ->unique('id')
            ->map(fn (object $company): array => ['id' => (string) $company->id, 'name' => $this->publicName($company)])
            ->filter(fn (array $company): bool => $company['name'] !== '')
            ->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)->values()->all();
    }

    /** Cadastro com CPF só aparece com nome público: sem ele, a lista mostraria o nome de uma pessoa a qualquer visitante. */
    private function publicName(object $company): string
    {
        $public = trim((string) $company->public_name);
        if ($public !== '' || $company->document_type === 'cpf') {
            return $public;
        }

        return trim((string) $company->display_name) ?: trim((string) $company->legal_name);
    }
}
