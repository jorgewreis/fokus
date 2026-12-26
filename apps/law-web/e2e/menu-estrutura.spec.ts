import { expect, test } from '@playwright/test';
import { authorization, mockApi, session, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-876: ordem das regiões do menu, Gestão do Sistema no rodapé e Sair como botão próprio.
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read', 'profiles.read', 'audit.read', 'work.catalog.manage'] } },
};

for (const [name, width, height] of [['Navegação principal', 1280, 800], ['Navegação móvel', 390, 800]] as const) {
  test(`stacks brand, session, modules and footer in this order: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockApi(page, replies);
    await page.goto('/expedicoes/tarefas');
    if (width < 768) await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    const nav = page.getByRole('navigation', { name });
    const regions = [
      nav.getByRole('link', { name: 'Fokus Law, início' }), nav.getByRole('group', { name: 'Sua sessão' }), nav.getByRole('link', { name: 'Início', exact: true }),
      nav.getByRole('button', { name: 'Expedições' }), nav.getByRole('button', { name: 'Sistema' }), nav.getByRole('button', { name: 'Sair' }),
    ];
    const tops: number[] = [];
    for (const region of regions) { await expect(region).toBeInViewport({ ratio: 1 }); tops.push((await region.boundingBox())!.y); }
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
  });

  test(`opens the system module upwards, inside the menu: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockApi(page, replies);
    await page.goto('/expedicoes/tarefas');
    if (width < 768) await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    const nav = page.getByRole('navigation', { name });
    const system = nav.getByRole('button', { name: 'Sistema' });
    // A gaveta termina de entrar antes da medida.
    if (width < 768) await page.locator('#mobile-navigation').evaluate((drawer) => Promise.all(drawer.getAnimations().map((animation) => animation.finished)).then(() => undefined));
    const before = (await system.boundingBox())!;
    await system.click();
    await expect(system).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('button', { name: 'Expedições' })).toHaveAttribute('aria-expanded', 'false');
    expect((await system.boundingBox())!.y).toBe(before.y);
    const first = nav.getByRole('link', { name: 'Usuários' });
    await expect(first).toBeInViewport({ ratio: 1 });
    expect((await first.boundingBox())!.y).toBeLessThan(before.y);
    await expect(nav.getByRole('button', { name: 'Sair' })).toBeInViewport({ ratio: 1 });
    await first.click();
    await expect(page).toHaveURL(/\/sistema\/usuarios$/);
  });
}

test('signs out from the footer once, and says when it fails', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const calls = await mockApi(page, { ...replies, 'POST /auth/logout': () => ({ status: 503, body: { error: 'unavailable' }, hold: held }) });
  await page.goto('/expedicoes/tarefas');
  const out = page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sair' });
  await out.click();
  await expect(out).toBeDisabled();
  release();
  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível sair' })).toBeVisible();
  await expect(out).toBeEnabled();
  expect(calls.filter((call) => call.key === 'POST /auth/logout')).toHaveLength(1);
});

test('opens the module of the new page and keeps a long name inside the card', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /auth/session': { status: 200, body: { ...session, displayName: 'Maria Aparecida dos Santos Albuquerque Figueiredo', unitName: 'Primeira Vara Criminal da Comarca Sintética do Interior' } } });
  await page.goto('/expedicoes/tarefas');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const card = nav.getByRole('group', { name: 'Sua sessão' });
  expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await nav.getByRole('button', { name: 'Processos' }).click();
  await nav.getByRole('link', { name: 'Acervo' }).click();
  await expect(page).toHaveURL(/\/processos\/acervo$/);
  await expect(nav.getByRole('button', { name: 'Processos' })).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('button', { name: 'Processos' })).toHaveAttribute('aria-current', 'true');
  await expect(nav.getByRole('button', { name: 'Expedições' })).not.toHaveAttribute('aria-current', /.*/);
});
