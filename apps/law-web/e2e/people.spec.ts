import { expect, test, type Locator } from '@playwright/test';
import { addDays, todayInCourt } from '../lib/dates';
import { authorization, mockApi, signedIn, type Replies } from './support';

const CPF = '52998224725';

/** Abre o formulário de um item pelo "+" da seção: ele só aparece quando pedido, com o foco no primeiro campo. */
async function openEntry(dialog: Locator, name: string) {
  await dialog.getByRole('button', { name, exact: true }).click();
  const form = dialog.getByRole('group', { name, exact: true });
  await expect(form).toBeVisible();
  return form;
}
const CNPJ = '11222333000181';
const person = (id: string, fullName: string, extra: Record<string, unknown> = {}) => ({
  organizationId: 'org', unitId: 'unit', id, nature: 'natural', fullName, tradeName: null, birthDate: null, birthplace: null,
  // Itens da lista trazem documento mascarado e cidade (lawPersonListItemSchema); o cadastro completo tem as listas inteiras.
  document: null, city: null,
  createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', ...extra,
});
const people = [
  person('p1', 'Ana Sintética', { birthDate: '1990-05-17', birthplace: 'Salvador/BA' }),
  person('p2', 'Bruno Sintético', { updatedAt: '2026-12-08T12:00:00.000Z' }),
  person('p3', 'Carla Sintética', { birthplace: 'Ilhéus/BA' }),
  person('c1', 'Empresa Sintética Ltda', { nature: 'legal', tradeName: 'Sintética Comércio', birthDate: '2001-03-01' }),
];
const companies = [people[3]];
const anaDetail = {
  ...people[0],
  documents: [{ type: 'cpf', number: CPF, issuer: null }, { type: 'rg', number: '1234567', issuer: 'SSP/BA' }],
  addresses: [{ street: 'Rua Sintética', number: '10', complement: null, district: 'Centro', city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
  phones: [{ number: '73999990000', label: 'Celular', category: 'mobile', primary: true }],
  whatsapps: [{ number: '73999990000', label: null, primary: true }],
  emails: [{ address: 'ana@exemplo.test' }],
  companies: [{ companyId: 'c1', companyName: 'Empresa Sintética Ltda', role: 'Sócia' }],
  members: [],
};
const companyDetail = {
  ...people[3],
  documents: [{ type: 'cnpj', number: CNPJ, issuer: null }], addresses: [], phones: [], whatsapps: [], emails: [], companies: [],
  members: [{ personId: 'p1', fullName: 'Ana Sintética', role: 'Sócia' }],
};
const summary = { total: 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' };
const withAccess = (permissions: string[]): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } },
});
const reader = withAccess(['person.read', 'process.read']);
const manager = withAccess(['person.read', 'person.manage', 'process.read']);
const deleter = withAccess(['person.read', 'person.manage', 'person.delete', 'process.read']);
const reads: Replies = {
  'GET /people': (url) => {
    if (url.searchParams.get('nature') !== 'legal') return { status: 200, body: { people, nextCursor: null } };
    const query = (url.searchParams.get('q') ?? '').toLowerCase();
    return { status: 200, body: { people: companies.filter((company) => company.fullName.toLowerCase().includes(query)), nextCursor: null } };
  },
  'GET /people/summary': { status: 200, body: summary },
  'GET /people/p1': { status: 200, body: { person: anaDetail } },
  'GET /people/c1': { status: 200, body: { person: companyDetail } },
  'GET /people/p1/processes': { status: 200, body: { processes: [
    { cnj: '9000705-52.2026.8.05.0001', role: 'victim', className: 'Ação Penal', confidentialityLevel: 0, linkedAt: '2026-12-05T12:00:00.000Z' }] } },
  'GET /people/c1/processes': { status: 200, body: { processes: [] } },
  'GET /people/postal-codes/45600000': { status: 200, body: { postalCode: '45600000', street: 'Avenida Sintética', district: 'Centro', city: 'Itabuna', state: 'BA' } },
};
const capture = process.env.CAPTURE_DIR;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (capture) { await page.waitForTimeout(1200); await page.screenshot({ path: `${capture}/${name}.png` }); }
};

