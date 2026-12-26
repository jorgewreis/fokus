import { expect, test } from '@playwright/test';
import { list, mockApi, signedIn, type Call, type Replies } from './support';

// The layout is only display: each widget reads its own data from the API, as in the expeditions page.
const KEY = 'GET /me/view-preferences/central';
const SAVE = 'PUT /me/view-preferences/central';

const placement = (id: string, visible = true) => {
  const at: Record<string, { x: number; y: number; w: number; h: number }> = {
    mine: { x: 0, y: 0, w: 3, h: 2 },
    overdue: { x: 3, y: 0, w: 3, h: 2 },
    dueToday: { x: 6, y: 0, w: 3, h: 2 },
    pendingConfirmation: { x: 9, y: 0, w: 3, h: 2 },
    deadlines: { x: 0, y: 2, w: 8, h: 6 },
    pendencies: { x: 8, y: 2, w: 4, h: 4 },
    expeditions: { x: 8, y: 6, w: 4, h: 2 },
  };
  return { id, visible, ...at[id] };
};

const defaults = {
  version: 2,
  widgets: ['mine', 'overdue', 'dueToday', 'pendingConfirmation', 'deadlines', 'pendencies', 'expeditions'].map((id) => placement(id)),
};

const withReplies = (stored: unknown): Replies => ({
  ...signedIn,
  [KEY]: { status: 200, body: stored },
  [SAVE]: { status: 204 },
  'GET /workspaces/all/notifications': { status: 200, body: { items: [{ id: 'n1' }], unread: 2 } },
  'GET /workspaces/all/signatures': { status: 200, body: [] },
  // Shell novo (REI-840 / REI-836): sem mock, o sino e a marca da unidade batem 404 e atrasam o React controlado.
  'GET /notices': { status: 200, body: { unread: 0, notices: [], tasksUnread: 0 } },
  'GET /me/notice-preferences': { status: 200, body: [] },
  'GET /me/notice-channels': { status: 200, body: ['email', 'telegram', 'whatsapp'].map((channel) => ({ channel, state: 'ready', recipient: null, lastFailure: null })) },
  'GET /unit/summary': { status: 200, body: { synced: true, syncedAt: '2026-12-11T12:00:00.000Z', portalUrl: null,
    unit: { name: 'Vara sintética', publicName: null, organizationName: 'Órgão sintético', document: null, address: null, city: 'Ilhéus', contact: null } } },
});

const savedLayouts = (calls: Call[]) => calls.filter((call) => call.key === SAVE).map((call) => call.body as typeof defaults);

