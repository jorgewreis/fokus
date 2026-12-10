import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const CPF = '52998224725';
const person = (id: string, fullName: string, extra: Record<string, unknown> = {}) => ({
  organizationId: 'org', unitId: 'unit', id, fullName, birthDate: null, birthplace: null,
  createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', ...extra,
});
const people = [
  person('p1', 'Ana Sintética', { birthDate: '1990-05-17', birthplace: 'Salvador/BA' }),
  person('p2', 'Bruno Sintético', { updatedAt: '2026-12-08T12:00:00.000Z' }),
  person('p3', 'Carla Sintética', { birthplace: 'Ilhéus/BA' }),
];
const anaDetail = {
  ...people[0],
  documents: [{ type: 'cpf', number: CPF, issuer: null }, { type: 'rg', number: '1234567', issuer: 'SSP/BA' }],
  addresses: [{ street: 'Rua Sintética', number: '10', complement: null, district: 'Centro', city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
  phones: [{ number: '73999990000', label: 'Celular' }],
  emails: [{ address: 'ana@exemplo.test' }],
};
const summary = { total: 3, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' };
const withAccess = (permissions: string[]): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } },
});
const reader = withAccess(['person.read']);
const manager = withAccess(['person.read', 'person.manage']);
const reads: Replies = {
  'GET /people': { status: 200, body: { people } },
  'GET /people/summary': { status: 200, body: summary },
  'GET /people/p1': { status: 200, body: { person: anaDetail } },
};
const capture = process.env.CAPTURE_DIR;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (capture) { await page.waitForTimeout(1200); await page.screenshot({ path: `${capture}/${name}.png` }); }
};

test('shows the panel from the server summary, without person kinds (REI-701)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, 'GET /people/summary': { status: 200, body: { ...summary, total: 640, recent: 12 } } });
  await page.goto('/pessoas');
  await expect(page.locator('.processes-kpi').filter({ hasText: 'Pessoas cadastradas' })).toContainText('640');
  await expect(page.locator('.processes-kpi').filter({ hasText: 'Novas no mês' })).toContainText('12');
  await expect(page.getByRole('status').filter({ hasText: 'vínculo com o processo' })).toBeVisible();
  await expect(page.getByText('Réus', { exact: true })).toHaveCount(0);
  expect(calls.some((call) => call.key === 'GET /people')).toBe(false);
  await shot(page, 'pessoas-painel');
});

test('lists the people, searches by name on the server and opens a read-only record', async ({ page }) => {
  const calls = await mockApi(page, { ...reader, ...reads });
  await page.goto('/pessoas/lista');
  const table = page.getByRole('table');
  await expect(table.getByRole('button', { name: 'Ana Sintética' })).toBeVisible();
  await expect(table).toContainText('17/05/1990');
  await expect(table).toContainText('Salvador/BA');
  await expect(table).toContainText('08/12/2026');
  await expect(table.getByRole('columnheader', { name: 'Tipo' })).toHaveCount(0);
  await expect(page.getByText('3 pessoas na unidade')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cadastrar pessoa' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Contatos e partes' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'pessoas-lista');

  await page.getByLabel('Buscar por nome').fill('ana');
  await expect.poll(() => calls.some((call) => call.key === 'GET /people' && call.query === '?q=ana')).toBe(true);

  await table.getByRole('button', { name: 'Ana Sintética' }).click();
  const record = page.getByRole('dialog', { name: 'Ficha da pessoa' });
  await expect(record.getByLabel('Nome completo')).toHaveValue('Ana Sintética');
  await expect(record.getByLabel('Nome completo')).toBeDisabled();
  await expect(record.getByRole('group', { name: 'Documento 1' }).getByLabel('Número')).toHaveValue('529.982.247-25');
  await expect(record.getByRole('group', { name: 'Endereço 1' }).getByLabel('CEP')).toHaveValue('45650-000');
  await expect(record.getByRole('group', { name: 'Telefone 1' }).getByLabel('Telefone', { exact: true })).toHaveValue('(73) 99999-0000');
  await expect(record.getByRole('button', { name: /Salvar|Adicionar|Remover/ })).toHaveCount(0);
  await record.getByRole('button', { name: 'Fechar' }).click();
  await expect(record).toHaveCount(0);
});

