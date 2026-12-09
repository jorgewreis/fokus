# REI-527 / REI-645: central de avisos

Os avisos são calculados a partir do estado atual do trabalho, com o filtro de sigilo no servidor:
assinaturas pendentes de quem assina, prazo vencido e prazo próximo das próprias tarefas, indicação
aguardando confirmação (para quem confirma) e atribuição. Só é gravado o que cada usuário já leu
(`law_notification_reads`, migração 020), e apenas chaves de avisos que o usuário tem no momento.

| Rota | Permissão |
|---|---|
| `GET /workspaces/:spaceId/notifications` | `work.read` |
| `POST /workspaces/:spaceId/notifications/read` | `work.read`, com CSRF |

A chave leva o que torna o aviso novo outra vez: prazo alterado ou outra pessoa indicada.

## Premissas, sujeitas a confirmação

- Prazo próximo: vence em até 3 dias (`LAW_NEAR_DUE_DAYS`), como no protótipo da REI-536.
- A lista considera até 500 tarefas por espaço.

Envio externo fica na REI-539. Nada aqui envia intimação ou documento.

## UI do piloto (law-web, REI-645)

A aba Avisos destaca estados **não lido**, **lido** e **vazio**, com disclaimer de que o aviso é
controle gerencial e **não representa ciência formal**. Marcar como lido só atualiza a leitura do
usuário; não emite nem armazena documento judicial.

Navegação por teclado na lista: setas, Home e End movem o foco; `R` marca o aviso focado como lido.
O feedback de sucesso ou falha vai para uma região ao vivo. Cenários de teste usam apenas dados
sintéticos.
