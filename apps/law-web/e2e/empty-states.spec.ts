import { expect, test, type Page } from '@playwright/test';
import { authorization, emptyList, mockApi, signedIn, type Replies } from './support';
import { installRgb } from './contrast';

// Etapa 4g: estados vazios ilustrados e cores de gráfico vindas dos tokens.

const illusAnimations = (page: Page) => page.evaluate(() => document.getAnimations()
  .filter((animation) => (animation as CSSAnimation).animationName?.startsWith('law-illus-')).length);

const processReader: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
};

test('draws the empty task list and the search without matches with their own illustrations', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': (url) => ({ status: 200, body: url.searchParams.get('mine') ? { ...emptyList, visibleTotal: 3 } : emptyList }),
  });
  await page.goto('/tasks');
  const empty = page.getByRole('status', { name: 'Nenhuma tarefa', exact: true });
  await expect(empty.locator('svg.law-illus--tasks')).toHaveAttribute('aria-hidden', 'true');
  await expect.poll(() => illusAnimations(page)).toBeGreaterThan(0);
  // Sem tarefas, a rosca de prazos fica só no trilho, sem um anel verde de "100% no prazo".
  await expect(page.locator('.ov-donut__segment')).toHaveCount(0);

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect(page.getByRole('status', { name: 'Nenhuma tarefa corresponde à busca' }).locator('svg.law-illus--search')).toBeVisible();
});

test('paints the process classes with distinct categorical colors and folds the rest into a neutral gray', async ({ page }) => {
  await mockApi(page, { ...processReader, 'GET /processes/summary': { status: 200, body: {
    total: 640, withNews: 0, noSituation: 0, restricted: 0, recent: 0, generatedAt: '2026-12-10T12:00:00.000Z',
    situations: [{ label: 'Em andamento', value: 640 }],
    classes: [{ label: 'Ação penal', value: 320 }, { label: 'Inquérito policial', value: 160 }, { label: 'Execução penal', value: 96 }, { label: 'Medida protetiva', value: 64 }],
  } } });
  await installRgb(page);
  await page.goto('/processos');
  const stroke = (label: string) => page.locator(`circle[aria-label^="${label}:"]`).evaluate((element) => window.lawRgb(getComputedStyle(element).stroke));
  await expect(page.locator('circle[aria-label^="Outras:"]')).toBeVisible();
  expect(await stroke('Ação penal')).toBe('rgb(111, 78, 163)');
  expect(await stroke('Inquérito policial')).toBe('rgb(125, 134, 54)');
  expect(await stroke('Execução penal')).toBe('rgb(212, 112, 159)');
  expect(await stroke('Outras')).toBe('rgb(201, 196, 209)');
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('shows the illustration still', async ({ page }) => {
    await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: emptyList } });
    await page.goto('/tasks');
    await expect(page.getByRole('status', { name: 'Nenhuma tarefa', exact: true }).locator('svg.law-illus--tasks')).toBeVisible();
    expect(await illusAnimations(page)).toBe(0);
  });
});