test('shows the panel from the server summary, without person kinds (REI-701)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, 'GET /people/summary': { status: 200, body: { ...summary, total: 640, natural: 610, legal: 30, recent: 12, byRole: { defendant: 7, victim: 3 } } } });
  await page.goto('/pessoas');
  await expect(page.getByRole('article', { name: 'Pessoas cadastradas', exact: true })).toContainText('640');
  await expect(page.getByRole('article', { name: 'Pessoas físicas', exact: true })).toContainText('610');
  await expect(page.getByRole('article', { name: 'Pessoas jurídicas', exact: true })).toContainText('30');
  await expect(page.getByRole('article', { name: 'Novas no mês', exact: true })).toContainText('12');
  const roles = page.getByRole('region', { name: 'Pessoas por papel nos processos' });
  await expect(roles).toContainText('Réu7');
  await expect(roles).toContainText('Vítima3');
  await expect(roles).toContainText('Defensor público0');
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
  await expect(table.getByRole('row').filter({ hasText: 'Empresa Sintética Ltda' })).toContainText('Pessoa jurídica');
  await expect(table.getByRole('row').filter({ hasText: 'Empresa Sintética Ltda' })).toContainText('Sintética Comércio');
  await expect(table.getByRole('row').filter({ hasText: 'Empresa Sintética Ltda' })).not.toContainText('anos');
  await expect(table.getByRole('columnheader', { name: 'Tipo' })).toHaveCount(0);
  await expect(page.getByText('4 pessoas na unidade')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cadastrar pessoa' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Contatos' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'pessoas-lista');

  await page.getByLabel('Buscar por nome').fill('ana');
  await expect.poll(() => calls.some((call) => call.key === 'GET /people' && call.query === '?q=ana')).toBe(true);
  await page.getByLabel('Natureza').selectOption('legal');
  await expect.poll(() => calls.some((call) => call.key === 'GET /people' && call.query === '?q=ana&nature=legal')).toBe(true);
  await page.getByLabel('Buscar por nome').fill('');
  await expect(table.getByRole('button', { name: 'Ana Sintética' })).toHaveCount(0);
  await page.getByLabel('Natureza').selectOption('');

  await table.getByRole('button', { name: 'Ana Sintética' }).click();
  const record = page.getByRole('dialog', { name: 'Ficha da pessoa' });
  await expect(record.getByLabel('Nome completo')).toHaveValue('Ana Sintética');
  await expect(record.getByLabel('Nome completo')).toBeDisabled();
  await expect(record.getByRole('group', { name: 'Documento 1' })).toContainText('529.982.247-25');
  await expect(record.getByRole('group', { name: 'Endereço 1' })).toContainText('45650-000');
  await expect(record.getByRole('group', { name: 'Telefone 1' })).toContainText('(73) 99999-0000');
  await expect(record.getByRole('group', { name: 'Vínculo 1' })).toContainText('Empresa Sintética Ltda · Sócia');
  await expect(record.getByRole('group', { name: 'Novo vínculo' })).toHaveCount(0);
  await expect(record.getByRole('button', { name: /^Novo / })).toHaveCount(0);
  await expect(record.getByRole('button', { name: /Salvar|Adicionar|Remover|Vincular/ })).toHaveCount(0);
  await record.getByRole('button', { name: 'Fechar' }).click();
  await expect(record).toHaveCount(0);

  await table.getByRole('button', { name: 'Empresa Sintética Ltda' }).click();
  const company = page.getByRole('dialog', { name: 'Ficha da pessoa' });
  await expect(company.getByText('Pessoa jurídica', { exact: true })).toBeVisible();
  await expect(company.getByLabel('Razão social')).toHaveValue('Empresa Sintética Ltda');
  await expect(company.getByLabel('Nome fantasia')).toHaveValue('Sintética Comércio');
  await expect(company.getByLabel(/^Data de/)).toHaveCount(0);
  await expect(company.getByLabel('Naturalidade (cidade)')).toHaveCount(0);
  await expect(company.getByRole('group', { name: 'Documento 1' })).toContainText('11.222.333/0001-81');
  // Só a quantidade; a lista completa abre a pedido, também para quem só lê.
  const members = company.getByRole('region', { name: 'Pessoas físicas vinculadas' });
  await expect(members).toContainText('1 pessoa vinculada');
  await expect(members).not.toContainText('Ana Sintética');
  await members.getByRole('button', { name: 'Ver lista completa de pessoas' }).click();
  await expect(members).toContainText('Ana Sintética · Sócia');
  await shot(page, 'pessoas-juridica-ficha');
  await company.getByRole('button', { name: 'Fechar' }).click();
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
  // Os formulários de item ficam fechados: cada seção mostra só o "+" que abre o seu.
  await expect(dialog.getByRole('group', { name: 'Novo documento' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Novo documento', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.getByRole('radio', { name: 'Pessoa física' })).toBeChecked();

  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toContainText('Informe o nome completo.');

  // Tudo em maiúsculas vira iniciais maiúsculas ao sair do campo, com as partículas em minúsculas.
  await dialog.getByLabel('Nome completo').fill('  DAVI   DOS SANTOS SINTÉTICO ');
  await dialog.getByLabel('Data de nascimento').focus();
  await expect(dialog.getByLabel('Nome completo')).toHaveValue('Davi dos Santos Sintético');
  await dialog.getByLabel('Data de nascimento').fill('1985-03-02');
  await dialog.getByLabel('Naturalidade (UF)').selectOption('BA');
  await dialog.getByLabel('Naturalidade (cidade)').fill('Itabuna');
  // O "+" abre o formulário com o foco no primeiro campo; o botão adiciona o item à lista logo abaixo e fecha o formulário.
  const documentForm = await openEntry(dialog, 'Novo documento');
  await expect(documentForm.getByLabel('Tipo')).toHaveValue('cpf');
  await expect(documentForm.getByLabel('Tipo')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Novo documento', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await documentForm.getByLabel('Número').fill('52998224724');
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await expect(documentForm).toContainText('CPF inválido');
  await documentForm.getByLabel('Número').fill(CPF);
  await expect(documentForm.getByLabel('Número')).toHaveValue('529.982.247-25');
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await expect(dialog.getByRole('group', { name: 'Documento 1' })).toContainText('529.982.247-25');
  await expect(documentForm).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Novo documento', exact: true })).toBeFocused();
  await (await openEntry(dialog, 'Novo telefone')).getByLabel('Telefone', { exact: true }).fill('73988887777');
  await dialog.getByRole('button', { name: 'Adicionar telefone' }).click();
  await expect(dialog.getByRole('group', { name: 'Telefone 1' })).toContainText('(73) 98888-7777');
  await expect(dialog.getByRole('group', { name: 'Telefone 1' })).toContainText('Principal');
  // O CEP vem primeiro: com os oito dígitos, a consulta preenche o endereço e leva ao número.
  const addressForm = await openEntry(dialog, 'Novo endereço');
  await expect(addressForm.getByLabel('CEP')).toBeFocused();
  await addressForm.getByLabel('CEP').fill('45600000');
  await expect(addressForm.getByLabel('Logradouro')).toHaveValue('Avenida Sintética');
  await expect(addressForm.getByLabel('Bairro')).toHaveValue('Centro');
  await expect(addressForm.getByLabel('Cidade')).toHaveValue('Itabuna');
  await expect(addressForm.getByLabel('UF')).toHaveValue('BA');
  await expect(addressForm.getByLabel('Número')).toBeFocused();
  // O que o CEP devolveu fica bloqueado até o CEP mudar (dicionário de domínio); complemento e número seguem livres.
  await expect(addressForm.getByLabel('Logradouro')).not.toBeEditable();
  await expect(addressForm.getByLabel('UF')).toBeDisabled();
  await expect(addressForm.getByLabel('Complemento')).toBeEditable();
  await expect(addressForm).toContainText('Endereço preenchido pelo CEP');
  await dialog.getByRole('button', { name: 'Adicionar endereço' }).click();
  await expect(dialog.getByRole('group', { name: 'Endereço 1' })).toContainText('Avenida Sintética');
  // O Enter no formulário do item adiciona o item, sem enviar a ficha inteira.
  const emailForm = await openEntry(dialog, 'Novo e-mail');
  await emailForm.getByLabel('E-mail', { exact: true }).fill('davi@exemplo.test');
  await emailForm.getByLabel('E-mail', { exact: true }).press('Enter');
  await expect(dialog.getByRole('group', { name: 'E-mail 1' })).toContainText('davi@exemplo.test');
  expect(calls.some((call) => call.key === 'POST /people')).toBe(false);
  // O vínculo segue o mesmo modelo dos outros itens: mini formulário, botão de vincular e a lista logo abaixo.
  const link = await openEntry(dialog, 'Novo vínculo');
  await link.getByRole('combobox', { name: /^Pessoa jurídica/ }).selectOption({ label: 'Empresa Sintética Ltda (Sintética Comércio)' });
  // A busca vai ao servidor, e a escolha feita continua na lista mesmo fora do novo resultado; o Enter na busca não vincula.
  await link.getByLabel('Buscar pessoa jurídica').fill('outra');
  await link.getByLabel('Buscar pessoa jurídica').press('Enter');
  await expect.poll(() => calls.some((call) => call.key === 'GET /people' && call.query === '?nature=legal&q=outra')).toBe(true);
  await expect(link.getByRole('combobox', { name: /^Pessoa jurídica/ })).toHaveValue('c1');
  await expect(dialog.getByRole('group', { name: 'Vínculo 1' })).toHaveCount(0);
  await link.getByLabel('Função').fill('Representante legal');
  await dialog.getByRole('button', { name: 'Vincular pessoa jurídica' }).click();
  await expect(dialog.getByRole('group', { name: 'Vínculo 1' })).toContainText('Empresa Sintética Ltda (Sintética Comércio) · Representante legal');

  // Dados digitados num formulário de item e não adicionados não se perdem em silêncio.
  const pendingPhone = await openEntry(dialog, 'Novo telefone');
  await pendingPhone.getByLabel('Telefone', { exact: true }).fill('7333331111');
  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(pendingPhone).toContainText('Clique em Adicionar');
  expect(calls.some((call) => call.key === 'POST /people')).toBe(false);
  // O Esc no formulário do item só fecha o formulário (sem guardar), não a ficha.
  await pendingPhone.getByLabel('Telefone', { exact: true }).press('Escape');
  await expect(pendingPhone).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('Há dados digitados');
  await expect(dialog.getByRole('list', { name: 'Telefones informados' }).locator('li')).toHaveCount(1);
  await dialog.evaluate((element) => { element.scrollTop = 0; });
  await shot(page, 'pessoas-cadastro-1');
  await dialog.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await shot(page, 'pessoas-cadastro-2');

  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'cadastro feito' })).toContainText('Davi dos Santos Sintético: cadastro feito.');
  const created = calls.find((call) => call.key === 'POST /people');
  expect(created?.body).toEqual({
    nature: 'natural', fullName: 'Davi dos Santos Sintético', birthDate: '1985-03-02', birthplace: 'Itabuna/BA',
    companies: [{ companyId: 'c1', role: 'Representante legal' }],
    documents: [{ type: 'cpf', number: CPF, issuer: null }],
    addresses: [{ street: 'Avenida Sintética', number: null, complement: null, district: 'Centro', city: 'Itabuna', state: 'BA', postalCode: '45600000' }],
    phones: [{ number: '73988887777', label: null, category: 'mobile', primary: true }],
    whatsapps: [],
    emails: [{ address: 'davi@exemplo.test' }],
  });
  expect(created?.csrf).toBe('csrf-synthetic');
  await expect(page).toHaveURL(/\/pessoas\/lista$/);
});

