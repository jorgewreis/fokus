# REI-549: motor de alocação

## Modos e origem registrada

| Modo | Quem aciona | Aguarda confirmação |
|---|---|---|
| Manual | chefia, ao nomear a pessoa (`work.assign`) | não |
| Regra | padrão quando a criação não nomeia ninguém, ou `mode: rule` | sim |
| Sorteio | `allocation: lottery` na criação, ou `mode: lottery` | sim |
| Auto-alocação | `allocation: self_claim` deixa a tarefa sem responsável; quem assume (`mode: self_claim`) ou a inicia/conclui passa a ser o responsável | não |

`POST /workspaces/:spaceId/work-items/:workItemId/allocation` recebe `{ "mode": ... }`.
`rule`, `lottery` e `open` exigem `work.assign` e só decidem tarefa sem responsável ou com
indicação pendente; `open` desfaz a indicação. `self_claim` exige `work.update` e tarefa sem
responsável. Tarefa encerrada ou já definida responde `409 already_allocated`; sem quem indicar,
`409 no_allocation_candidate`. Tarefa fora do sigilo de quem pede responde 404.

Com a política `assignment_changes_enabled` desligada, iniciar ou concluir não atribui ninguém.
Regra que aponta para vínculo ou perfil suspenso, ou para quem não lê o processo, não indica ninguém.
Nos graus 2 a 5, só concorre e só é indicado quem foi incluído no processo (REI-533).

Na criação a partir de modelo, `allocationModes` traz um modo (ou `null`) por tarefa.

## Sorteio auditável

A semente (16 bytes aleatórios), os candidatos e a demanda de cada um são gravados na auditoria
(`work.allocation.lottery`, ou no evento de criação). O vencedor é recalculável por
`drawByDemand(candidatos, semente)`: entre os de menor demanda, em ordem de identificador, o de
índice `sha256(semente) mod quantidade`.

## Premissas adotadas, sujeitas a confirmação

A issue deixou três pontos abertos. Adotado, até decisão em contrário:

- **Demanda**: tarefas não encerradas que a pessoa detém na unidade, inclusive pendentes de
  confirmação.
- **Desempate**: sorteio com semente registrada.
- **Auto-alocação com vários elegíveis**: vale quem assumir ou executar primeiro; a linha é
  travada e o segundo pedido é recusado.
- **Candidatos do sorteio**: pessoas ativas com perfil Servidor e acesso ao sigilo do processo.
