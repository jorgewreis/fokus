# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: navigation-refinement.spec.ts >> the module rail opens each module panel by keyboard and marks the current page
- Location: apps/law-web/e2e/navigation-refinement.spec.ts:56:1

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator: getByRole('navigation', { name: 'Módulos' }).getByRole('link')
Timeout: 5000ms
- Expected  - 1
+ Received  + 0

  Array [
    "",
    "",
    "E",
    "P",
-   "A",
    "S",
  ]

Call log:
  - Expect "toHaveText" getByRole('navigation', { name: 'Módulos' }).getByRole('link') with timeout 5000ms
  - waiting for getByRole('navigation', { name: 'Módulos' }).getByRole('link')
    14 × locator resolved to 5 elements

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e2]:
    - link "Pular para o conteúdo" [ref=e3] [cursor=pointer]:
      - /url: "#main-content"
    - generic [ref=e4]:
      - complementary "Área de navegação" [ref=e5]:
        - navigation "Módulos" [ref=e6]:
          - link "Fokus Law, início" [ref=e7] [cursor=pointer]:
            - /url: /
          - list [ref=e8]:
            - listitem [ref=e9]:
              - link "Início" [ref=e10] [cursor=pointer]:
                - /url: /
            - listitem [ref=e15]:
              - link "Gestão de Expedições" [ref=e16] [cursor=pointer]:
                - /url: /expedicoes
                - generic [aria-hidden] [ref=e17]: E
            - listitem [ref=e18]:
              - link "Gestão de Processos" [ref=e19] [cursor=pointer]:
                - /url: /processos
                - generic [aria-hidden] [ref=e20]: P
          - list [ref=e21]:
            - listitem [ref=e22]:
              - link "Gestão do Sistema" [ref=e23] [cursor=pointer]:
                - /url: /sistema/agenda
                - generic [aria-hidden] [ref=e24]: S
        - navigation "Navegação principal" [ref=e25]:
          - generic [ref=e26]:
            - paragraph [ref=e27]: Gestão de Expedições
            - list [ref=e28]:
              - listitem [ref=e29]:
                - link "Painel" [ref=e30] [cursor=pointer]:
                  - /url: /expedicoes
              - listitem [ref=e31]:
                - link "Tarefas e expedições" [ref=e32] [cursor=pointer]:
                  - /url: /expedicoes/tarefas
              - listitem [ref=e33]:
                - link "Quadro" [ref=e34] [cursor=pointer]:
                  - /url: /expedicoes/tarefas?visao=quadro
              - listitem [ref=e35]:
                - link "Calendário" [ref=e36] [cursor=pointer]:
                  - /url: /expedicoes/tarefas?visao=calendario
              - listitem [ref=e37]:
                - link "Relatórios" [ref=e38] [cursor=pointer]:
                  - /url: /expedicoes/relatorios
      - generic [ref=e39]:
        - banner [ref=e40]:
          - group "Contexto da unidade" [ref=e41]:
            - generic [ref=e42]: UNIDADE ATIVA
            - strong [ref=e43]: Unidade Sintética
          - group "Sua sessão" [ref=e44]:
            - button "Menu da sua conta" [ref=e46] [cursor=pointer]:
              - generic [aria-hidden] [ref=e47]: CS
              - generic [ref=e48]:
                - strong [ref=e49]: Chefia Sintética
                - generic [ref=e50]: Chefia
        - main [ref=e52]:
          - generic [ref=e53]:
            - generic [ref=e54]:
              - heading "Gestão de Expedições" [level=1] [ref=e55]
              - paragraph [ref=e56]: Unidade Sintética
            - generic [ref=e57]:
              - group "Visão da lista" [ref=e58]:
                - button "Tarefas" [pressed] [ref=e59] [cursor=pointer]
                - button "Quadro" [ref=e60] [cursor=pointer]
                - button "Calendário" [ref=e61] [cursor=pointer]
                - button "Expedições" [ref=e62] [cursor=pointer]
                - button "Assinaturas" [ref=e63] [cursor=pointer]
                - button "Avisos" [ref=e64] [cursor=pointer]
              - region "Resumo das expedições" [ref=e65]:
                - generic [ref=e66]:
                  - article [ref=e67]:
                    - generic [ref=e68]: Expedições
                    - strong [ref=e69]:
                      - generic [ref=e70]: "2"
                    - generic [ref=e71]: 1 com tarefa vencida
                  - article [ref=e72]:
                    - generic [ref=e73]: Tarefas na consulta
                    - strong [ref=e74]:
                      - generic [ref=e75]: "3"
                    - generic [ref=e76]: avulsas e de expedição
                  - article [ref=e77]:
                    - generic [ref=e78]: Vencidas
                    - strong [ref=e79]:
                      - generic [ref=e80]: "1"
                    - generic [ref=e81]: 33% das tarefas
                  - article [ref=e82]:
                    - generic [ref=e83]: Vencendo hoje
                    - strong [ref=e84]:
                      - generic [ref=e85]: "0"
                    - generic [ref=e86]: prazo termina hoje
                - note [ref=e87]:
                  - strong [ref=e88]: "Insight:"
                  - text: 1 de 2 expedições têm tarefa vencida. 1 tarefa está vencida e 0 vencem hoje.
                - generic [ref=e89]:
                  - article [ref=e90]:
                    - generic [ref=e92]:
                      - heading "Andamento por expedição" [level=2] [ref=e93]
                      - paragraph [ref=e94]: Tarefas concluídas em cada expedição
                    - list [ref=e95]:
                      - listitem [ref=e96]:
                        - generic [ref=e97]: Ofício sintético
                        - generic [ref=e100]: 33%
                      - listitem [ref=e101]:
                        - generic [ref=e102]: Carta sintética
                        - generic [ref=e105]: 75%
                  - article [ref=e106]:
                    - generic [ref=e108]:
                      - heading "Situação dos prazos" [level=2] [ref=e109]
                      - paragraph [ref=e110]: Sobre 3 tarefas desta consulta
                    - generic [ref=e111]:
                      - img "33% das tarefas vencidas" [ref=e112]
                      - strong [aria-hidden] [ref=e116]: 33%
                      - list [ref=e117]:
                        - listitem [ref=e118]:
                          - text: Vencidas
                          - generic [ref=e120]: "1"
                        - listitem [ref=e121]:
                          - text: Vencem hoje
                          - generic [ref=e123]: "0"
                        - listitem [ref=e124]:
                          - text: No prazo
                          - generic [ref=e126]: "2"
              - group [ref=e127]:
                - generic [ref=e128]:
                  - searchbox "Buscar por número CNJ, título ou responsável" [ref=e129]
                  - button "Filtros" [ref=e131] [cursor=pointer]
                  - button "Display" [ref=e134] [cursor=pointer]
                - group [ref=e136]:
                  - region "Lista de tarefas por expedição; role horizontalmente para ver as colunas" [ref=e137]:
                    - table "Tarefas por expedição" [ref=e138]:
                      - rowgroup [ref=e139]:
                        - row [ref=e140]:
                          - columnheader "Selecionar todas desta página" [ref=e141]:
                            - generic [ref=e142]:
                              - checkbox "Selecionar todas desta página" [ref=e143]
                              - generic: Selecionar todas desta página
                          - columnheader "Processo (CNJ)" [ref=e145]
                          - columnheader "Tipo" [ref=e146]
                          - columnheader "Título" [ref=e147]
                          - columnheader "Etapa" [ref=e148]
                          - columnheader "Responsável" [ref=e149]
                          - columnheader "Prazo" [ref=e150]
                          - columnheader "Prioridades" [ref=e151]
                      - rowgroup [ref=e152]:
                        - row [ref=e153]:
                          - columnheader "Tarefas avulsas 1 tarefa nenhuma vencida" [ref=e154]:
                            - generic [ref=e155]:
                              - button "Tarefas avulsas" [expanded] [ref=e156] [cursor=pointer]
                              - generic [ref=e158]: 1 tarefa
                              - generic [ref=e159]: nenhuma vencida
                        - row [ref=e160]:
                          - cell "Selecionar Certidão avulsa" [ref=e161]:
                            - generic [ref=e162]:
                              - checkbox "Selecionar Certidão avulsa" [ref=e163]
                              - generic: Selecionar Certidão avulsa
                          - cell "0000001-00.2026.8.05.0001" [ref=e165]
                          - cell "Tarefa" [ref=e167]
                          - cell [ref=e168]:
                            - text: Certidão avulsa
                            - button "Ações de Certidão avulsa" [ref=e171] [cursor=pointer]
                          - cell "Aberta" [ref=e173]
                          - cell "Sem responsável" [ref=e175]
                          - cell "Sem prazo" [ref=e178]
                          - cell [ref=e181]
                      - rowgroup [ref=e182]:
                        - row [ref=e183]:
                          - columnheader "Expedição · Ofício sintético · criada em 20/11/2026 1 tarefa 1 vencida 33 Ações da expedição Ofício sintético" [ref=e184]:
                            - generic [ref=e185]:
                              - button "Expedição · Ofício sintético · criada em 20/11/2026" [expanded] [ref=e186] [cursor=pointer]
                              - generic [ref=e188]: 1 tarefa
                              - generic [ref=e189]: 1 vencida
                              - generic [ref=e190]:
                                - progressbar "Progresso de Expedição · Ofício sintético · criada em 20/11/2026" [ref=e191]
                                - generic [aria-hidden] [ref=e192]: 33%
                              - button "Ações da expedição Ofício sintético" [ref=e193] [cursor=pointer]
                        - row [ref=e195]:
                          - cell "Selecionar Enviar intimação" [ref=e196]:
                            - generic [ref=e197]:
                              - checkbox "Selecionar Enviar intimação" [ref=e198]
                              - generic: Selecionar Enviar intimação
                          - cell [ref=e200]:
                            - generic [ref=e201]:
                              - text: 0000001-00.2026.8.05.0001
                              - img "Processo sigiloso" [ref=e202]
                          - cell "Tarefa" [ref=e204]
                          - cell [ref=e205]:
                            - text: Enviar intimação
                            - button "Ações de Enviar intimação" [ref=e208] [cursor=pointer]
                          - cell "Aberta" [ref=e210]
                          - cell "Servidora Sintética Aguardando confirmação" [ref=e212]:
                            - generic [ref=e213]:
                              - generic [ref=e214]: Servidora Sintética
                              - generic [ref=e215]: Aguardando confirmação
                          - cell "Vencida há 3 dias" [ref=e216]
                          - cell "Idoso" [ref=e219]
                      - rowgroup [ref=e222]:
                        - row [ref=e223]:
                          - columnheader "Expedição · Carta sintética · criada em 18/11/2026 1 tarefa nenhuma vencida 75 Ações da expedição Carta sintética" [ref=e224]:
                            - generic [ref=e225]:
                              - button "Expedição · Carta sintética · criada em 18/11/2026" [ref=e226] [cursor=pointer]
                              - generic [ref=e228]: 1 tarefa
                              - generic [ref=e229]: nenhuma vencida
                              - generic [ref=e230]:
                                - progressbar "Progresso de Expedição · Carta sintética · criada em 18/11/2026" [ref=e231]
                                - generic [aria-hidden] [ref=e232]: 75%
                              - button "Ações da expedição Carta sintética" [ref=e233] [cursor=pointer]
                - status [ref=e235]
              - generic [ref=e236]:
                - generic [ref=e237]: Exibindo 3 de 3 tarefas · 25 por página
                - navigation "Paginação" [ref=e238]:
                  - button "Anterior" [disabled] [ref=e239]
                  - generic [ref=e241]: Página 1 de 1
                  - button "Próxima" [disabled] [ref=e242]
        - contentinfo [ref=e244]:
          - generic [ref=e246]: Ambiente piloto · Instância isolada
          - generic [ref=e247]:
            - link "Icons by Streamline" [ref=e248] [cursor=pointer]:
              - /url: https://www.streamlinehq.com
            - text: ·
            - link "CC BY 4.0" [ref=e249] [cursor=pointer]:
              - /url: https://creativecommons.org/licenses/by/4.0/
  - alert [ref=e250]
