import { expect, test } from '@playwright/test';
import { emptyList, list, mockApi, row, signedIn } from './support';

// One synthetic task that matches the full combination of process, type, stage,
// assignee, priority and deadline. The mock only returns it when every criterion
// arrives together, so the UI proof cannot pass on a partial filter.
const matched = row({
  id: 'matched-combo',
  title: 'Ofício da combinação sintética',
  priority: 'high',
  dueAt: '2026-12-10T12:00:00.000Z',
  daysUntilDue: 2,
  assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
});
const matchedList = {
  ...emptyList,
  items: [matched],
  groups: [{ expeditionId: null, title: null, createdAt: null, origin: null, total: 1, overdue: 0, dueToday: 0, progress: 0 }],
  total: 1,
  visibleTotal: 1,
};

const combined = (url: URL) => {
  const params = url.searchParams;
  return params.get('type') === 'task'
    && params.get('stage') === 'open'
    && params.get('assignee') === 'server-synthetic'
    && params.get('priority') === 'high'
    && params.get('dueFrom') === '2026-12-01'
    && params.get('dueTo') === '2026-12-15'
    && params.get('q') === '0000001';
};

test('combines server filters, shows the matching synthetic result and resets them', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': (url) => ({ status: 200, body: combined(url) ? matchedList : list }),
  });
  await page.goto('/tasks');
  await expect(page.getByRole('cell', { name: /^Certidão avulsa/ })).toBeVisible();
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('task');
  await page.getByRole('combobox', { name: 'Etapa', exact: true }).selectOption('open');
  await page.getByRole('combobox', { name: 'Responsável', exact: true }).selectOption('server-synthetic');
  await page.getByRole('combobox', { name: 'Prioridade', exact: true }).selectOption('high');
  await page.getByLabel('Prazo a partir de').fill('2026-12-01');
  await page.getByLabel('Prazo até').fill('2026-12-15');
  await page.getByRole('searchbox').fill('0000001');
  await expect.poll(() => calls.some(({ key, query }) => {
    const params = new URLSearchParams(query);
    return key === 'GET /workspaces/space/tasks' && params.get('type') === 'task'
      && params.get('stage') === 'open' && params.get('assignee') === 'server-synthetic'
      && params.get('priority') === 'high' && params.get('dueFrom') === '2026-12-01'
      && params.get('dueTo') === '2026-12-15' && params.get('q') === '0000001';
  })).toBe(true);
  const active = page.getByRole('status', { name: 'Filtros ativos' });
  await expect(active).toContainText('Tipo: Tarefa');
  await expect(active).toContainText('Prazo até: 15/12/2026');
  await expect(page.getByRole('cell', { name: /^Ofício da combinação sintética/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^Certidão avulsa/ })).toHaveCount(0);
  await expect(page.getByText('Exibindo 1 de 1 tarefa · 25 por página')).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
  await expect(active).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.getByLabel('Prazo a partir de')).toHaveValue('');
  await expect(page.getByLabel('Prazo até')).toHaveValue('');
  await expect.poll(() => calls.filter(({ key }) => key === 'GET /workspaces/space/tasks').at(-1)?.query).not.toContain('dueFrom=');
  await expect(page.getByRole('cell', { name: /^Certidão avulsa/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^Ofício da combinação sintética/ })).toHaveCount(0);
});

test('intersects the calendar interval with the selected deadline filter', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': (url) => {
      const from = url.searchParams.get('dueFrom');
      const to = url.searchParams.get('dueTo');
      return { status: 200, body: from && to && from > to ? emptyList : list };
    },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await page.getByLabel('Prazo a partir de').fill('2099-01-01');
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect.poll(() => calls.some(({ key, query }) => {
    const params = new URLSearchParams(query);
    const to = params.get('dueTo');
    return key === 'GET /workspaces/space/tasks' && params.get('dueFrom') === '2099-01-01'
      && to !== null && to < '2099-01-01';
  })).toBe(true);
});

test('does not show results from the previous query while new filters load', async ({ page }) => {
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': (url) => ({ status: 200, body: list, hold: url.searchParams.get('mine') ? hold : undefined }),
  });
  await page.goto('/tasks');
  const oldRow = page.getByRole('cell', { name: /^Certidão avulsa/ });
  await expect(oldRow).toBeVisible();
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect(oldRow).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Carregando tarefas…' })).toBeVisible();
  release();
  await expect(oldRow).toBeVisible();
});

test('hides old results immediately while the typed search is debouncing', async ({ page }) => {
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': (url) => ({ status: 200, body: list, hold: url.searchParams.get('q') ? hold : undefined }),
  });
  await page.goto('/tasks');
  const oldRow = page.getByRole('cell', { name: /^Certidão avulsa/ });
  await expect(oldRow).toBeVisible();
  await page.getByRole('searchbox').fill('intimação');
  await expect(oldRow).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Carregando tarefas…' })).toBeVisible();
  release();
});
