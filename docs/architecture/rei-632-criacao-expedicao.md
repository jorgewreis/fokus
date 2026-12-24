# REI-632 — Refinar criação de expedição a partir de modelo

## Estado em 12/12/2026

A seção "Composição sintética de modelos" descreve um protótipo de sessão que não está no código; o que existe:

- `rich-template-catalog.ts` e `apps/law-web/e2e/rich-templates.spec.ts` não existem no repositório. Não há catálogo de modelos na sessão do navegador.
- Tarefas com etapas vêm do modelo de tarefa versionado da API: `apps/law-api/src/task-models.ts` (rotas `/workspaces/:spaceId/task-models`), etapas em `task-stages.ts` e `task-stage-flow.ts`, tabelas em `apps/law-api/database/migrations/043_task_models.sql`, `045_task_model_stages.sql`, `047_task_model_tracking.sql`, `055_task_model_stage_flow.sql` e `058`. Na web, `apps/law-web/app/templates/task-models-panel.tsx` e `task-model-form.ts`.
- Modelos de expedição e suas versões ficam em `apps/law-api/src/expeditions.ts` e `expedition-routes.ts` (migrações `009`, `023`, `046`, `048`); edição em `/expedicoes/configuracao/modelos` (`apps/law-web/app/templates/templates-workspace.tsx`). A rota `/templates` não tem página própria.
- O painel "Nova expedição" (`apps/law-web/app/tasks/new-expedition-panel.tsx`, aberto em `/expedicoes/tarefas`) busca os modelos de tarefa na API e mostra as etapas da versão vigente na prévia e na conferência; o `POST .../expeditions/from-template` continua com `templateVersion` e `dueInDays`.
- Desde 23/12/2026 as origens são atos do cadastro único (`apps/law-api/src/sector-moves.ts`, migração `090_act_registry.sql`, tela `/expedicoes/configuracao/atos`); o que segue é o registro histórico.
- Origem e determinação são persistidas pela API (`apps/law-api/src/expedition-options.ts`, migração `050_expedition_options.sql`), editadas em `/expedicoes/configuracao/origem`; não ficam mais só na sessão.
- `self-claim-policy.ts` e seu teste existem em `apps/law-web/app/tasks/`; as demais evidências listadas ao fim (`new-expedition.spec.ts`, `new-task.spec.ts`, `expedition-options.spec.ts`) existem em `apps/law-web/e2e/`.

Evolução do painel de REI-553. Demonstração sintética; sem persistência real adicional nem emissão de documento judicial.

## Referência visual aplicável

Direção aprovada em 07/12/2026 (REI-623 / REI-622). Imagem de referência inspecionada:
https://www.instagram.com/p/DgIVdmFBzmH/?hl=pt (perfil `ui.iliasmiah000`). Não há mock dedicado ao painel
“Nova expedição”; a composição segue o painel lateral já adotado no workspace e o padrão de conferência
de `NewTaskPanel`.

### Critérios observáveis (desktop)

| Aspecto | Critério |
|---|---|
| Composição | Painel lateral direito sobre a lista; um formulário, depois uma etapa de conferência no mesmo painel |
| Proporções | Largura `min(460px, 100%)`, altura total; formulário em coluna única com gap ~10px e padding 18px |
| Cores | Superfície branca (`--law-surface`), tipografia `#1e1a26` / `#6b6676`, borda `#e6e3ea` / `#c9ced6`, violeta moderado no primário `#3b1f5c` e fundo pálido `#efe9f6` |
| Tipografia | Google Sans / Arial; título 16px/600; rótulos 12px; corpo 13px |
| Espaçamento | Cantos 6px; campos altura 32px; ações alinhadas à direita com gap 8px |
| Estados | Formulário editável → conferência somente leitura → envio; erros com `aria-invalid` e texto vermelho; botão primário desabilitado sem modelo |

### Celular

