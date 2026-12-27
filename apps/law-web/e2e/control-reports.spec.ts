import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Relação em PDF e conferência da chefia (Jorge, 27/12/2026). Dados fictícios, nada é enviado.
const list = { id: 'l1', name: 'Medidas protetivas', description: null, source: 'manual', reviewDays: null, alertDays: null, reviewSector: null, report: { recipient: 'Cejusc', day: 5, columns: ['cnj', 'person'] }, archived: false,
  counts: { active: 2, overdue: 0, upcoming: 0 }, fields: [{ id: 'f1000000', label: 'Data do envio', type: 'date', options: [] }], closeReasons: ['Revogação'] };
const pending = { id: 'r1', from: '2026-11-01', to: '2026-11-30', monthly: true, version: 1, rectifies: null, status: 'pending', latest: true, outdated: false, recipient: 'Cejusc', columns: ['Processo', 'Pessoa'], records: 2, restricted: 1,
  pdfHash: 'a'.repeat(64), preparedBy: 'Chefia Fictícia', preparedAt: '2026-12-05T12:00:00.000Z', decidedBy: null, decidedAt: null, returnReason: null };
const decided = { decidedBy: 'Chefia Fictícia', decidedAt: '2026-12-06T12:00:00.000Z' };
const as = (...permissions: string[]): Replies => ({ ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read', ...permissions] } },
  'GET /control-lists': { status: 200, body: { lists: [list] } }, 'GET /control-lists/l1/records': { status: 200, body: { list, total: 0, page: 1, pageSize: 50, today: '2026-12-27', items: [] } } });
const reports = (...items: object[]) => ({ status: 200, body: { today: '2026-12-27', reports: items } });

test('confere o PDF, aprova o mesmo arquivo e avisa que nada foi enviado', async ({ page }) => {
  let approved = false;
  const calls = await mockApi(page, { ...as('work.control_report.approve'), 'GET /control-lists/l1/reports': () => reports(approved ? { ...pending, ...decided, status: 'approved' } : pending),
    'GET /control-lists/l1/reports/r1/file': { status: 200, body: {} }, 'POST /control-lists/l1/reports/r1/approve': () => { approved = true; return { status: 200, body: { ...pending, ...decided, status: 'approved' } }; } });
  await page.goto('/expedicoes/listas?lista=l1&visao=relacoes');
  await expect(page.getByText('O sistema não envia a relação.')).toBeVisible();
  await page.getByRole('button', { name: 'Conferir Relação de novembro de 2026' }).click();
  const dialog = page.getByRole('dialog', { name: 'Conferir relação' });
  await expect(dialog).toContainText('1 registro é de processo em sigilo');
  expect((await new AxeBuilder({ page }).include('.cl-dialog').analyze()).violations).toEqual([]);
  const approve = dialog.getByRole('button', { name: 'Aprovar' });
  await expect(approve).toBeDisabled();
  const file = dialog.getByRole('link', { name: 'Abrir PDF em outra aba' });
  await expect(file).toHaveAttribute('href', /\/control-lists\/l1\/reports\/r1\/file$/);
  const popup = page.waitForEvent('popup');
  await file.click();
  await (await popup).close();
  await approve.click();
  await expect(page.getByRole('status').filter({ hasText: 'aprovada. Nada foi enviado.' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Relação de novembro' })).toContainText('Aprovada por Chefia Fictícia');
  expect(calls.find((call) => call.key.endsWith('/approve'))?.body).toEqual({ pdfHash: pending.pdfHash });
});

test('devolve com o motivo e prepara a versão nova do mesmo período', async ({ page }) => {
  let state: object = pending;
  const calls = await mockApi(page, { ...as('work.control_report.approve'), 'GET /control-lists/l1/reports': () => reports(state),
    'POST /control-lists/l1/reports/r1/return': () => { state = { ...pending, ...decided, status: 'returned', pdfHash: null, returnReason: 'Falta uma medida' }; return { status: 200, body: state }; },
    'POST /control-lists/l1/reports': { status: 201, body: { ...pending, id: 'r2', version: 2 } } });
  await page.goto('/expedicoes/listas?lista=l1&visao=relacoes');
  await page.getByRole('button', { name: /^Conferir/ }).click();
  await page.getByRole('button', { name: 'Devolver' }).click();
  const dialog = page.getByRole('dialog', { name: 'Devolver relação' });
  await expect(dialog.getByRole('button', { name: 'Devolver relação' })).toBeDisabled();
  await dialog.getByLabel('O que precisa mudar').fill('Falta uma medida');
  await dialog.getByRole('button', { name: 'Devolver relação' }).click();
  await expect(page.getByText('Motivo: Falta uma medida')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Abrir PDF/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Preparar nova versão/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'versão 2: pronta para conferência' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /control-lists/l1/reports')?.body).toEqual({ from: '2026-11-01', to: '2026-11-30' });
});

test('a versão que perdeu a validade não é conferida, e quem não aprova não vê as relações', async ({ page }) => {
  await mockApi(page, { ...as('work.control_report.approve'), 'GET /control-lists/l1/reports': reports({ ...pending, outdated: true }) });
  await page.goto('/expedicoes/listas?lista=l1&visao=relacoes');
  await expect(page.getByText('Esta versão não pode ser aprovada.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Conferir/ })).toHaveCount(0);
  const calls = await mockApi(page, as());
  await page.reload();
  await expect(page.getByRole('region', { name: 'Medidas protetivas' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Relações em PDF' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('/reports'))).toBe(false);
});

test('a chefia escolhe o que o PDF mostra', async ({ page }) => {
  const calls = await mockApi(page, { ...as('work.catalog.manage'), 'GET /control-lists': { status: 200, body: { lists: [{ ...list, report: null }] } }, 'PUT /control-lists/l1': { status: 200, body: list } });
  await page.goto('/expedicoes/configuracao/listas');
  await page.getByRole('button', { name: 'Alterar Medidas protetivas' }).click();
  const form = page.getByRole('form', { name: 'Alterar Medidas protetivas' });
  await form.getByRole('checkbox', { name: 'Gerar relação para conferência da chefia' }).check();
  await form.getByLabel('Destinatário, como aparece no PDF').fill('Cejusc');
  await form.getByRole('combobox', { name: /^Preparar a do mês anterior/ }).selectOption('5');
  const shown = form.getByRole('group', { name: 'O que o PDF mostra' });
  for (const name of ['Processo', 'Pessoa', 'Data-base']) await shown.getByRole('checkbox', { name, exact: true }).uncheck();
  await form.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(form.getByRole('alert')).toContainText('Marque ao menos uma informação');
  await shown.getByRole('checkbox', { name: 'Processo' }).check();
  await shown.getByRole('checkbox', { name: 'Data do envio' }).check();
  await form.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'lista salva' })).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toMatchObject({ report: { recipient: 'Cejusc', day: 5, columns: ['cnj', 'f1000000'] } });
});