test('registers a full person from the menu action, sending clean values', async ({ page }) => {
  const calls = await mockApi(page, {
    ...manager, ...reads,
    'POST /people': (_url, body) => ({ status: 201, body: { person: { ...person('p4', (body as { fullName: string }).fullName), ...(body as object) } } }),
  });
  await page.goto('/pessoas');
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Nova pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Tipo')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toContainText('Informe o nome completo.');

  await dialog.getByLabel('Nome completo').fill('  Davi   Sintético ');
  await dialog.getByLabel('Data de nascimento').fill('1985-03-02');
  await dialog.getByLabel('Naturalidade').fill('Itabuna/BA');
  await dialog.getByRole('button', { name: '+ Adicionar documento' }).click();
  const document = dialog.getByRole('group', { name: 'Documento 1' });
  await document.getByLabel('Número').fill('52998224724');
  await dialog.getByRole('button', { name: '+ Adicionar telefone' }).click();
  await dialog.getByRole('group', { name: 'Telefone 1' }).getByLabel('Telefone', { exact: true }).fill('73988887777');
  await dialog.getByRole('button', { name: '+ Adicionar endereço' }).click();
  const address = dialog.getByRole('group', { name: 'Endereço 1' });
  await address.getByLabel('Logradouro').fill('Avenida Sintética');
  await address.getByLabel('Cidade').fill('Itabuna');
  await address.getByLabel('CEP').fill('45600000');
  await dialog.getByRole('button', { name: '+ Adicionar e-mail' }).click();
  await dialog.getByRole('group', { name: 'E-mail 1' }).getByLabel('E-mail', { exact: true }).fill('davi@exemplo.test');

  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(document).toContainText('CPF inválido');
  await document.getByLabel('Número').fill(CPF);
  await expect(document.getByLabel('Número')).toHaveValue('529.982.247-25');
  await expect(dialog.getByRole('group', { name: 'Telefone 1' }).getByLabel('Telefone', { exact: true })).toHaveValue('(73) 98888-7777');
  await dialog.evaluate((element) => { element.scrollTop = 0; });
  await shot(page, 'pessoas-cadastro-1');
  await dialog.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await shot(page, 'pessoas-cadastro-2');

  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'cadastrada' })).toContainText('Davi Sintético cadastrada.');
  const created = calls.find((call) => call.key === 'POST /people');
  expect(created?.body).toEqual({
    fullName: 'Davi Sintético', birthDate: '1985-03-02', birthplace: 'Itabuna/BA',
    documents: [{ type: 'cpf', number: CPF, issuer: null }],
    addresses: [{ street: 'Avenida Sintética', number: null, complement: null, district: null, city: 'Itabuna', state: 'BA', postalCode: '45600000' }],
    phones: [{ number: '73988887777', label: null }],
    emails: [{ address: 'davi@exemplo.test' }],
  });
  expect(created?.csrf).toBe('csrf-synthetic');
  await expect(page).toHaveURL(/\/pessoas\/lista$/);
});

test('edits a person and explains a CPF that belongs to someone else', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads, 'PATCH /people/p1': { status: 409, body: { error: 'person_cpf_taken' } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Ana Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await expect(dialog.getByLabel('Nome completo')).toHaveValue('Ana Sintética');
  await dialog.getByRole('button', { name: 'Remover telefone 1' }).click();
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Este CPF já pertence a outra pessoa cadastrada na unidade. Busque por ela na lista.');
  const sent = calls.find((call) => call.key === 'PATCH /people/p1')?.body as { phones: unknown[]; documents: unknown[] };
  expect(sent.phones).toEqual([]);
  expect(sent.documents).toEqual([{ type: 'cpf', number: CPF, issuer: null }, { type: 'rg', number: '1234567', issuer: 'SSP/BA' }]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('shows the empty, not found, error and no-permission states', async ({ page }) => {
  await mockApi(page, { ...manager, 'GET /people': { status: 200, body: { people: [] } },
    'GET /people/summary': { status: 200, body: { ...summary, total: 0, recent: 0 } } });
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
