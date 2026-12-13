# REI-530: cobertura de testes do piloto

## Estado em 12/12/2026

Contagem de arquivos feita no código desta data; o quadro abaixo continua válido como mapa das exigências.

- Unidade da API (Vitest): 80 arquivos `apps/law-api/test/*.test.ts`. Destes, 12 contêm casos de integração com MySQL, que só rodam com `LAW_MYSQL_INTEGRATION=1` (os `*.integration.test.ts` e mais `allocation-rule-issuer`, `assignment-candidates`); o restante é ignorado sem o banco.
- Integração API e MySQL: `scripts/test/run-law-api-mysql-integration.sh` sobe um contêiner MySQL por execução (`infra/law/test/compose.yaml`) e roda esses casos; `law-api-ci.yml` o executa em cada PR para `develop`.
- Unidade da web (Vitest): 36 arquivos `*.test.ts` sob `apps/law-web/app/**` e `apps/law-web/lib/` (`npm run test:law-web` também cobre `packages/ui/src`, 1 arquivo). São testes de modelos e formatadores, sem React Testing Library.
- Ponta a ponta (Playwright): 46 specs em `apps/law-web/e2e/*.spec.ts` (mais os auxiliares `support.ts` e `modal.ts`), ainda com a API interceptada. `quality.spec.ts`, `board.spec.ts` e `tasks.spec.ts` continuam existindo.
- A Central citada em "Ainda não coberto" existe: API em `apps/law-api/src/central-snapshots.ts`, `central-history.ts` e `central-deadlines.ts` (testes de unidade correspondentes em `apps/law-api/test/central-*.test.ts`), web em `apps/law-web/app/central/` e `apps/law-web/app/inicio/`, e2e em `central.spec.ts`, `home.spec.ts` e `inicio.spec.ts`.
- Continuam sem cobertura automatizada: contraste de cores, leitor de tela e o ponta a ponta real com Cloud, API, banco e web juntos.

Os testes são critério de aceite de cada marco. Este quadro registra onde cada exigência é verificada, sempre com dados fictícios.

| Exigência | Onde | Observação |
|---|---|---|
| Unidade (Vitest) | `apps/law-api/test` | regras de negócio e autorização |
| Integração API e MySQL | `npm run test:law-api:integration` | banco isolado em contêiner |
| Isolamento por unidade e sigilo | integração da API | verificado no servidor |
| Ponta a ponta (Playwright) | `apps/law-web/e2e` | respostas da API interceptadas |
| Acessibilidade básica | `e2e/quality.spec.ts` | um título por tela, controles com nome, idioma e salto para o conteúdo |
| Telas estreitas | `e2e/quality.spec.ts` | 375 px sem rolagem lateral da página |
| Falha do serviço | `e2e/quality.spec.ts` e specs por tela | erro anunciado |
| Movimento por teclado | `e2e/board.spec.ts` e `e2e/tasks.spec.ts` | quadro e colunas |
| Volume | `e2e/quality.spec.ts` | 100 tarefas no quadro |

## Ainda não coberto

- Carga de widgets: a central com widgets (REI-522 e REI-529) não está na versão inicial.
- Contraste de cores e uso com leitor de tela: exigem auditoria própria; os testes acima não os substituem.
- Ponta a ponta real, com Cloud, API, banco e web juntos.
