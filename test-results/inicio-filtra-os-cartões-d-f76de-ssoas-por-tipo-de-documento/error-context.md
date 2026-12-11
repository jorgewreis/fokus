# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: inicio.spec.ts >> filtra os cartões de Processos por situação e classe e os de Pessoas por tipo de documento
- Location: apps/law-web/e2e/inicio.spec.ts:200:1

# Error details

```
TypeError: Cannot read properties of undefined (reading 'cards')
```

# Page snapshot

```yaml
- generic [ref=e1]:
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
            - listitem [ref=e21]:
              - link "Gestão de Pessoas" [ref=e22] [cursor=pointer]:
                - /url: /pessoas
                - generic [aria-hidden] [ref=e23]: C
            - listitem [ref=e24]:
              - link "Antigo" [ref=e25] [cursor=pointer]:
                - /url: /legado/cartasexpedidas
                - generic [aria-hidden] [ref=e26]: A
          - list [ref=e27]:
            - listitem [ref=e28]:
              - link "Gestão do Sistema" [ref=e29] [cursor=pointer]:
                - /url: /sistema/usuarios
                - generic [aria-hidden] [ref=e30]: S
        - navigation "Navegação principal" [ref=e31]:
          - generic [ref=e32]:
            - paragraph [ref=e33]: Início
            - list [ref=e34]:
              - listitem [ref=e35]:
                - link "Painel geral" [ref=e36] [cursor=pointer]:
                  - /url: /
      - generic [ref=e37]:
        - banner [ref=e38]:
          - group "Contexto da unidade" [ref=e39]:
            - generic [ref=e40]: UNIDADE ATIVA
            - strong [ref=e41]: Unidade Sintética
          - group "Sua sessão" [ref=e42]:
            - button "Menu da sua conta" [ref=e44] [cursor=pointer]:
              - generic [aria-hidden] [ref=e45]: CS
              - generic [ref=e46]:
                - strong [ref=e47]: Chefia Sintética
                - generic [ref=e48]: Chefia
        - main [ref=e50]:
          - generic [ref=e51]:
            - generic [ref=e53]:
              - heading "Painel geral" [level=1] [ref=e54]
              - paragraph [ref=e55]: Unidade Sintética
            - button "Adicionar cartão" [ref=e58] [cursor=pointer]
            - generic [ref=e60]:
              - article [ref=e62]:
                - generic [ref=e63]:
                  - generic [ref=e64]:
                    - generic [ref=e65]: Processos
                    - generic [ref=e66]:
                      - button "Filtrar o cartão Processos cadastrados" [expanded] [active] [ref=e67] [cursor=pointer]
                      - button "Renomear o cartão Processos cadastrados" [ref=e70] [cursor=pointer]: ✎
                      - button "Remover o cartão Processos cadastrados" [ref=e71] [cursor=pointer]: ×
                  - heading "Processos cadastrados" [level=2] [ref=e72]
                  - paragraph [ref=e73]: Na unidade
                - generic [ref=e76]:
                  - paragraph [ref=e77]:
                    - generic [ref=e78]: "20"
                    - generic [ref=e79]: +12 no mês
                  - paragraph [ref=e80]:
                    - generic [ref=e81]: Filtrado
                    - 'generic "Situação: Suspenso" [ref=e82]'
              - article [ref=e85]:
                - generic [ref=e86]:
                  - generic [ref=e87]:
                    - generic [ref=e88]: Pessoas
                    - generic [ref=e89]:
                      - button "Filtrar o cartão Pessoas cadastradas" [ref=e90] [cursor=pointer]
                      - button "Renomear o cartão Pessoas cadastradas" [ref=e93] [cursor=pointer]: ✎
                      - button "Remover o cartão Pessoas cadastradas" [ref=e94] [cursor=pointer]: ×
                  - heading "Pessoas cadastradas" [level=2] [ref=e95]
                  - paragraph [ref=e96]: Na unidade
                - generic [ref=e99]:
                  - paragraph [ref=e100]:
                    - generic [ref=e101]: "4"
                    - generic [ref=e102]: na unidade
                  - paragraph [ref=e103]:
                    - generic [ref=e104]: Contatos e partes
        - contentinfo [ref=e106]:
          - generic [ref=e108]: Ambiente piloto · Instância isolada
          - generic [ref=e109]:
            - link "Icons by Streamline" [ref=e110] [cursor=pointer]:
              - /url: https://www.streamlinehq.com
            - text: ·
            - link "CC BY 4.0" [ref=e111] [cursor=pointer]:
              - /url: https://creativecommons.org/licenses/by/4.0/
  - alert [ref=e112]
  - dialog "Filtro do cartão Processos cadastrados" [ref=e113]:
    - generic [ref=e114]:
      - generic [ref=e115]: Situação
      - combobox "Situação" [ref=e116]:
        - option "Todos"
        - option "Em andamento"
        - option "Suspenso" [selected]
    - generic [ref=e117]:
      - generic [ref=e118]: Classe
      - combobox "Classe" [ref=e119]:
        - option "Todos" [selected]
        - option "Ação penal"
    - generic [ref=e120]:
      - button "Limpar filtro" [ref=e121] [cursor=pointer]
      - button "Fechar" [ref=e122] [cursor=pointer]
```

