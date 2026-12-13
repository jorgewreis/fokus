# REI-551: sessão real na web

## Estado em 12/12/2026

A sessão continua como descrito abaixo (`apps/law-web/lib/law-api.ts`, cookies, CSRF de `GET /auth/csrf`); o que mudou foi o menu.

- O menu é um trilho de módulos definido em `apps/law-web/app/modules.ts` (`inicio`, `expedicoes`, `processos`, `pessoas`, `sistema` e `antigo`), cada um com painel, páginas de operação e de configuração; a visibilidade dos itens segue as permissões do perfil (REI-699, REI-712). "Gestão de Expedições" não é mais a única área.
- Bloqueio por plano (REI-726): `app-shell.tsx` lê `GET /unit/summary` e aplica `lockedModules`; módulo fora do plano da unidade aparece esmaecido, não abre e mostra o aviso ao passar o mouse ou receber foco.
- Do lado da API, `apps/law-api/src/module-access.ts` traduz os módulos contratados no Cloud para as chaves do Law (`processos`, `pessoas`, `expedicoes`, `pessoas.reus`), com dependências (`expedicoes` exige `processos`; `pessoas.reus` exige `pessoas`). Sem dados do Cloud ou com assinatura fora da situação normal, nada é bloqueado.
- Permissões e menu estão detalhados em [REI-556](rei-556-permissions-and-menu.md); a disponibilidade por plano, no [ADR-0004](../adr/0004-agenda-fonte-unica-de-dias-uteis.md) (decisão 5).
- O círculo "Antigo" abre telas do site PHP da Vara em iframe (`apps/law-web/app/legacy.ts`, `legado/[chave]/`).
- Testes: `apps/law-web/app/modules.test.ts`, `apps/law-api/test/module-access.test.ts`; e2e `menu-plano.spec.ts`, `navigation-refinement.spec.ts`, `permissions.spec.ts`.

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
