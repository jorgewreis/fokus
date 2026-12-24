<?php

namespace App\Services;

use App\Support\CatalogDiff;
use App\Support\LawModuleManifest;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Revisão do catálogo antes de publicar: módulos por plano, o que cada código libera no Law,
 * o que muda em relação à versão publicada e quem já contratou o que mudou. Só lê.
 */
final class CatalogReview
{
    private const PUBLICATIONS_LIMIT = 50;

    public function __construct(private readonly CatalogManager $catalog) {}

    /** @return array<string, mixed> */
    public function review(?string $productCode): array
    {
        $products = DB::table('products')->orderBy('display_order')->orderBy('name')->get();
        $product = $productCode === null ? $products->first() : $products->firstWhere('code', $productCode);
        abort_unless($product, 404, 'Produto não encontrado.');

        ['content' => $draft, 'blockers' => $blockers] = $this->catalog->draft($product->id);
        $latest = DB::table('catalog_publications')->where('product_id', $product->id)->orderByDesc('version')->first();
        $changes = $latest ? CatalogDiff::changes($this->content($latest), $draft) : [];
        $catalog = collect($this->catalog->adminCatalog()['products'])->firstWhere('id', $product->id);
        $modules = $this->modules($catalog, $latest ? $this->content($latest) : [], collect($changes)->where('type', 'module')->keyBy('id'));
        $plans = collect($catalog['plans'])->where('publication_state', '!=', 'arquivado')->values();

        return [
            'products' => $products->map(fn (object $item): array => ['code' => $item->code, 'name' => $item->name])->all(),
            'product' => [
                'id' => $product->id, 'code' => $product->code, 'name' => $product->name,
                'release_version' => $latest?->release_version, 'version' => $latest ? (int) $latest->version : null, 'published_at' => $latest?->published_at,
                'sales' => match (true) {
                    $product->status !== 'ativo' || ! $product->active => 'produto_inativo',
                    $latest === null => 'sem_versao',
                    (bool) $product->publication_pending => 'bloqueadas',
                    default => 'abertas',
                },
            ],
            'plans' => $plans->map(fn (array $plan): array => [
                'id' => $plan['id'], 'code' => $plan['code'], 'name' => $plan['base_name'], 'status' => $plan['status'],
                'monthly_amount' => $plan['monthly_amount'], 'subscriptions' => $plan['active_subscription_count'],
            ])->all(),
            'modules' => $modules->all(),
            'changes' => $changes,
            'blockers' => $blockers,
            'law_alerts' => $this->isLaw($product->code) ? $this->lawAlerts($plans, $modules) : [],
            'impact' => [
                ...$this->reach($product->id, collect($changes)->where('type', 'module')->pluck('id')->all(), collect($changes)->where('type', 'plan')->pluck('id')->all()),
                'price_changes' => collect($changes)->where('type', 'plan')->filter(fn (array $change): bool => in_array('monthly_amount', array_column($change['fields'], 'field'), true))->count(),
            ],
            'fingerprint' => CatalogDiff::fingerprint($draft),
            'publications' => $this->publications($product->id),
            'publications_total' => DB::table('catalog_publications')->where('product_id', $product->id)->count(),
        ];
    }

    /** @return array{changes: list<array<string, mixed>>} */
    public function compare(string $productId, int $from, ?int $to): array
    {
        $version = function (int $number) use ($productId): array {
            $publication = DB::table('catalog_publications')->where('product_id', $productId)->where('version', $number)->first();
            abort_unless($publication, 404, 'Versão do catálogo não encontrada.');

            return $this->content($publication);
        };

        return ['changes' => CatalogDiff::changes($version($from), $to === null ? $this->catalog->draft($productId)['content'] : $version($to))];
    }

    /** Empresas com contrato vigente do item e unidades do Law ligadas a elas. */
    public function impact(string $type, string $id): array
    {
        $item = DB::table($type)->where('id', $id)->first(['id', 'product_id']);
        abort_unless($item, 404, 'Item de catálogo não encontrado.');

        return $this->reach($item->product_id, $type === 'modules' ? [$id] : [], $type === 'plans' ? [$id] : []);
    }

