import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const record = { id: 'record', kind: 'expedition', title: 'Determinação auditada', cnj: '0000001-00.2026.8.05.0001', createdAt: '2026-12-01T12:00:00.000Z', template: { id: 't', name: 'Modelo auditado', version: 1 }, migratedTemplate: { id: 't', name: 'Modelo auditado', version: 2 } };
const lead = { subject: 'lead-synthetic', displayName: 'Chefia Sintética' };

test('hides the audit screen from who is not an audit profile', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'Sem permissão para consultar a auditoria' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Auditoria' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('/audit/'))).toBe(false);
});

test('shows the source version and the draw behind an allocation', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'audit.read'] } },
    'GET /workspaces/space/audit/records': { status: 200, body: { records: [record], nextCursor: null } },
    'GET /workspaces/space/audit/records/record': { status: 200, body: {
      ...record,
      templateVersion: { number: 1, publishedAt: '2026-11-01T12:00:00.000Z', tasks: [{ position: 1, title: 'Minutar', dueInDays: 4 }] },
      tasks: [{ id: 'task', title: 'Minutar', stage: 'Pendente', assignee: lead, trail: [{
        occurredAt: '2026-12-01T12:00:00.000Z', actor: lead, mode: 'lottery', assignee: lead,
        draw: { seed: 'semente-sintetica', candidates: [{ ...lead, openTasks: 0 }] },
      }] }],
    } },
  });
  await page.goto('/audit');
  await page.getByRole('tab', { name: 'Expedições e tarefas' }).click();
  await page.getByRole('searchbox').fill('auditada');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('q=auditada'))).toBe(true);
  await page.getByRole('button', { name: /^Determinação auditada/ }).click();
  const detail = page.getByRole('region', { name: 'Auditoria de Determinação auditada' });
  await expect(detail).toContainText('versão 1, publicada em');
  await expect(detail).toContainText('segue hoje o modelo “Modelo auditado”, versão 2');
  await expect(detail.getByRole('list', { name: 'Conteúdo da versão de origem' })).toContainText('Minutar · 4 dias');
  await expect(detail).toContainText('Sorteio: Chefia Sintética');
  await expect(detail).toContainText('Semente semente-sintetica. Candidatos: Chefia Sintética (0).');
});

test('audits any of the workspaces of the unit', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'audit.read'] } },
    'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'one', name: 'Primeiro' }, { id: 'second', code: 'two', name: 'Segundo' }] },
    'GET /workspaces/space/audit/records': { status: 200, body: { records: [record], nextCursor: null } },
    'GET /workspaces/second/audit/records': { status: 200, body: { records: [{ ...record, id: 'other', title: 'Registro do segundo espaço' }], nextCursor: null } },
  });
  await page.goto('/audit');
  await page.getByRole('tab', { name: 'Expedições e tarefas' }).click();
  await expect(page.getByRole('button', { name: /^Determinação auditada/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Espaço de trabalho' }).selectOption('second');
  await expect(page.getByRole('button', { name: /^Registro do segundo espaço/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Determinação auditada/ })).toHaveCount(0);
  expect(calls.some((call) => call.key === 'GET /workspaces/second/audit/records')).toBe(true);
});

test('summarises the records with indicators and an insight', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'audit.read'] } },
    'GET /workspaces/space/audit/records': { status: 200, body: { records: [record, { ...record, id: 'loose', kind: 'task', title: 'Avulsa', migratedTemplate: null }], nextCursor: null } },
  });
  await page.goto('/audit');
  await page.getByRole('tab', { name: 'Expedições e tarefas' }).click();
  const summary = page.getByRole('region', { name: 'Resumo da auditoria' });
  await expect(summary).toContainText('Registros2registros');
  await expect(summary).toContainText('50% dos registros');
  await expect(summary).toContainText('1 registro foi migrado');
  await expect(page.getByRole('list', { name: 'Registros encontrados' })).toBeVisible();
});

test('lists what changed in the unit, filters it and exports the filtered list', async ({ page }) => {
  const event = {
    id: 'e1', occurredAt: '2026-12-11T15:00:00.000Z', topic: 'policies', topicLabel: 'Políticas da unidade',
    text: 'Chefia Sintética desligou a política “Permitir trocar o responsável da tarefa”.',
    actor: { subject: 'lead', name: 'Chefia Sintética' }, affected: null,
    changes: [{ label: 'Permitir trocar o responsável da tarefa', before: 'Ligada', after: 'Desligada' }],
  };
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'audit.read'] } },
    'GET /unit/audit': (url) => url.searchParams.get('format') === 'csv'
      ? { status: 200, body: undefined }
      : { status: 200, body: { events: [event], truncated: false, topics: [{ id: 'policies', label: 'Políticas da unidade' }, { id: 'agenda', label: 'Agenda' }], people: [{ subject: 'lead', name: 'Chefia Sintética' }] } },
  });
  await page.goto('/sistema/auditoria');

  await expect(page.getByRole('tab', { name: 'Alterações da unidade', selected: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /desligou a política/ })).toContainText('Políticas da unidade');
  await page.getByRole('button', { name: /desligou a política/ }).click();
  await expect(page.getByRole('cell', { name: 'Ligada', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Desligada', exact: true })).toBeVisible();

  await page.getByRole('combobox', { name: 'Assunto' }).selectOption('agenda');
  await expect.poll(() => calls.some((call) => call.key === 'GET /unit/audit' && call.query.includes('topic=agenda'))).toBe(true);
  await page.getByRole('textbox', { name: 'De', exact: true }).fill('2026-12-01');
  await expect.poll(() => calls.some((call) => call.query.includes('from=2026-12-01') && call.query.includes('topic=agenda'))).toBe(true);
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('format=csv') && call.query.includes('topic=agenda'))).toBe(true);
});

const auditor = { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'audit.read'] } } };

test('pages through the records by cursor and keeps the loaded ones (Etapa 3b)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...auditor,
    'GET /workspaces/space/audit/records': (url) => url.searchParams.get('cursor') === 'page-2'
      ? { status: 200, body: { records: [{ ...record, id: 'second', title: 'Registro da segunda página' }], nextCursor: null } }
      : { status: 200, body: { records: [record], nextCursor: 'page-2' } },
  });
  await page.goto('/audit');
  await page.getByRole('tab', { name: 'Expedições e tarefas' }).click();
  const list = page.getByRole('list', { name: 'Registros encontrados' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mostrar mais registros' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText('Registro da segunda página');
  await expect(page.getByRole('button', { name: 'Mostrar mais registros' })).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'GET /workspaces/space/audit/records').map((call) => call.query)).toEqual(['?q=', '?q=&cursor=page-2']);
});

test('retries a passing failure by itself and offers a retry when it persists (Etapa 3b)', async ({ page }) => {
  let attempts = 0;
  await mockApi(page, {
    ...auditor,
    // As três primeiras respostas falham: a leitura e as duas repetições automáticas.
    'GET /workspaces/space/audit/records': () => {
      attempts += 1;
      return attempts <= 3 ? { status: 503, body: { error: 'unavailable' } } : { status: 200, body: { records: [record], nextCursor: null } };
    },
  });
  await page.goto('/audit');
  await page.getByRole('tab', { name: 'Expedições e tarefas' }).click();
  const failure = page.getByRole('alert').filter({ hasText: 'Não foi possível carregar a auditoria' });
  await expect(failure).toBeVisible({ timeout: 10_000 });
  expect(attempts).toBe(3);
  await failure.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('button', { name: /^Determinação auditada/ })).toBeVisible();
  expect(attempts).toBe(4);
});
