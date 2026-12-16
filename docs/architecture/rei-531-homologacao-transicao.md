# REI-531: homologação da arquitetura nova e da transição paralela

- Issue: REI-531, [VARA] Homologar arquitetura nova e transição paralela
- Decisão de referência: [ADR-0002](../adr/0002-fokus-vara-pilot-parallel-architecture.md)
- Código verificado: commit `1a360f9` (main, após os PRs #111 e #115), mesmo commit da branch `claude/project-thread-73yfel`
- Data da verificação: 06/12/2026, ambiente de integração contínua local (Node 24, sem contêiner Docker)

## Estado em 12/12/2026

As três lacunas apontadas abaixo mudaram de situação; o relato de 06/12 fica como registro.

- A branch `develop` existe no repositório (local e `origin/develop`). `law-api-ci.yml` e `law-web-ci.yml` disparam em `pull_request` e `push` para `develop`, filtrados por caminho.
- A integração com MySQL roda no CI: o job `quality` de `law-api-ci.yml` executa `npm run test:law-api:integration` (`scripts/test/run-law-api-mysql-integration.sh`, contêiner MySQL por execução) junto com lint, typecheck, `test:law-api`, build e `security`.
- O ambiente DEV existe e está documentado em `deploy/law-dev/README.md` (VPS da Vara, nginx/CloudPanel, módulo em iframe do shell da Vara, emissor OIDC `dev.fokuscloud.com.br`); a publicação é manual por `law-dev-deploy.yml` (`workflow_dispatch`, branch `develop` no seletor do Run workflow) e as operações do servidor por `law-dev-ops.yml`.
- Os controles de convivência do ADR-0002 e a comprovação de segundo fator e de `acr`/`amr` no legado continuam fora do que este documento comprova; nada aqui os declara atendidos.
- O critério de sucesso da transição (período de uso real sem controle paralelo) continua dependendo de operação real e decisão da chefia.

## Objeto e limite

Este documento registra a homologação documental e técnica da arquitetura paralela do piloto Fokus Law da 1ª Vara Crime de Ilhéus, conforme a [política de evidências](../quality/acceptance-and-evidence.md). Ele não é aceite institucional, não autoriza publicação, não autoriza corte do sistema legado e não autoriza uso de dados reais. Esses passos dependem de gates próprios, descritos abaixo.

## Evidências obtidas nesta verificação

A verificação executou os scripts do workspace `jorgewreis/fokus` sobre o código atual, com dados sintéticos dos testes. Os resultados foram os seguintes. A checagem de tipos da API (`typecheck:law-api`) e da web (`typecheck:law-web`) concluiu sem erros. A análise estática (`lint:law-api` e `lint:law-web`) também concluiu sem erros. A compilação da API (`build:law-api`) e da web (`build:law-web`, com Next.js) foi concluída. Os testes unitários e de contrato da API (`test:law-api`, Vitest) registraram 74 testes aprovados e 25 ignorados. Os testes ignorados são os de integração com MySQL, que só rodam com `LAW_MYSQL_INTEGRATION=1`. A verificação de segredos versionados (`security`) não encontrou arquivos suspeitos nos caminhos do piloto. Os testes ponta a ponta (`apps/law-web/e2e`, Playwright, Chromium do sistema) registraram 69 aprovados de 69, incluindo acessibilidade básica, telas estreitas de 375 px, falha de serviço e volume de cem tarefas no quadro.

## Lacunas que impedem a homologação completa

A lacuna mais relevante é a integração com MySQL. O script `test:law-api:integration` exige um daemon Docker, que não estava disponível neste ambiente. Assim, migração, isolamento por unidade, autorização negada, auditoria e backup/restauração ainda não foram comprovados por execução. Essa verificação precisa ocorrer no CI ou em ambiente com Docker.

A segunda lacuna é a ausência da branch `develop` no repositório remoto. O ADR-0002 e os workflows `law-api-ci.yml` e `law-web-ci.yml` apontam para `develop`, mas a consulta às referências remotas listou apenas `main` e `claude/law-dev-from-develop`. Enquanto isso não for resolvido, os PRs de integração não disparam a esteira de CI prevista para o piloto.

A terceira lacuna diz respeito aos controles da convivência temporária. O ADR-0002 exige controles independentes de dados, identidade, permissões, ambiente e operação, e declara que a verificação desses controles permanece pendente. Esta verificação não comprova nenhum deles. Também não há evidência de que a identidade Fokus Cloud com segundo fator, nem a validação de `acr` e `amr` pelo legado, estejam em produção.

## Critérios de sucesso da transição

O texto da REI-531 fixa como sucesso da versão inicial um período contínuo de uso real, por exemplo quatro semanas, sem controle paralelo das novas expedições, sem atrasos visíveis à chefia e sem acesso indevido ou perda de dados. Esse critério depende de operação real e de decisão da chefia. Nenhum dos três pontos foi observado nesta verificação, e o documento não os declara atendidos.

## Situação por critério de aceite da issue

Os componentes React e Next.js estão tipados e cobertos por testes de interface com estados vazios, erros e acessibilidade básica, conforme a verificação acima. A API Fastify autoriza as operações em testes unitários, mas a comprovação de autorização e de isolamento por unidade no banco depende da integração ainda não executada. O uso de React Grid Layout e Pragmatic Drag and Drop, bem como a persistência de preferências via API, deve ser conferido nas issues de interface correspondentes, e não é comprovado por este documento. A evidência de Vitest e Playwright existe para o que foi executado acima, sem interferência no legado ou em dados reais, o que decorre do fato de os testes usarem respostas interceptadas e dados sintéticos.

## Gates pendentes e responsáveis

Para homologar a arquitetura, são necessários a execução da integração MySQL em CI, a criação ou a regularização da branch `develop` com proteções, e a comprovação dos controles de convivência do ADR-0002. Para qualquer uso com dados reais, são necessárias as autorizações aplicáveis e a verificação de autenticação, autorização e isolamento. Para qualquer publicação, são necessários o ambiente isolado e o plano de promoção e rollback. Decisões de produto, de ordem de entrega e de corte pertencem ao responsável pelo projeto, Jorge, e não são tomadas por este documento.
