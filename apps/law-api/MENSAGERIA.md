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
- WhatsApp: seção "Envio pelo WhatsApp", abaixo.

## Créditos pré-pagos do WhatsApp (Jorge, 01/01/2027)

Um crédito vale uma mensagem. O Fokus Cloud concede a cortesia da equipe, pela ficha da empresa, e vende ao administrador, dentro do Law, em Sistema, Assinatura. O Law guarda o saldo de cada unidade (`message-credits.ts`, migrações 126 e 128).

- **Concessão:** `POST /internal/message-credits`, com a assinatura das demais rotas internas. O identificador vem do Cloud: repetir o envio não soma de novo. Lista vazia só consulta o saldo.
- **Débito:** `sendWithCredit` debita, antes de enviar, um crédito do que vence primeiro (a cortesia não vence e fica por último) e o devolve se o envio falhar. A nova tentativa de uma entrega já debitada usa o mesmo crédito. O saldo é conferido antes de cada entrega ser reservada: sem ele, o aviso é pulado, sem falha nem tentativa gasta, e o sino e o e-mail continuam. De hora em hora, `message-credit-refunds` devolve o crédito de entrega que falhou sem devolução ou ficou pelo meio. E-mail, Telegram e o modo simulado não gastam crédito.
- **Consulta:** `GET /unit/message-credits` (`subscription.read`) traz o saldo e o extrato de 90 dias, por dia e nunca por pessoa. O cartão aparece em Sistema, Assinatura, para a unidade que já recebeu crédito ou, com o envio ligado, para todas.

### Venda em Sistema, Assinatura (Jorge, 02/01/2027)

A tela é do Law, e o dinheiro é todo do Cloud (`LawCreditSales.php`). O Law pede em nome da pessoa, pela credencial de serviço (`message-credit-sales.ts`, `LAW_SERVICE_SECRET`), com `subscription.read`, e o Cloud confere de novo que ela administra a empresa dona da unidade. O suporte não compra nem vê as compras. Só o pagamento sai para o Mercado Pago, que devolve a pessoa a `/sistema/assinatura?creditos=pago`, `pendente` ou `recusado`; o endereço de volta vem de `FOKUS_OIDC_REDIRECT_URI`, no Cloud. Cada compra, mudança de pacote e devolução fica na auditoria do Law e na do Cloud.

| Regra | Valor |
| --- | --- |
| Preço | R$ 0,10 por crédito, em 200, 500 ou 1.000 |
| Recarga avulsa | pagamento único no Mercado Pago; vale 12 meses |
| Pacote mensal | somado à fatura da assinatura mensal; os créditos chegam a cada fatura paga e valem 3 meses. Indisponível na assinatura anual ou sem cobrança |
| Devolução | até 7 dias da compra, só dos créditos não usados |
| Quem compra | o administrador da empresa |

- **Abertura:** `LAW_CREDIT_SALES`, no servidor do Cloud. Sem valor, a venda fica aberta fora da produção e fechada nela. Antes de abrir na produção: o Law com a migração 128 publicado, o envio pelo WhatsApp funcionando e as regras de validade e de devolução nos Termos de Uso, com conferência jurídica.
- **Pagamento:** os pedidos ficam em tabela própria (`law_message_credit_orders`), e o pagamento de uma recarga nunca muda a assinatura. O valor pago é conferido com o do pedido. O segundo pagamento do mesmo pedido é devolvido inteiro. Aviso perdido do Mercado Pago é recuperado por consulta: a recarga, pela rotina `law:send-message-credits`; a fatura, uma vez por dia, por `fokus:reconcile-mercado-pago`.
- **Devolução:** o Law retira os créditos que restam e informa quantos eram. Só então o valor volta. A compra contestada ou devolvida direto no Mercado Pago também tira do saldo o que restava. A reclamação em aberto não tira nada. Se uma compra desfeita voltar a constar como paga, o registro crítico avisa, e a equipe repõe os créditos por cortesia.
- **Valor da fatura:** plano e pacotes vão sempre juntos. A mudança de plano refaz o valor depois de aplicada, e a revisão diária corrige o que estiver diferente no Mercado Pago. Fatura paga que não cobre o plano e os pacotes não traz créditos e abre uma divergência na conciliação. Unidade inativada e mudança para a cobrança anual encerram o pacote.
- **Retorno de versão:** a versão anterior do Cloud não conhece os pacotes, e o Mercado Pago continuaria a cobrá-los. Antes de voltar, feche a venda e encerre os pacotes em vigor. Nunca desfaça a migração com compras registradas.
- **Limite conhecido:** os relatórios financeiros do Backoffice ainda não somam a venda de créditos. As compras, o pacote em vigor e as devoluções de cada unidade aparecem na ficha da empresa, aba Unidades, para quem tem `platform.payments.view`.

