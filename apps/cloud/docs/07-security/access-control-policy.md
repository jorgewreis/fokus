# Politica de controle de acesso

## Objetivo

Definir regras de autorizacao para usuarios, empresas, vinculos e perfis no Fokus Cloud.

## Principio central

Nenhum dado de empresa pode ser lido, alterado ou excluido sem validar usuario autenticado, empresa ativa, vinculo ativo e permissao suficiente.

## Perfis base

| Perfil | Responsabilidade | Restricao principal |
| --- | --- | --- |
| `admin` | Administra empresa, usuarios, assinatura e transferencia de administracao. | Existe apenas um admin ativo por empresa. |
| `gestor` | Opera modulos permitidos pelo produto e administra usuarios da propria unidade. | Nao altera perfis, administra assinatura nem transfere administracao. |
| `usuario` | Usa recursos operacionais permitidos. | Nao gerencia usuarios ou configuracoes sensiveis. |

## Status de vinculo

| Status | Permite acesso? | Uso |
| --- | --- | --- |
| `pending` | Nao | Convite criado e ainda nao aceito. |
| `active` | Sim | Vinculo valido para a empresa. |
| `suspended` | Nao | Acesso bloqueado temporariamente. |
| `removed` | Nao | Vinculo removido, com historico preservado. |

## Matriz inicial de permissoes

| Acao | Admin | Gestor | Usuario |
| --- | --- | --- | --- |
| Acessar portal da empresa | Sim | Sim | Sim |
| Ver perfil e dados basicos da empresa | Sim | Sim | Sim |
| Ver assinatura ativa | Sim | Nao | Nao |
| Gerenciar usuarios | Sim | Apenas na propria unidade | Nao |
| Alterar perfil de usuario | Sim | Nao | Nao |
| Suspender usuario | Sim, apenas no vinculo com a empresa ativa | Apenas na propria unidade | Nao |
| Restaurar usuario | Sim, apenas no vinculo com a empresa ativa | Apenas na propria unidade | Nao |
| Transferir administracao | Sim | Nao | Nao |
| Acessar backoffice interno | Nao | Nao | Nao |
| Usar modulo do produto contratado | Conforme plano | Conforme plano | Conforme plano |

A suspensao ou restauracao feita pela administracao da empresa altera somente o
vinculo com a empresa ativa. Ela nao suspende nem restaura a conta global do
usuario e nao altera vinculos com outras empresas. A conta global segue a
[politica de seguranca da conta](account-security-policy.md).

O catalogo atomico, os escopos, a ordem de avaliacao e os testes normativos
estao definidos em [Modelo de permissoes e perfis](permission-model.md).

Para o Fokus Law v1, a autorizacao deve validar tambem assinatura ativa do
produto, unidade Law ativa, vinculo Law ativo, modulo contratado e regra de
sigilo processual, conforme [Seguranca e permissoes do Fokus Law](fokus-law-security-and-permissions.md).

## Backoffice

O backoffice interno nao deve usar os perfis de empresa como autorizacao suficiente. Acesso administrativo interno precisa de regra propria, separada dos usuarios clientes.

Na v1, o Backoffice nao acessa dados operacionais do Fokus Law. Ele pode tratar
informacoes comerciais, assinatura, billing, vouchers, alertas tecnicos
agregados e auditoria da plataforma, sem visualizar processos, contatos,
partes, expedientes, prazos, pendencias ou conteudo sigiloso do cliente.

Uma sessao de suporte pode autenticar temporariamente como um usuario cliente
para reproduzir o contexto de acesso. Enquanto essa sessao estiver ativa, APIs
operacionais de clientes sao negadas por padrao, incluindo Law, Lead, portal,
assinaturas e selecao de empresa. A allowlist durante a sessao limita-se ao
token CSRF de `/api/csrf-token` e ao encerramento em
`/api/backoffice/support/exit`. `/api/auth/me` responde 401 com
`{"message":"Unauthenticated."}`, como para um visitante. Webhooks, ingestao de integracoes
e as demais rotas Backoffice também são negados quando a requisição carrega uma
sessão de suporte; chamadas serviço-a-serviço continuam sujeitas a seus próprios
segredos quando não há essa sessão. Ações comerciais devem ocorrer fora da
identidade do cliente. A proteção ocorre antes de controladores e efeitos
laterais e não depende das permissões do usuário impersonado.
Durante a sessao de suporte o portal nao recebe identidade, empresas nem
contexto comercial do cliente. Para oferecer o encerramento, o portal consulta
`/api/backoffice/auth/me`, que nessa sessao e negado com o codigo
`support_customer_api_denied`; esse sinal nao expoe dados do cliente. O portal
e o shell Law mostram aviso acessivel e o encerramento da sessao, e o botao Sair
encerra o suporte em vez do logout do cliente. Sem sessao de suporte, o 401
continua levando ao login.

