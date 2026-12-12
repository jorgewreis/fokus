# Testes ponta a ponta do Fokus Law (Playwright)

A suíte fica em `apps/law-web/e2e` e roda contra o front **construído** (`next start`), com a API simulada pelo próprio teste. Não precisa de banco, do law-api nem do Cloud.

## Um comando

```bash
npm ci
npx playwright install chromium   # uma vez por máquina
npm run test:e2e:ci
```

`test:e2e:ci` constrói o front com as variáveis abaixo e roda a suíte completa (cerca de 2 minutos). Argumentos extras vão para o Playwright:

```bash
npm run test:e2e:ci -- apps/law-web/e2e/people.spec.ts
npm run test:e2e:ci -- -g "agenda"
```

Para repetir só os testes sem reconstruir (o build já foi feito com as variáveis certas), use `npm run test:e2e`.

## Por que o build importa

O Next.js grava estas variáveis **na hora do build**; defini-las depois, ao rodar o Playwright, não tem efeito. Os valores ficam em `scripts/test/e2e-env.mjs` e devem coincidir com o passo `build:law-web` de `.github/workflows/law-web-ci.yml`.

| Variável | Valor no e2e | Efeito |
| --- | --- | --- |
| `NEXT_PUBLIC_LAW_API_BASE_URL` | `http://127.0.0.1:3401` | Endereço da API que os testes interceptam. |
| `NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN` | `http://127.0.0.1:3499` | Sem ela, o círculo "Antigo" some do trilho e os iframes do site da Vara não carregam. |
| `LAW_WEB_FRAME_ANCESTORS` | `https://dev.ios1vcrime.com.br` | Sem ela, o front se recusa a ser embutido em iframe. |

O artefato gerado assim usa API sintética e serve somente a testes: nunca promover nem usar em deploy.

## Se a suíte recusar o build

Antes de qualquer teste, `scripts/test/e2e-guard.mjs` (o `globalSetup` do Playwright) confere o próprio build. Se faltar alguma variável, a execução para com a lista do que falta. Sem ela, o sintoma seria o de 7 falhas em `legacy-pages` e `navigation-refinement`, que parecem regressão de código e não são. A correção é sempre reconstruir com `npm run test:e2e:ci`.

## Outras dicas

- Chromium em outro lugar: defina `PLAYWRIGHT_BROWSERS_PATH` antes de `npx playwright install chromium` e mantenha a mesma variável ao rodar os testes.
- `test-results/` e `playwright-report/` são gerados a cada execução e ignorados pelo Git.
- O teste da guarda (`scripts/test/e2e-guard.test.mjs`) roda em `npm run test:workspace`.
