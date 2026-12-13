# REI-503 — Fundação do workspace Fokus Law

## Estado em 12/12/2026

O texto abaixo descreve o scaffold inicial e fica como registro. O que mudou desde então:

- `apps/law-api/src/` tem cerca de 68 arquivos `.ts` em pasta plana (sem subpastas), um por área: `server.ts`, `auth.ts`, `authorization.ts`, `expeditions.ts`, `task-models.ts`, `agenda.ts`, `people.ts`, `processes.ts`, `messages.ts`, `module-access.ts` etc. A API fala com MySQL (`database.ts`, migrações em `apps/law-api/database/migrations/`, `001` a `071`), tem sessão OIDC com o Fokus Cloud e autorização por perfil; não é mais só `GET /health`.
- `apps/law-web/app/` é App Router organizado por módulo: `inicio/`, `expedicoes/` (`tarefas`, `relatorios`, `configuracao/{espacos,hierarquia,modelos,origem}`), `processos/` (`acervo`, `novo`), `pessoas/`, `sistema/` (`agenda`, `assinatura`, `auditoria`, `perfis`, `setores`, `unidade`, `usuarios`), `analytics/`, `central/`, `legado/[chave]/` e `auth/`. As pastas `tasks/`, `templates/`, `hierarchy/`, `processes/` e `spaces/` guardam os componentes reutilizados pelas páginas dos módulos (não têm `page.tsx` próprio). O menu está em `apps/law-web/app/modules.ts` e `app-shell.tsx`; o cliente da API em `apps/law-web/lib/law-api.ts`; os e2e em `apps/law-web/e2e/`.
- `packages/contracts` deixou de ser só o contrato de saúde: `src/index.js` traz os JSON Schema escritos à mão (expedição, tarefa, modelo, alocação, pessoas, conformidade etc.) e `src/index.d.ts` os tipos correspondentes (cerca de 1.700 e 1.400 linhas).
- `packages/auth` tem `src/oidc.js` (cliente OIDC) além do ponto de extensão; `packages/ui` tem `modal-dialog.tsx` e `dialog-focus.ts` além do shell inicial; `packages/config` mantém os `tsconfig` compartilhados (`next.json`, `node.json`); `packages/workspace` continua apenas reservado (só `README.md` e `package.json`).
- A lista de workspaces do `package.json` raiz continua explícita (`apps/law-web`, `apps/law-api`, `packages/workspace|ui|contracts|auth|config`); `apps/cloud`, `apps/law` e `packages/styles` seguem fora dela.
- Lockfile raiz e CI existem (`.github/workflows/law-api-ci.yml`, `law-web-ci.yml`, `law-dev-deploy.yml`); ver REI-531.

## Árvore e limites

O monorepo passa a reconhecer `apps/law-web`, `apps/law-api` e cinco workspaces explícitos sob `packages/`: `workspace`, `ui`, `contracts`, `auth` e `config`. A lista do npm é intencionalmente explícita: `apps/cloud`, `apps/law` e `packages/styles` mantêm seus ciclos de dependência, publicação e lockfiles próprios.

- `apps/law-web`: shell App Router em Next.js/React, sem operações de negócio nem consulta de dados.
- `apps/law-api`: Fastify com apenas `GET /health`, bind local padrão em `127.0.0.1:3401` e resposta tipada/validada.
- `packages/ui`: componente inicial `PageShell`, consumido pelo Next.js via `transpilePackages`.
- `packages/contracts`: contrato mínimo de saúde da API; sem contratos de domínio.
- `packages/auth`: somente ponto de extensão e documentação; autenticação e autorização ficam para REI-505/507.
- `packages/config`: configurações TypeScript compartilhadas para Next e Node.
- `packages/workspace`: ponto de extensão sem lógica de negócio.

## Fronteiras de segurança

Os serviços usam somente dados sintéticos locais. A API escuta loopback por padrão, não possui conexão com MySQL, Cloud, DataJud, Laravel ou sistemas institucionais e não implementa sessão/permissões. O endpoint de saúde revela apenas `status` e identificador estático do serviço. O shell avisa que não executa fluxo funcional.

A presença da pasta histórica `apps/law/` não é uma dependência da nova aplicação. Nenhum arquivo em `apps/law/`, `apps/cloud/` ou `packages/styles/` foi alterado por esta issue.

## Próximas integrações

- REI-504 deve formalizar variáveis, composição de ambientes e publicação isolada.
- REI-505/506/507/508 definem identidade, multi-tenancy, permissões e schemas de domínio.
- REI-510 deve adicionar lockfile raiz, CI/typecheck/build e verificações de segurança. Esta issue deliberadamente não cria lockfile nem workflow.

A decisão estrutural segue [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md); o scaffold não autoriza deploy ou dados reais.
