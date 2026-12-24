import { expect, test, type Page } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// REI-931: controle sem cor declarada sai azul no iPhone. No Chromium o mesmo esquecimento sai preto ou branco puro,
// que não existem no modelo visual do Law; o teste procura essa cor.
const everything = [...authorization.permissions, 'work.create', 'process.read', 'process.create', 'work.catalog.manage',
  'profiles.read', 'profiles.manage', 'audit.read', 'agenda.manage', 'absences.manage', 'person.read', 'person.manage',
  'process.catalog.manage', 'unit.policies.manage', 'work.assign', 'work.update'];
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, role: 'administrator', permissions: everything } },
  'GET /agenda/events': { status: 200, body: [] }, 'GET /agenda/absences': { status: 200, body: [] }, 'GET /agenda/absent': { status: 200, body: [] },
};
const open = async (page: Page, theme: string, route: string) => {
  await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies);
  await page.goto(route);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};

test('leaves no button or field with the colour of the browser', async ({ page }) => {
  for (const route of ['/', '/expedicoes/tarefas', '/processos/acervo', '/pessoas/lista', '/sistema/agenda', '/sistema/setores', '/sistema/usuarios', '/expedicoes/configuracao/modelos']) {
    await open(page, 'light', route);
    const plain = await page.locator('button, select, input').evaluateAll((elements) => elements
      .filter((element) => getComputedStyle(element).color === 'rgb(0, 0, 0)').map((element) => element.outerHTML.slice(0, 120)));
    expect(plain, route).toEqual([]);
  }
});

for (const theme of ['light', 'dark']) {
  test(`lights a ticked checkbox with the neon of the model, ${theme} theme`, async ({ page }) => {
    await open(page, theme, '/processos/acervo');
    await page.getByRole('button', { name: 'Display' }).click();
    const box = page.locator('label:has(input[type="checkbox"]) input').first();
    const mark = theme === 'light' ? 'rgb(124, 77, 219)' : 'rgb(189, 157, 255)';
    await box.setChecked(false);
    await page.mouse.move(0, 0);
    await expect(box).toHaveCSS('box-shadow', 'none');
    await box.setChecked(true);
    await expect(box).toHaveCSS('background-color', mark);
    await expect(box).not.toHaveCSS('box-shadow', 'none');
  });
}
