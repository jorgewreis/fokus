# Convenções HTTP da law-api (etapa 3 do plano de 12/12/2026)

Como toda rota da API declara permissão, erros e limites, e o que o servidor garante sem que a rota faça nada. Vale para
`apps/law-api/src/*.ts`; a referência de implementação é `expedition-routes.ts`.

## O que o servidor faz por toda rota

- **Sessão.** O gancho `onRequest` de `auth.ts` resolve a sessão do cookie e a põe em `request.lawSession`. Sem sessão, a
  resposta é 401 antes de qualquer handler; só rotas com `config: { auth: 'public' }` passam.
- **Sem cache.** A mesma passagem põe `Cache-Control: no-store` em toda resposta com sessão. Rotas autenticadas não
  repetem o cabeçalho; rotas públicas que não podem ser guardadas (`/health`, ingestões assinadas) o declaram elas mesmas.
- **Plano.** `registerModuleGate` (`module-access.ts`) responde 403 `module_not_in_plan` quando o módulo da rota está fora
  do plano da unidade.
- **Permissão.** `registerPermissionGate` (`permission-gate.ts`) é um `preHandler` que lê `config.permission`, resolve a
  autorização uma vez por requisição e guarda em `request.lawAuthorization`. Sem a permissão, 403 `permission_denied`.
- **Erros.** O handler central (`observability.ts`) procura um mapeamento para o erro lançado (abaixo). Sem mapeamento, um
  4xx do próprio Fastify (validação, corpo grande, rota inexistente) passa como está e qualquer outro erro vira 500
  `internal_error` com `requestId`, sem a mensagem interna.
- **Limites.** `lawFastifyOptions` declara corpo de até 1 MiB (413 acima disso) e 30 s para receber a requisição inteira.
  O teto por endereço é o `@fastify/rate-limit` global (REI-688); o login mantém o limite próprio por conta.
- **Cabeçalhos.** `x-request-id` em toda resposta; `nosniff`, `no-referrer`, CSP `default-src 'none'` e, em produção,
  HSTS (`registerSecurityHeaders`).
- **Logs de requisição.** A API gera o `x-request-id`, registra o padrão da rota, o método, o status e a duração. O proxy correlaciona pelo `x-request-id` da resposta. Erros registram categorias e códigos de diagnóstico, sem mensagem, SQL ou corpo da requisição.

## `config.permission`

Toda rota autenticada tem um e só um dos valores:

| Valor | Significado | No handler |
| --- | --- | --- |
| `'work.read'` (qualquer `LawPermission`) | exige a permissão no perfil ativo, com o módulo ligado | `const { session, authorization } = lawContext(request)` |
| `['work.create', 'work.assign']` | exige todas as permissões listadas | idem |
| `'authorized'` | exige perfil ativo na unidade; a rota decide o resto (ou/ou, depende do corpo, `moduleEnabled`) | idem |
| `'session'` | só a sessão; a autorização é do serviço (`AuthorizationService` lança `AuthorizationDeniedError`) | `lawSessionOf(request)` |

O teste `route-authorization-coverage.test.ts` falha quando uma rota autenticada não tem `permission:` nem um dos
auxiliares antigos; a lista de auxiliares encolhe a cada módulo migrado. `lawContext` lança (500) quando a rota não
declarou `permission` ou declarou `'session'`: é erro de montagem, não de acesso.

## `config.errors` e tabelas de erro por módulo

Erros de domínio são classes lançadas pelo serviço. Cada módulo publica uma tabela e a registra uma vez:

```ts
export const peopleErrors: readonly DomainErrorMapping[] = [
  [PersonNotFoundError, 404, 'person_not_found'],
  [PersonNameDuplicateError, (error) => ({ statusCode: 409, body: { error: 'person_name_duplicate', matches: (error as PersonNameDuplicateError).matches } })],
];
registerDomainErrors(app, peopleErrors);
```

Regras de resolução, em ordem:

1. Percorre a cadeia de protótipos do erro, da classe concreta até (sem incluir) `Error`. A classe mais específica vence,
   esteja ela na rota ou no módulo.
2. Na mesma classe, `config.errors` da rota vence a tabela do módulo. É assim que a mesma classe responde códigos
   diferentes conforme a peça pedida (`ExpeditionItemNotFoundError` é `work_item_not_found`, mas `signature_not_found` em
   `/signatures/:id/completion`).
