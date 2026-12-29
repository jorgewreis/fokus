<?php

namespace App\Support;

use App\Services\CatalogManager;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/** Entrega, já no HTML, os preços mensais da comparação de planos. O ciclo anual fica em fokus-law-offers.js. */
final class PublishedLawOffers
{

    public function inject(string $html): string
    {
        if (! str_contains($html, 'data-law-offer=')) {
            return $html;
        }

        try {
            $catalog = $this->publishedCatalog();
        } catch (QueryException) {
            return $html;
        }

        return $catalog === null ? $html : $this->fill($html, $catalog['plans'] ?? []);
    }

    /** @param array<int, array<string, mixed>> $plans */
    public function fill(string $html, array $plans): string
    {
        $others = '';
        foreach (array_column(LawModuleManifest::AUDIENCES, 'profile') as $profile) {
            $options = collect($plans)
                ->filter(fn (array $plan): bool => self::profileOf($plan) === $profile)
                ->sortBy(fn (array $plan): float => (float) ($plan['monthly_amount'] ?? 0))
                ->values();
            foreach ($options->slice(1) as $plan) {
                $others .= '<li><b>'.$this->escape((string) ($plan['name'] ?? '')).'</b><span>'.self::formatMoney($plan['monthly_amount'] ?? 0).' por mês</span>'.$this->link($plan).'</li>';
            }
            $open = '<div class="lw-offer" data-law-offer="'.$profile.'">';
            $html = str_replace(
                $open.'<p class="lw-offer-wait">Consultando o preço…</p></div>',
                $open.$this->offer($options->first(), $options->count() > 1).'</div>',
                $html,
            );
        }

        // Mais de um plano no mesmo perfil: a tabela mostra o de menor preço, e os demais ficam nesta lista.
        return $others === '' ? $html : str_replace(
            '<div data-law-more></div>',
            '<div data-law-more><h3>Outros planos</h3><ul class="lw-more">'.$others.'</ul></div>',
            $html,
        );
    }

    /** @param array<string, mixed>|null $plan */
    private function offer(?array $plan, bool $hasOthers): string
    {
        if ($plan === null) {
            return '<p class="lw-offer-wait">Sem plano publicado no momento.</p>';
        }

        return '<strong>'.self::formatMoney($plan['monthly_amount'] ?? 0).'</strong>'
            .'<small>'.($hasOthers ? 'a partir de, ' : '').'por mês</small>'
            .$this->link($plan);
    }

    /** @param array<string, mixed> $plan */
    private function link(array $plan): string
    {
        $code = (string) ($plan['code'] ?? '');

        return '<a class="lw-btn lw-btn-line lw-btn-small" href="/produtos/fokus-law/planos?plano='.rawurlencode($code).'#composicao" data-choose-plan="'.$this->escape($code).'">Assinar<span class="lw-sr"> '.$this->escape((string) ($plan['name'] ?? '')).'</span></a>';
    }

    /**
     * Coluna da comparação em que o plano aparece: a do público gravado no plano. Sem público (catálogo publicado antes
     * do campo), vale o público assumido para o segmento.
     *
     * @param  array<string, mixed>  $plan
     */
    private static function profileOf(array $plan): ?string
    {
        $audience = LawModuleManifest::audienceOf(
            is_string($plan['audience'] ?? null) ? $plan['audience'] : null,
            is_string($plan['segment'] ?? null) ? $plan['segment'] : null,
        );

        return $audience === null ? null : LawModuleManifest::AUDIENCES[$audience]['profile'];
    }

    public static function formatMoney(mixed $value): string
    {
        $amount = is_numeric($value) ? (float) $value : 0.0;

        return "R$\u{00A0}".number_format($amount, 2, ',', '.');
    }

    /** @return array<string, mixed>|null */
    private function publishedCatalog(): ?array
    {
        foreach (['fokus-law', 'law'] as $code) {
            if (! DB::table('products')->where('code', $code)->exists()) {
                continue;
            }

            try {
                return app(CatalogManager::class)->publicCatalog($code);
            } catch (HttpExceptionInterface $exception) {
                if (! in_array($exception->getStatusCode(), [404, 422, 503], true)) {
                    throw $exception;
                }
            }
        }

        return null;
    }

    private function escape(string $value): string
    {
        return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}
