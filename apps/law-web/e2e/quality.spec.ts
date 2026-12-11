import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

// Checks that hold for every screen: names, headings, keyboard entry, narrow viewports and failures.
const everything = [...authorization.permissions, 'work.create', 'process.read', 'process.create', 'work.catalog.manage', 'profiles.read', 'profiles.manage', 'audit.read'];
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, role: 'administrator', permissions: everything } },
  'GET /workspaces/space/audit/records': { status: 200, body: [] },
  'GET /authorization/profiles': { status: 200, body: [{ profileCode: 'server', displayName: 'Servidor', baseRole: 'server', custom: false, permissions: ['work.read'] }] },
  'GET /authorization/members': { status: 200, body: [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server', profileCode: 'server', profileName: 'Servidor', status: 'active', updatedAt: '2026-12-01T12:00:00.000Z' }] },
  'GET /authorization/audit': { status: 200, body: [] },
  'GET /unit/audit': { status: 200, body: { events: [], truncated: false, people: [], topics: [{ id: 'agenda', label: 'Agenda' }] } },
  'GET /agenda/events': { status: 200, body: [] },
  'GET /agenda/absences': { status: 200, body: [] },
  'GET /agenda/absent': { status: 200, body: [] },
};

const screens = [
  { path: '/tasks', ready: (page: Page) => page.getByRole('button', { name: 'Ações de Certidão avulsa' }) },
  { path: '/sistema/usuarios', ready: (page: Page) => page.getByRole('searchbox', { name: 'Buscar pessoas' }) },
  { path: '/sistema/perfis', ready: (page: Page) => page.getByRole('button', { name: 'Novo perfil' }) },
  { path: '/sistema/agenda', ready: (page: Page) => page.getByRole('grid', { name: /Calendário de/ }) },
  { path: '/audit', ready: (page: Page) => page.getByRole('button', { name: 'Exportar CSV' }) },
];

/** Controls on screen that a screen reader would announce without any name. */
function unnamedControls(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')]
    .filter((element) => element.checkVisibility())
    .filter((element) => {
      const labelledBy = (element.getAttribute('aria-labelledby') ?? '').split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '').join('');
      const labels = [...((element as HTMLInputElement).labels ?? [])].map((label) => label.textContent ?? '').join('');
      const text = element.matches('input, select, textarea') ? '' : element.textContent ?? '';
      return ![element.getAttribute('aria-label'), labelledBy, labels, text, element.getAttribute('title')].some((name) => name?.trim());
    })
    .map((element) => element.outerHTML.slice(0, 160)));
}

for (const screen of screens) {
  test(`${screen.path} names its controls, has one title and lets the keyboard skip to the content`, async ({ page }) => {
    await mockApi(page, replies);
    await page.goto(screen.path);
    await expect(screen.ready(page)).toBeVisible();

    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect(await unnamedControls(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('pt-BR');

    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test(`${screen.path} fits a narrow screen without scrolling the page sideways`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await mockApi(page, replies);
    await page.goto(screen.path);
    await expect(screen.ready(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

test('announces the failure of the service instead of showing an empty list', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /workspaces/space/tasks': { status: 503, body: { error: 'unavailable' } } });
  await page.goto('/tasks');
  await expect(page.locator('[role=alert]').filter({ hasText: /Não foi possível/ })).toBeVisible();
});

test('renders a full page of one hundred tasks on the board', async ({ page }) => {
  const items = Array.from({ length: 100 }, (_, index) => row({ id: `bulk-${index}`, title: `Tarefa sintética ${index}` }));
  await mockApi(page, { ...replies, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 100, visibleTotal: 100, pageSize: 100 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Quadro' }).click();
  await expect(page.locator('.task-card')).toHaveCount(100);
});
