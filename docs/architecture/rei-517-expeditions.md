# REI-517 — cadastro e acompanhamento de expedições

## API

- `POST /workspaces/:spaceId/expedition-catalog/initialize` aplica explicitamente o preset operacional à unidade autenticada. A ação é limitada a quem tem `work.catalog.manage`, não é executada pela migration e grava auditoria.
- `POST /workspaces/:spaceId/expeditions` recebe processo CNJ, origem, prioridade operacional, título da determinação e uma ou mais tarefas com responsável ativo e prazo. O servidor valida processo, sigilo, catálogo, unidade e atribuições antes de gravar a árvore inteira em uma transação.
- `GET /workspaces/:spaceId/expeditions` e `GET /workspaces/:spaceId/expeditions/:expeditionId` retornam somente expedições de processos visíveis à identidade autenticada. O identificador CNJ não é devolvido na listagem.
- `PATCH /workspaces/:spaceId/work-items/:workItemId/stage` exige que o processo da expedição seja visível à identidade (caso contrário responde como tarefa não encontrada) e permite apenas transições cadastradas no workflow. Cada avanço é auditado; a propagação abaixo ocorre na mesma transação.
- `PATCH /work-items/:workItemId/assignment` aplica a mesma visibilidade do processo aos itens de expedição: quem não enxerga o processo recebe tarefa não encontrada e nada é alterado nem auditado.

## Propagação de estados

Regras decididas em 04/12/2026:

- A primeira tarefa iniciada ou concluída põe a expedição pendente em andamento. Cancelar uma tarefa, com outras ainda abertas, não inicia a expedição.
- Quando não restam tarefas abertas, a expedição é concluída, inclusive se as tarefas tiverem sido canceladas.
- A determinação acompanha o estado da expedição.

Cada mudança propagada segue uma transição cadastrada, grava histórico de etapa e auditoria com o ator que moveu a tarefa. Expedições anteriores à regra não são recalculadas.

## Dados e segurança

O processo é obrigatório no cadastro e fica associado à expedição por chave estrangeira com organização e unidade. O nível de sigilo dos itens é copiado do processo, sem permitir redução. Responsáveis precisam ter atribuição e papel ativos na unidade. A prioridade usa `low`, `medium`, `high`, `urgent` ou `critical`; a origem é um rótulo de texto limitado a 120 caracteres até que exista um catálogo aprovado.

Eventos registram ator, unidade, IDs dos recursos, origem/prioridade e transições, sem CNJ ou conteúdo de documentos. O fluxo é registrado como itens novos; não há importação nem migração de expedições antigas.

## Testes

`npm run test:law-api` cobre o contrato de entrada. `npm run test:law-api:integration` cobre criação, consulta, conclusão derivada, auditoria e isolamento em MySQL sintético descartável.
