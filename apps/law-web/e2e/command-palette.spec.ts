import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const guide = row({ id: 'guide', title: 'TAR2612092105091234 - Enviar guia para a VEP' });
const withLookup: Replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': (url) => ({
    status: 200,
    body: url.searchParams.get('q') === 'TAR-091234' ? { ...list, items: [guide], total: 1 } : list,
  }),
};
const withProcesses: Replies = {
  ...withLookup,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
};

const palette = (page: Page) => page.getByRole('dialog', { name: 'Paleta de comandos' });
const openPalette = async (page: Page) => {
  await expect(page.getByRole('button', { name: /Buscar processo, parte ou ato/ })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(palette(page)).toBeVisible();
  await expect(palette(page).getByRole('combobox')).toBeFocused();
};

test('opens with Ctrl+K, lists only the screens of the profile and goes to the chosen one', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/expedicoes/tarefas');
  await openPalette(page);
  const options = palette(page).getByRole('option');
  await expect(options.filter({ hasText: 'Relatórios' })).toHaveCount(1);
  // Sem work.catalog.manage nem audit.read, o menu não mostra essas telas, e a paleta também não.
  await expect(options.filter({ hasText: 'Modelos' })).toHaveCount(0);
  await expect(options.filter({ hasText: 'Auditoria' })).toHaveCount(0);

  await page.keyboard.type('relat');
  await expect(options.first()).toContainText('Relatórios');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/expedicoes\/relatorios$/);
  await expect(palette(page)).toBeHidden();
});

test('closes with Escape and gives the focus back to the button', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/expedicoes/tarefas');
  const trigger = page.getByRole('button', { name: /Buscar processo, parte ou ato/ });
  await trigger.click();
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('finds a task by its short code and opens its details', async ({ page }) => {
  const calls = await mockApi(page, withLookup);
  await page.goto('/expedicoes/tarefas');
  await openPalette(page);
  await page.keyboard.type('tar 091234');
  const found = palette(page).getByRole('option', { name: /TAR-091234 - Enviar guia para a VEP/ });
  await expect(found).toBeVisible();
  expect(calls.some((call) => call.key === 'GET /workspaces/space/tasks' && call.query.includes('q=TAR-091234') && call.query.includes('pageSize=5'))).toBe(true);
  // A tarefa chega depois da digitação e já vem destacada: Enter abre.
  await expect(found).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/expedicoes\/tarefas\?q=TAR-091234&abrir=guide$/);
  await expect(page.getByRole('dialog', { name: 'Detalhes da tarefa' })).toBeVisible();
});

test('says when no visible task has the code', async ({ page }) => {
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [], total: 0 } } });
  await page.goto('/expedicoes/tarefas');
  await openPalette(page);
  await page.keyboard.type('TAR-555555');
  await expect(palette(page).getByRole('option', { name: 'Nenhuma tarefa visível com TAR-555555.' })).toHaveAttribute('aria-disabled', 'true');
});

test('opens a process by a valid CNJ and searches free text in the tasks', async ({ page }) => {
  await mockApi(page, withProcesses);
  await page.goto('/expedicoes/tarefas');
  await openPalette(page);
  await page.keyboard.type('0000001-58.2026.8.05.0001');
  // Dígito verificador errado: não vira atalho de processo.
  await expect(palette(page).getByRole('option', { name: /Abrir processo/ })).toHaveCount(0);
  await palette(page).getByRole('combobox').fill('00000015920268050001');
  await palette(page).getByRole('option', { name: /Abrir processo 0000001-59\.2026\.8\.05\.0001/ }).click();
  await expect(page).toHaveURL(/\/processos\/acervo\?cnj=0000001-59\.2026\.8\.05\.0001$/);

  await page.goto('/expedicoes/tarefas');
  await openPalette(page);
  await page.keyboard.type('ofício');
  await palette(page).getByRole('option', { name: /Buscar “ofício” nas tarefas/ }).click();
  await expect(page).toHaveURL(/\/expedicoes\/tarefas\?q=of%C3%ADcio$/);
  await expect(page.getByRole('searchbox').or(page.getByPlaceholder('Buscar por CNJ, título ou responsável')).first()).toHaveValue('ofício');
});

test('is not offered to a session without an active profile', async ({ page }) => {
  await mockApi(page, { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [] } } });
  await page.goto('/expedicoes/tarefas');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Buscar processo, parte ou ato/ })).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await expect(palette(page)).toHaveCount(0);
});
