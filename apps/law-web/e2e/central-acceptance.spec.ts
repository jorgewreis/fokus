import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, signedIn, type Replies } from './support';

const HISTORY = 'GET /workspaces/all/central/history';
const DEADLINES = 'GET /workspaces/all/central/deadlines';
const CENTRAL_LAYOUT = 'GET /me/view-preferences/central';
const placement = (id: string, visible = true) => {
  const at: Record<string, { x: number; y: number; w: number; h: number }> = {
    mine: { x: 0, y: 0, w: 3, h: 2 },
    overdue: { x: 3, y: 0, w: 3, h: 2 },
    dueToday: { x: 6, y: 0, w: 3, h: 2 },
    pendingConfirmation: { x: 9, y: 0, w: 3, h: 2 },
    deadlines: { x: 0, y: 2, w: 8, h: 6 },
    pendencies: { x: 8, y: 2, w: 4, h: 4 },
    expeditions: { x: 8, y: 6, w: 4, h: 2 },
  };
  return { id, visible, ...at[id] };
};

const defaultLayout = {
  version: 2,
  widgets: ['mine', 'overdue', 'dueToday', 'pendingConfirmation', 'deadlines', 'pendencies', 'expeditions'].map((id) => placement(id)),
};

const historyDays = Array.from({ length: 70 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 11, 18) - (69 - index) * 86_400_000).toISOString().slice(0, 10);
  return {
    day: date,
    unit: { overdue: index % 5, dueToday: index % 3, pendingConfirmation: index % 4 },
    person: { open: index % 6, overdue: 0, dueToday: 0, pendingConfirmation: 0 },
  };
});

const deadlineDays = Array.from({ length: 15 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 11, 18) - (14 - index) * 86_400_000).toISOString().slice(0, 10);
  const due = [0, 1, 0, 0, 3, 0, 1, 0, 0, 1, 0, 0, 3, 0, 1][index];
  return { day: date, due, open: due > 1 ? 1 : 0 };
});

const baseReplies: Replies = {
  ...signedIn,
  [CENTRAL_LAYOUT]: { status: 200, body: defaultLayout },
  'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'gestao-expedicoes', name: 'Gestão de Expedições' }] },
  'GET /workspaces/all/tasks': { status: 200, body: { ...list, quickCounts: { mine: 7, overdue: 6, dueToday: 3, pendingConfirmation: 2 } } },
  [HISTORY]: { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '', to: '', days: historyDays } },
  [DEADLINES]: { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '2026-12-04', to: '2026-12-18', days: deadlineDays } },
  'GET /workspaces/all/notifications': { status: 200, body: { unread: 1, items: [
    { key: 'overdue:task-synthetic:2026-12-17', type: 'overdue', workItemId: 'task-synthetic', title: 'Tarefa sintética para homologação', cnj: '', confidentialityLevel: 0,
      dueAt: '2026-12-17T15:00:00Z', daysUntilDue: -1, read: false },
  ] } },
  'GET /workspaces/all/signatures': { status: 200, body: [] },
  'GET /notices': { status: 200, body: { unread: 0, notices: [], tasksUnread: 0 } },
  'GET /me/notice-preferences': { status: 200, body: [] },
  'GET /me/notice-channels': { status: 200, body: ['email', 'telegram', 'whatsapp'].map((channel) => ({ channel, state: 'ready', recipient: null, lastFailure: null })) },
  'GET /unit/summary': { status: 200, body: {
    synced: true, syncedAt: '2026-12-18T12:00:00.000Z', portalUrl: null,
    unit: { name: 'Unidade sintética de homologação', publicName: null, organizationName: 'Órgão sintético', document: null, address: null, city: 'Cidade fictícia', contact: null },
  } },
};

const componentHeadings = ['Minhas tarefas', 'Vencidas', 'Vencem hoje', 'Responsável a confirmar', 'Prazos dos últimos 15 dias', 'Pendências', 'Expedições'];

async function unnamedControls(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')]
    .filter((element) => element.checkVisibility())
    .filter((element) => {
      const labelledBy = (element.getAttribute('aria-labelledby') ?? '').split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '').join('');
      const labels = [...((element as HTMLInputElement).labels ?? [])].map((label) => label.textContent ?? '').join('');
      const text = element.matches('input, select, textarea') ? '' : element.textContent ?? '';
      return ![element.getAttribute('aria-label'), labelledBy, labels, text, element.getAttribute('title')].some((name) => name?.trim());
    })
    .map((element) => element.outerHTML.slice(0, 160)));
}

async function openCentral(page: Page, replies: Replies = baseReplies) {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const calls = await mockApi(page, replies);
  await page.goto('/expedicoes');
  await expect(page.getByRole('heading', { name: 'Central', level: 1 })).toBeVisible();
  return calls;
}

