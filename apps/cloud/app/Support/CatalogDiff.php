<?php

namespace App\Support;

/** Compara o conteúdo de duas versões do catálogo (ou de uma versão e do rascunho). */
final class CatalogDiff
{
    /** Listas: a tela mostra o que entrou e o que saiu. */
    private const LISTS = ['modules', 'requires', 'incompatible', 'capabilities', 'segments'];

    /** Mudou ou não mudou: o texto e as faixas não cabem na revisão. */
    private const FLAGS = ['description', 'personalizations'];

    /**
     * @param  array<string, mixed>  $before
     * @param  array<string, mixed>  $after
     * @return list<array<string, mixed>>
     */
    public static function changes(array $before, array $after): array
    {
        $changes = [];
        [$old, $new] = [self::normalized($before), self::normalized($after)];
        // As listas comparam códigos, para um módulo renomeado não parecer trocado; a tela recebe os nomes.
        $names = array_column($after['modules'] ?? [], 'name', 'code') + array_column($before['modules'] ?? [], 'name', 'code');
        foreach (['product', 'plan', 'module'] as $type) {
            foreach ($old[$type] + $new[$type] as $id => $item) {
                [$from, $to] = [$old[$type][$id] ?? null, $new[$type][$id] ?? null];
                $fields = $from && $to ? self::fields($from['fields'], $to['fields'], $names) : [];
                if ($from && $to && $fields === []) {
                    continue;
                }
                $current = $to ?? $from;
                $changes[] = [
                    'type' => $type, 'id' => (string) $id, 'code' => $current['code'], 'name' => $current['fields']['name'],
                    'kind' => $from === null ? 'incluido' : ($to === null ? 'retirado' : 'alterado'), 'fields' => $fields,
                ];
            }
        }

        return $changes;
    }

    /** Muda quando muda algo que a revisão mostra: publicar com outra impressão seria publicar o que ninguém conferiu. */
    public static function fingerprint(array $content): string
    {
        return hash('sha256', json_encode(self::normalized($content)));
    }

    /** @return array<string, array<string, array{code: string, fields: array<string, mixed>}>> */
    private static function normalized(array $content): array
    {
        $sorted = function (array $list): array {
            sort($list);

            return $list;
        };
        $modules = [];
        foreach ($content['modules'] ?? [] as $module) {
            $modules[$module['id'] ?? $module['code']] = ['code' => $module['code'], 'fields' => array_filter([
                'name' => $module['name'],
                'monthly_amount' => (float) ($module['monthly_amount'] ?? $module['monthly_price'] ?? 0),
                'module_code' => $module['module_code'] ?? null,
                'available_standalone' => $module['available_standalone'] ?? null,
                'requires' => isset($module['dependencies']) ? $sorted(array_column($module['dependencies'], 'code')) : null,
                'incompatible' => isset($module['incompatibilities']) ? $sorted(array_column($module['incompatibilities'], 'code')) : null,
                'capabilities' => isset($module['capabilities']) ? $sorted($module['capabilities']) : null,
                'segments' => isset($module['segments']) ? $sorted($module['segments']) : null,
                'description' => $module['description'] ?? null,
                'personalizations' => isset($module['personalizations']) ? self::withoutIds($module['personalizations']) : null,
            ], fn (mixed $value): bool => $value !== null)];
        }
        $plans = [];
        foreach ($content['plans'] ?? [] as $plan) {
            $plans[$plan['id'] ?? $plan['code']] = ['code' => $plan['code'], 'fields' => array_filter([
                'name' => $plan['base_name'] ?? $plan['name'],
                'monthly_amount' => (float) ($plan['monthly_amount'] ?? 0),
                'segment' => $plan['segment'] ?? null,
                // Versão publicada antes do campo vale pelo público assumido para o segmento: sem isso, a troca não apareceria.
                'audience' => LawModuleManifest::audienceOf($plan['audience'] ?? null, $plan['segment'] ?? null),
                'featured' => $plan['featured'] ?? null,
                'modules' => $sorted($plan['module_codes'] ?? []),
                'personalizations' => isset($plan['personalization_defaults']) ? self::withoutIds($plan['personalization_defaults']) : null,
            ], fn (mixed $value): bool => $value !== null)];
        }
        $product = $content['product'] ?? [];

        return [
            'product' => isset($product['id']) ? [$product['id'] => ['code' => $product['code'], 'fields' => array_filter([
                'name' => $product['name'], 'description' => $product['commercial_content'] ?? null,
            ], fn (mixed $value): bool => $value !== null)]] : [],
            'plan' => $plans,
            'module' => $modules,
        ];
    }

    /** Versões antigas não têm todos os campos: só se compara o que as duas registraram. */
    private static function fields(array $from, array $to, array $names): array
    {
        $named = fn (array $codes): array => array_values(array_map(fn (string $code): string => $names[$code] ?? $code, $codes));
        $fields = [];
        foreach (array_intersect_key($to, $from) as $field => $value) {
            if ($value === $from[$field]) {
                continue;
            }
            $fields[] = match (true) {
                in_array($field, self::LISTS, true) => ['field' => $field, 'added' => $named(array_diff($value, $from[$field])), 'removed' => $named(array_diff($from[$field], $value))],
                in_array($field, self::FLAGS, true) => ['field' => $field],
                default => ['field' => $field, 'from' => $from[$field], 'to' => $value],
            };
        }

        return $fields;
    }

    /** Salvar um módulo recria as faixas com outro identificador, sem mudar o que elas dizem. */
    private static function withoutIds(array $value): array
    {
        $clean = [];
        foreach ($value as $key => $item) {
            if (! in_array($key, ['id', 'tier_id', 'personalization_id'], true) || is_int($key)) {
                $clean[$key] = is_array($item) ? self::withoutIds($item) : (is_float($item) || is_int($item) ? (float) $item : $item);
            }
        }

        return $clean;
    }
}
