import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Contatos no celular: cartões na mesma base do Acervo (phone-list.css).
const person = (id: string, fullName: string, more: object = {}) => ({
  organizationId: 'org', unitId: 'unit', id, nature: 'natural', fullName, tradeName: null, birthDate: null, birthplace: null, document: null, city: null,
  createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', ...more,
});
const people = [
  person('c1', 'Companhia Sintética Independente de Policiamento da Região Metropolitana', { nature: 'legal', tradeName: 'CSIP - UNIDADE SINTÉTICA (CENTRO)', parentPath: 'Órgão Sintético › Comando Regional Sintético' }),
  person('p1', 'Ana Sintética dos Santos', { birthDate: '1990-05-17', birthplace: 'Salvador/BA' }),
  person('p2', 'Bruno Sintético'),
  person('c2', 'Empresa Sintética Ltda', { nature: 'legal', birthDate: '2001-03-01' }),
];
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'person.read', 'person.manage', 'process.read'] } },
  'GET /people': (url) => ({ status: 200, body: { people: people.filter((item) => !url.searchParams.get('nature') || item.nature === url.searchParams.get('nature')), nextCursor: null } }),
  'GET /people/summary': { status: 200, body: { total: 4, natural: 2, legal: 2, recent: 0, generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /people/p2': { status: 200, body: { person: { ...people[2], documents: [], addresses: [], phones: [], whatsapps: [], emails: [], companies: [], members: [] } } },
  'GET /people/p2/processes': { status: 200, body: { processes: [] } },
  'GET /processes': { status: 200, body: { processes: [] } }, 'GET /process-sectors': { status: 200, body: { sectors: [] } },
  'GET /processes/summary': { status: 200, body: { total: 0, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations: [], classes: [], generatedAt: '2026-12-10T12:00:00.000Z' } },
};
const card = (page: Page, n: number) => page.locator('.people-table tbody tr').nth(n);
async function open(page: Page, width = 440) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, replies);
  await page.goto('/pessoas/lista');
  await expect(card(page, 3)).toBeVisible();
  return calls;
}
async function fits(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  for (let n = 0; n < people.length; n += 1) {
    const box = (await card(page, n).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThan(width === 320 ? 210 : 165);
  }
}

for (const width of [320, 440, 767]) test(`cartões dentro da tela, em ${width} px`, async ({ page }) => {
  await open(page, width);
  await fits(page, width);
});

test('nada sai da tela para quem chega do Acervo, com o CSS dele ainda carregado', async ({ page }) => {
  await open(page);
  await page.goto('/processos/acervo');
  await expect(page.getByRole('heading', { level: 1, name: 'Acervo' })).toBeVisible();
  await page.getByRole('button', { name: /menu/i }).first().click();
  const nav = page.getByRole('navigation');
  const contacts = nav.getByRole('link', { name: 'Contatos', exact: true });
  if (!await contacts.isVisible()) await nav.getByRole('button', { name: /^Pessoas/ }).click();
  await contacts.click();
  await expect(card(page, 3)).toBeVisible();
  await fits(page, 440);
});

test('o cartão mostra só o que existe e abre a ficha em qualquer ponto', async ({ page }) => {
  await open(page);
  await expect(page.locator('.phone-list__heading')).toContainText('4 pessoas');
  await expect(card(page, 0)).toContainText('Órgão Sintético › Comando Regional Sintético');
  await expect(card(page, 1)).toContainText('17/05/1990');
  await expect(card(page, 1)).toContainText('Salvador/BA');
  // Pessoa jurídica não mostra a data de constituição (Jorge, 28/12/2026).
  await expect(card(page, 3)).not.toContainText('01/03/2001');
  expect(await card(page, 2).innerText()).not.toMatch(/—|01\/12\/2026/);
  const box = (await card(page, 2).boundingBox())!;
  await page.mouse.click(box.x + box.width - 20, box.y + box.height - 8);
  await expect(page.getByRole('dialog', { name: 'Editar pessoa' }).getByLabel('Nome completo')).toHaveValue('Bruno Sintético');
});

test('a natureza fica a um toque e o cadastro ao lado do título', async ({ page }) => {
  const calls = await open(page);
  const group = page.getByRole('group', { name: 'Mostrar' });
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await group.getByRole('button', { name: 'Jurídicas 2' }).click();
  await expect(page.locator('.people-table tbody tr')).toHaveCount(2);
  await expect(group.getByRole('button', { name: 'Jurídicas 2' })).toHaveAttribute('aria-pressed', 'true');
  expect(calls.some((call) => call.key === 'GET /people' && call.query.includes('nature=legal'))).toBe(true);
  await page.getByRole('button', { name: 'Nova pessoa' }).click();
  await expect(page.getByRole('dialog', { name: 'Cadastrar pessoa' })).toBeVisible();
});

for (const theme of ['light', 'dark']) test(`texto legível nos cartões, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
  await installRgb(page);
  await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
  await open(page);
  await expect.poll(async () => (await worstContrast(page, page.locator('.app-main'), '.app-main')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
});

test('editar e remover um item da ficha são só o lápis e a lixeira, na mesma linha do item', async ({ page }) => {
  await open(page, 390);
  const detail = { ...people[2], documents: [], addresses: [{ street: 'Avenida Sintética', number: '315', complement: null, district: 'Centro', city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
    phones: [{ number: '73999990000', label: null, category: 'mobile', primary: true }, { number: '7332340000', label: null, category: 'landline', primary: false }], whatsapps: [], emails: [{ address: 'contato@exemplo.test' }], companies: [], members: [] };
  await page.route('**/people/p2', (route) => route.fulfill({ json: { person: detail } }));
  await card(page, 2).getByRole('button').click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  for (const name of ['telefone 1', 'endereço 1', 'e-mail 1']) {
    const [edit, remove] = [dialog.getByRole('button', { name: `Editar ${name}` }), dialog.getByRole('button', { name: `Remover ${name}` })];
    await expect(edit).toHaveText('');
    await expect(remove).toHaveText('');
    const [first, second] = [(await edit.boundingBox())!, (await remove.boundingBox())!];
    expect([first.width, first.height, second.width, second.height]).toEqual([40, 40, 40, 40]);
    const item = (await dialog.getByRole('group', { name: new RegExp(`^${name}$`, 'i') }).boundingBox())!;
    expect(item.height, name).toBeLessThan(64);
    expect(second.x + second.width).toBeLessThanOrEqual(item.x + item.width);
  }
  if (process.env.CAPTURE_DIR) { await dialog.getByRole('button', { name: 'Editar telefone 2' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.CAPTURE_DIR}/ficha-icones.png` }); }
  await dialog.getByRole('button', { name: 'Remover telefone 1' }).click();
  await expect(dialog.getByRole('button', { name: 'Remover telefone 2' })).toHaveCount(0);
});
