# REI-551: sessão real na web

A web do Fokus Law lê unidade, usuário e permissões da API; não há mais páginas nem dados
demonstrativos. O menu tem apenas a área "Gestão de Expedições".

## Cliente da API

`apps/law-web/lib/law-api.ts` concentra as chamadas: cookies da sessão (`credentials:
'include'`), sem cache, e token CSRF obtido de `GET /auth/csrf` antes de cada escrita.

- 401 leva a `/auth/login`. Um segundo 401 em menos de 30 segundos não redireciona de novo: a
  tela mostra o link "Entrar", para não entrar em laço quando a API recusa a sessão.
- 403 em `/auth/authorization` significa conta sem perfil na unidade.
- Sair chama `POST /auth/logout` e abre `/signed-out`, que não consulta a sessão. A sessão do
  Fokus Cloud é encerrada no próprio Cloud.

## Configuração

`NEXT_PUBLIC_LAW_API_BASE_URL` é fixado no `next build`. A API precisa aceitar a origem da web
em `CORS_ORIGIN` e as duas devem estar no mesmo host, porque os cookies são `SameSite=Strict`
e sem domínio.

## Testes

O Playwright intercepta a API com respostas sintéticas. Antes de `npm run test:e2e`, gere o
build com `NEXT_PUBLIC_LAW_API_BASE_URL=http://127.0.0.1:3401`.
