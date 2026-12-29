<?php

namespace App\Support;

/**
 * Manifesto de módulos do Fokus Law, para o Cloud. ARQUIVO GERADO: não edite à mão.
 * A fonte é packages/contracts (LAW_MODULE_MANIFEST, LAW_AUDIENCES e LAW_PLANNED_MODULES); para atualizar, rode
 * `node scripts/contracts/law-module-manifest-php.mjs`. Um teste da law-api reprova quando este arquivo fica diferente da fonte.
 */
final class LawModuleManifest
{
    /** Módulo do Law que cada código do catálogo libera, e os códigos de que ele depende lá. */
    public const MODULES = [
        'expedicoes' => ['name' => 'Gestão de Expedições', 'requires' => ['processos']],
        'tarefas' => ['name' => 'Gestão de Expedições', 'requires' => ['processos']],
        'processos' => ['name' => 'Gestão de Processos', 'requires' => []],
        'contatos' => ['name' => 'Gestão de Contatos', 'requires' => []],
        'pessoas.reus' => ['name' => 'Réus', 'requires' => ['contatos']],
    ];

    /** Chave do módulo no Law para cada código do catálogo. */
    public const KEYS = [
        'expedicoes' => 'expedicoes',
        'tarefas' => 'expedicoes',
        'processos' => 'processos',
        'contatos' => 'pessoas',
        'pessoas.reus' => 'pessoas.reus',
    ];

    /** Situação, públicos e recursos de cada módulo do Law, pela chave do módulo. */
    public const DETAILS = [
        'expedicoes' => [
            'name' => 'Gestão de Expedições',
            'stage' => 'available',
            'addon' => false,
            'audiences' => ['judiciario', 'orgao_publico'],
            'features' => ['expedicoes.tarefas' => 'Tarefas, quadro e prazos', 'expedicoes.modelos' => 'Atos e modelos de expedição', 'expedicoes.numeracao' => 'Numeração de documentos por setor', 'expedicoes.listas_controle' => 'Listas de controle com relação em PDF'],
        ],
        'processos' => [
            'name' => 'Gestão de Processos',
            'stage' => 'available',
            'addon' => false,
            'audiences' => ['judiciario', 'orgao_publico'],
            'features' => ['processos.acervo' => 'Acervo, setores e ficha do processo', 'processos.datajud' => 'Andamentos pelo DataJud', 'processos.parados' => 'Alertas de processos parados', 'processos.prescricao' => 'Controle de prescrição', 'processos.leis_penais' => 'Acompanhamento das leis penais'],
        ],
        'pessoas' => [
            'name' => 'Gestão de Contatos',
            'stage' => 'available',
            'addon' => false,
            'audiences' => ['judiciario', 'orgao_publico'],
            'features' => ['pessoas.cadastro' => 'Cadastro de pessoas, telefones e endereços', 'pessoas.vinculos' => 'Vínculo das pessoas com os processos'],
        ],
        'pessoas.reus' => [
            'name' => 'Réus',
            'stage' => 'available',
            'addon' => true,
            'audiences' => ['judiciario'],
            'features' => [],
        ],
    ];

    /** Públicos do Fokus Law: rótulo, segmento do catálogo, coluna na comparação do site e o assumido por segmento. */
    public const AUDIENCES = [
        'advocacia' => ['label' => 'Advocacia', 'segment' => 'advocacia', 'profile' => 'advocacia', 'default' => true],
        'judiciario' => ['label' => 'Judiciário', 'segment' => 'setor_publico', 'profile' => 'judicial', 'default' => false],
        'orgao_publico' => ['label' => 'Órgão público', 'segment' => 'setor_publico', 'profile' => 'orgao_publico', 'default' => true],
    ];

    /** Códigos do catálogo que o Law ainda não entrega. */
    public const PLANNED = [
        'audiencias' => ['key' => 'audiencias', 'name' => 'Gestão de Audiências', 'stage' => 'soon'],
        'audiencias_externo' => ['key' => 'audiencias', 'name' => 'Gestão de Audiências', 'stage' => 'soon'],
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