```

# Test source

```ts
  1   | import { expect, test } from '@playwright/test';
  2   | import { authorization, mockApi, preferences, signedIn, type Replies } from './support';
  3   | 
  4   | const dockReplies: Replies = {
  5   |   ...signedIn,
  6   |   'GET /auth/authorization': {
  7   |     status: 200,
  8   |     body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] },
  9   |   },
  10  |   'GET /me/view-preferences/central': {
  11  |     status: 200,
  12  |     body: {
  13  |       version: 2,
  14  |       widgets: [
  15  |         { id: 'mine', visible: true, x: 0, y: 0, w: 3, h: 2 },
  16  |         { id: 'overdue', visible: true, x: 3, y: 0, w: 3, h: 2 },
  17  |         { id: 'dueToday', visible: true, x: 6, y: 0, w: 3, h: 2 },
  18  |         { id: 'pendingConfirmation', visible: true, x: 9, y: 0, w: 3, h: 2 },
  19  |         { id: 'deadlines', visible: true, x: 0, y: 2, w: 8, h: 6 },
  20  |         { id: 'pendencies', visible: true, x: 8, y: 2, w: 4, h: 4 },
  21  |         { id: 'expeditions', visible: true, x: 8, y: 6, w: 4, h: 2 },
  22  |       ],
  23  |     },
  24  |   },
  25  |   'PUT /me/view-preferences/central': { status: 204 },
  26  |   'GET /processes': { status: 200, body: { processes: [] } },
  27  |   'GET /workspaces/space/analytics/report': {
  28  |     status: 200,
  29  |     body: {
  30  |       dimension: 'stage',
  31  |       period: { createdFrom: null, createdTo: null },
  32  |       generatedAt: '2026-12-08T12:00:00.000Z',
  33  |       dueSoonDays: 3,
  34  |       minimumGroupSize: 3,
  35  |       totals: null,
  36  |       groups: [],
  37  |     },
  38  |   },
  39  |   'GET /me/view-preferences/analytics': {
  40  |     status: 200,
  41  |     body: {
  42  |       dimension: 'stage',
  43  |       widgets: [
  44  |         { id: 'indicators', visible: true },
  45  |         { id: 'breakdown', visible: true },
  46  |         { id: 'share', visible: true },
  47  |         { id: 'trend', visible: true },
  48  |         { id: 'table', visible: true },
  49  |       ],
  50  |     },
  51  |   },
  52  |   'PUT /me/view-preferences/analytics': { status: 204 },
  53  | };
  54  | 
  55  | 
  56  | test('the module rail opens each module panel by keyboard and marks the current page', async ({ page }) => {
  57  |   await mockApi(page, dockReplies);
  58  |   await page.goto('/tasks');
  59  |   await expect(page).toHaveURL(/\/expedicoes\/tarefas$/);
  60  |   await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  61  |   const rail = page.getByRole('navigation', { name: 'Módulos' });
> 62  |   await expect(rail.getByRole('link')).toHaveText(['', '', 'E', 'P', 'A', 'S']);
      |                                        ^ Error: expect(locator).toHaveText(expected) failed
  63  |   const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  64  |   await expect(nav).toContainText('Gestão de Expedições');
  65  |   await expect(nav.getByRole('link', { name: 'Tarefas e expedições' })).toHaveAttribute('aria-current', 'page');
  66  |   await expect(nav.getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current', 'page');
  67  | 
  68  |   await rail.getByRole('link', { name: 'Gestão de Processos' }).focus();
  69  |   await page.keyboard.press('Enter');
  70  |   await expect(page).toHaveURL(/\/processos$/);
  71  |   await expect(nav).toContainText('Gestão de Processos');
  72  |   await expect(nav.getByRole('link', { name: 'Painel' })).toHaveAttribute('aria-current', 'page');
  73  |   await expect(rail.getByRole('link', { name: 'Gestão de Processos' })).toHaveAttribute('aria-current', 'true');
  74  | });
  75  | 
  76  | test('old addresses move permanently to the module routes and keep the query', async ({ page }) => {
  77  |   await mockApi(page, dockReplies);
  78  |   for (const [from, to] of [['/central', '/expedicoes'], ['/analytics', '/expedicoes/relatorios'], ['/processes?cnj=1', '/processos/lista?cnj=1'], ['/settings/permissions', '/sistema/usuarios'], ['/audit', '/sistema/auditoria']] as const) {
  79  |     const response = await page.request.get(from, { maxRedirects: 0 });
  80  |     expect(response.status()).toBe(308);
  81  |     expect(response.headers().location).toBe(to);
  82  |   }
  83  |   // Gestão do Sistema não tem Painel (REI-712): o endereço do módulo leva a Usuários, sem ser permanente.
  84  |   const moduleRoute = await page.request.get('/sistema', { maxRedirects: 0 });
  85  |   expect(moduleRoute.status()).toBe(307);
  86  |   expect(moduleRoute.headers().location).toBe('/sistema/usuarios');
  87  | });
  88  | 
  89  | test('the bottom shortcut bar is absent on every screen', async ({ page }) => {
  90  |   await mockApi(page, dockReplies);
  91  |   for (const path of ['/tasks', '/central']) {
  92  |     await page.goto(path);
  93  |     await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  94  |     await expect(page.getByRole('navigation', { name: 'Atalhos de navegação' })).toHaveCount(0);
  95  |   }
  96  | });
  97  | 
  98  | test('mobile menu closes on Escape, returns focus and does not overflow the viewport', async ({ page }) => {
  99  |   await page.setViewportSize({ width: 375, height: 800 });
  100 |   await mockApi(page, signedIn);
  101 |   await page.goto('/tasks');
  102 |   const open = page.getByRole('button', { name: 'Abrir menu de navegação' });
  103 |   await open.click();
  104 |   const dialog = page.getByRole('dialog', { name: 'Navegação' });
  105 |   await expect(dialog).toBeVisible();
  106 |   await expect(dialog.getByRole('button', { name: 'Fechar' })).toBeFocused();
  107 |   await page.keyboard.press('Escape');
  108 |   await expect(dialog).not.toBeVisible();
  109 |   await expect(open).toBeFocused();
  110 |   expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  111 | });
  112 | 
  113 | for (const theme of ['light'] as const) {
  114 |   test(`module rail and menu text contrast on the ${theme} theme`, async ({ page }) => {
  115 |     await mockApi(page, { ...signedIn, 'GET /me/view-preferences/tasks': { status: 200, body: { ...preferences, theme } } });
  116 |     await page.goto('/tasks');
  117 |     await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
  118 | 
  119 |     function ratio(foreground: string, background: string): number {
  120 |       const rgb = (value: string) => {
  121 |         const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
  122 |         if (parts.length < 3 || (parts.length > 3 && parts[3] !== 1)) throw new Error(`Expected opaque RGB color: ${value}`);
  123 |         return parts.slice(0, 3);
  124 |       };
  125 |       const luminance = (color: number[]) => color.map((value) => {
  126 |         const channel = value / 255;
  127 |         return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  128 |       }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
  129 |       const [a, b] = [luminance(rgb(foreground)), luminance(rgb(background))];
  130 |       return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  131 |     }
  132 | 
  133 |     // The module circles keep their dark letter readable on each module color.
  134 |     const circles = await page.locator('.module-rail__module:not(.module-rail__module--home)').evaluateAll((links) => links.map((link) => [getComputedStyle(link).color, getComputedStyle(link).backgroundColor]));
  135 |     expect(circles.length).toBeGreaterThanOrEqual(2);
  136 |     circles.forEach(([fg, bg]) => expect(ratio(fg!, bg!)).toBeGreaterThanOrEqual(4.5));
  137 |     // A casa do Início não tem círculo: o traço claro precisa ler bem sobre o roxo do trilho.
  138 |     const home = await page.locator('.module-rail__module--home').evaluate((link) => getComputedStyle(link).color);
  139 |     expect(ratio(home, 'rgb(43, 21, 68)')).toBeGreaterThanOrEqual(4.5);
  140 | 
  141 |     await page.setViewportSize({ width: 375, height: 800 });
  142 |     await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  143 |     const mobile = await page.locator('.module-mobile__section').evaluateAll((sections) => sections.flatMap((section) => {
  144 |       const background = getComputedStyle(section).backgroundColor;
  145 |       return [...section.querySelectorAll('.module-panel__link, .module-panel__caption, .module-panel__title')].map((item) => [getComputedStyle(item).color, background]);
  146 |     }));
  147 |     expect(mobile.length).toBeGreaterThan(4);
  148 |     mobile.forEach(([fg, bg]) => expect(ratio(fg!, bg!)).toBeGreaterThanOrEqual(4.5));
  149 |   });
  150 | }
  151 | 
  152 | 
  153 | test('embedded mobile navigation remains vertical and clear of the host header', async ({ page }) => {
  154 |   await page.setViewportSize({ width: 390, height: 844 });
  155 |   await mockApi(page, {
  156 |     ...signedIn,
  157 |     'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'audit.read'] } },
  158 |   });
  159 |   await page.route('http://127.0.0.1:3400/__host-fixture', (route) => route.fulfill({
  160 |     status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="pt-BR"><body style="margin:0">
  161 |       <div data-testid="host-bar" style="position:fixed;z-index:10;top:8px;left:8px;right:8px;height:56px;background:#222">Barra do site</div>
  162 |       <iframe title="Piloto sintético" referrerpolicy="no-referrer" src="http://127.0.0.1:3400/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>
```