test('central M1 has readable, unclipped success content at desktop, tablet and mobile widths', async ({ page }) => {
  const sizes = [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
  ];
  for (const size of sizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    // Load the route at the target size so container queries and the grid's
    // initial width measurement match a real browser visit at that viewport.
    await openCentral(page);
    await expect(page.getByRole('heading', { name: 'Central', level: 1 })).toBeVisible();
    for (const name of componentHeadings) await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
    const widths = await page.evaluate(() => {
      const host = document.querySelector('.central-grid-host');
      const firstCard = host?.querySelector('article');
      const hostBox = host?.getBoundingClientRect();
      const cardBox = firstCard?.getBoundingClientRect();
      return {
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
        host: hostBox?.width ?? 0,
        card: cardBox?.width ?? 0,
        cardRight: cardBox?.right ?? 0,
      };
    });
    expect(widths.document, `${size.name} document width`).toBeLessThanOrEqual(size.width);
    expect(widths.body, `${size.name} body width`).toBeLessThanOrEqual(size.width);
    expect(widths.host, `${size.name} central content width`).toBeGreaterThan(size.width * 0.45);
    const minimumCardWidth = size.name === 'mobile' ? 260 : size.name === 'tablet' ? 120 : 180;
    expect(widths.card, `${size.name} first component width`).toBeGreaterThan(minimumCardWidth);
    expect(widths.cardRight, `${size.name} first component remains in viewport`).toBeLessThanOrEqual(size.width);
    await page.screenshot({ path: `docs/testing/evidence/rei-870/central-${size.name}.png`, fullPage: true });
  }
});

test('Central has one page title, named controls and a keyboard skip path to main content', async ({ page }) => {
  await openCentral(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Buscar processo, parte ou ato/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Avisos/ })).toBeVisible();
  expect(await unnamedControls(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('pt-BR');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
});

test('Central shows no task or workspace data without work.read', async ({ page }) => {
  const calls = await openCentral(page, {
    ...baseReplies,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [] } },
  });
  const deniedMarker = 'Tarefa sintética para homologação';
  await expect(page.getByRole('heading', { name: 'Sem permissão para consultar o painel' })).toBeVisible();
  await expect(page.getByText(deniedMarker, { exact: false })).toHaveCount(0);
  expect(calls.some((call) => call.key === 'GET /workspaces' || call.key.startsWith('GET /workspaces/all/'))).toBe(false);
});

test('Central keeps distinct loading, empty and service-error states', async ({ page }) => {
  let releaseWorkspace: () => void = () => {};
  const workspaceHold = new Promise<void>((resolve) => { releaseWorkspace = resolve; });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await mockApi(page, {
    ...baseReplies,
    'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'gestao-expedicoes', name: 'Gestão de Expedições' }], hold: workspaceHold },
  });
  await page.goto('/expedicoes');
  await expect(page.getByText('Carregando o painel…')).toBeVisible();
  await page.screenshot({ path: 'docs/testing/evidence/rei-870/central-loading.png', fullPage: true });
  releaseWorkspace();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();

  await mockApi(page, { ...baseReplies, 'GET /workspaces': { status: 200, body: [] } });
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Nenhum espaço de trabalho ativo' })).toBeVisible();
  await page.screenshot({ path: 'docs/testing/evidence/rei-870/central-empty.png', fullPage: true });

  let workspaceReads = 0;
  const failedWorkspaces: Replies = {
    ...baseReplies,
    'GET /workspaces': () => {
      workspaceReads += 1;
      return workspaceReads <= 3
        ? { status: 503, body: { error: 'unavailable' } }
        : { status: 200, body: [{ id: 'space', code: 'gestao-expedicoes', name: 'Gestão de Expedições' }] };
    },
  };
  await mockApi(page, failedWorkspaces);
  await page.reload();
  const error = page.getByRole('alert').filter({ hasText: 'Não foi possível carregar o painel' });
  await expect(error).toBeVisible();
  await expect(page.getByText('Nenhum espaço de trabalho ativo')).toHaveCount(0);
  await page.screenshot({ path: 'docs/testing/evidence/rei-870/central-error.png', fullPage: true });
  await error.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('heading', { name: 'Central', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  expect(workspaceReads).toBeGreaterThan(3);
});

test('M1 shows unit-wide synthetic totals and opens the task list from Pendências', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const syntheticTasks = {
    ...list,
    items: [{ ...list.items[1]!, id: 'synthetic-overdue', title: 'Intimação sintética da homologação' }],
    total: 12,
    visibleTotal: 12,
    quickCounts: { mine: 7, overdue: 6, dueToday: 3, pendingConfirmation: 2 },
  };
  const replies: Replies = {
    ...baseReplies,
    'GET /workspaces': { status: 200, body: [
      { id: 'space-one', code: 'gestao-expedicoes', name: 'Gestão de Expedições' },
      { id: 'space-two', code: 'gabinete-sintetico', name: 'Gabinete Sintético' },
    ] },
    'GET /workspaces/all/tasks': { status: 200, body: syntheticTasks },
    [HISTORY]: { status: 200, body: { spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '', to: '', days: historyDays } },
    [DEADLINES]: { status: 200, body: { spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '2026-12-04', to: '2026-12-18', days: deadlineDays } },
    'GET /workspaces/all/notifications': { status: 200, body: { unread: 1, items: [
      { key: 'synthetic-overdue', type: 'overdue', workItemId: 'synthetic-overdue', title: 'Intimação sintética da homologação', cnj: '', confidentialityLevel: 0,
        dueAt: '2026-12-17T15:00:00Z', daysUntilDue: -1, read: false },
    ] } },
    'GET /workspaces/all/signatures': { status: 200, body: [] },
  };
  const calls = await openCentral(page, replies);
  await expect(page.getByTestId('central-scope')).toHaveText('Todos os espaços da unidade · 2 espaços');
  for (const [label, count] of [['Minhas tarefas', '7'], ['Vencidas', '6'], ['Vencem hoje', '3'], ['Responsável a confirmar', '2']]) {
    await expect(page.getByRole('article', { name: label }).locator('.central-kpi__value')).toContainText(count);
  }
  await expect(page.getByRole('article', { name: 'Pendências' })).toContainText('Intimação sintética da homologação');
  await expect(page.getByRole('article', { name: 'Expedições' })).toContainText('Ofício sintético');
  await page.screenshot({ path: 'docs/testing/evidence/rei-871/central-flows-desktop.png', fullPage: true });
  expect(calls.some((call) => call.key === 'GET /workspaces/all/tasks' && call.query.includes('pageSize=1'))).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByTestId('central-scope')).toHaveText('Todos os espaços da unidade · 2 espaços');
  for (const [label, count] of [['Minhas tarefas', '7'], ['Vencidas', '6'], ['Vencem hoje', '3'], ['Responsável a confirmar', '2']]) {
    await expect(page.getByRole('article', { name: label }).locator('.central-kpi__value')).toContainText(count);
  }
  await page.screenshot({ path: 'docs/testing/evidence/rei-871/central-flows-mobile.png', fullPage: true });

  await page.getByRole('article', { name: 'Pendências' }).getByRole('link', { name: 'Abrir' }).click();
  await expect(page).toHaveURL(/\/expedicoes\/tarefas$/);
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições', level: 1 })).toBeVisible();
});