test('splits a saved Cidade/UF into UF and city and edits a listed phone in the form that its Editar opens', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads, 'PATCH /people/p1': (_url, body) => ({ status: 200, body: { person: { ...people[0], ...(body as object) } } }) });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Ana Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await expect(dialog.getByLabel('Naturalidade (UF)')).toHaveValue('BA');
  await expect(dialog.getByLabel('Naturalidade (cidade)')).toHaveValue('Salvador');
  await dialog.getByRole('button', { name: 'Editar telefone 1' }).click();
  const form = dialog.getByRole('group', { name: 'Novo telefone' });
  await expect(form.getByLabel('Telefone', { exact: true })).toHaveValue('(73) 99999-0000');
  await form.getByLabel('Descrição').fill('Trabalho');
  await dialog.getByRole('button', { name: 'Atualizar telefone' }).click();
  await expect(dialog.getByRole('group', { name: 'Telefone 1' })).toContainText('Trabalho');
  await expect(dialog.getByRole('group', { name: 'Telefone 1' })).toContainText('Principal');
  await dialog.getByLabel('Naturalidade (cidade)').fill('Lauro de Freitas');
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect.poll(() => calls.some((call) => call.key === 'PATCH /people/p1')).toBe(true);
  const sent = calls.find((call) => call.key === 'PATCH /people/p1')?.body as { birthplace: string; phones: Array<{ label: string; primary: boolean }> };
  expect(sent.birthplace).toBe('Lauro de Freitas/BA');
  expect(sent.phones).toHaveLength(1);
  expect(sent.phones[0]).toMatchObject({ label: 'Trabalho', primary: true });
});

test('does not add an eleventh item with Enter when the list is full', async ({ page }) => {
  await mockApi(page, { ...manager, ...reads });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  const form = dialog.getByRole('group', { name: 'Novo e-mail' });
  const field = form.getByLabel('E-mail', { exact: true });
  for (let index = 1; index <= 10; index += 1) {
    await openEntry(dialog, 'Novo e-mail');
    await field.fill(`pessoa${index}@exemplo.test`);
    await field.press('Enter');
  }
  await expect(dialog.getByRole('list', { name: 'E-mails informados' }).locator('li')).toHaveCount(10);
  await openEntry(dialog, 'Novo e-mail');
  await expect(dialog.getByRole('button', { name: 'Adicionar e-mail' })).toBeDisabled();
  await field.fill('onze@exemplo.test');
  await field.press('Enter');
  await expect(dialog.getByRole('list', { name: 'E-mails informados' }).locator('li')).toHaveCount(10);
  await expect(form).toContainText('Limite de itens atingido');
});

test('drops the document being edited when the nature changes, so the update adds instead of replacing', async ({ page }) => {
  await mockApi(page, { ...manager, ...reads });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  const form = await openEntry(dialog, 'Novo documento');
  await form.getByLabel('Número').fill(CPF);
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await openEntry(dialog, 'Novo documento');
  await form.getByLabel('Tipo').selectOption('other');
  await form.getByLabel('Número').fill('1234567');
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await dialog.getByRole('button', { name: 'Editar documento 1' }).click();
  await dialog.getByRole('radio', { name: 'Pessoa jurídica' }).check();
  await expect(dialog.getByRole('button', { name: 'Atualizar documento' })).toHaveCount(0);
  await expect(form).toBeVisible();
  await form.getByLabel('Número').fill(CNPJ);
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await expect(dialog.getByRole('list', { name: 'Documentos informados' }).locator('li')).toHaveCount(2);
});