O registro da sessao de suporte e o evento `backoffice.support_access_started`
sao gravados na mesma transacao e antes de autenticar como o cliente. Se a
auditoria falhar, a sessao nao e criada e ninguem entra sem rastro (REI-790, S11).

### Leituras auditadas

Telas que mostram dados pessoais gravam um evento de leitura em
`platform_audit_events`, alem das listagens comerciais que ja faziam isso:

| Leitura | Evento |
| -- | -- |
| Lista de interessados em produto | `backoffice.product_interests_viewed` |
| Detalhe de um interessado | `backoffice.product_interest_viewed` |
| Lista de contas internas | `backoffice.platform_admins_viewed` |
| Eventos de seguranca de uma conta interna | `backoffice.platform_admin_security_events_viewed` |
| Detalhe de voucher, com os resgates | `backoffice.voucher_viewed` |

O evento dos eventos de seguranca e gravado depois da consulta, para nao
aparecer na propria lista que ela devolve.

### Busca por trecho

As buscas do Backoffice usam `whereAnyContains`, que trata `%` e `_` digitados
como texto e escapa com `ESCAPE '!'` (igual em MySQL e SQLite). As colunas vem
sempre do codigo, nunca da requisicao (REI-790, S16).

## Controles obrigatorios

- Middleware de autenticacao.
- Middleware ou camada equivalente para empresa ativa.
- Verificacao de vinculo ativo.
- Policies para recursos sensiveis.
- Auditoria para eventos administrativos.
- Mascaramento de dados pessoais em historicos quando nao houver necessidade operacional.

## CSRF na API

Toda escrita em `/api` exige o cabecalho `X-CSRF-TOKEN` igual ao token da
sessao (`RequireApiCsrfToken`), alem do mesmo site. O token vem de
`GET /api/csrf-token`. Login, MFA e logout trocam o token; o cliente
`public/assets/js/api-client.js` trata a resposta 419 buscando um token novo e
repetindo a requisicao uma unica vez. A recusa acontece antes da acao, entao a
repeticao nao duplica efeito.

A conferencia do proprio Laravel (`validateCsrfTokens`, em `bootstrap/app.php`) tambem
vale para `/api`: a rota isenta entra nas duas listas, senao recebe 419.

Rotas isentas, cada uma autenticada por outro meio:

| Rota | Autenticacao no lugar do CSRF |
| -- | -- |
| `POST /api/oauth/token` | Troca servidor a servidor com PKCE e codigo de uso unico. |
| `POST /api/internal/law/people/registrations` e `/invitations` | Assinatura HMAC do law-api (`VerifyLawServiceSignature`), sem sessao. |
| `POST /api/internal/law/units/profile` | A mesma assinatura HMAC do law-api, sem sessao. |
| `POST /api/internal/law/message-credits/sales`, `/orders`, `/refunds` e `/pack` | A mesma assinatura HMAC do law-api, sem sessao; o Cloud confere que a conta informada administra a empresa dona da unidade. |
| `POST /api/internal/law/datajud/search` | A mesma assinatura HMAC do law-api, sem sessao; devolve so o registro publico do CNJ. |
| `POST /api/internal/law/suggestions/list`, `/create`, `/vote` e `/checkin` | A mesma assinatura HMAC do law-api, sem sessao; a conta da pessoa e a unidade sao conferidas no Cloud. |
| `POST /api/internal/law/suggestions/sync` | A mesma assinatura HMAC do law-api, sem sessao e sem pessoa: devolve as mudancas de todas as unidades, sem o texto das sugestoes. |
| `POST /api/webhooks/mercado-pago` | Assinatura `x-signature` do Mercado Pago, com limite de taxa. |
| `POST /api/integrations/usage` | Credencial da origem nos cabecalhos `X-Fokus-Usage-Key` e `X-Fokus-Usage-Secret`, presa a um produto e, quando definido, a uma empresa; com limite de taxa (REI-176). |

O teste `test_every_api_mutation_is_csrf_protected_or_explicitly_exempt`
falha se uma rota nova de escrita escapar do CSRF sem entrar nesta tabela.
A suite de testes desliga o middleware por padrao (ambiente `testing`); os
testes de CSRF trocam o ambiente para `local` e exercitam a recusa e o aceite
no portal e no backoffice.

## Testes minimos

- Usuario de uma empresa nao acessa dados de outra.
- Usuario suspenso nao acessa portal.
- Usuario removido nao recupera acesso sem restauracao formal.
- Gestor nao altera perfis nem usuarios fora da propria unidade.
- Usuario comum nao acessa administracao.
- Empresa nao fica sem admin apos transferencia.
- Empresa nao possui dois admins ativos apos transferencia.
