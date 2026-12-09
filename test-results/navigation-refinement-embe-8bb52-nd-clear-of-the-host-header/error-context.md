# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: navigation-refinement.spec.ts >> embedded mobile navigation remains vertical and clear of the host header
- Location: apps/law-web/e2e/navigation-refinement.spec.ts:139:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('iframe[title="Piloto sintético"]').contentFrame().getByRole('heading', { name: 'Gestão de Expedições' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('iframe[title="Piloto sintético"]').contentFrame().getByRole('heading', { name: 'Gestão de Expedições' }) with timeout 5000ms
  - waiting for locator('iframe[title="Piloto sintético"]').contentFrame().getByRole('heading', { name: 'Gestão de Expedições' })

```

```yaml
- text: Barra do site
- iframe
```

# Test source

```ts
  53  | };
  54  | 
  55  | 
  56  | test('desktop navigation groups are keyboard operable and identify the current route', async ({ page }) => {
  57  |   await mockApi(page, signedIn);
  58  |   await page.goto('/tasks');
  59  |   await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  60  |   const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  61  |   const group = nav.locator('details').filter({ has: page.locator('summary', { hasText: 'Operação' }) });
  62  |   const summary = group.locator('summary');
  63  |   await summary.focus();
  64  |   await page.keyboard.press('Enter');
  65  |   await expect(group).not.toHaveAttribute('open', '');
  66  |   await page.keyboard.press('Enter');
  67  |   await expect(group).toHaveAttribute('open', '');
  68  |   await expect(nav.getByRole('link', { name: 'Gestão de Expedições' })).toHaveAttribute('aria-current', 'page');
  69  | });
  70  | 
  71  | test('the bottom shortcut bar is absent on every screen', async ({ page }) => {
  72  |   await mockApi(page, dockReplies);
  73  |   for (const path of ['/tasks', '/central']) {
  74  |     await page.goto(path);
  75  |     await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  76  |     await expect(page.getByRole('navigation', { name: 'Atalhos de navegação' })).toHaveCount(0);
  77  |   }
  78  | });
  79  | 
  80  | test('mobile menu closes on Escape, returns focus and does not overflow the viewport', async ({ page }) => {
  81  |   await page.setViewportSize({ width: 375, height: 800 });
  82  |   await mockApi(page, signedIn);
  83  |   await page.goto('/tasks');
  84  |   const open = page.getByRole('button', { name: 'Abrir menu de navegação' });
  85  |   await open.click();
  86  |   const dialog = page.getByRole('dialog', { name: 'Navegação' });
  87  |   await expect(dialog).toBeVisible();
  88  |   await expect(dialog.getByRole('button', { name: 'Fechar' })).toBeFocused();
  89  |   await page.keyboard.press('Escape');
  90  |   await expect(dialog).not.toBeVisible();
  91  |   await expect(open).toBeFocused();
  92  |   expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  93  | });
  94  | 
  95  | for (const theme of ['light', 'dark'] as const) {
  96  |   test(`group headings and indicators contrast on the ${theme} sidebar and mobile menu`, async ({ page }) => {
  97  |     await mockApi(page, { ...signedIn, 'GET /me/view-preferences/tasks': { status: 200, body: { ...preferences, theme } } });
  98  |     await page.goto('/tasks');
  99  |     await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
  100 | 
  101 |     async function contrast(selector: string, surface: string): Promise<number[]> {
  102 |       return page.locator(selector).evaluateAll((headings, backgroundSelector) => {
  103 |         const rgb = (value: string) => {
  104 |           const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
  105 |           if (parts.length < 3 || (parts.length > 3 && parts[3] !== 1)) throw new Error(`Expected opaque RGB color: ${value}`);
  106 |           return parts.slice(0, 3);
  107 |         };
  108 |         const luminance = (color: number[]) => color.map((value) => {
  109 |           const channel = value / 255;
  110 |           return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  111 |         }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
  112 |         const surface = document.querySelector(backgroundSelector);
  113 |         if (!surface) throw new Error('Navigation background missing');
  114 |         const background = luminance(rgb(getComputedStyle(surface).backgroundColor));
  115 |         return headings.flatMap((heading) => {
  116 |           const indicator = heading.querySelector('span, .chevron');
  117 |           if (!indicator) throw new Error('Group indicator missing');
  118 |           return [heading, indicator].map((element) => {
  119 |             const foreground = luminance(rgb(getComputedStyle(element).color));
  120 |             return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  121 |           });
  122 |         });
  123 |       }, surface);
  124 |     }
  125 | 
  126 |     const sidebar = await contrast('.app-sidebar .app-navigation__group summary', '.app-sidebar');
  127 |     expect(sidebar).toHaveLength(4);
  128 |     sidebar.forEach((ratio) => expect(ratio).toBeGreaterThanOrEqual(4.5));
  129 | 
  130 |     await page.setViewportSize({ width: 375, height: 800 });
  131 |     await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  132 |     const mobile = await contrast('.app-mobile-menu .app-navigation__group summary', '.app-mobile-menu');
  133 |     expect(mobile).toHaveLength(4);
  134 |     mobile.forEach((ratio) => expect(ratio).toBeGreaterThanOrEqual(4.5));
  135 |   });
  136 | }
  137 | 
  138 | 
  139 | test('embedded mobile navigation remains vertical and clear of the host header', async ({ page }) => {
  140 |   await page.setViewportSize({ width: 390, height: 844 });
  141 |   await mockApi(page, {
  142 |     ...signedIn,
  143 |     'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'audit.read'] } },
  144 |   });
  145 |   await page.route('http://127.0.0.1:3400/__host-fixture', (route) => route.fulfill({
  146 |     status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="pt-BR"><body style="margin:0">
  147 |       <div data-testid="host-bar" style="position:fixed;z-index:10;top:8px;left:8px;right:8px;height:56px;background:#222">Barra do site</div>
  148 |       <iframe title="Piloto sintético" referrerpolicy="no-referrer" src="http://127.0.0.1:3400/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>
  149 |       </body></html>`,
  150 |   }));
  151 |   await page.goto('http://127.0.0.1:3400/__host-fixture');
  152 |   const pilot = page.frameLocator('iframe[title="Piloto sintético"]');
> 153 |   await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
      |                                                                              ^ Error: expect(locator).toBeVisible() failed
  154 |   const open = pilot.getByRole('button', { name: 'Abrir menu de navegação' });
  155 |   const hostBar = await page.getByTestId('host-bar').boundingBox();
  156 |   const trigger = await open.boundingBox();
  157 |   expect(trigger!.y).toBeGreaterThanOrEqual(hostBar!.y + hostBar!.height);
  158 |   await open.click();
  159 |   const dialog = pilot.getByRole('dialog', { name: 'Navegação' });
  160 |   await expect(dialog).toHaveAttribute('data-embedded', 'true');
  161 |   const close = dialog.getByRole('button', { name: 'Fechar' });
  162 |   await expect(close).toBeVisible();
  163 |   const barBox = await page.getByTestId('host-bar').boundingBox();
  164 |   const closeBox = await close.boundingBox();
  165 |   expect(barBox).not.toBeNull();
  166 |   expect(closeBox).not.toBeNull();
  167 |   expect(closeBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height);
  168 |   await expect(dialog.locator('.app-navigation__link')).toHaveCount(10);
  169 |   for (const list of await dialog.locator('.app-navigation__list').all()) {
  170 |     await expect(list).toHaveCSS('display', 'grid');
  171 |     expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  172 |     const links = list.locator('a');
  173 |     for (let i = 0; i < await links.count(); i++) {
  174 |       await links.nth(i).scrollIntoViewIfNeeded();
  175 |       await expect(links.nth(i)).toBeVisible();
  176 |     }
  177 |   }
  178 |   await expect(close).toBeInViewport();
  179 |   await close.click();
  180 |   await expect(dialog).not.toBeVisible();
  181 |   await expect(open).toBeFocused();
  182 |   await open.click();
  183 |   await page.keyboard.press('Escape');
  184 |   await expect(dialog).not.toBeVisible();
  185 |   await expect(open).toBeFocused();
  186 | });
  187 | 
  188 | test('standalone mobile menu does not reserve the embedded header offset', async ({ page }) => {
  189 |   await page.setViewportSize({ width: 390, height: 844 });
  190 |   await mockApi(page, signedIn);
  191 |   await page.goto('/tasks');
  192 |   await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  193 |   const dialog = page.getByRole('dialog', { name: 'Navegação' });
  194 |   await expect(dialog).toHaveAttribute('data-embedded', 'false');
  195 |   const box = await dialog.boundingBox();
  196 |   expect(box).not.toBeNull();
  197 |   expect(box!.y).toBeLessThan(64);
  198 |   await expect(dialog.locator('.app-navigation__list').first()).toHaveCSS('display', 'grid');
  199 | });
  200 | 
  201 | 
  202 | test('iframe from another identified host does not reserve the host bar offset', async ({ page }) => {
  203 |   await page.setViewportSize({ width: 390, height: 844 });
  204 |   await mockApi(page, signedIn);
  205 |   await page.route('http://127.0.0.1:3400/__other-host', (route) => route.fulfill({
  206 |     status: 200, contentType: 'text/html; charset=utf-8', body: '<iframe title="Outro host" src="/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>',
  207 |   }));
  208 |   await page.goto('http://127.0.0.1:3400/__other-host');
  209 |   const pilot = page.frameLocator('iframe[title="Outro host"]');
  210 |   const open = pilot.getByRole('button', { name: 'Abrir menu de navegação' });
  211 |   await expect(open).toBeVisible();
  212 |   await expect(pilot.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'false');
  213 |   const box = await open.boundingBox();
  214 |   expect(box!.y).toBeLessThan(64);
  215 |   await open.click();
  216 |   const dialog = pilot.getByRole('dialog', { name: 'Navegação' });
  217 |   await expect(dialog).toHaveAttribute('data-embedded', 'false');
  218 |   expect((await dialog.boundingBox())!.y).toBeLessThan(64);
  219 | });
  220 | 
  221 | 
  222 | for (const { width, top, height } of [{ width: 767, top: 8, height: 56 }, { width: 1280, top: 16, height: 64 }]) {
  223 |   test(`embedded shell clears the host header at ${width}px, standalone stays in place`, async ({ page }) => {
  224 |     await page.setViewportSize({ width, height: 844 });
  225 |     await mockApi(page, signedIn);
  226 |     await page.route('http://127.0.0.1:3400/__size-host', (route) => route.fulfill({
  227 |       status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><body style="margin:0">
  228 |         <div data-testid="host-bar" style="position:fixed;z-index:10;top:${top}px;left:8px;right:8px;height:${height}px;background:#222">Barra do site</div>
  229 |         <iframe title="Piloto" referrerpolicy="no-referrer" src="/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>
  230 |       </body></html>`,
  231 |     }));
  232 |     await page.goto('http://127.0.0.1:3400/__size-host');
  233 |     const pilot = page.frameLocator('iframe[title="Piloto"]');
  234 |     await expect(pilot.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'true');
  235 |     const bar = await page.getByTestId('host-bar').boundingBox();
  236 |     if (width < 768) {
  237 |       const brand = pilot.getByRole('link', { name: 'Fokus Law, início' });
  238 |       await expect(brand).toBeVisible();
  239 |       const brandBox = await brand.boundingBox();
  240 |       expect(brandBox!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  241 |       await brand.click();
  242 |       await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  243 |     } else {
  244 |       await expect(pilot.locator('.app-topbar')).toBeHidden();
  245 |       await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  246 |       const sidebar = await pilot.locator('.app-sidebar').boundingBox();
  247 |       expect(sidebar!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  248 |     }
  249 | 
  250 |     await page.goto('/tasks');
  251 |     await expect(page.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'false');
  252 |     const standaloneBar = await page.locator('.app-topbar').boundingBox();
  253 |     expect(standaloneBar!.y).toBe(0);
```