A falha que a Meta informa depois do envio também devolve o crédito (seção seguinte).

## Envio pelo WhatsApp (Jorge, 01/01/2027)

Uma conta só, a do Fokus, atende todas as unidades. O envio exige, ao mesmo tempo, `LAW_MESSAGING_MODE=live`, `LAW_WHATSAPP_COURT_AUTHORIZATION=confirmed` (declaração própria de que o tribunal autoriza o uso do WhatsApp, pois a do e-mail não alcança a Meta), as sete variáveis abaixo, o modelo aprovado na Meta, o canal ligado pela chefia, saldo na unidade e o número conectado pela própria pessoa. Faltando qualquer um, nada sai, e o sino e o e-mail continuam.

| Variável | Conteúdo |
| --- | --- |
| `LAW_WHATSAPP_NUMBER` | número da empresa com 55 e DDD; é para ele que a pessoa manda a mensagem de conexão |
| `LAW_WHATSAPP_PHONE_NUMBER_ID` | identificador do número na Meta |
| `LAW_WHATSAPP_ACCOUNT_ID` | identificador da conta do WhatsApp Business (WABA) |
| `LAW_WHATSAPP_ACCESS_TOKEN` | token permanente do usuário do sistema; segredo |
| `LAW_WHATSAPP_TEMPLATE_NAME` | nome do modelo aprovado |
| `LAW_WHATSAPP_APP_SECRET` | segredo do aplicativo, que confere a assinatura da Meta |
| `LAW_WHATSAPP_VERIFY_TOKEN` | código escolhido por nós para a Meta conferir o endereço; segredo |

- **Texto:** um parâmetro só, com título do aviso ou contagens. Nunca leva nome de parte nem número de processo, ao contrário do Telegram. O padrão é um resumo por dia, às 07:00 da unidade, com os avisos e as tarefas de todos os espaços numa única mensagem: primeiro as contagens, depois os títulos que couberem em 600 caracteres. O resumo que não pôde sair às 07:00 é tentado de hora em hora até o meio-dia, no máximo cinco vezes, com os avisos que já existiam às 07:00.
- **Sem resposta da Meta:** a entrega fica `uncertain`, não é reenviada e mantém o crédito gasto. A situação recebida depois a confirma ou devolve o crédito; sem notícia em 24 horas, o crédito volta.
- **Modelo:** categoria `UTILITY`, idioma `pt_BR`. Sugestão de nome e corpo: `fokus_law_aviso`, "Fokus Law: {{1}}. Abra o sistema para ver os detalhes."
- **Trava de custo:** de 15 em 15 minutos, `whatsapp-template` confere na Meta se o modelo segue aprovado e como `UTILITY`. Fora disso, ou sem conferência positiva em 24 horas, todo envio para. Se a Meta cobrar uma mensagem como propaganda, o envio também para, por pelo menos um dia. O motivo fica em `law_whatsapp_state`.
- **Conexão:** em Sistema, Notificações, a pessoa abre o WhatsApp com uma mensagem pronta e um código de uso único, que vale 15 minutos. A mensagem prova que o número é dela e registra que ela quer receber. Ficam guardados o telefone e o identificador que a Meta dá à pessoa (BSUID), porque quem esconde o telefone passa a vir só com o segundo. Para parar: Retirar na tela, que apaga o número, ou responder SAIR (ou PARAR, CANCELAR), que também apaga, em todas as unidades. Quem perde o acesso à unidade tem o número apagado em até uma hora. Outro texto recebido é ignorado e não é guardado.
- **Unidade:** liga o canal e define o limite por pessoa (1 a 20 mensagens em 24 horas, padrão 5; o resumo diário tem lugar próprio, e quem o recebe tem uma vaga a menos para avisos na hora) quem tem `process.alerts.manage` ou `unit.policies.manage`. As mesmas pessoas escolhem quem recebe: a equipe toda (padrão) ou só os escolhidos (Jorge, 02/01/2027, migração 129). Quem fica de fora não conecta número, não gasta crédito e segue com o sino e o e-mail; quem entra na equipe depois só recebe se for incluído; quem perde o acesso sai da lista em até uma hora. A versão anterior do Law ignora a escolha e envia a todos os conectados. Essas pessoas recebem um aviso no sino quando resta um quinto da última concessão e quando o saldo acaba.
- **Entrada da Meta:** `GET|POST /webhooks/whatsapp` (na produção, `https://law.fokuscloud.com.br/api/webhooks/whatsapp`), com a assinatura do campo `messages`. Só vale com `X-Hub-Signature-256` correto sobre os bytes recebidos. Mensagem informada como não entregue vira falha (`wa_<código>`), sem nova tentativa, e devolve o crédito. Antes de ligar, conferir na borda: o nginx precisa aceitar 3 MB nesse endereço (`client_max_body_size 3m`; o padrão documentado é 1 MB) e a Cloudflare não pode desafiar a Meta como robô.

