# Convite e cadastro de pessoas pelo Law (REI-727)

O Law abre as páginas **Convidar pessoa** e **Cadastrar pessoa** em Sistema > Usuários e pede ao Fokus Cloud, por uma credencial de serviço, que faça o trabalho. O Cloud continua dono de CPF, senha e 2FA; o Law não guarda conta, CPF nem senha.

## Contrato da interface Law → Cloud

| Item | Valor |
| --- | --- |
| Consumidor / produtor | law-api / Fokus Cloud (`apps/cloud`) |
| Versão | v1, sem prefixo de versão; mudança incompatível cria rota nova e mantém a antiga por uma publicação |
| Rotas | `POST /api/internal/law/people/registrations` (cadastrar) e `POST /api/internal/law/people/invitations` (convidar) |
| Rotas das sugestões | `POST /api/internal/law/suggestions/` com `list`, `create`, `vote`, `checkin` (opinião do beta) e `sync`. As quatro primeiras levam `organization_id`, `unit_id` e `actor_subject`; o Cloud confere se a unidade e a conta estão ativas. `sync`, sem pessoa, é buscada a cada 5 minutos e traz as mudanças dos últimos 3 dias, com quem avisar, e as unidades em período beta |
| Autenticação | HMAC-SHA256 com `LAW_SERVICE_SECRET` (mínimo 32 bytes), distinto de `LAW_UNIT_PROJECTION_SECRET` |
| Cabeçalhos | `x-fokus-timestamp` (ms; tolerância de 5 min), `x-fokus-nonce` (16 a 64 caracteres, uso único por 10 min), `x-fokus-signature` |
| Texto assinado | `timestamp \n nonce \n MÉTODO \n caminho \n sha256(corpo)`; o caminho e o corpo entram na assinatura, então a mensagem não vale em outra rota nem alterada. A query string não entra na assinatura, por isso o Cloud recusa (401) qualquer chamada com parâmetro na URL (REI-791, I7) |
| Autorização | O corpo traz `actor_subject` (id da conta no Cloud de quem pediu no Law). O Cloud exige `law.users.manage` no setor e só atribui perfis que essa pessoa pode atribuir (`actorMayAssignRole`), como no portal |
| Corpo (cadastrar) | `actor_subject`, `organization_id`, `unit_id`, `role_code` (`unit_admin`, `chief_clerk` ou `operator`), `name`, `cpf`, `email` |
| Corpo (convidar) | os mesmos campos de escopo e `email`; só funciona para conta que já existe no Cloud |
| Resposta | `201 {membership_id, subject, existing_account, expires_in_hours}` |
| Erros | 401 assinatura ou carimbo inválido; 409 identificador repetido ou conflito de conta/vínculo; 403 sem permissão; 404 setor ou conta inexistente; 422 dados inválidos; 503 canal sem segredo; 429 limite de 30 pedidos por minuto |
| Idempotência | O Cloud recusa o segundo vínculo da mesma pessoa na empresa (409). O Law não repete a chamada sozinho, para não duplicar convites |
| Timeout | 8 s no Law; sem nova tentativa automática |
| Logs permitidos | ids, perfil, e-mail mascarado e resultado. **Nunca** CPF nem e-mail inteiro no Law; o Cloud audita o ator e o canal sem o CPF |

## Contrato da interface Cloud → Law (REI-791, I2)

