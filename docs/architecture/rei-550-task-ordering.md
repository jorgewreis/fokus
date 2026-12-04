# REI-550: pontuação de ordenação da listagem

## Pontuação

Soma de critérios, calculada pelo MySQL na própria consulta da listagem, para que a ordem e a
paginação considerem todas as tarefas visíveis. Tarefas encerradas somam zero.

| Critério | Origem | Valor inicial |
|---|---|---|
| Prazo vencido | base + dias vencidos (até o limite) × valor por dia | 1000 + até 60 dias × 10 |
| Vence hoje / a vencer | valor fixo | 600 / 0 |
| Prioridades legais do processo | soma dos pesos, limitada ao teto | pesos 0, teto 600 |
| Prioridade da tarefa | por nível | 0 / 50 / 150 / 300 / 500 |
| Prioridade da expedição | por nível | 0 / 25 / 75 / 150 / 250 |
| Criação | dias desde a criação (até o limite) × valor por dia | até 180 × 1 |

Dias são dias corridos em `America/Bahia`. Dentro do grupo vale a pontuação; os grupos (cada
expedição e o das avulsas) seguem a maior pontuação entre suas tarefas filtradas. Empates são
resolvidos pela criação mais antiga e depois pelo identificador.

## Pesos

Os valores iniciais valem até a chefia definir os seus e são provisórios. As prioridades legais
não pesam até serem configuradas.

- `GET /ordering-weights` (`work.read`).
- `PUT /ordering-weights` (`work.catalog.manage`: chefia e administrador, com CSRF): substitui
  todos os pesos, de 0 a 10000, e grava `work.ordering_weights.changed` na mesma transação.
- Migração `014` (a `013` está reservada pela REI-533): `law_task_ordering_weights`. Os pesos legais continuam em
  `law_legal_priority_weights`.

## Explicação

Cada linha traz `ranking.score` e `ranking.criteria`, montados das mesmas colunas que ordenaram a
consulta. A tela os mostra no botão "Critérios da posição".

## Fora desta entrega

Tela para a chefia editar os pesos e antecedência de "prazo próximo" (REI-526).
