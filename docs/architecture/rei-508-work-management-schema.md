# REI-508 — schema de work management e contratos

> Atualização de 24/12/2026: os campos personalizados saíram das telas, da API e dos contratos. As tabelas
> `law_custom_field_definitions`, `law_custom_field_item_types` e `law_work_item_custom_values` continuam no banco, sem uso.

## Requisitos atendidos

O modelo oferece espaços de trabalho por organização e unidade, tipos de item,
hierarquia configurável, fluxos com etapas e transições, campos personalizados,
quadros e backlog. A Gestão de Expedições é entregue como template TypeScript; a
migração não instancia nem atribui essa configuração a nenhuma unidade.

O template organiza Expedição como contêiner de uma Determinação e uma ou mais
Tarefas. Cada Tarefa exige responsável e prazo, tem tipo e etapa de fluxo. A
política configurada para Expedição conclui o contêiner quando todos os itens
filhos do tipo Tarefa atingem uma etapa terminal. Tarefas não dependem umas das
outras.

Cada item persistido exige `confidentiality_level` explícito entre 0 e 5. Esta
migração reserva o campo e a validação do contrato; ela não interpreta os
códigos nem concede acesso. Regras de autorização por sigilo, ação, módulo ou
competência continuam sob as issues correspondentes e devem ser verificadas no
servidor antes de expor dados.

## Isolamento e integridade

Todas as tabelas de work management carregam `organization_id` e `unit_id` como
parte da chave primária ou chave composta. Chaves estrangeiras incluem ambas as
colunas e ligam o espaço à unidade de `law_units`. Hierarquia, estados, fluxos,
responsáveis e valores de campos personalizados também ficam limitados ao mesmo
espaço e unidade. Exclusões usam `RESTRICT`; não há cascata de dados operacionais.

Responsáveis referenciam atribuições existentes em
`law_user_unit_assignments`. A camada de aplicação ainda deve verificar que a
atribuição está ativa ao salvar ou exibir um responsável. A estrutura também
não substitui os predicados de escopo do repositório da REI-506.

Os filtros de quadro são armazenados como JSON declarativo. Uma camada de
aplicação futura deve validar filtros por campos e operadores permitidos, sem
transformar conteúdo JSON em SQL livre.

## Migração e dados

`002_work_management.sql` cria somente estrutura, índices e relações. Não cria
organizações, espaços, itens, contas, tarefas, determinações nem configurações
iniciais. Um comando administrativo futuro deverá aplicar o template de
Expedições explicitamente a uma unidade autorizada. Os dados de testes são
sintéticos; o banco e tabelas Laravel em `apps/law/` não são alterados.

Itens guardam título curto, classificação e metadados de fluxo. A migração não
cria campos de conteúdo de documentos judiciais nem armazena arquivos. A
conclusão derivada e os requisitos condicionais (`requires_assignee`,
`requires_due_date`, hierarquia e campos obrigatórios) dependem da camada de
serviço que validará as regras do tipo antes de persistir alterações.

## Contratos

`@fokus/contracts` exporta os contratos TypeScript, o schema JSON e validadores
de `LawWorkItem` e de valores tipados de campos personalizados. O contrato
transporta organização/unidade, espaço, tipo, fluxo/etapa, pai, responsável,
prazo e classificação explícita. O template `expeditionWorkspacePreset` é
metadata versionada, sem executar SQL nem provisionar qualquer unidade.

## Fora desta issue

- Endpoints CRUD, UI de configuração, serviço de provisionamento e edição visual
  de workflows.
- Implementação de autorização por código de sigilo ou permissões individuais.
- Semântica dos graus 0–5, atribuição institucional de responsáveis e novos
  catálogos judiciais.
- Dados reais, documentos, deploy ou mudanças no sistema atual da Vara.
