import { expect, test, type Page } from '@playwright/test';
import { authorization, emptyList, list, mockApi, mockLogin, preferences, rows, signedIn } from './support';

const group = (page: Page, name: RegExp) => page.getByRole('button', { name });
// The title cell also holds the button that explains the position.
const titleCell = (page: Page, title: string) => page.getByRole('cell', { name: new RegExp(`^${title}`) });

test('groups the tasks and opens only the groups that need attention', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/tasks');

  await expect(group(page, /Tarefas avulsas/)).toHaveAttribute('aria-expanded', 'true');
  await expect(group(page, /Ofício sintético · criada em 20\/11\/2026/)).toHaveAttribute('aria-expanded', 'true');
  await expect(group(page, /Expedição · Carta sintética/)).toHaveAttribute('aria-expanded', 'false');
  await expect(titleCell(page, 'Preparar mandado')).toBeHidden();
  const lock = page.getByRole('img', { name: 'Sigilo 1 · Segredo de justiça', exact: true });
  await expect(lock).toBeVisible();
  await expect(lock).toHaveAttribute('data-tip', 'Sigilo 1 · Segredo de justiça');
  await lock.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Sigilo 1 · Segredo de justiça');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.getByText('Vencida há 3 dias')).toBeVisible();
  await expect(page.getByText('Idoso')).toBeVisible();
  await expect(page.getByText('Exibindo 3 de 3 tarefas · 25 por página')).toBeVisible();

  await group(page, /Expedição · Carta sintética/).focus();
  await page.keyboard.press('Enter');
  await expect(titleCell(page, 'Preparar mandado')).toBeVisible();
});

test('summarises the expedition list with indicators, insight and charts', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/tasks');

  const summary = page.getByRole('region', { name: 'Resumo das expedições' });
  await expect(summary.locator('.ov-kpi').filter({ hasText: 'Expedições' })).toContainText('2');
  await expect(summary.locator('.ov-kpi').filter({ hasText: 'Expedições' })).toContainText('1 com tarefa vencida');
  await expect(summary.locator('.ov-kpi').filter({ hasText: 'Tarefas na consulta' })).toContainText('3');
  await expect(summary.locator('.ov-kpi').filter({ hasText: 'Vencidas' })).toContainText('1');
  await expect(summary.locator('.ov-kpi').filter({ hasText: 'Vencendo hoje' })).toContainText('0');

  await expect(summary.getByRole('note')).toContainText(
    '1 tarefa vencida, em 1 expedição. Nenhuma vence hoje.',
  );
  await expect(summary.getByRole('heading', { name: 'Andamento por tipo de expedição' })).toBeVisible();
  await expect(summary.getByText('Ofício sintético')).toBeVisible();
  await expect(summary.getByText('Carta sintética')).toBeVisible();
  await expect(summary.getByRole('heading', { name: 'Situação dos prazos' })).toBeVisible();
  await expect(summary.getByRole('img', { name: '67% das tarefas no prazo' })).toBeVisible();
});

test('the task legend reflows at 320px and the list needs no sideways scroll (REI-825)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await mockApi(page, signedIn);
  await page.goto('/tasks');

  const chart = page.getByRole('article', { name: 'Situação dos prazos' });
  await expect(chart.getByRole('img', { name: '67% das tarefas no prazo' })).toBeVisible();
  await expect(chart.getByRole('listitem')).toHaveText(['Vencidas1', 'Vencem hoje0', 'No prazo2']);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const legend = await chart.getByRole('list').boundingBox();
  const donut = await chart.getByRole('img').boundingBox();
  expect(legend!.y).toBeGreaterThanOrEqual(donut!.y + donut!.height);
  expect(legend!.x + legend!.width).toBeLessThanOrEqual(320);
  const filter = page.getByRole('button', { name: 'Filtros', exact: true });
  await expect(filter).toBeEnabled();
  await expect.poll(() => page.locator('.task-table-scroll').evaluate((table) => table.scrollWidth > table.clientWidth)).toBe(false);
  await filter.press('Enter');
  await expect(filter).toHaveAttribute('aria-expanded', 'true');
});

test('shows the criteria behind the position of a task', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/tasks');

  await page.getByRole('button', { name: 'Ações de Enviar intimação' }).click();
  const why = page.getByRole('button', { name: 'Critérios da posição de Enviar intimação' });
  await expect(why).toHaveAttribute('aria-expanded', 'false');
  await why.focus();
  await page.keyboard.press('Enter');
  // O menu fecha depois da ação; os critérios ficam na linha.
  await expect(why).toBeHidden();
  await expect(page.getByText('1380 pontos na ordenação')).toBeVisible();
  await expect(page.getByText('Prazo vencido há 3 dias: 1030')).toBeVisible();
  await expect(page.getByText('Prioridades legais (soma 600, limitada ao teto 350): 350')).toBeVisible();
  await page.getByRole('button', { name: 'Ações de Enviar intimação' }).click();
  await page.getByRole('button', { name: 'Critérios da posição de Enviar intimação' }).click();
  await expect(page.getByText('1380 pontos na ordenação')).toBeHidden();
});

