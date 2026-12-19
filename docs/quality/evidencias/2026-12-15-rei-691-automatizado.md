# Evidência automatizada da REI-691 (15/12/2026)

**Resultado geral:** parcial. Só a parte automatizada foi executada. Edge, Chrome no Android, Safari no iPhone, leitor de tela e o fluxo real de login e iframe **não foram executados** e continuam pendentes para o roteiro nos aparelhos (`docs/testing/roteiro-teste-aparelhos.md`).

- **Data:** 15/12/2026, ambiente de nuvem sem interface gráfica.
- **Commit revisado:** `e114e7a` da `develop`, mais as duas correções desta mudança.
- **Como rodar:** `npm run test:e2e:ci` (constrói o front) e depois `npm run test:e2e:cross -- <specs>`. A configuração é `playwright.cross-browser.config.ts`.
- **Motores disponíveis:** só Chromium 1243. O download de Firefox e WebKit foi bloqueado pela rede do ambiente. O mesmo comando roda WebKit (iPhone 14 e Safari desktop) e Firefox com `CROSS_BROWSER_ENGINES=all`, em máquina que tenha `npx playwright install firefox webkit`.

## Combinações executadas

| Combinação | O que é de fato | Não substitui |
|---|---|---|
| `chromium-desktop` (1280×800) | Chromium em janela de computador | Chrome e Edge reais |
| `chromium-android-pixel7` | Chromium emulando o Pixel 7 (viewport, toque, user agent) | Chrome no Android real |
| `chromium-reflow-320` | Chromium a 320 px de largura | Zoom real de 400% |

Nenhuma delas é Safari. Compatibilidade com Safari e Edge **não** é declarada.

## Primeira rodada (antes das correções)

Specs: essential-flows, axe, tasks, processes, calendar, notifications, profiles, permissions, board, new-task, new-expedition (148 testes por combinação).

| Combinação | Passou | Falhou ou estourou o tempo |
|---|---|---|
| chromium-desktop | 148 | 0 |
| chromium-android-pixel7 | 91 | 57 |
| chromium-reflow-320 | 93 | 55 |

## Defeitos reais encontrados (axe WCAG 2.2 AA, janela estreita)

1. `button-name`, crítico: o botão "Buscar ou ir para…" (`.command-trigger`) ficava sem nome acessível a até 760 px, porque o texto era escondido com `display: none`. **Corrigido:** o texto passa a ficar só invisível (padrão visualmente oculto), e o botão mantém o nome.
2. `label-content-name-mismatch`, sério: o link do logotipo no cabeçalho (`.brand-lockup`) tinha `aria-label="Fokus Law, início"` enquanto o texto visível é "fokus LAW". **Corrigido:** sem `aria-label`; o nome vem do texto visível mais ", início" visualmente oculto.

Depois das correções, o axe passa nos 44 casos do `axe.spec.ts` (telas em tema claro e escuro) em desktop, Pixel 7 e 320 px.

## Falhas restantes só em janela estreita (não são defeito confirmado)

São testes escritos para o desktop, que procuram o trilho de módulos (`Navegação principal`), o arrastar com mouse do quadro ou o filtro de menu que não existe em janela estreita; ou estouram os 30 s no emulador. **Precisam de conferência manual no aparelho**, que decide se há defeito:

- `board.spec.ts`: mover cartão arrastando e recusa do servidor (arrastar com toque; o protocolo exige o "Mover para" por teclado e menu, que passa no desktop).
- `calendar.spec.ts` e `processes.spec.ts`: alguns testes longos estouram o tempo no emulador.
- `profiles.spec.ts`: procura os links "Gestão…" na navegação lateral, que em janela estreita fica no menu.
- `navigation-refinement.spec.ts` e `legacy-pages.spec.ts`: trilho e barras do host legado.
- `tasks.spec.ts` ("indicações aguardando confirmação"): a caixa de seleção não mudou de estado ao clicar na janela estreita.

## Pendente (quem executa: Jorge, nos aparelhos)

Chrome e Edge no computador, Chrome no Android, Safari no iPhone, zoom real, teclado, leitor de tela, login com MFA, saída e retorno do OIDC, cookies de primeira parte no iframe. Preencher o modelo da seção 3 do protocolo por combinação, usando o roteiro curto.