    /** @return array{companies: int, law_units: int} */
    private function reach(string $productId, array $moduleIds, array $planIds): array
    {
        if ($moduleIds === [] && $planIds === []) {
            return ['companies' => 0, 'law_units' => 0];
        }
        $companies = DB::table('subscriptions as subscription')->where('subscription.product_id', $productId)->whereNull('subscription.deleted_at')
            ->where('subscription.status', '!=', 'encerrada')
            ->where(fn ($query) => $query->whereIn('subscription.commercial_snapshot->plan_id', $planIds)
                ->orWhereExists(fn ($items) => $items->from('subscription_items as item')->whereColumn('item.subscription_id', 'subscription.id')
                    ->whereNull('item.deleted_at')->whereIn('item.module_id', $moduleIds)))
            ->distinct()->pluck('subscription.company_id');
        $isLaw = $this->isLaw((string) DB::table('products')->where('id', $productId)->value('code'));

        return [
            'companies' => $companies->count(),
            'law_units' => $isLaw ? DB::table('law_units')->whereIn('company_id', $companies)->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->count() : 0,
        ];
    }

    /** @return Collection<int, array<string, mixed>> */
    private function modules(array $product, array $published, Collection $changes): Collection
    {
        $publishedIds = array_column($published['modules'] ?? [], 'id');
        $plansByModule = [];
        foreach ($product['plans'] as $plan) {
            foreach ($plan['modules'] as $module) {
                $plansByModule[$module['id']][] = $plan['id'];
            }
        }

        return collect($product['modules'])
            ->map(fn (array $module): array => [
                'id' => $module['id'], 'code' => $module['code'], 'module_code' => $module['module_code'], 'name' => $module['name'], 'status' => $module['status'],
                'situation' => match (true) {
                    $module['status'] !== 'ativo' => in_array($module['id'], $publishedIds, true) ? 'retirado' : 'fora',
                    ! in_array($module['id'], $publishedIds, true) => 'incluido',
                    default => $changes->has($module['id']) ? 'alterado' : 'publicado',
                },
                'plan_ids' => $plansByModule[$module['id']] ?? [],
                'requires' => array_column($module['dependencies'], 'name'),
                'law' => $this->isLaw($product['code']) ? $this->law($module) : null,
            ])
            ->reject(fn (array $module): bool => $module['status'] === 'arquivado' && $module['situation'] === 'fora')->values();
    }

    /** O Law de advocacia ainda vive no portal do Cloud, que não usa a lista de módulos do Fokus Law. */
    private function law(array $module): array
    {
        $entry = LawModuleManifest::MODULES[$module['module_code']] ?? null;

        return match (true) {
            $module['segments'] === ['advocacia'] => ['status' => 'portal', 'name' => null, 'requires' => []],
            $entry === null => ['status' => 'sem_correspondencia', 'name' => null, 'requires' => []],
            default => ['status' => 'reconhecido', 'name' => $entry['name'], 'requires' => array_map(fn (string $code): string => LawModuleManifest::MODULES[$code]['name'], $entry['requires'])],
        };
    }

    /** Códigos que o Law não conhece e planos em que ele bloquearia um módulo por falta de outro. */
    private function lawAlerts(Collection $plans, Collection $modules): array
    {
        $active = $modules->where('status', 'ativo');
        $alerts = $active->where('law.status', 'sem_correspondencia')
            ->map(fn (array $module): array => ['kind' => 'sem_correspondencia', 'module' => $module['name'], 'code' => $module['module_code']])->values()->all();
        foreach ($plans->where('status', 'ativo') as $plan) {
            $included = $active->filter(fn (array $module): bool => in_array($plan['id'], $module['plan_ids'], true));
            foreach ($included->where('law.status', 'reconhecido') as $module) {
                foreach (LawModuleManifest::MODULES[$module['module_code']]['requires'] as $code) {
                    if (! $included->contains('module_code', $code)) {
                        $alerts[] = ['kind' => 'falta_dependencia', 'plan' => $plan['base_name'], 'module' => $module['name'], 'requires' => LawModuleManifest::MODULES[$code]['name']];
                    }
                }
            }
        }

        return $alerts;
    }

    private function publications(string $productId): array
    {
        return DB::table('catalog_publications as publication')->leftJoin('platform_admins as admin', 'admin.id', '=', 'publication.published_by_platform_admin_id')
            ->where('publication.product_id', $productId)->orderByDesc('publication.version')->limit(self::PUBLICATIONS_LIMIT)
            ->get(['publication.version', 'publication.release_version', 'publication.reason', 'publication.published_at', 'admin.name as published_by'])
            ->map(fn (object $publication): array => [...(array) $publication, 'version' => (int) $publication->version])->all();
    }

    private function content(object $publication): array
    {
        return json_decode((string) $publication->snapshot, true) ?: [];
    }

    private function isLaw(string $code): bool
    {
        return in_array($code, ['law', 'fokus-law'], true);
    }
}
