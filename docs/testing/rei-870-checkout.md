# REI-870 — Homologação de componentes da Central

**Base:** `develop` em `eeeaefc39fae69581bf9f39c2869a1e4b2b4b1b5`<br>
**Rota homologada:** `/expedicoes` (Central M1)<br>
**Dados:** fixtures inteiramente sintéticas de Playwright<br>
**Resultado:** verificações automatizadas aprovadas; nenhuma falha de componente encontrada nesta rodada.

## Referência visual e escopo

A direção visual aprovada está registrada em [`menu-lateral-referencia.md`](../design/menu-lateral-referencia.md) e [`rei-622-direcao-workspace.md`](../architecture/rei-622-direcao-workspace.md): base clara/neutra, violeta moderado, sidebar leve e navegação textual. O protótipo de REI-532 é referência para padrões do módulo, mas não foi localizada uma prancha aprovada da página Central inteira. Por isso, a comparação foi feita com o shell e a direção visual registrados; não se declara paridade pixel a pixel com um mock inexistente.

Escopo homologado: shell e navegação compartilhados na Central; título, resumo, aviso de escopo, indicadores, gráfico, lista de pendências e expedições; controles visíveis nomeados; foco/skip link; responsividade; estados carregando/vazio/erro; e não exposição de dados sem `work.read`. A personalização de widgets é evidência de cobertura prévia e permanece fora do piloto essencial, conforme REI-867/REI-827.

## Checkout automatizado

| Verificação | Resultado | Evidência |
|---|---:|---|
| Central: conteúdo e componentes em desktop (1440×1000), tablet (768×1024) e mobile (390×844); overflow horizontal e largura do conteúdo/cartões | 1/1 passou | [desktop](evidence/rei-870/central-desktop.png), [tablet](evidence/rei-870/central-tablet.png), [mobile](evidence/rei-870/central-mobile.png) |
| Estrutura semântica: um H1, idioma `pt-BR`, controles visíveis com nome acessível, navegação principal e skip link por teclado | passou | `central-acceptance.spec.ts` |
| Sem `work.read`: mensagem de acesso negado, sem requisições de dados de workspace/tarefas e sem fixture renderizada | passou | `central-acceptance.spec.ts` |
| Estados carregando, sem workspace e serviço indisponível | 3/3 passaram | [carregando](evidence/rei-870/central-loading.png), [vazio](evidence/rei-870/central-empty.png), [erro](evidence/rei-870/central-error.png) |
| axe WCAG 2.2 AA em rotas `/expedicoes*`, tema claro e escuro (inclui Central) | 14/14 passaram | `axe.spec.ts` |
| Fluxos existentes da Central e shell/navegação, incluindo teclado, menu móvel, foco restaurado, tema e overflow | 24/24 passaram | `central.spec.ts`, `navigation-refinement.spec.ts` |

Comandos executados:

```sh
npm run test:e2e:ci -- apps/law-web/e2e/central-acceptance.spec.ts
npm run test:e2e:ci -- apps/law-web/e2e/axe.spec.ts -g expedicoes
npm run test:e2e:ci -- apps/law-web/e2e/central.spec.ts apps/law-web/e2e/navigation-refinement.spec.ts
```

O runner fez build de produção e verificação de TypeScript antes de cada grupo de E2E. A captura do teste dos gráficos existente foi movida para o diretório de saída do Playwright, evitando gravar em um caminho temporário externo.

## Componentes e decisões

- **Shell e navegação:** sidebar desktop, drawer móvel, cabeçalho, perfil, busca/command palette, avisos, navegação principal e rodapé são compartilhados; os testes de navegação exercitam foco, Escape, rota ativa e dimensões móveis.
- **Material do menu:** a sidebar recebeu uma base roxo-escura translúcida, reflexo diagonal mais definido, borda interna iluminada e brilho violeta/azul nos itens ativos. O brilho está na superfície e nas bordas; a base permanece nítida e os rótulos brancos preservam o contraste.
- **Resumo e indicadores:** aviso de escopo e quatro cartões KPI são renderizados com dados sintéticos; títulos, métricas e mudança semanal permanecem legíveis nos três tamanhos.
- **Gráficos e listas:** gráfico de prazos, pendências e expedições são verificados por testes da Central existentes; a navegação por teclado nos dados do gráfico e os estados de erro também estão cobertos.
- **Campos, tabelas e modais:** a rota da Central homologada não contém formulário, tabela de dados ou modal de negócio. Os controles de disposição/exibição são de preferência de layout (fora do escopo funcional do piloto) e foram deixados sob os testes já existentes de Central.
- **Acesso:** o gate da tela foi exercitado sem `work.read`; nenhuma consulta de dados de workspace/tarefas é iniciada e nenhum marcador sintético aparece.

## Limites desta evidência

As capturas e checks visuais foram produzidos em Chromium via Playwright em viewports responsivos. Não foi feito teste manual em dispositivo físico, Safari/VoiceOver ou leitor de tela; REI-691 contém a validação cross-browser anterior e registra a validação real com leitor de tela como pendente. A captura é evidência da versão da branch, não aprovação de produto nem deploy. As evidências usam exclusivamente dados sintéticos.