# Test source

```ts
  122 | 
  123 | test('a trava marcada pela chefia só impede a remoção depois de salva', async ({ page }) => {
  124 |   await page.setViewportSize({ width: 1280, height: 900 });
  125 |   await mockApi(page, { ...withReplies(stored), [SETTINGS]: { status: 200, body: { locked: ['exp.overdue'], canManage: true } } });
  126 |   await page.goto('/');
  127 |   // Destravar na tela ainda não salvou nada: a API seguiria recusando a remoção.
  128 |   await page.getByRole('button', { name: 'Destravar o cartão Vencidas' }).click({ force: true });
  129 |   await expect(page.getByRole('button', { name: 'Remover o cartão Vencidas' })).toHaveCount(0);
  130 | });
  131 | 
  132 | test('filtra o número de um cartão de Expedições por tipo e prioridade, mostra o selo e guarda o filtro', async ({ page }) => {
  133 |   await page.setViewportSize({ width: 1280, height: 900 });
  134 |   const replies: Replies = {
  135 |     ...withReplies(stored),
  136 |     'GET /workspaces/space/tasks': (url) => ({ status: 200, body: { ...list, total: url.searchParams.get('priority') === 'high' ? 2 : 5, quickCounts: { ...list.quickCounts, overdue: 5 } } }),
  137 |   };
  138 |   const calls = await mockApi(page, replies);
  139 |   await page.goto('/');
  140 |   const card = page.locator('[data-card="exp.overdue"]');
  141 |   await expect(card.getByText('Filtrado')).toHaveCount(0);
  142 |   await page.getByRole('button', { name: 'Filtrar o cartão Vencidas' }).click({ force: true });
  143 |   const panel = page.getByRole('dialog', { name: 'Filtro do cartão Vencidas' });
  144 |   await panel.getByLabel('Prioridade').selectOption('high');
  145 |   await panel.getByLabel('Tipo').selectOption('task');
  146 |   await expect(card.getByText('Filtrado')).toBeVisible();
  147 |   await expect(card.getByText('Tipo: Tarefa · Prioridade: Alta')).toBeVisible();
  148 |   await expect(card.locator('.central-kpi__value')).toContainText('2');
  149 |   await expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/space/tasks' && call.query.includes('due=overdue') && call.query.includes('priority=high') && call.query.includes('type=task'))).toBe(true);
  150 |   await expect.poll(() => saved(calls).length).toBeGreaterThan(0);
  151 |   const last = saved(calls).at(-1)!.cards.find((item) => item.id === 'exp.overdue') as { filter?: unknown };
  152 |   expect(last.filter).toEqual({ type: 'task', priority: 'high' });
  153 | 
  154 |   await panel.getByRole('button', { name: 'Limpar filtro' }).click();
  155 |   await expect(card.getByText('Filtrado')).toHaveCount(0);
  156 |   await expect.poll(() => (saved(calls).at(-1)!.cards.find((item) => item.id === 'exp.overdue') as { filter?: unknown }).filter).toBeUndefined();
  157 | });
  158 | 
  159 | test('os cartões de lista e o de situação não têm botão de filtro', async ({ page }) => {
  160 |   await page.setViewportSize({ width: 1280, height: 900 });
  161 |   const layout = { version: 1, cards: [
  162 |     { id: 'exp.deadlines', x: 0, y: 0, w: 6, h: 4 },
  163 |     { id: 'proc.situations', x: 6, y: 0, w: 4, h: 4 },
  164 |     { id: 'proc.total', x: 0, y: 4, w: 3, h: 2 },
  165 |   ] };
  166 |   await mockApi(page, withReplies(layout));
  167 |   await page.goto('/');
  168 |   await expect(page.getByRole('heading', { name: 'Processos por situação', level: 2 })).toBeVisible();
  169 |   await expect(page.getByRole('button', { name: 'Filtrar o cartão Processos cadastrados' })).toHaveCount(1);
  170 |   await expect(page.getByRole('button', { name: 'Filtrar o cartão Processos por situação' })).toHaveCount(0);
  171 |   await expect(page.getByRole('button', { name: 'Filtrar o cartão Prazos dos últimos 15 dias' })).toHaveCount(0);
  172 | });
  173 | 
  174 | test('cartões de Sistema mostram os números de usuários e de alterações de acesso', async ({ page }) => {
  175 |   await page.setViewportSize({ width: 1280, height: 900 });
  176 |   const layout = { version: 1, cards: ['sis.members', 'sis.suspended', 'sis.withoutCpf', 'sis.profiles', 'sis.accessChanges']
  177 |     .map((id, index) => ({ id, x: (index % 4) * 3, y: Math.floor(index / 4) * 2, w: 3, h: 2 })) };
  178 |   await mockApi(page, {
  179 |     ...withReplies(layout),
  180 |     'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'profiles.read', 'audit.read'] } },
  181 |     'GET /authorization/summary': { status: 200, body: { members: 18, suspended: 2, withoutCpf: 3, profiles: 7, accessChanges: 11, generatedAt: '2026-12-10T12:00:00.000Z' } },
  182 |   });
  183 |   await page.goto('/');
  184 |   for (const [title, value] of [['Usuários ativos', '18'], ['Usuários suspensos', '2'], ['Usuários sem CPF vinculado', '3'], ['Perfis de acesso', '7'], ['Alterações de acesso', '11']] as const) {
  185 |     const card = page.locator('[data-card]').filter({ has: page.getByRole('heading', { name: title, level: 2 }) });
  186 |     await expect(card).toContainText(value);
  187 |     await expect(card).toContainText('Sistema');
  188 |   }
  189 | });
  190 | 
  191 | test('sem permissão de Sistema o painel não oferece nem consulta os cartões de Sistema', async ({ page }) => {
  192 |   await page.setViewportSize({ width: 1280, height: 900 });
  193 |   const calls = await mockApi(page, withReplies(stored));
  194 |   await page.goto('/');
  195 |   await page.getByRole('button', { name: 'Adicionar cartão' }).click();
  196 |   await expect(page.getByRole('button', { name: /Usuários ativos/ })).toHaveCount(0);
  197 |   expect(calls.some((call) => call.key === 'GET /authorization/summary')).toBe(false);
  198 | });
  199 | 
  200 | test('filtra os cartões de Processos por situação e classe e os de Pessoas por tipo de documento', async ({ page }) => {
  201 |   await page.setViewportSize({ width: 1280, height: 900 });
  202 |   const layout = { version: 1, cards: [
  203 |     { id: 'proc.total', x: 0, y: 0, w: 3, h: 2 },
  204 |     { id: 'pes.total', x: 3, y: 0, w: 3, h: 2 },
  205 |   ] };
  206 |   const summary = { total: 640, withNews: 3, noSituation: 1, restricted: 2, recent: 12, situations: [{ label: 'Em andamento', value: 500 }, { label: 'Suspenso', value: 20 }, { label: null, value: 1 }], classes: [{ label: 'Ação penal', value: 600 }], generatedAt: '2026-12-10T12:00:00.000Z' };
  207 |   const calls = await mockApi(page, {
  208 |     ...withReplies(layout),
  209 |     'GET /processes/summary': (url) => ({ status: 200, body: url.searchParams.get('situation') ? { ...summary, total: 20 } : summary }),
  210 |     'GET /people/summary': (url) => ({ status: 200, body: { total: url.searchParams.get('document') ? 2 : 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' } }),
  211 |   });
  212 |   await page.goto('/');
  213 |   const proc = page.locator('[data-card="proc.total"]');
  214 |   await expect(proc.locator('.central-kpi__value')).toContainText('640');
  215 |   await page.getByRole('button', { name: 'Filtrar o cartão Processos cadastrados' }).click({ force: true });
  216 |   const panel = page.getByRole('dialog', { name: 'Filtro do cartão Processos cadastrados' });
  217 |   await expect(panel.getByLabel('Situação').locator('option')).toHaveText(['Todos', 'Em andamento', 'Suspenso']);
  218 |   await panel.getByLabel('Situação').selectOption('Suspenso');
  219 |   await expect(proc.getByText('Situação: Suspenso')).toBeVisible();
  220 |   await expect(proc.locator('.central-kpi__value')).toContainText('20');
  221 |   await expect.poll(() => calls.some((call) => call.key === 'GET /processes/summary' && call.query.includes('situation=Suspenso'))).toBe(true);
> 222 |   await expect.poll(() => (saved(calls).at(-1)!.cards.find((item) => item.id === 'proc.total') as { filter?: unknown }).filter).toEqual({ situation: 'Suspenso' });
      |                                               ^ TypeError: Cannot read properties of undefined (reading 'cards')
  223 | 
  224 |   await page.getByRole('button', { name: 'Filtrar o cartão Pessoas cadastradas' }).click({ force: true });
  225 |   await page.getByRole('dialog', { name: 'Filtro do cartão Pessoas cadastradas' }).getByLabel('Documento').selectOption('cpf');
  226 |   const pes = page.locator('[data-card="pes.total"]');
  227 |   await expect(pes.getByText('Documento: CPF')).toBeVisible();
  228 |   await expect(pes.locator('.central-kpi__value')).toContainText('2');
  229 | });
  230 | 
```