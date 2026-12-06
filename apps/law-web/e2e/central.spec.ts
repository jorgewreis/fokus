import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Call, type Replies } from './support';

// The layout is only display: each widget reads its own data from the API, as in the expeditions page.
const KEY = 'GET /me/view-preferences/central';
const SAVE = 'PUT /me/view-preferences/central';

const placement = (id: string, visible = true) => {
  const at: Record<string, { x: number; y: number; w: number; h: number }> = {
    tasks: { x: 0, y: 0, w: 6, h: 4 },
    signatures: { x: 6, y: 0, w: 6, h: 4 },
    notifications: { x: 0, y: 4, w: 6, h: 4 },
    expeditions: { x: 6, y: 4, w: 6, h: 4 },
  };
  return { id, visible, ...at[id] };
};

const defaults = { version: 1, widgets: ['tasks', 'signatures', 'notifications', 'expeditions'].map((id) => placement(id)) };

const withReplies = (stored: unknown): Replies => ({
  ...signedIn,
  [KEY]: { status: 200, body: stored },
  [SAVE]: { status: 204 },
  'GET /workspaces/space/notifications': { status: 200, body: { items: [{ id: 'n1' }], unread: 2 } },
  'GET /workspaces/space/signatures': { status: 200, body: [] },
});

const savedLayouts = (calls: Call[]) => calls.filter((call) => call.key === SAVE).map((call) => call.body as typeof defaults);

test('shows the widgets of the stored layout and saves a widget hidden from the Display menu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies(defaults));
  await page.goto('/central');

  await expect(page.getByRole('heading', { name: 'Central' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tarefas', level: 2 })).toBeVisible();
  await expect(page.getByText('Vencidas')).toBeVisible();
  await expect(page.getByText('2 avisos não lidos.')).toBeVisible();

  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('checkbox', { name: 'Avisos' }).uncheck();
  await expect(page.getByRole('heading', { name: 'Avisos', level: 2 })).toHaveCount(0);

  await expect.poll(() => savedLayouts(calls).length).toBe(1);
  const [saved] = savedLayouts(calls);
  expect(saved.widgets.find((widget) => widget.id === 'notifications')).toMatchObject({ visible: false, x: 0, y: 4, w: 6, h: 4 });
  expect(calls.filter((call) => call.key === 'GET /workspaces/space/notifications').length).toBeGreaterThan(0);
});

test('keeps the last visible widget on the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies({ ...defaults, widgets: defaults.widgets.map((widget) => ({ ...widget, visible: widget.id === 'tasks' })) }));
  await page.goto('/central');

  await page.getByRole('button', { name: 'Exibir' }).click();
  await expect(page.getByRole('checkbox', { name: 'Tarefas' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Avisos' })).toBeEnabled();
});

test('restores the default layout from the Display menu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies({ ...defaults, widgets: defaults.widgets.map((widget) => ({ ...widget, visible: widget.id !== 'signatures' })) }));
  await page.goto('/central');
  await expect(page.getByRole('heading', { name: 'Assinaturas pendentes', level: 2 })).toHaveCount(0);

  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('button', { name: 'Restaurar disposição padrão' }).click();
  await expect(page.getByRole('heading', { name: 'Assinaturas pendentes', level: 2 })).toBeVisible();
  await expect.poll(() => savedLayouts(calls).length).toBe(1);
  expect(savedLayouts(calls)[0]).toEqual(defaults);
});

test('falls back to the default layout when the stored one no longer fits', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies({ version: 1, widgets: [placement('tasks')] }));
  await page.goto('/central');

  await expect(page.getByRole('heading', { name: 'Expedições', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Avisos', level: 2 })).toBeVisible();
});

test('names the failure when the saved layout cannot be read', async ({ page }) => {
  await mockApi(page, { ...withReplies(defaults), [KEY]: { status: 500, body: { error: 'failed' } } });
  await page.goto('/central');

  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível ler a disposição salva do painel.' })).toBeVisible();
});