O painel ocupa a largura disponível (`100%`). Em ~360px a lista de definição da conferência (`dl`) cai para uma coluna, como em `new-task-panel.css`. Não há seletor de data. Ícones não são adicionados ao fluxo.

### Limitações da inspeção

A referência Instagram é desktop de produto clínico; não contracta o layout do painel Vara. A fidelidade aqui é à direção aprovada (base clara, violeta moderado, texto primeiro) e ao painel já presente no piloto, não à grade de três colunas da imagem.

### Comparação renderizada (dados sintéticos)

Evidências em `media/rei-632/` do store do projeto (desktop/mobile × formulário/conferência).

| Critério | Desktop 1280 | Celular 375 |
|---|---|---|
| Superfície clara, borda discreta, raio 6px | Observado no painel e no bloco de conferência | Idem; painel em largura total |
| Violeta só no primário | Botão “Confirmar criação” / “Revisar e criar” | Idem |
| Origem do prazo e versão do modelo | Visíveis no formulário e na conferência | Visíveis; sem seletor de data |
| Conferência antes do POST | Etapa “Conferir expedição” com prévia das tarefas | Mesma etapa; `dl` pode empilhar abaixo de ~360px |
| Diferença vs referência Instagram | Sem grade de 3 colunas, sem cards densos de ranking | Não reproduz dock/sidebar da referência; usa o shell do piloto |

## Comportamento

1. Seleção de modelo ativo e prévia das etapas com dias e alocação.
2. Exibição da versão vigente; o envio usa `templateVersion` sem alterar o modelo.
3. Origem do prazo explícita: criação da expedição (05/12/2026), sem seletor fictício.
4. Etapa “Conferir expedição” antes de `POST …/expeditions/from-template`.
5. Origem e determinação são selects alimentados pelo catálogo sintético em
   `/settings/expedition-options` (listas iniciais aprovadas em 08/12/2026):
   - Origem: Despacho, Decisão, Audiência, Petição, Ofício, Interno da unidade.
   - Determinação: Intimar, Citar, Juntar documento, Expedir, Cumprir, Arquivar.
   Inclusão, alteração e exclusão ficam só na sessão do navegador; sem API real.

## Composição sintética de modelos

Em `/templates`, a seção “Composição sintética” permite:

1. Criar tarefas completas com etapas (nome, ordem e o que a etapa faz).
2. Montar modelos escolhendo e ordenando essas tarefas; a prévia mostra tarefas e etapas.

O catálogo fica na sessão do navegador (`rich-template-catalog.ts`). Quando um modelo sintético
está ligado a um template da API (`apiTemplateId`), o painel de nova expedição exibe as etapas na
prévia e na conferência, sem alterar o POST `from-template`.

## Alocação na criação

Sem select de modo manual/regra/sorteio. O sistema usa a regra da tarefa, se houver; senão sorteia.
Quem executar pode autoalocar-se. Direcionamento manual só para chefia/administrador (`work.assign`).
No cadastro da tarefa avulsa, um ajuste permite ou impede a autoalocação quando já há outro responsável.
O flag fica na sessão (`self-claim-policy.ts`) e o Assumir consulta: se a tarefa já tem outro responsável e o flag
impede, a autoalocação não ocorre.

## Evidência automatizada

- `apps/law-web/e2e/new-expedition.spec.ts` — revisão antes do POST, versão, origem do prazo, etapas, alocação automática.
- `apps/law-web/e2e/new-task.spec.ts` — política automática, toggle persistido, Assumir bloqueado/permitido e manual só para quem atribui.
- `apps/law-web/app/tasks/self-claim-policy.test.ts` — regra maySelfClaim e catálogo de sessão.
- `apps/law-web/e2e/expedition-options.spec.ts` — CRUD das listas de origem/determinação.
- `apps/law-web/e2e/rich-templates.spec.ts` — tarefas com etapas e modelo composto.
