import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support';

const expedition = {
  id: 'exp-late', cnj: '0000001-00.2026.8.05.0001', title: 'Ofício sintético', origin: 'Audiência', priority: 'high',
  stage: { code: 'open', name: 'Aberta', category: 'open' }, tasks: 3, completed: 1, overdue: 2, dueToday: 0, pendingConfirmation: 1,
  progress: 33, nextDueAt: '2026-11-30T15:00:00.000Z', createdAt: '2026-11-20T12:00:00.000Z', confidentialityLevel: 0,
  step: { position: 2, total: 3, title: 'Expedir intimação', others: 1 },
  document: { type: 'Intimação', number: '118/2026', recipient: 'Testemunha de acusação', fulfillmentSector: 'Cartório', plannedSendDate: '2026-12-12' },
};
const expeditionList = {
  items: [expedition], total: 1, visibleTotal: 1, page: 1, pageSize: 25, quickCounts: { mine: 0, overdue: 1, dueToday: 0, pendingConfirmation: 1 },
};
const emptyExpeditions = {
  items: [], total: 0, visibleTotal: 0, page: 1, pageSize: 25, quickCounts: { mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 },
};
const replies = {
  ...signedIn,
  'GET /workspaces/space/expedition-list': { status: 200, body: expeditionList },
};

async function selectExpeditionView(page: Page) {
  await page.getByRole('group', { name: 'Visão da lista' }).getByRole('button', { name: 'Expedições', exact: true }).click();
}

async function openExpeditions(page: Page) {
  await page.goto('/tasks');
  await selectExpeditionView(page);
}

test('switches to expeditions and shows delays and indications waiting', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/tasks');
  await selectExpeditionView(page);

  const table = page.getByRole('table', { name: 'Expedições' });
  await expect(table.getByText('2 vencidas')).toBeVisible();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await page.getByRole('group', { name: 'Display' }).getByText('A confirmar').click();
  await page.keyboard.press('Escape');
  await expect(table.getByText('1 aguardando')).toBeVisible();
  // A etapa substitui a porcentagem: diz onde a expedição está e o que se faz agora.
  await expect(table.getByText('Etapa 2 de 3 Expedir intimação e mais 1')).toBeVisible();
  await expect(table.getByText('1 de 3 · 33%')).toHaveCount(0);

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: /Com atraso 1/ }).click();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await page.getByLabel('Ordenar por').selectOption('created');
  await expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/space/expedition-list'
    && call.query.includes('due=overdue') && call.query.includes('sort=created'))).toBe(true);
});

test('shows the issued document with its number, and leaves the recipient to the expedition itself', async ({ page }) => {
  await mockApi(page, replies);
  await openExpeditions(page);
  const table = page.getByRole('table', { name: 'Expedições' });
  await expect(table.getByRole('columnheader', { name: 'Documento' })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Destinatário' })).toHaveCount(0);
  await expect(table.getByText('Intimação')).toBeVisible();
  await expect(table.getByText('118/2026')).toBeVisible();
});

test('keeps the chosen expedition columns', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/tasks');
  await selectExpeditionView(page);
  // Depois da troca de visão: durante o cross-fade, o "Display" da lista de tarefas ainda está na tela e pode levar o clique.
  await expect(page.getByRole('table', { name: 'Expedições' })).toBeVisible();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await page.getByRole('group', { name: 'Display' }).getByText('Atrasos').click();
  await expect(page.getByRole('columnheader', { name: 'Atrasos' })).toHaveCount(0);

  await page.reload();
  await selectExpeditionView(page);
  // Exact: while the views cross-fade, the task table is still there, and its group headers start with "Expedição ·".
  await expect(page.getByRole('columnheader', { name: 'Expedição', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Atrasos' })).toHaveCount(0);
});

test('keeps expedition density and width in the browser and leaves task density alone', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await openExpeditions(page);
  const table = page.getByRole('table', { name: 'Expedições' });
  await expect(table).toHaveClass(/task-table--compact/);

  await page.getByRole('button', { name: 'Display', exact: true }).click();
  const menu = page.getByRole('group', { name: 'Display' });
  await menu.getByRole('button', { name: 'Densidade: compacta' }).focus();
  await page.keyboard.press('Enter');
  await expect(table).toHaveClass(/task-table--comfortable/);
  await menu.getByRole('button', { name: 'Largura: padrão' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tasks-list-display--wide')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.reload();
  await openExpeditions(page);
  await expect(page.getByRole('table', { name: 'Expedições' })).toHaveClass(/task-table--comfortable/);
  await expect(page.locator('.tasks-list-display--wide')).toBeVisible();
  expect(calls.some((call) => call.key === 'PUT /me/view-preferences/tasks')).toBe(false);

  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Tarefas por expedição' })).toHaveClass(/task-table--compact/);
});

test('reads the tasks again when the user comes back from the expeditions', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/tasks');
  const reads = () => calls.filter((call) => call.key === 'GET /workspaces/space/tasks').length;
  await expect(page.getByRole('table', { name: 'Tarefas por expedição' })).toBeVisible();
  await selectExpeditionView(page);
  await expect(page.getByRole('table', { name: 'Expedições' })).toBeVisible();
  const before = reads();
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await expect.poll(reads).toBeGreaterThan(before);
});

test('tells apart an empty expedition list and a search without matches', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/expedition-list': (url) => ({
      status: 200,
      body: url.searchParams.get('mine') ? { ...emptyExpeditions, visibleTotal: 3 } : emptyExpeditions,
    }),
  });
  await openExpeditions(page);
  await expect(page.getByRole('status', { name: 'Nenhuma expedição', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Com tarefas minhas' }).click();
  const noMatch = page.getByRole('status', { name: 'Nenhuma expedição corresponde à busca' });
  await expect(noMatch).toBeVisible();
  await noMatch.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByRole('status', { name: 'Nenhuma expedição', exact: true })).toBeVisible();
});

test('shows expedition loading and a retry after a failure', async ({ page }) => {
  let status: number | 'loading' = 'loading';
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/expedition-list': () => {
      if (status === 'loading') return { status: 503, body: { error: 'x' }, hold };
      if (status === 200) return { status: 200, body: expeditionList };
      return { status, body: { error: 'x' } };
    },
  });
  await openExpeditions(page);
  await expect(page.getByRole('status').filter({ hasText: 'Carregando expedições…' })).toBeVisible();
  status = 503;
  release();
  const failed = page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as expedições' });
  await expect(failed).toBeVisible();
  await expect(failed.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();

  status = 200;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('table', { name: 'Expedições' })).toBeVisible();

  status = 403;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert').filter({ hasText: 'Sem permissão para consultar expedições' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Expedições' })).toHaveCount(0);
});

