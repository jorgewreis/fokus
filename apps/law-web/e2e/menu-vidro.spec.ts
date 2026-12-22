import { expect, test } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-877: o menu é vidro translúcido, com degradês que contrastProblems não compõe. Aqui o fundo vem dos pixels da tela.
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read', 'work.catalog.manage'] } },
};

for (const theme of ['light', 'dark'] as const) {
  for (const [name, width, height] of [['Navegação principal', 1280, 900], ['Navegação móvel', 390, 844]] as const) {
    test(`keeps every menu text readable over the glass, wherever the light is: ${name}, ${theme} theme`, async ({ page }) => {
      await installRgb(page);
      await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height });
      await mockApi(page, replies);
      await page.goto('/expedicoes/tarefas');
      if (width < 768) await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
      const nav = page.getByRole('navigation', { name });
      await expect(nav.getByRole('link', { name: 'Tarefas e expedições' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Com movimento reduzido, a luz fica exatamente sob o ponteiro: dá para levá-la a cada canto do painel.
      const box = (await nav.boundingBox())!;
      for (const [x, y] of [[0.15, 0.1], [0.5, 0.35], [0.85, 0.55], [0.2, 0.9]] as const) {
        await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
        const results = await worstContrast(page, nav);
        expect(results.length).toBeGreaterThan(12);
        expect(results.filter((item) => item.ratio < 4.5)).toEqual([]);
      }
    });
  }
}

test('is glass in both themes: no solid panel and no blur, with the plate thickness only in the dark', async ({ page }) => {
  await installRgb(page);
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const look = () => nav.evaluate((element) => {
    const style = getComputedStyle(element);
    return { solid: window.lawRgb(style.backgroundColor), blur: style.backdropFilter, radius: style.borderRadius };
  });
  expect(await look()).toEqual({ solid: 'rgba(0, 0, 0, 0)', blur: 'none', radius: '14px' });
  await page.locator('html').evaluate((element) => { (element as HTMLElement).dataset.lawTheme = 'dark'; });
  expect(await look()).toEqual({ solid: 'rgba(0, 0, 0, 0)', blur: 'none', radius: '28px' });
});

test('drops the decorative light in high contrast and keeps a solid outline', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav.locator('.law-navigation__shine')).toBeHidden();
  expect(await nav.evaluate((element) => { const style = getComputedStyle(element); return [style.borderTopWidth, style.borderTopStyle]; })).toEqual(['1px', 'solid']);
});