test('shows the widgets of the stored layout and saves a widget hidden from the Display menu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies(defaults));
  await page.goto('/central');

  await expect(page.getByRole('heading', { name: 'Central' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Prazos dos últimos 15 dias', level: 2 })).toBeVisible();

  await page.getByRole('button', { name: 'Exibir' }).click();
  const pendencias = page.getByRole('checkbox', { name: 'Pendências' });
  await expect(pendencias).toBeChecked();
  // Checkbox React controlado: uncheck() do Playwright pode validar o DOM antes do commit; click + expect evita a corrida.
  await pendencias.click();
  await expect(pendencias).not.toBeChecked();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toHaveCount(0);

  await expect.poll(() => savedLayouts(calls).length).toBe(1);
  const [saved] = savedLayouts(calls);
  expect(saved.widgets.find((widget) => widget.id === 'pendencies')).toMatchObject({ visible: false, x: 8, y: 2, w: 4, h: 4 });
  expect(calls.filter((call) => call.key === 'GET /workspaces/all/notifications').length).toBeGreaterThan(0);
});

test('keeps the last visible widget on the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies({ ...defaults, widgets: defaults.widgets.map((widget) => ({ ...widget, visible: widget.id === 'mine' })) }));
  await page.goto('/central');

  await page.getByRole('button', { name: 'Exibir' }).click();
  await expect(page.getByRole('checkbox', { name: 'Minhas tarefas' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Vencidas' })).toBeEnabled();
});

test('restores the default layout from the Display menu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies({ ...defaults, widgets: defaults.widgets.map((widget) => ({ ...widget, visible: widget.id !== 'expeditions' })) }));
  await page.goto('/central');
  await expect(page.getByRole('heading', { name: 'Expedições', level: 2 })).toHaveCount(0);

  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('button', { name: 'Restaurar disposição padrão' }).click();
  await expect(page.getByRole('heading', { name: 'Expedições', level: 2 })).toBeVisible();
  await expect.poll(() => savedLayouts(calls).length).toBe(1);
  expect(savedLayouts(calls)[0]).toEqual(defaults);
});

test('falls back to the default layout when the stored one no longer fits', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies({ version: 2, widgets: [placement('mine')] }));
  await page.goto('/central');

  await expect(page.getByRole('heading', { name: 'Expedições', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toBeVisible();
});

test('shows the default Central during a read failure and restores saved preferences without writing (REI-827)', async ({ page }) => {
  const stored = { ...defaults, widgets: defaults.widgets.map((widget) => ({ ...widget, visible: widget.id !== 'pendencies' })) };
  const replies: Replies = { ...withReplies(stored), [KEY]: { status: 500, body: { error: 'failed' } } };
  const calls = await mockApi(page, replies);
  await page.goto('/central');

  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível ler a disposição salva do painel.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exibir' })).toHaveCount(0);
  replies[KEY] = { status: 200, body: stored };
  await page.getByRole('button', { name: 'Tentar ler novamente' }).click();
  await expect(page.getByRole('button', { name: 'Exibir' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toHaveCount(0);
  expect(savedLayouts(calls)).toHaveLength(0);
});

test('moves a Central card with the keyboard and retries the failed save with its draft (REI-827)', async ({ page }) => {
  const replies = withReplies(defaults);
  replies[SAVE] = { status: 500 };
  const calls = await mockApi(page, replies);
  await page.goto('/central');
  const editor = page.getByText('Ajustar disposição', { exact: true });
  await editor.focus();
  await editor.press('Enter');
  await page.getByRole('combobox', { name: 'Cartão' }).selectOption('mine');
  await page.getByRole('button', { name: 'Mover depois' }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Minhas tarefas movido para a posição 2.' })).toBeVisible();
  await expect(page.getByText('As alterações continuam abertas nesta tela.', { exact: false })).toBeVisible();
  const draft = savedLayouts(calls)[0];
  expect(draft?.widgets.find((card) => card.id === 'mine')).toMatchObject({ x: 3, y: 0, w: 3 });
  replies[SAVE] = { status: 204 };
  await page.getByRole('button', { name: 'Tentar salvar novamente' }).click();
  await expect.poll(() => savedLayouts(calls)).toEqual([draft, draft]);
});

const historyDays = Array.from({ length: 70 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 11, 8) - (69 - index) * 86_400_000).toISOString().slice(0, 10);
  // Um dia sem gravação (lacuna) e o restante com valores que variam.
  if (index === 10) return { day: date, unit: null, person: null };
  return {
    day: date,
    unit: { overdue: index % 5, dueToday: index % 3, pendingConfirmation: index % 4 },
    person: { open: index % 6, overdue: 0, dueToday: 0, pendingConfirmation: 0 },
  };
});

const deadlineDays = Array.from({ length: 15 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 11, 8) - (14 - index) * 86_400_000).toISOString().slice(0, 10);
  const due = [0, 1, 0, 0, 3, 0, 1, 0, 0, 1, 0, 0, 3, 0, 1][index];
  return { day: date, due, open: due > 1 ? 1 : 0 };
});

test('draws the 70-day cubes and the 15-day deadline bars from the API', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, {
    ...withReplies(defaults),
    'GET /workspaces/all/central/history': { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '', to: '', days: historyDays } },
    'GET /workspaces/all/central/deadlines': { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '2026-11-24', to: '2026-12-08', days: deadlineDays } },
    'GET /workspaces/all/notifications': { status: 200, body: { unread: 2, items: [
      { key: 'a', type: 'overdue', workItemId: 'w1', title: 'Enviar intimação', cnj: '', confidentialityLevel: 0, dueAt: '2026-12-01T15:00:00Z', daysUntilDue: -7, read: false },
      { key: 'b', type: 'due_soon', workItemId: 'w2', title: 'Certificar prazo', cnj: '', confidentialityLevel: 0, dueAt: '2026-12-10T15:00:00Z', daysUntilDue: 2, read: false },
    ] } },
  });
  await page.goto('/central');

  await expect(page.getByRole('img', { name: 'Vencidas nos últimos 70 dias' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Minhas tarefas nos últimos 70 dias' }).locator('.cube')).toHaveCount(70);
  await expect(page.getByRole('heading', { name: 'Prazos dos últimos 15 dias', level: 2 })).toBeVisible();
  await expect(page.getByText('24/11 a 08/12')).toBeVisible();
  await expect(page.getByText('Enviar intimação')).toBeVisible();
  await expect(page.getByText('Prazo vencido · 01/12')).toBeVisible();
  await expect(page.getByText('Prazo próximo · 10/12')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('central-widgets.png'), fullPage: true });
});

test('keeps today numbers when the history and deadlines cannot be read', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, {
    ...withReplies(defaults),
    'GET /workspaces/all/central/history': { status: 500, body: {} },
    'GET /workspaces/all/central/deadlines': { status: 500, body: {} },
  });
  await page.goto('/central');

  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível carregar os prazos.' })).toBeVisible();
});

