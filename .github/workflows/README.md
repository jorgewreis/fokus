# Workflows do GitHub Actions

Índice dos 28 workflows do monorepo, por produto. O GitHub só lê os arquivos `.yml`; este arquivo é documentação.
Revisado em 14/12/2026 (REI-795): nenhum workflow está órfão. Cada um tem gatilho próprio e roda só quando o seu produto muda, exceto o `pr-gate.yml`, que roda em todo PR.

## Fokus Law (piloto da 1ª Vara Crime: `apps/law-api`, `apps/law-web`)

| Arquivo | Quando roda | Para quê |
|---|---|---|
| `law-api-ci.yml` | PR para a `develop` ou a `main` e push na `develop` que tocam a API ou os pacotes dela | Qualidade da API, com MySQL de teste |
| `law-web-ci.yml` | PR para a `develop` ou a `main` e push na `develop` que tocam o front ou os pacotes dele | Lint, tipos, unitários, e2e e build do front |
| `law-dev-deploy.yml` | Manual | Publica no DEV (`law.ios1vcrime.com.br`); escolha a branch no Run workflow (`develop` para ensaio). Também é o ensaio do que vai a produção |
| `law-prod-deploy.yml` | Manual, com aprovação do environment `law-prod` | Publica em produção (`law.fokuscloud.com.br`) |
| `law-deploy.yml` | Só chamado pelos dois acima | O trabalho de publicar: build, envio por SSH, migrações, troca de release, conferência e reversão |
| `law-dev-ops.yml` | Manual | Operações do DEV: conferir o Node, backup, backup externo, ensaio de restauração |
| `law-ci.yml` | PR e push que tocam `apps/law/` | CI da aplicação Laravel sintética anterior. Fica enquanto `apps/law/` existir (ADR-0002 e `docs/architecture/law-on-demand-repository-reconciliation.md` pedem que ela não seja removida antes da reconciliação) |

## Fokus Cloud (`apps/cloud`)

Os dezesseis `cloud-*.yml` são **gerados**: a fonte revisada fica em `apps/cloud/.github/workflows/` e
`apps/cloud/tools/ci/promote-workflows.py` copia cada uma para cá. Não edite nem apague os arquivos daqui: a próxima
promoção desfaz a alteração. Mude a fonte e rode a promoção.

| Arquivo | Quando roda | Para quê |
|---|---|---|
| `cloud-deploy.yml` | Push na `main` que toca `apps/cloud`, PR (validação) e manual | Deploy de produção da Cloud |
| `cloud-production-backup.yml` | Todo dia às 03:17 UTC e manual | Backup cifrado de produção com restauração isolada |
| `cloud-security-homologation.yml` | Manual | Validação Linux isolada de um candidato a release, sem deploy |
| `cloud-application-quality.yml` | PR que toca `apps/cloud` | Suíte da aplicação e Pint |
| `cloud-dashboard-guard-proof.yml` | PR que toca `apps/cloud` | Guardas do painel contra MySQL descartável |
| `cloud-derived-assets-tests.yml` | PR que toca `apps/cloud` | Proveniência dos assets derivados |
| `cloud-generation-supervision-tests.yml` | PR que toca `apps/cloud` | Supervisão do agendador de geração |
| `cloud-immutable-release-tests.yml` | PR que toca `apps/cloud` | Primitivas de release imutável |
| `cloud-release-identity-tests.yml` | PR que toca `apps/cloud` | Identidade da release |
| `cloud-law-schema-preflight.yml` | PR que toca o pré-publicador de esquema do Law na Cloud | Testes do esquema aditivo antes da publicação |
| `cloud-styles-showcase-qa.yml` | PR que toca as páginas de Styles na Cloud | QA da vitrine de Styles, sem deploy |
| `cloud-build-beta-package.yml` | Manual, na `main` | Monta o pacote beta retido de um SHA exato da `main` |
| `cloud-verify-publication-gate.yml` | Manual, na `main` | Confere o portão de publicação sem fazer deploy |
| `cloud-production-security-inspect.yml` | Manual, environment `production` | Inspeção de segurança somente leitura da produção |
| `cloud-server-readonly-diagnostics.yml` | Manual, environment `production` | Diagnóstico somente leitura do servidor |
| `cloud-datajud-diagnostics.yml` | Manual, environment `production` | Diagnóstico do acesso ao Datajud, sem alterar registros |

## Fokus Styles (`packages/styles`)

| Arquivo | Quando roda | Para quê |
|---|---|---|
| `styles-ci.yml` | PR para a `develop` ou a `main` que toca `packages/styles` | Testes e regressão visual |
| `styles-release.yml` | Tag `styles-vX.Y.Z` | Publica o pacote |
| `styles-update-visual-baselines.yml` | Manual | Atualiza as imagens de referência da regressão visual |

## Repositório

| Arquivo | Quando roda | Para quê |
|---|---|---|
| `governance-check.yml` | PR para a `develop` ou a `main` e manual | Confere os documentos obrigatórios de governança |
| `pr-gate.yml` | Todo PR para a `develop` ou a `main` | Check `all-checks`, exigido pelo ruleset: espera os demais checks do commit e falha se algum falhar |
