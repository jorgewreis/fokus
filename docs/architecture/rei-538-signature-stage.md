# REI-538 / REI-647: assinatura como etapa

`awaiting_signature` ("Aguardando assinatura") é uma etapa do fluxo, entre "Em andamento" e
"Concluída". A migração 019 a inclui nos espaços já provisionados. O Fokus Law guarda apenas quem
assina e em qual sistema: nenhuma rota ou tabela recebe documento.

## Situação da pendência (REI-647)

No piloto `law-web`, a UI diferencia três situações legíveis (sem depender só de cor):

| Situação | Quando |
|---|---|
| **Aguardando** | Pendência aberta e o perfil simulado pode registrar a baixa |
| **Registrada** | Baixa concluída (estado local após `POST …/completion`, ou campo demo `outcome`/`closedAt`) |
| **Bloqueada** | Sem `work.update`, ou `isDesignatedSigner: false` no payload demo |

Cada linha e o detalhe da tarefa mostram **próximo passo** e **histórico sintético** (pedido e,
quando houver, baixa). O copy deixa explícito que o Fokus **não assina, não envia e não armazena**
a peça: o pedido usa “Registrar pedido de assinatura”, não “Enviar”.

## Rotas

| Rota | Permissão | Efeito |
|---|---|---|
| `PATCH /workspaces/:spaceId/work-items/:workItemId/stage` | `work.update` | só a tarefa marcada "É assinatura" entra na etapa (24/12/2026); a pendência fica com o responsável |
| `GET /workspaces/:spaceId/signatures` | `work.read` | pendências de quem pede, filtradas por sigilo |
| `POST /workspaces/:spaceId/signatures/:signatureId/completion` | `work.update`, só quem assina | baixa e conclusão da tarefa |
| `GET`/`PUT /workspaces/:spaceId/signature-settings` | `work.read` / `work.catalog.manage` | signatário e sistema padrão do espaço |

Pedir a assinatura de uma tarefa não marcada responde `409 invalid_stage_transition`. Pedidos feitos antes dessa
regra continuam valendo: podem ser assinados, devolvidos ou cancelados. Concluir pela rota de etapa responde `409 signature_required`. Sair da
etapa por devolução ou cancelamento retira a pendência.

Auditoria: `work.signature.requested`, `.completed`, `.withdrawn` e `.settings_changed`.

O aviso é a pendência na lista de quem assina, com a contagem na aba "Assinaturas". A central de
avisos é a REI-527.

## Premissas, sujeitas a confirmação

- Só magistrada ativa da unidade assina; sendo a única, é o padrão quando nada foi configurado.
- A baixa conclui a tarefa.
- Magistrada e chefia leem todos os graus de sigilo (decisão de 04/12/2026, REI-533), então a
  assinatura pode ser pedida em qualquer processo.
- Construção segue o protótipo da REI-536, ainda sem aprovação registrada.
