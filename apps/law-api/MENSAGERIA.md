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

## Telegram e WhatsApp

- Telegram: `TELEGRAM_BOT_TOKEN`. O destino é o chat registrado para a pessoa.
- WhatsApp Cloud API: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` e, se houver, `WHATSAPP_TEMPLATE_NAME` (modelo aprovado pela Meta).

## Ativação

1. Definir as variáveis acima no ambiente do servidor, com `LAW_MESSAGING_MODE=live` e `LAW_MESSAGING_COURT_AUTHORIZATION=confirmed`.
2. Cadastrar e verificar o contato da pessoa em `law_message_contacts` (`verified_at` preenchido).
3. Chamar `POST /workspaces/:spaceId/notifications/dispatch` pelo próprio usuário. Sem canal configurado a rota responde 409 com o motivo.

Cada envio gera um evento `message.sent` na auditoria. Falhas ficam como `failed` e podem ser retentadas até cinco vezes.
