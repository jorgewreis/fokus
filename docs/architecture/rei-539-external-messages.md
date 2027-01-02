# REI-539: mensagens externas

## Estado em 12/12/2026

O envio existe, e cada pessoa cadastra e confirma o próprio e-mail pela interface desde 30/12/2026; o mesmo vale para o WhatsApp desde 01/01/2027 (`MENSAGERIA.md`). Falta o Telegram.

- Adaptadores de canal em `apps/law-api/src/channels.ts`: e-mail por SMTP (`nodemailer`), Telegram (Bot API) e WhatsApp (Cloud API). Modos `LAW_MESSAGING_MODE=off` (padrão), `simulated` e `live`; o modo real exige `LAW_MESSAGING_COURT_AUTHORIZATION=confirmed`. Variáveis e ativação em `apps/law-api/MENSAGERIA.md`.
- Planejamento e envio em `apps/law-api/src/messages.ts`: `GET /workspaces/:spaceId/notifications/message-preview` (prévia mais o estado de cada canal para o usuário) e `POST /workspaces/:spaceId/notifications/dispatch` (envia os avisos não lidos do próprio usuário aos contatos verificados e habilitados; responde 409 `messaging_disabled` sem canal configurado). Cada envio gera `message.sent` na auditoria; falhas ficam `failed` com até cinco tentativas.
- Fila e contatos no banco: `law_message_contacts` e `law_message_deliveries` em `apps/law-api/database/migrations/025_message_deliveries.sql` (ajustes em `026`). Só recebe quem tem contato com `verified_at` preenchido e `enabled`.
- Web: `apps/law-web/app/tasks/notification-list.tsx` mostra a prévia e o estado por canal (não configurado, sem contato, não verificado, desabilitado).
- Contato de e-mail: `apps/law-api/src/notice-contact.ts` e Sistema, Notificações. Confirmação por código enviado ao endereço, como descreve `MENSAGERIA.md`.
- Não existe: cadastro de contato de Telegram pela API ou pela web (é manual no banco), agendamento de horário de envio e recusa de envio pelo usuário.
- Testes: `apps/law-api/test/messages.test.ts` e `channels.test.ts`.

## O que existe

Montagem dos textos e prévia, sem envio. `GET /workspaces/:spaceId/notifications/message-preview`
(`work.read`) devolve o resumo por e-mail (só contagens) e a mensagem de mensageiro de cada aviso
não lido de quem pede, com processo, réu, tarefa ou documento pendente e sistema, inclusive em
processo sigiloso (decisão do Jorge). Desde 01/01/2027 esse texto vale só para o Telegram: o WhatsApp leva apenas contagens. Só entra o que o usuário lê no momento; leitura de grau 2 ou
mais é auditada.

## O que não existe, e do que depende

Não há provedor, contato cadastrado, verificação de contato, agendamento nem envio. Dependem de:

- escolha do mensageiro prioritário e conta no provedor de e-mail e de mensagens, com credenciais
  guardadas fora do repositório;
- horários de envio e se o usuário pode recusar o envio;
- conferência de que a autorização do tribunal abrange a transmissão por mensageiros.

Quando houver provedor: contato verificado por código antes de qualquer conteúdo, envio apenas a
usuário do sistema com acesso ao item no momento do envio, e auditoria de cada envio.
