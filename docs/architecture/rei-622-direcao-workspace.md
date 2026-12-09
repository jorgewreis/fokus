# REI-622 e REI-623 — Referências e direção do workspace

Projeto: FOKUS-VARA, `apps/law-web`, no monorepo Fokus. Referência examinada: `develop` 797bb18e735a21cd6cf46946e2443294ce8a6827 (07/12/2026). O sistema PHP legado é produto separado.

## Levantamento

- O DEV legado mostrou a tela de entrada; não houve acesso autenticado para comparar telas em execução.
- A árvore local do legado apresenta lista com filtros de situação, processo, tipo e vencimento, tabela operacional, criação e detalhe. A presença no código não prova que esteja servido no DEV.
- No piloto, `app-shell.tsx` controla navegação sujeita a permissões; `task-workspace.tsx`, `task-table.tsx` e `use-task-list.ts` organizam lista e estados; `new-task-panel.tsx` reúne processo, tipo, etapa, prazo gerencial e campos configurados.
- As referências de navegação são https://www.instagram.com/p/Dfrr51diKCk/?hl=pt&img_index=1 e https://www.instagram.com/p/DggZk_WiKRb/?hl=pt&img_index=2. O perfil https://www.instagram.com/ui.iliasmiah000/?hl=pt e a publicação https://www.instagram.com/p/DgIVdmFBzmH/?hl=pt orientaram redução de ícones e composição clara.

## Decisão visual

Em 07/12/2026, após três revisões, o usuário aprovou uma direção com base clara e neutra, violeta moderado, ícones contidos, sidebar leve e navegação textual. A imagem de referência é uma composição ilustrativa com conteúdo sintético, não contrato de dados nem evidência de implementação. A aprovação é da direção visual; não substitui evidências automatizadas dos fluxos essenciais.

## Critérios de implementação

Aplicar a direção ao shell existente preservando rotas e permissões reais; agrupar tarefas por expedição e manter avulsas identificáveis; permitir filtros, recuperação de erros e revisão de criação antes do envio. A autorização e o sigilo permanecem no servidor; frontend com dados fictícios não os comprova. Responsividade, teclado, foco e movimento reduzido precisam de testes no navegador. Detalhes de documentação de domínio: https://app.notion.com/p/42b6af4c510981da8fb7e228fefaa218.

## Evidências do aceite REI-623

Implementação candidata integrada em `6db93d6e` (PR #164). Evidências automatizadas com dados sintéticos:

| Critério | Evidência |
|---|---|
| Desktop + teclado na navegação | `apps/law-web/e2e/navigation-refinement.spec.ts` (`desktop navigation groups…`) |
| Mobile + teclado no menu | `apps/law-web/e2e/navigation-refinement.spec.ts` (`mobile menu closes on Escape…`) |
| Lista agrupada, estados e teclado | `apps/law-web/e2e/tasks.spec.ts` (`groups the tasks…`) |
| Filtros combinados e estados de carga | `apps/law-web/e2e/task-list-refinements.spec.ts` |
| Criação contextual com revisão | `apps/law-web/e2e/new-task.spec.ts` |
| Fluxos essenciais em desktop e mobile (lista, filtros, criação, detalhe) com teclado | `apps/law-web/e2e/essential-flows.spec.ts` |

Os testes usam API simulada e massa fictícia; não comprovam integração autenticada no DEV nem autorização real no servidor.

## REI-660 — painéis conferidos por referência

Os painéis no estilo ui.iliasmiah000 (indicadores com unidade, insight calculado, gráficos e cards) já estavam em `develop` para Pessoas e permissões (`d7398089`, `34cf4d90`) e Gestão de Expedições (`80429010`). A lacuna era a ausência de E2E que afirmasse, com dados sintéticos, indicadores, insight e gráficos nessas duas telas. Cobertura: `apps/law-web/e2e/permissions.spec.ts` (`summarises the unit with indicators, insight and charts from cpfLinked`) e `apps/law-web/e2e/tasks.spec.ts` (`summarises the expedition list with indicators, insight and charts`). Sem documentos judiciais.