| Item | Valor |
| --- | --- |
| Consumidor / produtor | Fokus Cloud (`LawUnitProjection`, `LawUnitSummaryProjection`, `LawSupportRevocation`, `LawSupportTicketAccesses`, `LawUnitConsultations`, `LawUnitDirectory`, `LawNotices`, `LawMessageCredits`) / law-api |
| Rotas | `POST /internal/unit-projections` (lotação e papel no aceite do convite), `POST /internal/unit-summaries` (resumo da unidade, a cada 15 min), `POST /internal/support-revocations` (encerra as sessões de suporte da conta, ADR-0003), `POST /internal/support-ticket-accesses` (consulta: quantas entradas a conta já usou em cada chamado, ADR-0003), `POST /internal/unit-consultation-status` (consulta: quantos pedidos ao DataJud e ao DJEN esperam ou falharam em cada unidade, sem processo nem conteúdo), `POST /internal/unit-directory` (consulta: nome, organização e número de pessoas com acesso das unidades ativas, até 1.000, para a equipe ligar pela ficha da empresa uma unidade do Cloud a uma do Law; nenhuma pessoa é identificada) e `POST /internal/platform-notices` (aviso da equipe para a faixa do topo do Law, com tipo, texto, período e alcance; repetir o aviso o substitui, e um fim no passado o encerra), `POST /internal/message-credits` (créditos do WhatsApp concedidos à unidade, com o saldo na resposta) |
| Autenticação | HMAC-SHA256 com `LAW_UNIT_PROJECTION_SECRET`, o mesmo valor nos dois lados |
| Cabeçalhos | `x-fokus-timestamp` (ms; tolerância de 5 min), `x-fokus-nonce` (16 a 64 caracteres de `A-Za-z0-9_-`), `x-fokus-signature` |
| Texto assinado (lotação) | `timestamp \n nonce \n POST \n /internal/unit-projections \n issuer \n subject \n organization_id \n unit_id \n role_code` (papel nulo vira `-`) |
| Texto assinado (resumo) | `timestamp \n nonce \n POST \n /internal/unit-summaries \n issuer \n organization_id \n unit_id \n payload` (o conteúdo em base64, como enviado) |
| Texto assinado (revogação de suporte) | `timestamp \n nonce \n POST \n /internal/support-revocations \n issuer \n subject` |
| Texto assinado (entradas por chamado) | `timestamp \n nonce \n POST \n /internal/support-ticket-accesses \n issuer \n subject \n tickets` (até 50 códigos, separados por vírgula) |
| Texto assinado (consultas por unidade) | `timestamp \n nonce \n POST \n /internal/unit-consultation-status \n issuer \n units` (até 100 unidades, como `organizacao/unidade`, separadas por vírgula) |
| Texto assinado (unidades ativas) | `timestamp \n nonce \n POST \n /internal/unit-directory \n issuer` |
| Texto assinado (créditos do WhatsApp) | `timestamp \n nonce \n POST \n /internal/message-credits \n issuer \n unit \n payload` (`unit` como `organizacao/unidade`; o conteúdo em base64 leva até 50 concessões, cada uma com identificador próprio, somada uma vez só. A comprada, `top_up` ou `monthly`, leva `expires_at`; a cortesia, não. `revocations`, opcional, leva até 50 identificadores de compras devolvidas, e a resposta traz em `revoked` quantos créditos saíram de cada uma, sempre o mesmo número. O Law precisa ser publicado antes do Cloud que vende; `law:send-message-credits` repete a cada 5 min o que o Law não confirmou) |
| Texto assinado (aviso) | `timestamp \n nonce \n POST \n /internal/platform-notices \n issuer \n id \n kind \n starts_at \n ends_at \n units \n message` (instantes em milissegundos; `units` são até 500 `organizacao/unidade` separadas por vírgula, ou `*` para todas; `message` tem uma linha, de 10 a 240 caracteres) |
| Uso único | A law-api grava o identificador em `law_internal_request_nonces` (migração 074) e recusa a repetição com 409; a limpeza de sessões apaga os vencidos a cada 15 min |
| Erros | 401 assinatura, carimbo ou identificador inválido; 409 identificador repetido; 422 unidade inexistente ou conteúdo inválido |
| Falha do Law | O aceite do convite não falha quando o Law está fora do ar; o Cloud registra o erro e `php artisan law:project-memberships` reenvia as lotações (todas, ou um vínculo pelo id) |
| Aviso não confirmado | O Cloud guarda o aviso mesmo sem resposta do Law, mostra **Aguardando o Law** e `law:send-notices` (a cada 5 min) repete o envio, inclusive quando a empresa liga outra unidade. O Law guarda só o envio de carimbo mais novo (migração 095), para de mostrar no fim marcado mesmo sem o Cloud e apaga o aviso 30 dias depois |
| Publicação | Mudança incompatível com a versão anterior: Cloud e law-api sobem juntos, com a migração 074 aplicada antes. Enquanto só um lado estiver novo, as projeções são recusadas com 401; depois da publicação, `law:project-memberships` reenvia as lotações e `law:project-unit-summaries` (agendado a cada 15 min) os resumos |

