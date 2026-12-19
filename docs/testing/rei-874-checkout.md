# Checkout REI-874 — contratos, autorização e isolamento

## Escopo verificado

- As rotas de histórico e prazos da Central exigem `work.read` antes de chamar o serviço.
- Os erros de período inválido mantêm HTTP 400 e os códigos `invalid_days`.
- Os endpoints preservam os formatos de resposta e os períodos padrão definidos para histórico (70 dias) e prazos (15 dias).
- Os testes de serviço existentes cobrem escopo por espaço, autorização de visibilidade e fuso horário; os testes de integração MySQL seguem no checkout obrigatório.

## Evidências locais

- `npm run test:law-api -- --run test/central-routes.test.ts test/central-history.test.ts test/central-deadlines.test.ts`: 3 arquivos, 10 testes aprovados.
- `npm run test:law-api`: 110 arquivos e 810 testes aprovados; 18 arquivos e 151 testes ignorados por dependerem de integração MySQL.
- `npm run typecheck:law-api`: aprovado.
- `npm run lint:law-api`: aprovado.
- `git diff --check`: aprovado.

## Limitação do checkout de integração

`npm run test:law-api:integration` foi executado. O runner não iniciou MySQL: o Docker falhou ao extrair a imagem oficial por falta de espaço (`no space left on device`). A suíte de integração e o checklist de isolamento com banco real não foram executados nesta máquina. O runner removeu seus recursos temporários; o relatório ficou em `/tmp/fokus-law-test-runs/20261219t00141797639254z-52156`.

## CI do PR

No PR #621, o job `Fokus Law API CI` passou em 2m25s, incluindo `npm run test:law-api:integration`, cobertura, build e segurança. Isso executou os testes de escopo por unidade e fuso horário em MySQL no runner limpo e removeu o bloqueio local de espaço como impeditivo do aceite. Resultado: [execução 50416695495](https://github.com/jorgewreis/fokus/actions/runs/50416695495).

Os demais checks de segurança estática e governança também passaram. O PR gate e os revisores automáticos ainda estão concluindo.