test('registers a legal person with CNPJ and trade name', async ({ page }) => {
  const calls = await mockApi(page, {
    ...manager, ...reads,
    'POST /people': (_url, body) => ({ status: 201, body: { person: { ...companyDetail, id: 'c2', members: [], ...(body as object) } } }),
  });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await dialog.getByLabel('Naturalidade (cidade)').fill('Salvador');
  await dialog.getByRole('radio', { name: 'Pessoa jurídica' }).check();
  await expect(dialog.getByLabel('Naturalidade (cidade)')).toHaveCount(0);
  await expect(dialog.getByRole('group', { name: 'Novo vínculo' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toContainText('Informe a razão social.');
  await dialog.getByLabel('Razão social').fill('Comércio Sintético S.A.');
  await dialog.getByLabel('Nome fantasia').fill('Loja Sintética');
  await expect(dialog.getByLabel(/^Data de/)).toHaveCount(0);
  const document = await openEntry(dialog, 'Novo documento');
  await expect(document.getByLabel('Tipo')).toHaveValue('cnpj');
  await expect(document.getByLabel('Tipo').locator('option')).toHaveText(['CNPJ', 'Outro']);
  await document.getByLabel('Número').fill('11222333000182');
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await expect(document).toContainText('CNPJ inválido');
  await document.getByLabel('Número').fill(CNPJ);
  await expect(document.getByLabel('Número')).toHaveValue('11.222.333/0001-81');
  await dialog.getByRole('button', { name: 'Adicionar documento' }).click();
  await expect(dialog.getByRole('group', { name: 'Documento 1' })).toContainText('11.222.333/0001-81');
  await dialog.evaluate((element) => { element.scrollTop = 0; });
  await shot(page, 'pessoas-juridica-cadastro');
  await dialog.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /people')?.body).toEqual({
    nature: 'legal', fullName: 'Comércio Sintético S.A.', tradeName: 'Loja Sintética', birthDate: null,
    documents: [{ type: 'cnpj', number: CNPJ, issuer: null }], addresses: [], phones: [], whatsapps: [], emails: [],
  });
});

test('edits a person and explains a CPF that belongs to someone else', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads, 'PATCH /people/p1': { status: 409, body: { error: 'person_tax_id_taken' } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Ana Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await expect(dialog.getByLabel('Nome completo')).toHaveValue('Ana Sintética');
  await dialog.getByRole('button', { name: 'Remover telefone 1' }).click();
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Este CPF ou CNPJ já pertence a outro contato da unidade. Busque por ele na lista.');
  const sent = calls.find((call) => call.key === 'PATCH /people/p1')?.body as Record<string, unknown>;
  expect(sent).not.toHaveProperty('nature');
  expect(sent.companies).toEqual([{ companyId: 'c1', role: 'Sócia' }]);
  expect(sent.phones).toEqual([]);
  expect(sent.documents).toEqual([{ type: 'cpf', number: CPF, issuer: null }, { type: 'rg', number: '1234567', issuer: 'SSP/BA' }]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('shows visible process links without disclosing restricted links (REI-820)', async ({ page }) => {
  await mockApi(page, { ...reader, ...reads });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Ana Sintética' }).click();
  const record = page.getByRole('dialog', { name: 'Ficha da pessoa' });
  const processes = record.getByRole('region', { name: 'Processos em que atua' });
  await expect(processes).toContainText('9000705-52.2026.8.05.0001');
  await expect(processes).toContainText('Vítima');
  await expect(processes).toContainText('Ação Penal');
  await expect(processes.getByRole('row')).toHaveCount(2);
  await expect(processes).not.toContainText('sigilo');
  await expect(record.getByRole('button', { name: 'Excluir pessoa' })).toHaveCount(0);
});

test('warns about a repeated name and registers only after the confirmation (REI-705)', async ({ page }) => {
  let attempts = 0;
  const calls = await mockApi(page, { ...manager, ...reads,
    'POST /people': (_url, body) => {
      attempts += 1;
      return (body as { confirmDuplicateName?: boolean }).confirmDuplicateName
        ? { status: 201, body: { person: { ...person('p5', 'Ana Sintética'), ...(body as object) } } }
        : { status: 409, body: { error: 'person_name_duplicate', matches: [{ id: 'p1', fullName: 'Ana Sintética' }] } };
    } });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await dialog.getByLabel('Nome completo').fill('Ana Sintética');
  await dialog.getByRole('button', { name: 'Cadastrar', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Já existe uma pessoa cadastrada com este nome');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cadastrar mesmo assim' }).click();
  await expect(dialog).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(calls.filter((call) => call.key === 'POST /people').map((call) => (call.body as { confirmDuplicateName?: boolean }).confirmDuplicateName)).toEqual([undefined, true]);
});

test('rejects invalid DDD and mismatched phone category before sending (REI-705)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await dialog.getByLabel('Nome completo').fill('Eva Sintética');
  const phone = await openEntry(dialog, 'Novo telefone');
  await phone.getByLabel('Telefone', { exact: true }).fill('10999990000');
  await dialog.getByRole('button', { name: 'Adicionar telefone' }).click();
  await expect(phone).toContainText('DDD ou número inválido');
  await phone.getByLabel('Telefone', { exact: true }).fill('7333330000');
  await expect(phone.getByLabel('Categoria')).toHaveValue('landline');
  await phone.getByLabel('Categoria').selectOption('mobile');
  await dialog.getByRole('button', { name: 'Adicionar telefone' }).click();
  await expect(phone).toContainText('telefone fixo');
  const whatsapp = await openEntry(dialog, 'Novo canal WhatsApp');
  await whatsapp.getByLabel('Número do WhatsApp').fill('7333330000');
  await dialog.getByRole('button', { name: 'Adicionar canal WhatsApp' }).click();
  await expect(whatsapp).toContainText('celular');
  expect(calls.some((call) => call.key === 'POST /people')).toBe(false);
});

test('deletes a person with no process link, with confirmation, only with the person.delete permission (REI-746)', async ({ page }) => {
  const free = { ...people[2], documents: [], addresses: [], phones: [], whatsapps: [], emails: [], companies: [], members: [] };
  const calls = await mockApi(page, { ...deleter, ...reads,
    'GET /people/p3': { status: 200, body: { person: free } },
    'GET /people/p3/processes': { status: 200, body: { processes: [] } },
    'DELETE /people/p3': { status: 204 } });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Carla Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await dialog.getByRole('button', { name: 'Excluir pessoa' }).click();
  await expect(dialog.getByRole('alert')).toContainText('não poderá ser recuperado');
  await dialog.getByRole('button', { name: 'Confirmar exclusão' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'pessoa excluída' })).toContainText('Carla Sintética: pessoa excluída.');
  expect(calls.some((call) => call.key === 'DELETE /people/p3')).toBe(true);
});

test('hides the delete button without person.delete (servidor) and from a person that acts in processes (REI-746)', async ({ page }) => {
  const free = { ...people[2], documents: [], addresses: [], phones: [], whatsapps: [], emails: [], companies: [], members: [] };
  await mockApi(page, {
    ...manager, ...reads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, role: 'server', permissions: [...authorization.permissions, 'person.read', 'person.manage', 'process.read'] } },
    'GET /people/p3': { status: 200, body: { person: free } },
    'GET /people/p3/processes': { status: 200, body: { processes: [] } },
  });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Carla Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await expect(dialog.getByRole('region', { name: 'Processos em que atua' })).toContainText('Nenhum processo disponível para consulta nesta ficha.');
  await expect(dialog.getByRole('button', { name: 'Excluir pessoa' })).toHaveCount(0);
});

test('keeps the record open while it is saving, even with Escape', async ({ page }) => {
  let release: () => void = () => undefined;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await mockApi(page, { ...manager, ...reads, 'PATCH /people/p1': { status: 200, body: { person: anaDetail }, hold } });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Ana Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'cadastro atualizado' })).toBeVisible();
});

test('hides the Contatos links and the new-person action from a profile without person permissions (REI-747)', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/pessoas/lista');
  const menu = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(menu.getByRole('link', { name: 'Nova pessoa' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Contatos', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cadastrar pessoa' })).toHaveCount(0);
});