const panelReplies = (counts = { mine: 7, overdue: 6, dueToday: 3, pendingConfirmation: 2 }): Replies => ({
  ...withReplies(defaults),
  'GET /workspaces/all/tasks': { status: 200, body: { ...list, quickCounts: counts } },
  'GET /workspaces/all/central/history': { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '', to: '', days: historyDays } },
  'GET /workspaces/all/central/deadlines': { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '2026-11-24', to: '2026-12-08', days: deadlineDays } },
});

test('shows each indicator with unit, week change and a computed insight', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, panelReplies());
  await page.goto('/central');
  const overdue = page.getByRole('article', { name: 'Vencidas' });
  await expect(overdue).toContainText('Prazo antes de hoje');
  await expect(overdue).toContainText('vencidas');
  await expect(overdue).toContainText('em 7 dias');
  await expect(page.getByRole('note')).toContainText('6 tarefas vencidas na unidade.');
  await expect(page.getByRole('note')).toContainText('3 vencem hoje.');
});

test('stacks the deadline bars by status and reads a day on focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, panelReplies());
  await page.goto('/central');
  const card = page.getByRole('article', { name: 'Prazos dos últimos 15 dias' });
  await expect(card).toContainText('Em aberto no prazo');
  await card.getByRole('listitem', { name: /^28\/11:/ }).focus();
  await expect(page.getByRole('tooltip')).toContainText('Vencidas');
  await card.getByRole('button', { name: 'Em aberto' }).click();
  await expect(card).not.toContainText('Concluídas');
});

test('reads the numbers again every 30 seconds and moves them to the new value', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  let reads = 0;
  await page.clock.install();
  await mockApi(page, {
    ...panelReplies(),
    'GET /workspaces/all/tasks': () => { reads += 1; return { status: 200, body: { ...list, quickCounts: { mine: 7, overdue: reads === 1 ? 6 : 9, dueToday: 3, pendingConfirmation: 2 } } }; },
  });
  await page.goto('/central');
  const overdue = page.getByRole('article', { name: 'Vencidas' });
  await expect(overdue).toContainText('6');
  await page.clock.fastForward(31_000);
  await expect(overdue).toContainText('9');
  expect(reads).toBeGreaterThan(1);
});
