import { expect, test, type Page } from '@playwright/test';
import type { LawTaskListRow, WorkItemConfidentialityLevel } from '@fokus/contracts';
import {
  presentVisibleTaskList,
  type PresentationSourceItem,
  type PresentationViewer,
} from '../app/tasks/visible-presentation';
import { authorization, mockApi, preferences, session, signedIn } from './support';

const titleCell = (page: Page, title: string) => page.getByRole('cell', { name: new RegExp(`^${title}`) });
const groupToggle = (page: Page, title: RegExp) => page.getByRole('button', { name: new RegExp(`^Expedição · ${title.source}`) });

function syntheticRow(
  id: string,
  level: WorkItemConfidentialityLevel,
  expeditionId: string | null,
  extras: Partial<LawTaskListRow> = {},
): LawTaskListRow {
  return {
    id,
    spaceId: 'space-synthetic',
    expeditionId,
    cnj: `000000${level}-11.2026.8.05.0099`,
    title: `Item sintético sigilo ${level}`,
    type: { code: 'task', name: 'Tarefa' },
    stage: { code: 'open', name: 'Aberta', category: 'open' },
    nextStages: [{ code: 'doing', name: 'Em andamento' }],
    assignee: null,
    assignmentPending: false,
    allowSelfClaimWhenAllocated: false,
    document: null,
    dueAt: null,
    dueStatus: 'upcoming',
    daysUntilDue: 4,
    priority: 'medium',
    legalPriorities: [],
    confidentialityLevel: level,
    updatedAt: '2026-12-01T12:00:00.000Z',
    ranking: { score: 0, criteria: [] },
    ...extras,
  };
}

/** Catálogo sintético com graus 0–5; atraso e confirmação só no grau 3. */
const catalog: PresentationSourceItem[] = [
  {
    processId: 'proc-0', confidentialityLevel: 0,
    group: { title: null, createdAt: null, origin: null, progress: 0 },
    row: syntheticRow('pub', 0, null),
  },
  {
    processId: 'proc-1', confidentialityLevel: 1,
    group: { title: 'Segredo de justiça sintético', createdAt: '2026-11-18T12:00:00.000Z', origin: null, progress: 20 },
    row: syntheticRow('sj', 1, 'exp-1'),
  },
  {
    processId: 'proc-2', confidentialityLevel: 2,
    group: { title: 'Restrito mínimo sintético', createdAt: '2026-11-19T12:00:00.000Z', origin: null, progress: 10 },
    row: syntheticRow('min', 2, 'exp-2'),
  },
  {
    processId: 'proc-3', confidentialityLevel: 3,
    group: { title: 'Restrito médio sintético', createdAt: '2026-11-20T12:00:00.000Z', origin: null, progress: 40 },
    row: syntheticRow('med', 3, 'exp-3', {
      dueStatus: 'overdue', daysUntilDue: -2, assignmentPending: true,
      assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
    }),
  },
  {
    processId: 'proc-4', confidentialityLevel: 4,
    group: { title: 'Restrito intenso sintético', createdAt: '2026-11-21T12:00:00.000Z', origin: null, progress: 55 },
    row: syntheticRow('int', 4, 'exp-4'),
  },
  {
    processId: 'proc-5', confidentialityLevel: 5,
    group: { title: 'Restrito absoluto sintético', createdAt: '2026-11-22T12:00:00.000Z', origin: null, progress: 70 },
    row: syntheticRow('abs', 5, 'exp-5'),
  },
];

const serverViewer: PresentationViewer = {
  role: 'server',
  subject: 'server-synthetic',
  includedProcessIds: new Set(),
};

async function openProjectedList(page: Page, viewer: PresentationViewer, authRole: 'server' | 'lead' = 'server') {
  const body = presentVisibleTaskList(catalog, viewer);
  await mockApi(page, {
    ...signedIn,
    'GET /auth/session': {
      status: 200,
      body: { ...session, subject: viewer.subject, displayName: authRole === 'lead' ? 'Chefia Sintética' : 'Servidora Sintética' },
    },
    'GET /auth/authorization': {
      status: 200,
      body: {
        ...authorization,
        role: authRole,
        permissions: authRole === 'lead'
          ? authorization.permissions
          : ['work.read', 'work.update'],
      },
    },
    'GET /me/view-preferences/tasks': { status: 200, body: preferences },
    'GET /workspaces/space/tasks': { status: 200, body },
  });
  await page.goto('/tasks');
  return body;
}