**Retorno de versão:** as variáveis têm o prefixo `LAW_` de propósito. A versão anterior a 01/01/2027 lia `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID`, sem chave da unidade nem créditos, e mandava réu e número de processo. Nunca grave esses dois nomes no servidor.

## Ativação

1. Definir as variáveis acima no ambiente do servidor, com `LAW_MESSAGING_MODE=live` e `LAW_MESSAGING_COURT_AUTHORIZATION=confirmed`. Na produção, `deploy/law-dev/email-producao.sh ligar`, no servidor, ou o workflow `law-email-envio.yml`, no GitHub, faz isso com a conta de e-mail do Fokus Cloud.
2. O e-mail de cada pessoa é o do cadastro, trazido na entrada; quem prefere outro o informa em Sistema, Notificações, e digita o código recebido nele (seção abaixo). O WhatsApp é conectado na mesma tela. O Telegram ainda depende de cadastro no banco, em `law_message_contacts`, com `verified_at` preenchido.
3. Chamar `POST /workspaces/:spaceId/notifications/dispatch` pelo próprio usuário. Sem canal configurado a rota responde 409 com o motivo.

Cada envio gera um evento `message.sent` na auditoria. Falhas ficam como `failed` e podem ser retentadas até cinco vezes.

## Contato de e-mail pela própria pessoa

O endereço é, por padrão, o **e-mail do cadastro** no Fokus Cloud (Jorge, 01/01/2027). O Cloud só deixa entrar conta com e-mail confirmado (pela própria pessoa ou pela equipe da plataforma, que cadastra e corrige o do administrador da empresa) e o manda no token de identidade, apenas ao cliente do Law; o Law o grava a cada entrada (`rememberAccountEmail`, `account_address`), sem código, e acompanha a troca feita no Cloud. Quem usa outro endereço (`source = 'typed'`) ou retirou o seu (`enabled = FALSE`; a linha nunca é apagada) não é afetado pela entrada seguinte. `POST /me/notice-contact/account` volta ao do cadastro e registra `message.contact.account`. Falha ao gravar o e-mail não impede a entrada.

`GET|POST|DELETE /me/notice-contact`, `POST /me/notice-contact/verify` e `DELETE /me/notice-contact/pending` (`notice-contact.ts`). O endereço só entra em `law_message_contacts` depois do código de seis números enviado a ele; até lá, o contato anterior continua valendo. O código vale 15 minutos e cinco tentativas, com um minuto entre pedidos e no máximo cinco pedidos por dia, por pessoa e por endereço. O banco guarda só o resumo do código (`law_message_contact_codes`), e um job de hora em hora apaga os pedidos vencidos. A auditoria registra `message.contact.verified` e `message.contact.removed`, sem o endereço. A sessão de suporte não muda contato, e sem canal de e-mail a rota responde 409 `channel_unavailable`.

## Envio automático (REI-840)

Além do botão, dois jobs enviam sem ação manual: `notice-immediate` (a cada 5 minutos, avisos do sistema que a pessoa quer na hora) e `notice-digest` (às 07:00 do fuso de cada unidade, resumo do dia e avisos de tarefas). Cada pessoa escolhe por tipo e canal em `/me/notice-preferences`. Os detalhes estão em `docs/engineering/engineering-practices.md`, seção "Central de avisos (REI-840)".