test('Central lets the lead retry task-list and deadline failures', async ({ page }) => {
  let taskReads = 0;
  let deadlineReads = 0;
  let allowTaskRetry = false;
  let allowDeadlineRetry = false;
  const replies: Replies = {
    ...baseReplies,
    'GET /workspaces/all/tasks': () => {
      taskReads += 1;
      return allowTaskRetry ? { status: 200, body: list } : { status: 503, body: { error: 'unavailable' } };
    },
    [DEADLINES]: () => {
      deadlineReads += 1;
      return allowDeadlineRetry
        ? { status: 200, body: { spaceId: 'all', spaces: 1, timeZone: 'America/Bahia', from: '2026-12-04', to: '2026-12-18', days: deadlineDays } }
        : { status: 503, body: { error: 'unavailable' } };
    },
  };
  await openCentral(page, replies);
  const taskError = page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as tarefas da central' });
  await expect(taskError.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  allowTaskRetry = true;
  await taskError.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  expect(taskReads).toBeGreaterThan(3);

  const deadlineError = page.getByRole('article', { name: 'Prazos dos últimos 15 dias' });
  await expect(deadlineError.getByRole('alert')).toContainText('Não foi possível carregar os prazos');
  allowDeadlineRetry = true;
  await deadlineError.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(deadlineError.getByText('04/12 a 18/12')).toBeVisible();
  expect(deadlineReads).toBeGreaterThan(3);
});

test('Pendências keeps notification and signature failures visible and retryable', async ({ page }) => {
  let notificationReads = 0;
  let signatureReads = 0;
  let allowNotificationRetry = false;
  let allowSignatureRetry = false;
  const replies: Replies = {
    ...baseReplies,
    'GET /workspaces/all/notifications': () => {
      notificationReads += 1;
      return !allowNotificationRetry
        ? { status: 503, body: { error: 'unavailable' } }
        : { status: 200, body: { unread: 1, items: [{ key: 'recovered', type: 'overdue', workItemId: 'recovered', title: 'Pendência sintética recuperada', cnj: '', confidentialityLevel: 0,
          dueAt: '2026-12-17T15:00:00Z', daysUntilDue: -1, read: false }] } };
    },
    'GET /workspaces/all/signatures': () => {
      signatureReads += 1;
      return allowSignatureRetry ? { status: 200, body: [] } : { status: 503, body: { error: 'unavailable' } };
    },
  };
  await openCentral(page, replies);
  const pendencies = page.getByRole('article', { name: 'Pendências' });
  const noticeError = pendencies.getByRole('alert').filter({ hasText: 'Não foi possível carregar as pendências' });
  await expect(noticeError.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  const signatureError = pendencies.getByRole('alert').filter({ hasText: 'Não foi possível carregar as assinaturas' });
  await expect(signatureError.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  allowNotificationRetry = true;
  await noticeError.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(pendencies).toContainText('Pendência sintética recuperada');
  allowSignatureRetry = true;
  await signatureError.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(pendencies).toContainText('Sem assinaturas pendentes');
  expect(notificationReads).toBeGreaterThan(3);
  expect(signatureReads).toBeGreaterThan(3);
});