3. `TypeError` (corpo que o serviço recusa) só vale em `config.errors` da rota, nunca na tabela do módulo, para um erro de
   programação não virar 422 numa rota que não o esperava.
4. `LawHttpError(status, code, extra)` já traz a resposta; serve para erros pontuais sem classe de domínio.
5. `Error` puro nunca é mapeado.

Tabelas globais: `authorizationErrors` (`authorization-routes.ts`) cobre `AuthorizationDeniedError` → 403
`permission_denied`, `WorkItemNotFoundError`, `WorkItemClosedError`, `UnitPolicyDeniedError` e os demais erros que o
serviço de autorização lança em nome de outros módulos. Um módulo só repete a classe quando precisa de outro código.

O handler responde `{ error: '<code>', ...extra }` com `Cache-Control: no-store`. Os códigos são contrato com a interface
(`apps/law-web/lib/law-api.ts` lê `error` e, quando há, `matches`); a migração preservou todos.

## Testes de rota

`test/helpers/route-app.ts` monta o que toda rota encontra em produção: sessão sintética, `authorizationService` com
`resolve` controlável, gate de permissão e handler de erros. Um teste de rota registra só o módulo e verifica três coisas:
403 sem a permissão, o caminho feliz e um erro de domínio mapeado.

```ts
const app = buildRouteTestApp({ authorization: syntheticAuthorization(['person.read']) });
registerPeopleRoutes(app, pool, secret);
```

## Paginação por cursor

Listas que podem crescer sem limite (pessoas, registros da auditoria) respondem uma página e um cursor opaco:

```json
{ "people": [...], "nextCursor": "WyJBbmEiLCJwLTEiXQ" }
```

- `limit` na querystring, com piso 1 e teto declarado no schema (pessoas 200, auditoria 100); o padrão é o teto antigo,
  então quem não pede página recebe o que recebia.
- `cursor` é o `nextCursor` da página anterior, com os mesmos filtros. É a chave do `ORDER BY` em base64url
  (`[fullName, id]`, `[createdAt, id]`); a consulta lê `limit + 1` linhas com `WHERE chave > cursor` em vez de `OFFSET`,
  então a página seguinte custa o mesmo que a primeira e não repete nem pula linhas quando a lista muda.
- `nextCursor: null` encerra; cursor fora do formato responde 400 `invalid_cursor`.
- A tela acrescenta a página com um "Mostrar mais" e descarta as páginas extras quando a busca muda.

## Página numerada

Quando a tela mostra "Página 3 de 26" e deixa escolher a página, a lista usa `LIMIT`/`OFFSET` e conta o total. É o caso de
tarefas, expedições e, desde a REI-924, do Acervo (`GET /processes`), com a mesma navegação no computador e no celular:

```json
{ "processes": [...], "total": 1300, "page": 3, "pageSize": 50 }
```

- `total` usa o mesmo `WHERE` da lista, inclusive a visibilidade: processo que o perfil não lê não entra na conta.
- O `ORDER BY` termina no identificador, para a ordem não variar entre páginas.
- No Acervo, `page` além da última responde a última; a tela mostra a `page` recebida, não a pedida.

## Composição e OpenAPI

`law-routes.ts` registra todas as rotas na ordem da produção e recebe por parâmetro o que depende do ambiente (banco,
serviços de consulta, tabelas do CNJ, projeção da unidade). `server.ts` continua dono do ambiente, dos jobs e do ciclo de
vida; `test/law-routes.test.ts` monta a composição inteira sem banco e exige que toda rota tenha `config.permission` ou
`auth: 'public'`, e que as públicas sejam só saúde e ingestões assinadas.

O OpenAPI (`openapi.ts`, `@fastify/swagger`) nasce dos schemas que as rotas já declaram, etiquetado por módulo a partir
do prefixo da rota. `apps/law-api/openapi.json` é a cópia versionada: `npm run openapi:law-api` a regrava e
`test/openapi.test.ts` falha quando ela diverge do código ou quando uma rota cai em "Outros" (acrescente o prefixo em
`TAGS`). Com `LAW_API_DOCS=on` a API serve `/openapi.json` e a referência navegável em `/docs/` sem sessão, com CSP própria
só nessas rotas; desligado (padrão, e sempre em produção) nada disso existe.

## Fora desta etapa

Contratos em TypeBox nas rotas (hoje são JSON Schema à mão e as validações de `@fokus/contracts`) ficam para uma fatia
própria; o OpenAPI já reflete o que cada rota declara e melhora à medida que os schemas de resposta forem completados.
