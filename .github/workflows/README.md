# Workflows do GitHub Actions

Índice dos workflows do monorepo, por produto. O GitHub só lê os arquivos `.yml`; este arquivo é documentação.
Revisado em 19/12/2026 (REI-884): nenhum workflow está órfão. Cada um tem gatilho próprio e roda só quando o seu produto muda, exceto o `pr-gate.yml`, que roda em todo PR.

## Fokus Law (piloto da 1ª Vara Crime: `apps/law-api`, `apps/law-web`)

| Arquivo | Quando roda | Para quê |
|---|---|---|
| `law-api-ci.yml` | PR para a `develop` ou a `main` e push na `develop` que tocam a API ou os pacotes dela | Qualidade da API, com MySQL de teste |
| `law-web-ci.yml` | PR para a `develop` ou a `main` e push na `develop` que tocam o front ou os pacotes dele | Lint, tipos, unitários, e2e e build do front |
| `law-dev-deploy.yml` | Push relevante em `develop` e manual | Publica no DEV (`law.ios1vcrime.com.br`) e gera o ensaio de mesmo SHA |
| `law-prod-deploy.yml` | Push relevante em `main` e manual | Publica em produção (`law.fokuscloud.com.br`) quando o SHA e a árvore passaram pelo DEV e o CI aplicável está verde |
| `law-deploy.yml` | Só chamado pelos workflows acima | O trabalho de publicar: build, envio por SSH, migrações, troca de release, conferência e reversão |
| `law-dev-ops.yml` | Manual | Operações do DEV: conferir o Node, backup, backup externo, ensaio de restauração |
| `law-prod-diagnostics.yml` | Manual, environment `law-prod` | Diagnóstico somente leitura da produção: versão ativa, alcance do Planalto, última leitura das leis penais e situação do envio de e-mail, sem segredo nem dado pessoal |
| `law-email-test.yml` | Manual, na `main`, environment `production` | Manda uma mensagem de teste, sem dado processual, pela conta que o Law vai usar, só ao superadministrador da plataforma. Não liga o envio do Law |
| `law-email-envio.yml` | Manual, na `main`, só pelo dono do repositório; environments `law-prod` e `production` | Liga ou desliga os avisos por e-mail do Law. Para ligar, exige digitar a declaração de que o tribunal autorizou; a conta passa do Cloud ao Law cifrada |
| `law-ci.yml` | PR e push que tocam `apps/law/` | CI da aplicação Laravel sintética anterior. Fica enquanto `apps/law/` existir (ADR-0002 e `docs/architecture/law-on-demand-repository-reconciliation.md` pedem que ela não seja removida antes da reconciliação) |

## Fokus Cloud (`apps/cloud`)

Os dezesseis `cloud-*.yml` são **gerados**: a fonte revisada fica em `apps/cloud/.github/workflows/` e
`apps/cloud/tools/ci/promote-workflows.py` copia cada uma para cá. Não edite nem apague os arquivos daqui: a próxima
promoção desfaz a alteração. Mude a fonte e rode a promoção.

| Arquivo | Quando roda | Para quê |
|---|---|---|
| `cloud-deploy.yml` | Push validado na `main` que toca Cloud ou pacotes compartilhados, PR (validação) e dispatch | Valida a aplicação e o mesmo SHA no Linux isolado; publica o Cloud de produção só após ambos os gates |
| `fokus-cloud-dev-deploy.yml` | Push relevante em `develop` e dispatch de reversão | Valida e publica o Cloud DEV (`dev.fokuscloud.com.br`); restaura o SHA anterior se migração ou smoke falhar |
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
| `cloud-server-readonly-diagnostics.yml` | Manual, environment `production` | Diagnóstico somente leitura do servidor; o escopo `acessos` mostra quem estava conectado perto de cada reinício, sem nomes nem endereços |
| `cloud-internal-access-recovery.yml` | Manual, só pela `develop`, environment `production` | Altera produção: libera o superadministrador bloqueado por senha errada e envia link de nova senha ao e-mail dele |
| `cloud-datajud-diagnostics.yml` | Manual, environment `production` | Diagnóstico do acesso ao Datajud, sem alterar registros |

Para habilitar o primeiro deploy Cloud DEV, configure no environment `cloud-dev` os secrets `CLOUD_DEV_SSH_HOST`, `CLOUD_DEV_SSH_USER`, `CLOUD_DEV_SSH_KEY_B64`, `CLOUD_DEV_SSH_KNOWN_HOSTS` e `WG_CLIENT_PRIVATE_KEY`. Os secrets `DEPLOY_WG_HOST`, `DEPLOY_WG_ADDRESS`, `DEPLOY_WG_PEER_PUBLIC_KEY` e `DEPLOY_WG_ENDPOINT` são opcionais quando a configuração padrão do peer da Cloud ainda for válida; `CLOUD_DEV_SSH_PORT`, se definido, precisa ser `22`. O workflow falha fechado se faltar algum requisito. O script `deploy/cloud-dev/preparar-publicacao.sh`, rodado como root no VPS, cria a chave SSH e um peer WireGuard só do DEV (endereço próprio, para não disputar o `.4` com a publicação de produção), testa o acesso e, com `enviar`, grava os valores no environment direto do servidor (a entrada no GitHub é por código e fica só durante a execução). `mostrar` exibe os valores para cadastro à mão.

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
| `retomar-servidor.yml` | Depois de publicação, cópia ou diagnóstico que falha, e manual | Se a máquina do GitHub não alcançou o servidor, repete o trabalho em outra; não age em nenhuma outra falha |
| `pr-gate.yml` | Todo PR para a `develop` ou a `main` | Check `all-checks`, exigido pelo ruleset: espera os demais checks do commit e falha se algum falhar |