test('sends search, shortcuts and filters to the server', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/tasks');
  const asked = (part: string) => expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/space/tasks' && call.query.includes(part))).toBe(true);

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: /Vencidas 1/ }).click();
  await asked('due=overdue');
  await page.getByRole('button', { name: 'Minhas' }).click();
  await asked('mine=true');
  await page.getByRole('searchbox').fill('intimação');
  await asked('q=intima');
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await page.getByLabel('Prioridade').selectOption('high');
  await asked('priority=high');
});

test('applies the process filter from ?q= on first load', async ({ page }) => {
  const cnj = '0000001-59.2026.8.05.0001';
  const calls = await mockApi(page, signedIn);
  await page.goto(`/tasks?q=${encodeURIComponent(cnj)}`);
  await expect(page.getByRole('searchbox', { name: 'Buscar por número CNJ, título ou responsável' })).toHaveValue(cnj);
  await expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/space/tasks' && call.query.includes(`q=${encodeURIComponent(cnj)}`))).toBe(true);
});

test('tells apart an empty workspace and a search without matches', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': (url) => ({ status: 200, body: url.searchParams.get('mine') ? { ...emptyList, visibleTotal: 3 } : emptyList }),
  });
  await page.goto('/tasks');
  await expect(page.getByRole('status', { name: 'Nenhuma tarefa', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  const noMatch = page.getByRole('status', { name: 'Nenhuma tarefa corresponde à busca' });
  await expect(noMatch).toBeVisible();
  await noMatch.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByRole('status', { name: 'Nenhuma tarefa', exact: true })).toBeVisible();
});

test('shows no permission and a retry after a failure', async ({ page }) => {
  let status = 503;
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': () => (status === 200 ? { status, body: list } : { status, body: { error: 'x' } }) });
  await page.goto('/tasks');
  const failed = page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as tarefas' });
  await expect(failed).toBeVisible();
  await expect(failed.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();

  status = 200;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(titleCell(page, 'Certidão avulsa')).toBeVisible();

  status = 403;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert').filter({ hasText: 'Sem permissão para consultar tarefas' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(0);
  await expect(titleCell(page, 'Certidão avulsa')).toBeHidden();
});

test('does not ask for tasks without permission to read them', async ({ page }) => {
  const calls = await mockApi(page, { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, moduleEnabled: false } } });
  await page.goto('/tasks');

  await expect(page.getByRole('heading', { name: 'Sem permissão para consultar tarefas' })).toBeVisible();
  expect(calls.some((call) => call.key.startsWith('GET /workspaces'))).toBe(false);
});

test('goes to the login when the session ends while listing', async ({ page }) => {
  await mockLogin(page);
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 401, body: { error: 'unauthenticated' } } });
  await page.goto('/tasks');

  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('marks the rows that changed while the user was away', async ({ page }) => {
  let items = rows;
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': () => ({ status: 200, body: { ...list, items } }) });
  await page.goto('/tasks');
  await expect(titleCell(page, 'Certidão avulsa')).toBeVisible();
  await expect(page.getByText('Alterada', { exact: true })).toHaveCount(0);

  items = rows.map((item) => item.id === 'loose' ? { ...item, updatedAt: '2026-12-02T12:00:00.000Z' } : item);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  await expect(page.getByRole('row', { name: /Certidão avulsa/ })).toContainText('Alterada');
  await expect(page.getByText('Alterada', { exact: true })).toHaveCount(1);
});

