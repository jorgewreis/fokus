# REI-503 — Fundação do workspace Fokus Law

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
