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
