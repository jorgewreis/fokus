# REI-547 — tarefa avulsa e modelo versionado de expedição

O migration `009_versioned_expedition_templates.sql` cria modelos por unidade, versões publicadas imutáveis e tarefas de modelo com prazo em dias. Publicar uma revisão sempre cria uma nova versão; as versões anteriores permanecem consultáveis.

`POST /workspaces/:spaceId/expedition-templates` publica a primeira versão. `POST /workspaces/:spaceId/expedition-templates/:templateId/versions` publica uma nova versão. Leitura devolve número, data e tarefas; não devolve identificadores internos das versões. Arquivar mantém as versões. Exclusão permanente exige `permanent: true`, grava auditoria e só remove modelos sem expedições; ao tentar remover um modelo usado, a operação o arquiva e responde conflito.

`POST /workspaces/:spaceId/expeditions/from-template` cria a expedição a partir da versão atual, calcula os prazos a partir da data inicial e salva o modelo de origem e o snapshot de cada tarefa. `POST /workspaces/:spaceId/expeditions/:expeditionId/migrate-template` é uma ação explícita: atualiza tarefas não concluídas e acrescenta tarefas definidas na nova versão, preservando título, prazo e estado de tarefas concluídas. Cada snapshot de migração fica ligado à versão correspondente.

`POST /workspaces/:spaceId/standalone-tasks` cria tarefa com `parent_item_id` e expedição nulos. O processo continua obrigatório para aplicar as mesmas regras de sigilo da unidade; responsável e prazo são validados antes da gravação. Criações, publicações, arquivamentos, exclusões, migrações e prazos ficam auditados.

O escopo inclui modelo de dados e API. A interface para administrar modelos e visualizar as tarefas continua nas issues de UI relacionadas.
