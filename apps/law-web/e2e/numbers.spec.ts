import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const manager: Replies = { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } } };
const counters = 'Contagem de Ofício por setor';

test('shows the count of each sector and takes the last number used while the sector has none', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, 'PUT /workspaces/space/document-types/type-oficio/start': { status: 204 } });
  await page.goto('/expedicoes/configuracao/numeracao');
  const cards = page.getByRole('list', { name: counters });
  await expect(cards.getByRole('listitem').first()).toContainText('48/2026');
  await expect(cards.getByRole('listitem').first()).toContainText('O próximo é o 49.');
  await expect(cards.getByRole('button', { name: 'Informar o último número de Cartório' })).toHaveCount(0);
  const rows = page.getByRole('row');
  await expect(rows.filter({ hasText: '47/2026' })).toContainText('Processo restrito');
  await expect(rows.filter({ hasText: '47/2026' })).toContainText('Cancelado');

  await cards.getByRole('button', { name: 'Informar o último número de Gabinete' }).click();
  const form = page.getByRole('form', { name: 'Último número de Gabinete' });
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form.getByRole('alert')).toContainText('Informe o último número usado.');
  await form.getByLabel('Último número já usado em 2026').fill('12a');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Contagem de Gabinete salva.' })).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ sectorId: 's-gabinete', lastNumber: 12 });
});

test('closes the last number being typed when the year changes', async ({ page }) => {
  const body = (year: number) => ({ types: [{ id: 'type-oficio', name: 'Ofício' }], typeId: 'type-oficio', year, years: [2026, 2025], numbers: [],
    counters: [{ sectorId: 's-gabinete', sector: 'Gabinete', last: year === 2025 ? 30 : 0, editable: year === 2026 }] });
  await mockApi(page, { ...manager, 'GET /workspaces/space/document-numbers': (url: URL) => ({ status: 200, body: body(Number(url.searchParams.get('year') ?? 2026)) }) });
  await page.goto('/expedicoes/configuracao/numeracao');
  await page.getByRole('button', { name: 'Informar o último número de Gabinete' }).click();
  await expect(page.getByRole('form', { name: 'Último número de Gabinete' })).toBeVisible();
  await page.getByLabel('Ano').selectOption('2025');
  await expect(page.getByRole('list', { name: counters })).toContainText('30/2025');
  await expect(page.getByRole('form', { name: 'Último número de Gabinete' })).toHaveCount(0);
});

test('creates a document type and keeps the page to who manages the catalog', async ({ page }) => {
  const calls = await mockApi(page, { ...manager, 'POST /workspaces/space/document-types': (_url: URL, body: unknown) => ((body as { name: string }).name === 'Ofício'
    ? { status: 409, body: { error: 'document_type_name_taken' } } : { status: 201, body: { id: 'type-mandado', name: 'Mandado' } }) });
  await page.goto('/expedicoes/configuracao/numeracao');
  await page.getByRole('button', { name: 'Novo tipo de documento' }).click();
  const form = page.getByRole('form', { name: 'Novo tipo de documento' });
  await form.getByLabel('Nome do tipo de documento').fill('Ofício');
  await form.getByRole('button', { name: 'Criar tipo' }).click();
  await expect(form.getByRole('alert')).toContainText('Já existe um tipo');
  await form.getByLabel('Nome do tipo de documento').fill('  Mandado ');
  await form.getByRole('button', { name: 'Criar tipo' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Tipo Mandado criado.' })).toBeVisible();
  expect(calls.findLast((call) => call.key.startsWith('POST'))?.body).toEqual({ name: 'Mandado' });

  await mockApi(page, signedIn);
  await page.reload();
  await expect(page.getByText('Somente a chefia e o administrador veem')).toBeVisible();
});

const task = row({ id: 'draft', title: 'Minutar ofício', numbers: 'Ofício', nextStages: [{ code: 'completed', name: 'Concluída' }] });
const board = (numbering: object, after: object): Replies => {
  let done = false;
  return {
    ...signedIn,
    'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
    'GET /workspaces/space/task-catalog': { status: 200, body: { workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'completed', name: 'Concluída', terminal: true }] }, taskTypes: [] } },
    'GET /workspaces/space/work-items/draft/control-entry': { status: 200, body: { control: null } },
    'GET /workspaces/space/work-items/draft/control-review': { status: 200, body: { review: null } },
    'GET /workspaces/space/work-items/draft/number': () => ({ status: 200, body: { numbering: done ? after : numbering } }),
    'PATCH /workspaces/space/work-items/draft/stage': () => { done = true; return { status: 204 }; },
  };
};
const cartorio = { id: 's-cartorio', name: 'Cartório' };
const gabinete = { id: 's-gabinete', name: 'Gabinete' };

test('tells the server which number the conclusion generates, and shows it afterwards', async ({ page }) => {
  const calls = await mockApi(page, board({ type: 'Ofício', issued: null, sector: cartorio, choices: null }, { type: 'Ofício', issued: '49/2026', sector: cartorio, choices: null }));
  await page.goto('/expedicoes/tarefas?visao=quadro');
  await page.getByLabel('Ações de Minutar ofício').click();
  await page.getByRole('button', { name: 'Mover para Concluída' }).click();
  const dialog = page.getByRole('dialog', { name: 'Concluir tarefa' });
  await expect(dialog).toContainText('Ofício, Cartório');
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect(page.getByText('Número gerado: Ofício 49/2026.')).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed' });
});

test('lets who leads choose the sector that numbers the document', async ({ page }) => {
  const calls = await mockApi(page, board({ type: 'Ofício', issued: null, sector: cartorio, choices: [cartorio, gabinete] }, { type: 'Ofício', issued: '14/2026', sector: gabinete, choices: [] }));
  await page.goto('/expedicoes/tarefas?visao=quadro');
  await page.getByLabel('Ações de Minutar ofício').click();
  await page.getByRole('button', { name: 'Mover para Concluída' }).click();
  const dialog = page.getByRole('dialog', { name: 'Concluir tarefa' });
  await expect(dialog.getByLabel('Setor que expede: Ofício')).toHaveValue('s-cartorio');
  await dialog.getByLabel('Setor que expede: Ofício').selectOption('s-gabinete');
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed', numberSectorId: 's-gabinete' });
});

test('does not conclude for who is in no sector', async ({ page }) => {
  await mockApi(page, board({ type: 'Ofício', issued: null, sector: null, choices: null }, {}));
  await page.goto('/expedicoes/tarefas?visao=quadro');
  await page.getByLabel('Ações de Minutar ofício').click();
  await page.getByRole('button', { name: 'Mover para Concluída' }).click();
  const dialog = page.getByRole('dialog', { name: 'Concluir tarefa' });
  await expect(dialog.getByRole('alert')).toContainText('Você ainda não está em nenhum setor');
  await expect(dialog.getByRole('button', { name: 'Concluir tarefa' })).toBeDisabled();
});
