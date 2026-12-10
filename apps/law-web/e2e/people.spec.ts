import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const person = (id: string, fullName: string, kind: string, updatedAt = '2026-12-01T12:00:00.000Z') => ({
  organizationId: 'org', unitId: 'unit', id, fullName, kind, createdAt: '2026-12-01T12:00:00.000Z', updatedAt,
});
const people = [
  person('p1', 'Ana Vítima Sintética', 'victim'),
  person('p2', 'Bruno Réu Sintético', 'defendant', '2026-12-08T12:00:00.000Z'),
  person('p3', 'Carla Advogada Sintética', 'lawyer'),
];
const summary = {
  total: 3, recent: 2, byKind: { defendant: 1, witness: 0, victim: 1, lawyer: 1, other: 0 }, generatedAt: '2026-12-10T12:00:00.000Z',
};
const withAccess = (permissions: string[]): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } },
});
const reader = withAccess(['person.read']);
const manager = withAccess(['person.read', 'person.manage']);
const reads: Replies = {
  'GET /people': { status: 200, body: { people } },
  'GET /people/summary': { status: 200, body: summary },
};
const capture = process.env.CAPTURE_DIR;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (capture) { await page.waitForTimeout(1200); await page.screenshot({ path: `${capture}/${name}.png` }); }
};

test('shows the panel from the server summary, beyond the list limit (REI-701)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, 'GET /people/summary': { status: 200, body: {
    ...summary, total: 640, recent: 12, byKind: { defendant: 300, witness: 180, victim: 100, lawyer: 50, other: 10 },
  } } });
  await page.goto('/pessoas');
  await expect(page.locator('.processes-kpi').filter({ hasText: 'Pessoas cadastradas' })).toContainText('640');
  await expect(page.locator('.processes-kpi').filter({ hasText: 'Pessoas cadastradas' })).toContainText('+12 no mês');
  await expect(page.locator('.processes-kpi').filter({ hasText: 'Réus' })).toContainText('300');
  await expect(page.getByRole('heading', { name: 'Pessoas por tipo' })).toBeVisible();
  await expect(page.locator('.processes-bars li').first()).toContainText('Réus');
  expect(calls.some((call) => call.key === 'GET /people')).toBe(false);
  await shot(page, 'pessoas-painel');

  await page.getByRole('link', { name: 'Testemunhas' }).click();
  await expect(page).toHaveURL(/\/pessoas\/lista\?tipo=witness/);
  await expect(page.getByRole('button', { name: /Testemunhas/ })).toHaveAttribute('aria-pressed', 'true');
});

test('lists the people and filters by name and kind on the server', async ({ page }) => {
  const calls = await mockApi(page, { ...reader, ...reads });
  await page.goto('/pessoas/lista');
  const table = page.getByRole('table');
  await expect(table.getByRole('cell', { name: 'Ana Vítima Sintética' })).toBeVisible();
  await expect(table).toContainText('Vítima');
  await expect(table).toContainText('08/12/2026');
  await expect(page.getByRole('button', { name: 'Todos 3' })).toHaveAttribute('aria-pressed', 'true');
  // Quem só lê não vê cadastro nem edição.
  await expect(page.getByRole('button', { name: 'Cadastrar pessoa' })).toHaveCount(0);
  await expect(table.getByRole('button', { name: /Editar/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Contatos e partes' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'pessoas-lista');

  await page.getByLabel('Buscar por nome').fill('ana');
  await expect.poll(() => calls.some((call) => call.key === 'GET /people' && call.query === '?q=ana')).toBe(true);
  await page.getByRole('button', { name: 'Vítimas 1' }).click();
  await expect.poll(() => calls.some((call) => call.key === 'GET /people' && call.query === '?q=ana&kind=victim')).toBe(true);
});

test('registers a person from the menu action and edits only what changed', async ({ page }) => {
  const calls = await mockApi(page, {
    ...manager, ...reads,
    'POST /people': (_url, body) => ({ status: 201, body: { person: { ...person('p4', (body as { fullName: string }).fullName, (body as { kind: string }).kind) } } }),
    'PATCH /people/p2': (_url, body) => ({ status: 200, body: { person: { ...people[1], ...(body as object) } } }),
  });
  await page.goto('/pessoas');
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Nova pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toContainText('Informe o nome completo.');
  await expect(dialog).toContainText('Escolha o tipo.');
  await dialog.getByLabel('Nome completo').fill('  Davi   Testemunha Sintética ');
  await dialog.getByLabel('Testemunha').check();
  await shot(page, 'pessoas-cadastro');
  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'cadastrado' })).toContainText('Davi Testemunha Sintética cadastrado como testemunha.');
  const created = calls.find((call) => call.key === 'POST /people');
  expect(created?.body).toEqual({ fullName: 'Davi Testemunha Sintética', kind: 'witness' });
  expect(created?.csrf).toBe('csrf-synthetic');
  await expect(page).toHaveURL(/\/pessoas\/lista$/);

  await page.getByRole('button', { name: 'Editar Bruno Réu Sintético' }).click();
  const edit = page.getByRole('dialog', { name: 'Editar pessoa' });
  await expect(edit.getByLabel('Nome completo')).toHaveValue('Bruno Réu Sintético');
  await expect(edit.getByLabel('Réu')).toBeChecked();
  await edit.getByLabel('Outro').check();
  await edit.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(edit).toHaveCount(0);
  expect(calls.find((call) => call.key === 'PATCH /people/p2')?.body).toEqual({ kind: 'other' });
});

test('keeps the dialog open and explains a refused registration', async ({ page }) => {
  await mockApi(page, { ...manager, ...reads, 'POST /people': { status: 403, body: { error: 'permission_denied' } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await dialog.getByLabel('Nome completo').fill('Pessoa Sintética');
  await dialog.getByLabel('Vítima').check();
  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Seu perfil não permite alterar o cadastro de pessoas.');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('shows the empty, not found, error and no-permission states', async ({ page }) => {
  await mockApi(page, { ...manager, 'GET /people': { status: 200, body: { people: [] } },
    'GET /people/summary': { status: 200, body: { ...summary, total: 0, recent: 0, byKind: { defendant: 0, witness: 0, victim: 0, lawyer: 0, other: 0 } } } });
  await page.goto('/pessoas');
  await expect(page.getByRole('heading', { name: 'Nenhuma pessoa cadastrada' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cadastrar pessoa' })).toHaveAttribute('href', '/pessoas/lista?nova=pessoa');
  await page.goto('/pessoas/lista');
  await expect(page.getByRole('heading', { name: 'Nenhuma pessoa cadastrada' })).toBeVisible();
  await page.getByLabel('Buscar por nome').fill('zzz');
  await expect(page.getByRole('heading', { name: 'Nenhuma pessoa encontrada' })).toBeVisible();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockApi(page, { ...manager, 'GET /people': { status: 500, body: { error: 'x' } }, 'GET /people/summary': { status: 500, body: { error: 'x' } } });
  await page.goto('/pessoas/lista');
  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as pessoas' })).toBeVisible();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockApi(page, signedIn);
  await page.goto('/pessoas/lista');
  await expect(page.getByRole('heading', { name: 'Sem permissão para ver as pessoas' })).toBeVisible();
});