test('assigns and moves the selected tasks one by one and reports failures', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'PATCH /work-items/loose/assignment': { status: 204 },
    'PATCH /work-items/late/assignment': { status: 403, body: { error: 'unit_policy_denied' } },
    'PATCH /workspaces/space/work-items/late/stage': { status: 204 },
  });
  await page.goto('/tasks');

  await page.getByRole('checkbox', { name: 'Selecionar Certidão avulsa' }).check({ force: true });
  await page.getByRole('checkbox', { name: 'Selecionar Enviar intimação' }).check({ force: true });
  const bar = page.getByRole('region', { name: 'Ações em lote' });
  await expect(bar).toContainText('2 selecionadas');
  await bar.getByLabel('Responsável pelas selecionadas').selectOption('server-synthetic');
  await bar.getByRole('button', { name: 'Atribuir responsável' }).click();

  await expect(page.getByText('1 de 2 tarefas atualizadas.')).toBeVisible();
  await expect(page.getByText('Enviar intimação: bloqueada pela política da unidade.')).toBeVisible();
  const first = calls.find((call) => call.key === 'PATCH /work-items/loose/assignment');
  expect(first?.csrf).toBe('csrf-synthetic');
  expect(first?.body).toEqual({ assigneeSubject: 'server-synthetic', confirm: false });

  await expect(bar).toContainText('1 selecionada');
  await bar.getByLabel('Nova etapa das selecionadas').selectOption('doing');
  await bar.getByRole('button', { name: 'Mover de etapa' }).click();
  await expect(page.getByText('1 de 1 tarefa atualizada.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/late/stage')?.body).toEqual({ stage: 'doing' });
});

test('hides and reorders columns by keyboard, keeps the essential ones and saves the choice', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/tasks');
  const headers = () => page.getByRole('table').locator('thead th').allInnerTexts();
  const saved = () => calls.filter((call) => call.key === 'PUT /me/view-preferences/tasks').at(-1)?.body as typeof preferences | undefined;

  await page.getByRole('button', { name: 'Exibir', exact: true }).click();
  const menu = page.getByRole('button', { name: 'Colunas' });
  await expect(menu).toBeEnabled();
  await menu.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('group', { name: 'Colunas visíveis e ordem' });
  await expect(panel.getByRole('checkbox', { name: 'Título (essencial)' })).toBeDisabled();
  await panel.getByRole('checkbox', { name: 'Tipo', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('columnheader', { name: 'Tipo' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Mover Título para antes' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await headers()).slice(1, 3).map((text) => text.trim())).toEqual(['Processo (CNJ)', 'Título']);

  await expect.poll(() => saved()?.columns.find((column) => column.id === 'type')?.visible).toBe(false);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(menu).toBeFocused();
});

test('applies the light theme over a saved dark one and lets the user switch the density', async ({ page }) => {
  const calls = await mockApi(page, { ...signedIn, 'GET /me/view-preferences/tasks': { status: 200, body: { ...preferences, theme: 'dark' } } });
  await page.goto('/tasks');
  await expect(page.locator('html')).toHaveAttribute('data-law-theme', 'light');

  await page.getByRole('button', { name: 'Exibir', exact: true }).click();
  await page.getByRole('button', { name: 'Densidade: compacta' }).click();
  await expect(page.getByRole('table')).toHaveClass(/task-table--comfortable/);
  await expect.poll(() => calls.filter((call) => call.key === 'PUT /me/view-preferences/tasks').at(-1)?.body).toMatchObject({ theme: 'light', density: 'comfortable' });
});

test('keeps the task list width locally without saving filters', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Exibir', exact: true }).click();
  const width = page.getByRole('button', { name: 'Largura: padrão' });
  await width.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tasks-list-display--wide')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/space/tasks' && call.query.includes('mine=true'))).toBe(true);
  const readsBeforeReload = calls.filter((call) => call.key === 'GET /workspaces/space/tasks').length;

  await page.reload();
  await expect(page.locator('.tasks-list-display--wide')).toBeVisible();
  await expect.poll(() => calls.filter((call) => call.key === 'GET /workspaces/space/tasks').length).toBeGreaterThan(readsBeforeReload);
  const afterReload = calls.filter((call) => call.key === 'GET /workspaces/space/tasks').slice(readsBeforeReload);
  expect(afterReload.every((call) => !call.query.includes('mine=true'))).toBe(true);
  expect(calls.some((call) => call.key === 'PUT /me/view-preferences/tasks' && JSON.stringify(call.body ?? {}).includes('width'))).toBe(false);
});

