# REI-525 / REI-643: quadro Kanban

A visão **Quadro** usa a mesma listagem, busca, atalhos e filtros da visão por tarefas, com até 100
tarefas por página, agrupadas por etapa. Cada coluna mostra o nome da etapa e a contagem visível das
tarefas carregadas na página. Arraste com Pragmatic Drag and Drop; pelo teclado, cada cartão tem
"Mover para".

Cada movimentação usa a rota de etapa, em que o servidor valida estado e permissão. A transição
bem-sucedida é anunciada em região viva (`role="status"` / `aria-live="polite"`). Recusa do servidor
ou bloqueio de apresentação entram em `role="alert"` com a causa e, quando a mesma mudança ainda
pode ser repetida, o botão **Tentar novamente**. O título abre o mesmo painel da lista.

A disponibilidade de arraste e do menu de movimento reflete o payload sintético de autorização
(`work.update`). Isso é só apresentação: o servidor continua obrigatório antes de dados reais.
Sem `work.update`, o quadro informa a indisponibilidade e não oferece controles de movimento.

Cancelar exige justificativa (REI-521) e por isso não é coluna do quadro.

A lógica de colunas, contagens, mensagens e retry está em `task-board-model.ts` (testes unitários) e
a jornada no `e2e/board.spec.ts`.

## Pendente

A construção original seguiu o protótipo da REI-536; a direção visual de referência do piloto é a
aprovada na REI-623.
