# @fokus/contracts

Contém o contrato mínimo do endpoint operacional `/health` e os contratos de
work management definidos na REI-508. Os contratos incluem unidade, fluxo,
tipo, etapa, hierarquia, campos personalizados, quadro e classificação por item.

O template `expeditionWorkspacePreset` fornece a primeira configuração de
Gestão de Expedições como metadata para provisionamento explícito posterior;
importar o pacote não cria dados. `LawWorkItem.confidentialityLevel` exige um
valor de 0 a 5, sem definir política de acesso ou significado institucional
para esses códigos. `LawTaskWorkItem` exige responsável e prazo; campos
personalizados são associados ao tipo do item. O pacote não implementa
autorização.

## Manifesto de módulos (REI-837)

`LAW_MODULE_MANIFEST` é a única lista dos módulos assináveis do Law: nome, letra
do trilho, rota base no web, permissão de leitura, códigos de plano do Cloud,
dependências e rotas da API. O menu, a paleta, o catálogo do Início, os bloqueios
por plano (`lawModulePlanDecision`), o mapa de rotas da API
(`lawModuleForApiPath`) e o gate de módulo da API saem dela.
`LAW_PERMISSION_CATALOG` é a lista das permissões, com rótulo e grupo da matriz
de perfis. Um módulo novo entra só aqui; os testes `module-manifest.test.ts` da
API e do web recusam rota da API fora do manifesto e do núcleo
(`LAW_CORE_API_PREFIXES`) e mostram um módulo fictício no menu e bloqueado sem
o plano.
