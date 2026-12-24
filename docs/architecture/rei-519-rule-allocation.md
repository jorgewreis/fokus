# REI-519: alocação por regra com confirmação da chefia

## Comportamento

- Criar tarefa (avulsa, por expedição ou por modelo) sem responsável aplica a regra do tipo de
  tarefa: o responsável padrão (REI-515) é indicado e a atribuição fica pendente. Sem regra ou
  com a pessoa inativa, a criação é recusada (`invalid_assignee`). Com responsável informado, a
  alocação é manual.
- Em modelo, `assigneeSubjects` aceita `null` na posição que deve seguir a regra.
- A tarefa pendente aparece como "Responsável a confirmar" e pode ser iniciada pela pessoa
  indicada. Iniciar ou concluir confirma: nela e nas outras tarefas da mesma expedição que
  estejam com a mesma pessoa (24/12/2026).
- `PATCH /work-items/:id/assignment` com `confirm: true` confirma; trocar a pessoa vale como
  definição manual; repetir a mesma pessoa sem confirmar mantém a pendência. Exige `work.assign`
  (e `work.confirm_assignment` para confirmar): chefia, administrador ou substituto vigente.
- Listagem: `assignmentPending` na linha, `quickCounts.pendingConfirmation` e filtro `pending`.
  Em lote, "Confirmar indicação" mantém a pessoa indicada.
- Sigilo inalterado: nos graus 2 a 5 a pessoa indicada só vê a tarefa se tiver acesso ao
  processo (a inclusão individual é da REI-533).

Migração `015`: `assignment_origin` e `assignment_pending` em `law_work_items`.

## Fora desta entrega

Regras por função e histórico de regras (REI-548); sorteio, auto-alocação e restrição de quem
pode alocar manualmente na criação (REI-549); avisos (REI-527).
