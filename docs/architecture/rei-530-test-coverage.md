# REI-530: cobertura de testes do piloto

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
