<?php

namespace App\Support;

/**
 * Módulo do Fokus Law que cada código do catálogo libera, e os códigos de que ele depende lá.
 * A fonte é LAW_MODULE_MANIFEST, em packages/contracts; um teste da law-api confere que as duas listas são iguais.
 */
final class LawModuleManifest
{
    public const MODULES = [
        'expedicoes' => ['name' => 'Gestão de Expedições', 'requires' => ['processos']],
        'tarefas' => ['name' => 'Gestão de Expedições', 'requires' => ['processos']],
        'processos' => ['name' => 'Gestão de Processos', 'requires' => []],
        'contatos' => ['name' => 'Gestão de Contatos', 'requires' => []],
        'pessoas.reus' => ['name' => 'Réus', 'requires' => ['contatos']],
    ];
}