test('locks the selection and the query while a batch runs and until the rows are read again', async ({ page }) => {
  let release = () => {};
  let reads = 0;
  const gate = () => new Promise<void>((resolve) => { release = resolve; });
  const calls = await mockApi(page, {
    ...signedIn,
    // Só as leituras da lista: o selo de prazos do menu (REI-897) lê o mesmo recurso, com o intervalo de vencimento.
    'GET /workspaces/space/tasks': (url) => ({ status: 200, body: list, hold: !url.searchParams.has('dueFrom') && ++reads === 2 ? gate() : undefined }),
    'PATCH /work-items/loose/assignment': () => ({ status: 403, body: { error: 'unit_policy_denied' }, hold: gate() }),
  });
  await page.goto('/tasks');

  const checkbox = page.getByRole('checkbox', { name: 'Selecionar Certidão avulsa' });
  await checkbox.check({ force: true });
  const bar = page.getByRole('region', { name: 'Ações em lote' });
  await bar.getByLabel('Responsável pelas selecionadas').selectOption('server-synthetic');
  await bar.getByRole('button', { name: 'Atribuir responsável' }).click();

  await expect(bar).toContainText('Aplicando…');
  await expect(checkbox).toBeDisabled();
  await expect(page.getByRole('searchbox')).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Limpar seleção' })).toBeDisabled();

  await expect.poll(() => calls.some((call) => call.key === 'PATCH /work-items/loose/assignment')).toBe(true);
  release();
  // The failed task stays selected, but cannot be acted on again until the list is read.
  await expect.poll(() => reads).toBe(2);
  await expect(bar.getByRole('button', { name: 'Atribuir responsável' })).toBeDisabled();
  release();
  await expect(bar.getByRole('button', { name: 'Atribuir responsável' })).toBeEnabled();
  await expect(page.getByRole('searchbox')).toBeEnabled();
});

test('does not bring a selection back when the user returns to a previous query', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  const checkbox = page.getByRole('checkbox', { name: 'Selecionar Certidão avulsa' });
  const mine = page.getByRole('button', { name: 'Minhas' });
  await checkbox.check({ force: true });
  await expect(page.getByRole('region', { name: 'Ações em lote' })).toBeVisible();

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await mine.click();
  await expect(mine).toHaveAttribute('aria-pressed', 'true');
  await expect(checkbox).not.toBeChecked();
  await mine.click();
  await expect(mine).toHaveAttribute('aria-pressed', 'false');

  await expect(checkbox).not.toBeChecked();
  await expect(page.getByRole('region', { name: 'Ações em lote' })).toHaveCount(0);
});

test('shows the indications waiting for confirmation and confirms them keeping the person', async ({ page }) => {
  const calls = await mockApi(page, { ...signedIn, 'PATCH /work-items/late/assignment': { status: 204 } });
  await page.goto('/tasks');
  await expect(page.getByRole('row', { name: /Selecionar Enviar intimação/ })).toContainText('Responsável a confirmar');
  const chip = page.getByRole('button', { name: /^Responsável a confirmar/ });
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await expect(chip).toContainText('1');

  await page.getByRole('checkbox', { name: 'Selecionar Enviar intimação' }).check({ force: true });
  await page.getByRole('button', { name: 'Confirmar indicação (1)' }).click();
  await expect(page.getByText('1 de 1 tarefa atualizada.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PATCH /work-items/late/assignment')?.body).toEqual({ assigneeSubject: 'server-synthetic', confirm: true });

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await chip.click();
  await expect.poll(() => calls.some((call) => call.query.includes('pending=true'))).toBe(true);
});

test('draws a pending or vacant task and lets the user take a vacant one', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'POST /workspaces/space/work-items/late/allocation': { status: 200, body: { assigneeSubject: 'server-synthetic', origin: 'lottery', pending: true } },
    'POST /workspaces/space/work-items/loose/allocation': { status: 409, body: { error: 'no_allocation_candidate' } },
  });
  await page.goto('/tasks');
  await page.getByRole('checkbox', { name: 'Selecionar Enviar intimação' }).check({ force: true });
  await page.getByRole('checkbox', { name: 'Selecionar Certidão avulsa' }).check({ force: true });
  await expect(page.getByRole('button', { name: 'Assumir (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Sortear (2)' }).click();

  await expect(page.getByText('1 de 2 tarefas atualizadas.')).toBeVisible();
  await expect(page.getByText(/não há quem possa ser indicado/)).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/work-items/late/allocation')?.body).toEqual({ mode: 'lottery' });
});

test('no celular, o cartão fechado da expedição diz processo, prazo e responsável, e aberto não os repete', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 844 });
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  const card = page.locator('tbody[data-expedition]').filter({ hasText: 'Ofício sintético' });
  const summary = card.locator('.task-group__summary');
  await expect(card).toHaveAttribute('data-open', /.*/);
  await expect(summary.locator('.task-cnj')).toBeVisible();
  await expect(summary.locator('.task-due')).toHaveCount(0);
  await expect(card.locator('td.task-col--cnj')).toBeHidden();
  await card.getByRole('button', { name: /Ofício sintético/ }).first().click();
  await expect(card).not.toHaveAttribute('data-open', /.*/);
  await expect(summary.locator('.task-due')).toBeVisible();
  await expect(card.locator('.task-group__details')).toBeHidden();
  // Colunas e densidade são da tabela.
  await expect(page.getByRole('button', { name: 'Exibir', exact: true })).toBeHidden();
});