test('a reader sees the list and the record but no register, edit or delete action (REI-747)', async ({ page }) => {
  await mockApi(page, { ...reader, ...reads });
  await page.goto('/pessoas/lista');
  const menu = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(menu.getByRole('link', { name: 'Contatos', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Nova pessoa' })).toHaveCount(0);
  await page.getByRole('table').getByRole('button', { name: 'Ana Sintética' }).click();
  const record = page.getByRole('dialog', { name: 'Ficha da pessoa' });
  await expect(record.getByRole('button', { name: /Excluir pessoa|Salvar|Remover/ })).toHaveCount(0);
});

test('refuses today and a future birth date and accepts an old one, with the same wording for a company (REI-741)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Cadastrar pessoa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await dialog.getByLabel('Nome completo').fill('Fábio Sintético');
  // Dia civil no fuso da unidade (America/Bahia): após 21h UTC o dia em UTC já avançou.
  const todayIso = todayInCourt();
  const yesterdayIso = addDays(todayIso, -1);
  // O campo só aceita datas anteriores a hoje; hoje e o futuro são recusados também na validação.
  await expect(dialog.getByLabel('Data de nascimento')).toHaveAttribute('max', yesterdayIso);
  await dialog.getByLabel('Data de nascimento').fill(todayIso);
  await dialog.getByRole('button', { name: 'Cadastrar', exact: true }).click();
  await expect(dialog).toContainText('Informe uma data de nascimento válida, anterior a hoje.');
  await dialog.getByLabel('Data de nascimento').fill('2999-01-01');
  await dialog.getByRole('button', { name: 'Cadastrar', exact: true }).click();
  await expect(dialog).toContainText('Informe uma data de nascimento válida, anterior a hoje.');
  await dialog.getByLabel('Data de nascimento').fill('1931-02-03');
  await dialog.getByRole('button', { name: 'Cadastrar', exact: true }).click();
  await expect.poll(() => calls.some((call) => call.key === 'POST /people')).toBe(true);
  expect((calls.find((call) => call.key === 'POST /people')?.body as { birthDate?: string }).birthDate).toBe('1931-02-03');
});

test('clears the filters from the no-result state of the list (REI-742)', async ({ page }) => {
  await mockApi(page, { ...reader, ...reads, 'GET /people': (url) => ({ status: 200, body: { people: url.searchParams.get('q') ? [] : people, nextCursor: null } }) });
  await page.goto('/pessoas/lista');
  await page.getByLabel('Buscar por nome').fill('zzz');
  await expect(page.getByRole('heading', { name: 'Nenhuma pessoa encontrada' })).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByLabel('Buscar por nome')).toHaveValue('');
  await expect(page.getByRole('table').getByRole('button', { name: 'Ana Sintética' })).toBeVisible();
});

test('shows the empty, not found, error and no-permission states', async ({ page }) => {
  await mockApi(page, { ...manager, 'GET /people': { status: 200, body: { people: [], nextCursor: null } },
    'GET /people/summary': { status: 200, body: { ...summary, total: 0, natural: 0, legal: 0, recent: 0 } } });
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

// Hierarquia entre órgãos (REI-799, modelo B): aba Estrutura, campo Órgão superior e exclusão com subordinados.
const organ = (id: string, fullName: string, tradeName: string | null, extra: Record<string, unknown> = {}) =>
  person(id, fullName, { nature: 'legal', tradeName, parentId: null, parentPath: null, ...extra });
const organDetail = (id: string, fullName: string, tradeName: string | null, parent: { id: string; label: string } | null) => ({
  ...companyDetail, ...organ(id, fullName, tradeName, { parentId: parent?.id ?? null }), documents: [], members: [], parent,
});
const node = (id: string, parentId: string | null, level: number, fullName: string, tradeName: string | null, subordinates: number, processes: number | null) =>
  ({ id, parentId, level, fullName, tradeName, subordinates, processes });
// Polícia Civil ─ DPM ─ 1ª DT (a aberta), 2ª DT
//              └ SPT ─ Laboratório
const treeNodes = [
  node('o1', null, 1, 'Polícia Civil Sintética', null, 2, 7),
  node('o2', 'o1', 2, 'Departamento de Polícia Metropolitana Sintético', 'DPM', 2, 3),
  node('o3', 'o2', 3, 'Primeira Delegacia Territorial Sintética', '1ª DT', 0, 2),
  node('o4', 'o2', 3, 'Segunda Delegacia Territorial Sintética', '2ª DT', 0, 1),
  node('o5', 'o1', 2, 'Superintendência de Polícia Técnica Sintética', 'SPT', 1, 0),
  node('o6', 'o5', 3, 'Laboratório Sintético', null, 0, 0),
];
const dt1 = organ('o3', 'Primeira Delegacia Territorial Sintética', '1ª DT', { parentId: 'o2', parentPath: 'Polícia Civil Sintética › DPM' });
const dt2 = organ('o4', 'Segunda Delegacia Territorial Sintética', '2ª DT', { parentId: 'o2', parentPath: 'Polícia Civil Sintética › DPM' });
const parentLabel = { id: 'o2', label: 'Polícia Civil Sintética › DPM' };
const organReads: Replies = {
  ...reads,
  'GET /people': (url) => {
    if (url.searchParams.get('nature') !== 'legal') return { status: 200, body: { people: [dt1, dt2], nextCursor: null } };
    return { status: 200, body: { nextCursor: null, people: [
      organ('o1', 'Polícia Civil Sintética', null),
      organ('o2', 'Departamento de Polícia Metropolitana Sintético', 'DPM', { parentId: 'o1', parentPath: 'Polícia Civil Sintética' }),
      organ('o5', 'Superintendência de Polícia Técnica Sintética', 'SPT', { parentId: 'o1', parentPath: 'Polícia Civil Sintética' }),
    ] } };
  },
  'GET /people/o3': { status: 200, body: { person: organDetail('o3', 'Primeira Delegacia Territorial Sintética', '1ª DT', parentLabel) } },
  'GET /people/o3/processes': { status: 200, body: { processes: [] } },
  'GET /people/o3/structure': { status: 200, body: { currentId: 'o3', rootId: 'o1', truncated: false, nodes: treeNodes } },
  'GET /people/o4': { status: 200, body: { person: organDetail('o4', 'Segunda Delegacia Territorial Sintética', '2ª DT', parentLabel) } },
  'GET /people/o4/processes': { status: 200, body: { processes: [] } },
  'GET /people/o4/structure': { status: 200, body: { currentId: 'o4', rootId: 'o1', truncated: false, nodes: treeNodes } },
};
const openDt1 = async (page: import('@playwright/test').Page) => {
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Primeira Delegacia Territorial Sintética' }).click();
  return page.getByRole('dialog', { name: 'Editar pessoa' });
};

test('shows the caminho of the organ in the list and the Estrutura tab as a keyboard tree (REI-799)', async ({ page }) => {
  await mockApi(page, { ...manager, ...organReads });
  const dialog = await openDt1(page);
  await expect(page.getByRole('table')).toContainText('Polícia Civil Sintética › DPM');
  await expect(dialog.getByRole('tab', { name: 'Cadastro' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  const tree = dialog.getByRole('tree', { name: 'Estrutura de órgãos' });
  // O ramo do órgão aberto abre expandido; o outro ramo começa recolhido.
  await expect(tree.getByRole('treeitem')).toHaveCount(5);
  const current = tree.getByRole('treeitem', { name: /Primeira Delegacia/ });
  await expect(current).toHaveAttribute('aria-selected', 'true');
  await expect(current).toHaveAttribute('aria-level', '3');
  await expect(current).toContainText('você está aqui');
  await expect(current).toContainText('0 subordinados · 2 processos');
  // Só a razão social nas linhas, em uma linha cada; os totais, só no órgão aberto.
  const department = tree.getByRole('treeitem', { name: /Departamento/ });
  await expect(department).toHaveText('▾Departamento de Polícia Metropolitana Sintético');
  await expect(tree).not.toContainText('DPM');
  await expect(tree.getByText(/subordinado/)).toHaveCount(1);
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await department.locator('.people-tree__name').evaluate((name) => [name.getClientRects().length, name.scrollWidth > name.clientWidth, name.clientHeight < 30])).toEqual([1, true, true]);
  const spt = tree.getByRole('treeitem', { name: /Superintendência/ });
  await expect(spt).toHaveAttribute('aria-expanded', 'false');

  // Só um item entra no Tab (o aberto); as setas andam pela árvore, abrem e recolhem ramos.
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);
  await expect(current).toHaveAttribute('tabindex', '0');
  await current.focus();
  await page.keyboard.press('ArrowDown');
  await expect(tree.getByRole('treeitem', { name: /Segunda Delegacia/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(spt).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(spt).toHaveAttribute('aria-expanded', 'true');
  await expect(tree.getByRole('treeitem')).toHaveCount(6);
  await page.keyboard.press('ArrowRight');
  await expect(tree.getByRole('treeitem', { name: /Laboratório/ })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(spt).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(spt).toHaveAttribute('aria-expanded', 'false');
  await expect(tree.getByRole('treeitem')).toHaveCount(5);
  await page.keyboard.press('Home');
  await expect(tree.getByRole('treeitem').first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tree.getByRole('treeitem')).toHaveCount(1);
  // Reabrir a raiz devolve os ramos que já estavam abertos: o do órgão aberto aparece de novo.
  await page.keyboard.press('ArrowRight');
  await expect(tree.getByRole('treeitem')).toHaveCount(5);
  await page.keyboard.press('End');
  await expect(tree.getByRole('treeitem').last()).toBeFocused();
  await shot(page, 'pessoas-estrutura');
});

test('opens the record of another organ with Enter, and asks before discarding unsaved changes (REI-799)', async ({ page }) => {
  await mockApi(page, { ...manager, ...organReads });
  const dialog = await openDt1(page);
  await dialog.getByLabel('Razão social').fill('Primeira Delegacia Alterada');
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  const tree = dialog.getByRole('tree', { name: 'Estrutura de órgãos' });
  const second = tree.getByRole('treeitem', { name: /Segunda Delegacia/ });
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('alterações na ficha que ainda não foram salvas');
  await dialog.getByRole('button', { name: 'Continuar nesta ficha' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'Cadastro' }).click();
  await expect(dialog.getByLabel('Razão social')).toHaveValue('Primeira Delegacia Alterada');
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  await second.focus();
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Descartar e abrir' }).click();
  await expect(dialog.getByLabel('Razão social')).toHaveValue('Segunda Delegacia Territorial Sintética');
  // Sem alterações, abrir outro órgão é direto; o órgão que já está aberto não navega.
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  await dialog.getByRole('tree').getByRole('treeitem', { name: /Primeira Delegacia/ }).click();
  await expect(dialog.getByLabel('Razão social')).toHaveValue('Primeira Delegacia Territorial Sintética');
});

test('Adicionar subordinado opens the registration with the parent chosen, and Mudar órgão superior goes to the field (REI-799)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...organReads,
    'POST /people': (_url, body) => ({ status: 201, body: { person: { ...organDetail('o7', 'Posto Sintético', null, parentLabel), ...(body as object) } } }) });
  const dialog = await openDt1(page);
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  await dialog.getByRole('button', { name: 'Mudar órgão superior' }).click();
  await expect(dialog.getByRole('tab', { name: 'Cadastro' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('combobox', { name: 'Órgão superior' })).toBeFocused();
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  await dialog.getByRole('button', { name: 'Adicionar subordinado' }).click();
  const created = page.getByRole('dialog', { name: 'Cadastrar pessoa' });
  await expect(created.getByRole('radio', { name: 'Pessoa jurídica' })).toBeChecked();
  const select = created.getByRole('combobox', { name: 'Órgão superior' });
  await expect(select).toHaveValue('o3');
  await expect(select.locator('option:checked')).toHaveText('Polícia Civil Sintética › DPM › 1ª DT');
  await created.getByLabel('Razão social').fill('Posto Sintético');
  await created.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(created).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /people')?.body).toMatchObject({ nature: 'legal', fullName: 'Posto Sintético', parentId: 'o3' });
});

test('changes the parent organ in the field, listing each option with its caminho and without the organ itself (REI-799)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...organReads,
    'PATCH /people/o3': (_url, body) => ((body as { parentId?: string | null }).parentId === 'o5'
      ? { status: 422, body: { error: 'organ_cycle' } } : { status: 200, body: { person: organDetail('o3', 'Primeira Delegacia Territorial Sintética', '1ª DT', null) } }) });
  const dialog = await openDt1(page);
  const select = dialog.getByRole('combobox', { name: 'Órgão superior' });
  await expect(select).toHaveValue('o2');
  await expect(select.locator('option')).toHaveText([
    'Nenhum (órgão de nível mais alto)', 'Polícia Civil Sintética', 'Polícia Civil Sintética › DPM', 'Polícia Civil Sintética › SPT']);
  // A busca já pede ao servidor que deixe de fora o órgão e os seus subordinados.
  expect(calls.some((call) => call.key === 'GET /people' && call.query.includes('nature=legal') && call.query.includes('excludeSubtreeOf=o3'))).toBe(true);
  await select.selectOption({ label: 'Polícia Civil Sintética › SPT' });
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Um órgão não pode ficar abaixo dele mesmo nem de um subordinado seu');
  await select.selectOption('');
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(dialog).toHaveCount(0);
  const patches = calls.filter((call) => call.key === 'PATCH /people/o3').map((call) => (call.body as { parentId: string | null }).parentId);
  expect(patches).toEqual(['o5', null]);
});

test('explains each refusal of the parent organ and that an organ with subordinates cannot be deleted (REI-799)', async ({ page }) => {
  const refusals: Record<string, string> = {
    organ_too_deep: 'no máximo 6 níveis', organ_parent_not_found: 'não está mais no cadastro desta unidade',
    organ_parent_not_legal: 'precisa ser uma pessoa jurídica', organ_conflict: 'alterando a estrutura de órgãos ao mesmo tempo',
  };
  let next = Object.keys(refusals);
  await mockApi(page, { ...deleter, ...organReads,
    'PATCH /people/o3': () => ({ status: 422, body: { error: next.shift() } }),
    'DELETE /people/o3': { status: 409, body: { error: 'person_has_subordinates' } } });
  const dialog = await openDt1(page);
  for (const text of Object.values(refusals)) {
    await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(dialog.getByRole('alert')).toContainText(text);
  }
  next = [];
  await dialog.getByRole('button', { name: 'Excluir pessoa' }).click();
  await dialog.getByRole('button', { name: 'Confirmar exclusão' }).click();
  await expect(dialog.getByRole('alert')).toContainText('tem subordinados e não pode ser excluído');
});

test('a reader sees the structure without the actions, and a natural person has no Estrutura tab (REI-799)', async ({ page }) => {
  await mockApi(page, { ...reader, ...organReads });
  const dialog = await openDt1(page).then(() => page.getByRole('dialog', { name: 'Ficha da pessoa' }));
  await expect(dialog.getByRole('combobox', { name: 'Órgão superior' })).toBeDisabled();
  await dialog.getByRole('tab', { name: 'Estrutura' }).click();
  await expect(dialog.getByRole('tree')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Adicionar subordinado' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Mudar órgão superior' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await mockApi(page, { ...reader, ...reads });
});

test('keeps the name on one line and the tags side by side on the phone, and aligns the tag with the title of the record', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const longName = 'Pessoa Sintética de Nome Muito Comprido Para Caber em Uma Só Linha do Celular';
  await mockApi(page, {
    ...manager, ...organReads,
    'GET /people': { status: 200, body: { nextCursor: null, people: [person('p1', longName, { detained: true })] } },
    'GET /people/p1': { status: 200, body: { person: { ...organDetail('p1', longName, null, null), nature: 'natural', detained: true } } },
    'GET /people/p1/processes': { status: 200, body: { processes: [] } },
  });
  await page.goto('/pessoas/lista');
  const name = page.getByRole('table').getByRole('button', { name: longName });
  expect(await name.evaluate((node) => [node.scrollWidth > node.clientWidth, node.clientHeight < 30, getComputedStyle(node).textOverflow])).toEqual([true, true, 'ellipsis']);
  const middle = async (text: string, exact = true) => { const box = (await page.getByText(text, { exact }).last().boundingBox())!; return { y: box.y + box.height / 2, x: box.x }; };
  const [nature, detained] = [await middle('Pessoa física'), await middle('Réu preso')];
  expect(Math.abs(nature.y - detained.y)).toBeLessThan(2);
  expect(detained.x).toBeGreaterThan(nature.x);
  await shot(page, 'pessoas-lista-celular');
  await name.click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  await expect(dialog.getByText('Réu preso', { exact: true })).toBeVisible();
  // As duas medidas na mesma leitura: a janela ainda pode estar deslizando ao abrir.
  const { gap, offset } = await dialog.locator('.people-dialog__title').evaluate((head) => {
    const [title, tag] = [...head.children].map((child) => child.getBoundingClientRect());
    return { gap: tag!.left - title!.right, offset: Math.abs(title!.top + title!.height / 2 - tag!.top - tag!.height / 2) };
  });
  expect(offset).toBeLessThan(2);
  expect(gap).toBeGreaterThan(0);
  await shot(page, 'pessoas-ficha-celular');
});

test('shows only how many people and processes an organ has, and the full list on request', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const calls = await mockApi(page, {
    ...manager, ...reads,
    'GET /people/c1/processes': { status: 200, body: { processes: ['9000705-52.2026.8.05.0001', '9000706-37.2026.8.05.0001'].map((cnj) => (
      { cnj, role: 'victim', className: 'Ação Penal', confidentialityLevel: 0, linkedAt: '2026-12-01T12:00:00.000Z' })) } },
    'PATCH /people/c1': { status: 200, body: { person: companyDetail } },
  });
  await page.goto('/pessoas/lista');
  await page.getByRole('table').getByRole('button', { name: 'Empresa Sintética Ltda' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar pessoa' });
  const processes = dialog.getByRole('region', { name: 'Processos em que atua' });
  await expect(processes).toContainText('2 processos vinculados');
  await expect(processes.getByRole('table')).toHaveCount(0);
  await processes.scrollIntoViewIfNeeded();
  await shot(page, 'pessoas-orgao-quantidades');
  await processes.getByRole('button', { name: 'Ver lista completa de processos' }).click();
  await expect(processes).toContainText('9000706-37.2026.8.05.0001');
  await shot(page, 'pessoas-orgao-lista');
  await processes.getByRole('button', { name: 'Ocultar lista' }).click();
  await expect(processes.getByRole('table')).toHaveCount(0);
  // A data já gravada não se perde ao salvar, embora a ficha não a mostre mais.
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect.poll(() => (calls.find((call) => call.key === 'PATCH /people/c1')?.body as { birthDate?: string } | undefined)?.birthDate).toBe('2001-03-01');
});

const exporter = withAccess(['person.read', 'person.manage', 'person.document.reveal', 'person.merge', 'process.read']);

test('finds a contact by CPF without putting the number in any address (Jorge, 30/12/2026)', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads, 'POST /people/search': { status: 200, body: { people: [people[0]], nextCursor: null } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('searchbox', { name: 'Buscar por nome, CPF ou CNPJ' }).fill('529.982.247');
  await page.getByRole('searchbox', { name: 'Buscar por nome, CPF ou CNPJ' }).fill('529.982.247-25');
  await expect(page.getByRole('button', { name: 'Bruno Sintético' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ana Sintética' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /people/search')?.body).toEqual({ taxId: CPF });
  expect(calls.some((call) => call.query.includes('529') && call.query.includes('25'))).toBe(false);

  // A busca geral entrega o CPF à lista pela memória da página.
  await page.goto('/pessoas');
  await expect(page.getByRole('button', { name: /Buscar processo, parte ou ato/ })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(CPF);
  await page.getByText('nos contatos').click();
  await expect(page).toHaveURL(/\/pessoas\/lista$/);
  await expect(page.getByRole('searchbox', { name: 'Buscar por nome, CPF ou CNPJ' })).toHaveValue(CPF);
});

test('imports a spreadsheet only after the line by line check', async ({ page }) => {
  const line = (number: number, fullName: string, status: string, problems: string[] = []) => ({ line: number, fullName, nature: 'natural', document: null, status, problems });
  const left = [line(4, 'Outra Grafia', 'existing', ['tax_id_registered']), line(5, 'Errada Sintética', 'invalid', ['cpf', 'phone'])];
  const calls = await mockApi(page, { ...exporter, ...reads,
    'POST /people/import/preview': { status: 200, body: { rows: [line(2, 'Nova Sintética', 'ready'), line(3, 'Ana Sintética', 'same_name'), ...left], counts: { ready: 1, same_name: 1, existing: 1, invalid: 1 }, ignoredColumns: ['Observação'] } },
    'POST /people/import': { status: 200, body: { created: 2, left } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Importar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Importar contatos' });
  await dialog.getByLabel('Planilha em CSV').setInputFiles({ name: 'planilha.xlsx', mimeType: 'application/zip', buffer: Buffer.from([0x50, 0x4b, 3, 4]) });
  await expect(dialog.getByRole('alert')).toContainText('Salvar como');
  await dialog.getByLabel('Planilha em CSV').setInputFiles({ name: 'contatos.csv', mimeType: 'text/csv', buffer: Buffer.from('Nome;Observa\xe7\xe3o\nNova', 'latin1') });
  await expect(dialog.getByText('1 contato pronto para cadastrar.')).toBeVisible();
  await expect(dialog.getByText('CPF inválido; telefone inválido')).toBeVisible();
  await expect(dialog.getByText('Colunas não usadas: Observação')).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Cadastrar mesmo assim' }).check();
  await shot(page, 'importar');
  await dialog.getByRole('button', { name: 'Importar 2 contatos' }).click();
  await expect(dialog.getByText('2 contatos cadastrados.')).toBeVisible();
  await expect(dialog.getByText('já está no cadastro')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /people/import')?.body).toEqual({ content: 'Nome;Observação\nNova', confirmedLines: [3] });
});

test('exports what the list shows, with whole documents only when asked, to who may reveal them', async ({ page }) => {
  const calls = await mockApi(page, { ...exporter, ...reads, 'POST /people/export': { status: 200, body: { content: 'Nome\r\n', exported: 3, withheld: 1 } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('searchbox', { name: 'Buscar por nome, CPF ou CNPJ' }).fill('sint');
  // Enquanto a lista da busca nova não chega, não se exporta a que está na tela.
  await expect(page.getByRole('button', { name: 'Exportar' })).toBeDisabled();
  await page.getByRole('button', { name: 'Exportar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Exportar contatos' });
  await dialog.getByRole('checkbox', { name: 'Incluir CPF e CNPJ completos' }).check();
  await shot(page, 'exportar');
  const file = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Exportar CSV' }).click();
  expect((await file).suggestedFilename()).toMatch(/^contatos-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect(dialog.getByText('1 contato com sigilo ficou de fora.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /people/export')?.body).toEqual({ documents: true, query: 'sint' });
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Buscar por nome, CPF ou CNPJ' }).fill('529.982.247-25');
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await expect(dialog).toContainText('só contatos com o CPF ou CNPJ buscado');
  await dialog.getByRole('button', { name: 'Exportar CSV' }).click();
  await expect.poll(() => calls.filter((call) => call.key === 'POST /people/export').at(-1)?.body).toEqual({ documents: false, taxId: CPF });
});

test('sets profession and tags on the record, with the names the unit already uses', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, ...reads,
    'GET /people/labels': { status: 200, body: { professions: ['Policial militar'], tags: ['Plantão', 'Perícia'] } },
    'GET /people/p1': { status: 200, body: { person: { ...anaDetail, professions: ['Policial militar'], tags: ['Plantão'] } } },
    'PATCH /people/p1': { status: 200, body: { person: anaDetail } } });
  await page.goto('/pessoas/lista');
  await page.getByRole('button', { name: 'Ana Sintética' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('list', { name: 'Profissão: escolhidas' })).toContainText('Policial militar');
  await dialog.getByRole('button', { name: 'Remover Policial militar' }).click();
  await dialog.getByLabel('Adicionar em Profissão').fill('Perito(a)');
  await dialog.getByLabel('Adicionar em Profissão').press('Enter');
  await dialog.getByLabel('Adicionar em Etiquetas').fill('Plantão, Balcão | ');
  await dialog.getByLabel('Adicionar em Etiquetas').fill('pericia');
  await shot(page, 'etiquetas-ficha');
  // O que ficou digitado entra ao sair do campo, sem se perder.
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PATCH /people/p1')?.body).toMatchObject({ professions: ['Perito(a)'], tags: ['Plantão', 'Balcão', 'Perícia'] });
});

test('filters the list by profession and tag, also in the search by CPF and in the export', async ({ page }) => {
  const calls = await mockApi(page, { ...exporter, ...reads,
    'GET /people': { status: 200, body: { people: [{ ...people[0], professions: ['Policial militar'], tags: ['Plantão'] }, people[1]], nextCursor: null } },
    'POST /people/search': { status: 200, body: { people: [], nextCursor: null } },
    'GET /people/labels': { status: 200, body: { professions: ['Policial militar'], tags: ['Plantão'] } },
    'POST /people/export': { status: 200, body: { content: 'Nome\r\n', exported: 1, withheld: 0 } } });
  await page.goto('/pessoas/lista');
  await expect(page.getByRole('row', { name: /Ana Sintética/ })).toContainText('Policial militar');
  await page.getByLabel('Profissão', { exact: true }).selectOption('Policial militar');
  await page.getByLabel('Etiqueta', { exact: true }).selectOption('Plantão');
  await shot(page, 'etiquetas-lista');
  await expect.poll(() => new URLSearchParams(calls.filter((call) => call.key === 'GET /people').at(-1)?.query).toString()).toContain('profession=Policial+militar&tag=Plant');
  await page.getByRole('searchbox', { name: 'Buscar por nome, CPF ou CNPJ' }).fill(CPF);
  await expect.poll(() => calls.find((call) => call.key === 'POST /people/search')?.body).toEqual({ taxId: CPF, profession: 'Policial militar', tag: 'Plantão' });
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Exportar contatos' });
  await expect(dialog).toContainText('com a etiqueta “Plantão”');
  await dialog.getByRole('button', { name: 'Exportar CSV' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /people/export')?.body).toEqual({ documents: false, taxId: CPF, profession: 'Policial militar', tag: 'Plantão' });
});

test('hides import and export from who may only read', async ({ page }) => {
  await mockApi(page, { ...reader, ...reads });
  await page.goto('/pessoas/lista');
  await expect(page.getByRole('button', { name: 'Ana Sintética' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Importar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Exportar' })).toHaveCount(0);
  await page.goto('/pessoas/duplicados');
  await expect(page.getByText('A revisão cabe à chefia e à magistrada.')).toBeVisible();
});

test('reviews the similar contacts of the unit: merge with a reason or mark as different people', async ({ page }) => {
  const side = (id: string, fullName: string, extra: Record<string, unknown>) => ({ id, fullName, nature: 'natural', birthDate: '1990-05-17', document: null, city: null, processes: 0, createdAt: '2026-12-01T12:00:00.000Z', ...extra });
  const pair = { people: [side('p1', 'Ana Sintética', { document: { type: 'cpf', masked: '***.982.247-**' }, city: 'Ilhéus', processes: 3 }), side('p9', 'ANA SINTETICA', { createdAt: '2026-12-20T12:00:00.000Z' })], reasons: ['same_name', 'name_birth_date'] };
  const homonyms = { people: [side('p2', 'Bruno Sintético', {}), side('p8', 'Bruno Sintético', { birthDate: '1961-01-02' })], reasons: ['same_name'] };
  let pairs = [pair, homonyms];
  let aside = 0;
  const calls = await mockApi(page, { ...exporter, ...reads,
    'GET /people/duplicates': (url) => ({ status: 200, body: { pairs: url.searchParams.get('dismissed') ? [homonyms] : pairs, more: false, dismissed: aside } }),
    'POST /people/duplicates/dismiss': () => { pairs = pairs.filter((entry) => entry !== homonyms); aside = 1; return { status: 204 }; },
    'POST /people/duplicates/restore': { status: 204 },
    'POST /people/p1/merge': () => { pairs = pairs.filter((entry) => entry !== pair); return { status: 201, body: {} }; } });
  await page.goto('/pessoas/duplicados');
  const list = page.getByRole('list', { name: 'Pares de contatos parecidos' });
  await expect(list.getByRole('button', { name: 'Não são a mesma pessoa' })).toHaveCount(2);
  await list.getByRole('button', { name: 'Unificar nesta' }).first().click();
  await list.getByRole('button', { name: 'Confirmar unificação' }).click();
  await expect(list.getByText('Explique em ao menos 5 caracteres')).toBeVisible();
  await list.getByLabel('Motivo').fill('Mesmo CPF nos autos fictícios');
  await shot(page, 'duplicados');
  await list.getByRole('button', { name: 'Confirmar unificação' }).click();
  await expect(page.getByText('Ana Sintética: contatos unificados.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /people/p1/merge')?.body).toEqual({ absorbedId: 'p9', reason: 'Mesmo CPF nos autos fictícios' });
  await list.getByRole('button', { name: 'Não são a mesma pessoa' }).click();
  await expect(page.getByText('Par marcado como pessoas diferentes.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /people/duplicates/dismiss')?.body).toEqual({ personIds: ['p2', 'p8'] });
  await page.getByRole('button', { name: 'Ver o par marcado como pessoas diferentes' }).click();
  await page.getByRole('button', { name: 'Voltar à revisão' }).first().click();
  await expect(page.getByText('O par voltou à revisão.')).toBeVisible();
});