test('hides unauthorized grades 2–5 from the list and from presented counts', async ({ page }) => {
  const body = await openProjectedList(page, serverViewer);

  await expect(titleCell(page, 'Item sintético sigilo 0')).toBeVisible();
  await groupToggle(page, /Segredo de justiça sintético/).click();
  await expect(titleCell(page, 'Item sintético sigilo 1')).toBeVisible();

  for (const level of [2, 3, 4, 5]) {
    await expect(page.getByText(`Item sintético sigilo ${level}`, { exact: true })).toHaveCount(0);
  }
  await expect(groupToggle(page, /Restrito mínimo sintético/)).toHaveCount(0);
  await expect(groupToggle(page, /Restrito médio sintético/)).toHaveCount(0);
  await expect(groupToggle(page, /Restrito intenso sintético/)).toHaveCount(0);
  await expect(groupToggle(page, /Restrito absoluto sintético/)).toHaveCount(0);

  await expect(page.getByText(`Exibindo ${body.total} de ${body.total} tarefas · 25 por página`)).toBeVisible();
  expect(body.total).toBe(2);
  await expect(page.getByRole('article').filter({ hasText: 'Tarefas na consulta' })).toContainText('2');
  await expect(page.getByLabel('Resumo das expedições').getByText('Vencidas', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Resumo das expedições').locator('.ov-kpi--danger strong')).toHaveText('0');

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await expect(page.getByRole('button', { name: /Vencidas 0/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Responsável a confirmar 0/ })).toBeVisible();
});

test('includes a grade-3 item after synthetic inclusion and recounts groups', async ({ page }) => {
  const body = await openProjectedList(page, {
    ...serverViewer,
    includedProcessIds: new Set(['proc-3']),
  });

  await expect(titleCell(page, 'Item sintético sigilo 3')).toBeVisible();
  await expect(groupToggle(page, /Restrito médio sintético/)).toBeVisible();
  await expect(page.getByText('Item sintético sigilo 2', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Item sintético sigilo 4', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Item sintético sigilo 5', { exact: true })).toHaveCount(0);
  await expect(groupToggle(page, /Restrito mínimo sintético/)).toHaveCount(0);
  await expect(groupToggle(page, /Restrito intenso sintético/)).toHaveCount(0);
  await expect(groupToggle(page, /Restrito absoluto sintético/)).toHaveCount(0);
  await expect(page.getByText(`Exibindo ${body.total} de ${body.total} tarefas · 25 por página`)).toBeVisible();
  expect(body.total).toBe(3);

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await expect(page.getByRole('button', { name: /Vencidas 1/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Responsável a confirmar 1/ })).toBeVisible();
  await expect(page.getByLabel('Resumo das expedições').locator('.ov-kpi--danger strong')).toHaveText('1');
});

test('lets the lead see synthetic grades 2–5 in rows and counts', async ({ page }) => {
  const body = await openProjectedList(page, {
    role: 'lead',
    subject: 'lead-synthetic',
    includedProcessIds: new Set(),
  }, 'lead');

  expect(body.total).toBe(6);
  await expect(page.getByText(`Exibindo ${body.total} de ${body.total} tarefas · 25 por página`)).toBeVisible();
  await expect(titleCell(page, 'Item sintético sigilo 0')).toBeVisible();
  await expect(titleCell(page, 'Item sintético sigilo 3')).toBeVisible();

  for (const name of [
    /Segredo de justiça sintético/,
    /Restrito mínimo sintético/,
    /Restrito intenso sintético/,
    /Restrito absoluto sintético/,
  ]) {
    const toggle = groupToggle(page, name);
    await expect(toggle).toBeVisible();
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  }

  for (const level of [1, 2, 4, 5]) {
    await expect(titleCell(page, `Item sintético sigilo ${level}`)).toBeVisible();
  }

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await expect(page.getByRole('button', { name: /Vencidas 1/ })).toBeVisible();
});
