import { expect, test, type Locator, type Page } from '@playwright/test';
import { installRgb } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// REI-877: o menu é vidro translúcido, com degradês que contrastProblems não compõe. Aqui o fundo vem dos pixels da tela.
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read', 'work.catalog.manage'] } },
};

type Label = { text: string; rgb: number[]; x: number; y: number; width: number; height: number };

/** O pior contraste de cada texto do menu com os pixels que estão atrás dele. */
async function worstContrast(page: Page, nav: Locator): Promise<Array<{ text: string; ratio: number }>> {
  const labels = await nav.evaluate((root) => {
    const found: Label[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement!;
      if (!text || parent.closest('.visually-hidden') || !parent.checkVisibility()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.top < 0 || box.bottom > innerHeight) continue;
      const rgb = window.lawRgb(getComputedStyle(parent).color).match(/[\d.]+/g)!.map(Number);
      found.push({ text, rgb, x: box.x, y: box.y, width: box.width, height: box.height });
    }
    return found;
  });
  const hide = await page.addStyleTag({ content: '.law-navigation * { color: transparent !important; } .law-navigation :is(svg, img) { visibility: hidden; }' });
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  await hide.evaluate((element) => (element as HTMLStyleElement).remove());
  return page.evaluate(async ({ items, data }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    const luminance = (rgb: ArrayLike<number>) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
      const channel = rgb[index]! / 255;
      return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    }, 0);
    return items.map((item) => {
      const ink = luminance(item.rgb);
      const pixels = ctx.getImageData(Math.round(item.x), Math.round(item.y), Math.max(1, Math.round(item.width)), Math.max(1, Math.round(item.height))).data;
      let ratio = Infinity;
      for (let i = 0; i < pixels.length; i += 4) {
        const ground = luminance(pixels.subarray(i, i + 3));
        ratio = Math.min(ratio, (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05));
      }
      return { text: item.text, ratio: Math.round(ratio * 100) / 100 };
    });
  }, { items: labels, data: png });
}

for (const theme of ['light', 'dark'] as const) {
  for (const [name, width, height] of [['Navegação principal', 1280, 900], ['Navegação móvel', 390, 844]] as const) {
    test(`keeps every menu text readable over the glass, wherever the light is: ${name}, ${theme} theme`, async ({ page }) => {
      await installRgb(page);
      await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
      await page.setViewportSize({ width, height });
      await mockApi(page, replies);
      await page.goto('/expedicoes/tarefas');
      if (width < 768) await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
      const nav = page.getByRole('navigation', { name });
      await expect(nav.getByRole('link', { name: 'Tarefas e expedições' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      for (const at of [0, 12_000, 23_999]) {
        await nav.evaluate((element, time) => element.getAnimations({ subtree: true }).forEach((item) => { item.pause(); item.currentTime = time; }), at);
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
