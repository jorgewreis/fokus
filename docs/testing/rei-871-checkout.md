# REI-871 — Checkout dos fluxos da Central essencial M1

**Base homologada:** `develop` em `85589ac06b920b7e66e19f2f0e54b065ac30be0d`
**Rota:** `/expedicoes` (Central M1)<br>
**Perfil sintético:** chefia com `work.read`, `work.update`, `work.assign` e `work.confirm_assignment`<br>
**Massa:** fixtures inventadas de dois espaços; nenhum dado de produção ou dado pessoal real.

## Fluxos e resultado

| Verificação | Resultado | Evidência |
|---|---:|---|
| Agregação da unidade com 2 espaços ativos | passou; a Central consulta `/workspaces/all` e identifica o escopo completo | `central-acceptance.spec.ts` |
| Indicadores contra contagens conhecidas | passou: abertas 7, vencidas 6, hoje 3, aguardando confirmação 2 | capturas [desktop](evidence/rei-871/central-flows-desktop.png) e [mobile](evidence/rei-871/central-flows-mobile.png) |
| Pendência sintética e expedição urgente | passou; título, atraso e progresso aparecem a partir das respostas sintéticas | capturas desktop e mobile |
| Ação “Abrir” em Pendências | passou; navega para `/expedicoes/tarefas`, Gestão de Expedições | `central-acceptance.spec.ts` |
| Sem `work.read` | passou; não consulta espaços/tarefas e não renderiza marcador de fixture | `central-acceptance.spec.ts` |
| Erro de espaços, tarefas e prazos | passou; erro não é tratado como vazio e há ação para tentar novamente | `central-acceptance.spec.ts` |
| Falha de avisos e assinaturas | passou; erros ficam visíveis, permitem nova leitura e assinatura indisponível não aparece como zero | `central-acceptance.spec.ts` |
| Indicadores, histórico, gráfico, filtro e atualização ao vivo | passou; suíte existente da Central | `central.spec.ts` |

## Alterações para corrigir falhas encontradas

- A leitura de espaços agora oferece recuperação manual após erro.
- Uma falha sem dados na leitura da lista mostra um único estado recuperável, sem quatro alertas duplicados nos indicadores.
- O gráfico de prazos pode refazer sua consulta após erro.
- Avisos e assinaturas mostram estados independentes e recuperáveis. A falha de assinaturas não é confundida com “Sem assinaturas pendentes”.

## Verificações executadas

```text
npm run typecheck:law-web                                   passou
npm run lint:law-web                                        passou
npx vitest run apps/law-web/app/central apps/law-web/lib/space-scope.test.ts
  1 arquivo, 5 testes passaram
npm run test:law-api
  109 arquivos, 807 testes passaram; 18 arquivos e 151 testes ignorados
npm run test:e2e:ci -- apps/law-web/e2e/central-acceptance.spec.ts
  7 testes passaram
npm run test:e2e:ci -- apps/law-web/e2e/central.spec.ts apps/law-web/e2e/navigation-refinement.spec.ts
  24 testes passaram
```

**Limitação da rodada:** `npm run test:law-api:integration` não chegou a executar os testes. O Docker falhou ao extrair a imagem MySQL com `no space left on device`; não houve resultado de integração do MySQL nesta execução. O checkout de contagens da interface usa fixtures sintéticas, e nenhum código da API foi alterado.

Capturas geradas em Chromium/Playwright com respostas interceptadas de API. Não equivalem a ensaio manual no DEV, Safari ou dispositivo físico; a regressão multi-browser/acessibilidade está prevista na REI-872. A validação de dados reais segue fora do piloto M1.
