# Envio de avisos (REI-539)

O envio é desligado por padrão. Nenhuma variável abaixo vai ao repositório: os valores ficam no ambiente do servidor.

## Modos

- `LAW_MESSAGING_MODE=off` (padrão): nada sai do sistema.
- `LAW_MESSAGING_MODE=simulated`: registra a intenção de envio sem rede. Não grava na fila, então um modo real posterior entrega normalmente.
- `LAW_MESSAGING_MODE=live`: envio real. Exige `LAW_MESSAGING_COURT_AUTHORIZATION=confirmed`.

## E-mail (SMTP)

| Variável | Exemplo | Observação |
| --- | --- | --- |
| `SMTP_HOST` | servidor de envio | obrigatória para ativar o e-mail |
| `SMTP_PORT` | `465` ou `587` | porta 465 usa TLS direto |
| `SMTP_USER` | conta de envio | opcional, se o servidor exigir autenticação |
| `SMTP_PASSWORD` | senha ou token | somente no ambiente |
| `SMTP_FROM` | `Fokus Law <conta@dominio>` | obrigatória para ativar o e-mail |
| `SMTP_REPLY_TO` | `suporte@dominio` | opcional; endereço para respostas quando o remetente é de não-resposta |

### Motivo da falha de e-mail (REI-692)

Quando o envio falha, a entrega fica `failed` e o motivo vai para `failure_code`, para a auditoria (`message.sent`) e para a tela de canais. O código é curto e nunca traz texto do servidor:

| Código | Significado |
| --- | --- |
| `smtp_auth` | usuário ou senha recusados (`SMTP_USER`, `SMTP_PASSWORD`) |
| `smtp_connection` | não conectou: `SMTP_HOST` ou `SMTP_PORT` errados, ou rede bloqueada |
| `smtp_timeout` | o servidor não respondeu a tempo |
| `smtp_tls` | falha de TLS: confira a porta (465 TLS direto, 587 STARTTLS) |
| `smtp_recipient_rejected` / `smtp_rejected` | destino ou remetente recusado pelo servidor |
| `smtp_<código>` | resposta temporária do servidor (4xx/5xx), com o número |
| `transport` | falha não classificada |

### Relações das listas de controle

A relação aprovada também sai por este e-mail, com o PDF anexado, quando a lista tem o endereço do destinatário (`control-report-delivery.ts`). Exige `LAW_MESSAGING_MODE=live` e conexão cifrada: fora da porta 465, o servidor precisa oferecer STARTTLS, ou nada é enviado. O remetente é o de `SMTP_FROM`, e a tela o mostra a quem aprova. Para desligar só este envio, retire o endereço da configuração da lista.

## Telegram e WhatsApp

- Telegram: `TELEGRAM_BOT_TOKEN`. O destino é o chat registrado para a pessoa.
- WhatsApp Cloud API: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` e, se houver, `WHATSAPP_TEMPLATE_NAME` (modelo aprovado pela Meta).

## Créditos pré-pagos do WhatsApp (Jorge, 01/01/2027)

Um crédito vale uma mensagem. O Fokus Cloud concede (hoje, só cortesia da equipe, pela ficha da empresa) e o Law guarda o saldo de cada unidade (`message-credits.ts`, migração 126). Não há venda nem preço nesta etapa.

- **Concessão:** `POST /internal/message-credits`, com a assinatura das demais rotas internas. O identificador vem do Cloud: repetir o envio não soma de novo. Lista vazia só consulta o saldo.
- **Débito:** `sendWithCredit` debita um crédito da concessão mais antiga antes de enviar e o devolve se o envio falhar. A nova tentativa de uma entrega já debitada usa o mesmo crédito. O saldo é conferido antes de cada entrega ser reservada: sem ele, o aviso é pulado, sem falha nem tentativa gasta, e o sino e o e-mail continuam. De hora em hora, `message-credit-refunds` devolve o crédito de entrega que falhou sem devolução ou ficou pelo meio. E-mail, Telegram e o modo simulado não gastam crédito.
- **Consulta:** `GET /unit/message-credits` (`subscription.read`) traz o saldo e o extrato de 90 dias, por dia e nunca por pessoa. O cartão aparece em Sistema, Assinatura, só para a unidade que já recebeu crédito.

A devolução só cobre a recusa na hora do envio. A falha que a Meta informa depois, por webhook, fica para a etapa do envio.

O envio pelo WhatsApp continua desligado: faltam a conta na Meta, o modelo aprovado e o cadastro do celular por cada pessoa.

## Ativação

1. Definir as variáveis acima no ambiente do servidor, com `LAW_MESSAGING_MODE=live` e `LAW_MESSAGING_COURT_AUTHORIZATION=confirmed`. Na produção, `deploy/law-dev/email-producao.sh ligar`, no servidor, ou o workflow `law-email-envio.yml`, no GitHub, faz isso com a conta de e-mail do Fokus Cloud.
2. O e-mail de cada pessoa é o do cadastro, trazido na entrada; quem prefere outro o informa em Sistema, Notificações, e digita o código recebido nele (seção abaixo). Telegram e WhatsApp ainda dependem de cadastro no banco, em `law_message_contacts`, com `verified_at` preenchido.
3. Chamar `POST /workspaces/:spaceId/notifications/dispatch` pelo próprio usuário. Sem canal configurado a rota responde 409 com o motivo.

Cada envio gera um evento `message.sent` na auditoria. Falhas ficam como `failed` e podem ser retentadas até cinco vezes.

## Contato de e-mail pela própria pessoa

O endereço é, por padrão, o **e-mail do cadastro** no Fokus Cloud (Jorge, 01/01/2027). O Cloud só deixa entrar conta com e-mail confirmado (pela própria pessoa ou pela equipe da plataforma, que cadastra e corrige o do administrador da empresa) e o manda no token de identidade, apenas ao cliente do Law; o Law o grava a cada entrada (`rememberAccountEmail`, `account_address`), sem código, e acompanha a troca feita no Cloud. Quem usa outro endereço (`source = 'typed'`) ou retirou o seu (`enabled = FALSE`; a linha nunca é apagada) não é afetado pela entrada seguinte. `POST /me/notice-contact/account` volta ao do cadastro e registra `message.contact.account`. Falha ao gravar o e-mail não impede a entrada.

`GET|POST|DELETE /me/notice-contact`, `POST /me/notice-contact/verify` e `DELETE /me/notice-contact/pending` (`notice-contact.ts`). O endereço só entra em `law_message_contacts` depois do código de seis números enviado a ele; até lá, o contato anterior continua valendo. O código vale 15 minutos e cinco tentativas, com um minuto entre pedidos e no máximo cinco pedidos por dia, por pessoa e por endereço. O banco guarda só o resumo do código (`law_message_contact_codes`), e um job de hora em hora apaga os pedidos vencidos. A auditoria registra `message.contact.verified` e `message.contact.removed`, sem o endereço. A sessão de suporte não muda contato, e sem canal de e-mail a rota responde 409 `channel_unavailable`.

## Envio automático (REI-840)

Além do botão, dois jobs enviam sem ação manual: `notice-immediate` (a cada 5 minutos, avisos do sistema que a pessoa quer na hora) e `notice-digest` (às 07:00 do fuso de cada unidade, resumo do dia e avisos de tarefas). Cada pessoa escolhe por tipo e canal em `/me/notice-preferences`. Os detalhes estão em `docs/engineering/engineering-practices.md`, seção "Central de avisos (REI-840)".