## Efeito para a pessoa convidada

O Cloud cria a conta como pendente e envia o e-mail com link para criar a senha (conta nova) ou aceitar o vínculo (conta existente). O link vale 1 dia. O 2FA é configurado no primeiro acesso. Só no aceite o Cloud projeta a lotação no Law (`/internal/unit-projections`); até lá a pessoa aparece em Usuários como **convite pendente** ou **convite vencido**, sem acesso.

## Permissão no Law

`members.invite` ("Convidar e cadastrar pessoas") pertence à chefia e ao administrador. Magistrada e servidor não herdam, e um perfil personalizado só pode ter a permissão se partir de chefia ou administrador. Quem não a tem não vê os botões nem as páginas (regra do menu), e o servidor recusa a chamada (a interface não é controle de acesso). Só o administrador entrega o perfil de administrador.

Perfis que o convite pode atribuir: Administrador, Chefia e Servidor (correspondem a `unit_admin`, `chief_clerk` e `operator` no Cloud). Perfis personalizados e Magistrada são atribuídos depois, na tela Usuários.

## Passo a passo para publicar no DEV

Depois do merge dos dois PRs (Cloud e Law) e do deploy normal de cada um:

1. No servidor do Cloud DEV, rode o instalador com o modo `servico`. Ele gera o segredo (ou reaproveita o que já existe), grava no `.env` do Cloud e no `api.env` do Law, acrescenta `LAW_CLOUD_SERVICE_URL`, recarrega a configuração e o `law-api`. Nenhum valor é exibido.

   ```
   bash /home/fokuscloud-dev/fokus/deploy/cloud-dev/install-cloud-dev.sh servico
   ```

2. Confira sem exibir segredos:

   ```
   grep -c '^LAW_SERVICE_SECRET=' /home/law-fokus/law-modulo/shared/api.env
   ```

   A resposta deve ser `1`. Em seguida confira o endereço (não é segredo):

   ```
   grep '^LAW_CLOUD_SERVICE_URL=' /home/law-fokus/law-modulo/shared/api.env
   ```

3. Em Sistema > Usuários, entre como chefia ou administrador: os botões **Convidar pessoa** e **Cadastrar pessoa** aparecem. Sem o segredo, eles ficam ocultos e as rotas respondem 503.

Em produção, repita o passo 1 no servidor correspondente depois da promoção para a `main`; a promoção e o segredo de produção só acontecem com autorização expressa. Para trocar o segredo, apague a linha `LAW_SERVICE_SECRET` de `api.env` e rode o modo `servico` outra vez (o Cloud e o Law recebem o novo valor juntos).

## Manual de aceitação

Pré-condições: Cloud DEV e Law DEV com o segredo configurado; uma conta de chefia e uma de servidor na unidade; um e-mail de teste que receba mensagens; CPF sintético válido.

1. Chefia abre Sistema > Usuários: vê os dois botões. Servidor abre a mesma tela: não vê botões e `/sistema/usuarios/cadastrar` mostra aviso de acesso negado.
2. Chefia cadastra uma pessoa (nome, CPF, e-mail, perfil Servidor). Esperado: aviso de e-mail enviado com validade de 1 dia; a lista mostra "Convite pendente" com o e-mail mascarado; o e-mail chega com o link para criar a senha.
3. Repetir o cadastro com o mesmo CPF e e-mail: erro claro (a pessoa já tem vínculo).
4. Chefia convida, por e-mail, uma conta que já existe no Cloud: esperado o mesmo aviso; e-mail sem conta mostra a orientação de usar Cadastrar.
5. Chefia tenta atribuir Administrador: a opção não aparece (só para administrador); por chamada direta o servidor responde 403.
6. A pessoa cria a senha, configura o 2FA e entra: o convite sai da lista e ela aparece como pessoa da unidade.
7. Auditoria (Sistema > Auditoria, assunto Acesso): registra quem convidou ou cadastrou, com e-mail mascarado e perfil, sem CPF.

Critérios de bloqueio: CPF ou e-mail inteiro visível no Law (tela, log ou auditoria); botão visível para servidor; chamada ao Cloud sem assinatura aceita.
Limpeza: apague a conta de teste no Cloud e o vínculo pendente.
