#!/usr/bin/env node
/**
 * Gera apps/cloud/app/Support/LawModuleManifest.php a partir do manifesto de módulos do Fokus Law (packages/contracts).
 * O Cloud é PHP e não importa o pacote de contratos; este arquivo gerado é a única cópia, e um teste da law-api reprova
 * quando ele fica diferente do manifesto. Uso: `node scripts/contracts/law-module-manifest-php.mjs` grava o arquivo;
 * com `--print`, só escreve o conteúdo na saída.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LAW_AUDIENCES, LAW_MODULE_MANIFEST, LAW_PLANNED_MODULES } from '../../packages/contracts/src/index.js';

const target = fileURLToPath(new URL('../../apps/cloud/app/Support/LawModuleManifest.php', import.meta.url));
const quote = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const list = (values) => `[${values.map(quote).join(', ')}]`;
const planCode = (key) => LAW_MODULE_MANIFEST.find((entry) => entry.key === key).planCodes[0];

export function renderLawModuleManifestPhp() {
  const modules = LAW_MODULE_MANIFEST.flatMap((entry) => entry.planCodes.map((code) =>
    `        ${quote(code)} => ['name' => ${quote(entry.name)}, 'requires' => ${list(entry.requires.map(planCode))}],`));
  const keys = LAW_MODULE_MANIFEST.flatMap((entry) => entry.planCodes.map((code) => `        ${quote(code)} => ${quote(entry.key)},`));
  const details = LAW_MODULE_MANIFEST.map((entry) => [
    `        ${quote(entry.key)} => [`,
    `            'name' => ${quote(entry.name)},`,
    `            'stage' => ${quote(entry.stage ?? 'available')},`,
    `            'addon' => ${entry.addon ? 'true' : 'false'},`,
    `            'audiences' => ${list(entry.audiences ?? [])},`,
    `            'features' => [${(entry.features ?? []).map((feature) => `${quote(feature.key)} => ${quote(feature.name)}`).join(', ')}],`,
    '        ],',
  ].join('\n'));
  const audiences = LAW_AUDIENCES.map((audience) =>
    `        ${quote(audience.code)} => ['label' => ${quote(audience.label)}, 'segment' => ${quote(audience.segment)}, 'profile' => ${quote(audience.profile)}, 'default' => ${audience.segmentDefault ? 'true' : 'false'}],`);
  const planned = LAW_PLANNED_MODULES.flatMap((entry) => entry.planCodes.map((code) =>
    `        ${quote(code)} => ['key' => ${quote(entry.key)}, 'name' => ${quote(entry.name)}, 'stage' => ${quote(entry.stage)}],`));

  return `<?php

namespace App\\Support;

/**
 * Manifesto de módulos do Fokus Law, para o Cloud. ARQUIVO GERADO: não edite à mão.
 * A fonte é packages/contracts (LAW_MODULE_MANIFEST, LAW_AUDIENCES e LAW_PLANNED_MODULES); para atualizar, rode
 * \`node scripts/contracts/law-module-manifest-php.mjs\`. Um teste da law-api reprova quando este arquivo fica diferente da fonte.
 */
final class LawModuleManifest
{
    /** Módulo do Law que cada código do catálogo libera, e os códigos de que ele depende lá. */
    public const MODULES = [
${modules.join('\n')}
    ];

    /** Chave do módulo no Law para cada código do catálogo. */
    public const KEYS = [
${keys.join('\n')}
    ];

    /** Situação, públicos e recursos de cada módulo do Law, pela chave do módulo. */
    public const DETAILS = [
${details.join('\n')}
    ];

    /** Públicos do Fokus Law: rótulo, segmento do catálogo, coluna na comparação do site e o assumido por segmento. */
    public const AUDIENCES = [
${audiences.join('\n')}
    ];

    /** Códigos do catálogo que o Law ainda não entrega. */
    public const PLANNED = [
${planned.join('\n')}
    ];

    /** Público de um plano: o gravado no plano, se for do segmento dele; na falta, o assumido para o segmento. */
    public static function audienceOf(?string $audience, ?string $segment): ?string
    {
        $entry = $audience === null ? null : (self::AUDIENCES[$audience] ?? null);
        if ($entry !== null && ($segment === null || $segment === '' || $entry['segment'] === $segment)) {
            return $audience;
        }
        foreach (self::AUDIENCES as $code => $entry) {
            if ($entry['segment'] === $segment && $entry['default']) {
                return $code;
            }
        }

        return null;
    }
}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--print')) process.stdout.write(renderLawModuleManifestPhp());
  else writeFileSync(target, renderLawModuleManifestPhp());
}
