import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, signedIn, type Replies } from './support';

// Esqueletos de carregamento (Etapa 4f): a região de status diz o que carrega, os blocos são
// decorativos e o brilho para quando a pessoa pede menos movimento.

const shine = (page: Page) => page.evaluate(() => document.getAnimations()
  .filter((animation) => (animation as CSSAnimation).animationName === 'law-skeleton-shine' && animation.playState === 'running').length);

const processReader: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
};

function held() {
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  return { hold, release: () => release() };
}

test('draws the task list while it loads, names it for screen readers and gives way to the rows', async ({ page }) => {
  const { hold, release } = held();
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: list, hold } });
  await page.goto('/tasks');
  const loading = page.getByRole('status').filter({ hasText: 'Carregando tarefas…' });
  await expect(loading).toBeVisible();
  await expect(loading.locator('.law-skeleton__row')).toHaveCount(6);
  await expect(loading.locator('.law-skeleton__list')).toHaveAttribute('aria-hidden', 'true');
  await expect(loading).toHaveAccessibleName('');
  expect(await loading.evaluate((element) => (element as HTMLElement).innerText.trim())).toBe('Carregando tarefas…');
  await expect.poll(() => shine(page)).toBeGreaterThan(0);
  release();
  await expect(page.getByRole('cell', { name: /^Certidão avulsa/ })).toBeVisible();
  await expect(page.locator('.law-skeleton')).toHaveCount(0);
});

test('shows indicators and cards while the process panel loads', async ({ page }) => {
  const { hold, release } = held();
  await mockApi(page, { ...processReader, 'GET /processes/summary': { status: 200, body: {
    total: 1, withNews: 0, noSituation: 0, restricted: 0, recent: 1, situations: [], classes: [], generatedAt: '2026-12-10T12:00:00.000Z',
  }, hold } });
  await page.goto('/processos');
  const loading = page.getByRole('status').filter({ hasText: 'Carregando o painel…' });
  await expect(loading.locator('.law-skeleton__kpi')).toHaveCount(4);
  await expect(loading.locator('.law-skeleton__card')).toHaveCount(3);
  release();
  await expect(page.getByRole('heading', { name: 'Processos cadastrados' })).toBeVisible();
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('keeps the shape still, without the shine', async ({ page }) => {
    const { hold, release } = held();
    await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: list, hold } });
    await page.goto('/tasks');
    const loading = page.getByRole('status').filter({ hasText: 'Carregando tarefas…' });
    await expect(loading.locator('.law-skeleton__row')).toHaveCount(6);
    expect(await shine(page)).toBe(0);
    // O esqueleto da rota dá lugar ao da página, com o mesmo texto: a asserção tenta de novo em vez de ler um nó que saiu.
    await expect(loading).toHaveCSS('opacity', '1');
    release();
  });
});
