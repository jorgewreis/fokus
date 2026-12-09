import { expect, test } from '@playwright/test';
import { authorization, completeDocumentStep, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';

const catalog = {
  workflow: {
    stages: [
      { code: 'open', name: 'Aberta', terminal: false },
      { code: 'done', name: 'Encerrada', terminal: true },
    ],
  },
  taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }],
};

const withCreate: Replies = {
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: { ...authorization, permissions: ['work.read', 'work.create', 'work.update', 'work.assign', 'process.read'] },
  },
  'GET /workspaces/space/task-catalog': { status: 200, body: catalog },
  [`GET /processes/${cnj}`]: {
    status: 200,
    body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] },
  },
};

test('clarifies standalone managerial deadline origin with a dated example', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T15:00:00.000Z'));
  await mockApi(page, withCreate);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });

  await expect(panel.getByText(/Prazo gerencial: dias corridos contados a partir da criação desta tarefa/)).toBeVisible();
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('15');
  await expect(panel.getByText('Conclusão prevista: 23/12/2026')).toBeVisible();
  await expect(panel.getByText(/Exemplo: 15 dias corridos a partir de 08\/12\/2026 → conclusão prevista 23\/12\/2026/)).toBeVisible();

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Título').fill('Certidão gerencial sintética');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  await expect(panel.locator('dt', { hasText: /^Prazo gerencial$/ }).locator('xpath=following-sibling::dd[1]'))
    .toContainText('15 dias corridos');
  await expect(panel.locator('dt', { hasText: /^Origem do prazo$/ }).locator('xpath=following-sibling::dd[1]'))
    .toHaveText('Criação desta tarefa avulsa · dias corridos a partir desse instante');
  await expect(panel.getByText('Este prazo é gerencial e não substitui prazo processual.')).toBeVisible();
  await expect(panel.getByText(/prazo judicial|produz efeito processual/i)).toHaveCount(0);
});

test('clarifies joint expedition initial date and keeps calendar-day forecasts', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T15:00:00.000Z'));
  const version = (number: number, tasks: { title: string; dueInDays: number }[]) =>
    ({ number, publishedAt: '2026-12-01T12:00:00.000Z', tasks: tasks.map((task, index) => ({ ...task, position: index + 1 })) });
  await mockApi(page, {
    ...withCreate,
    'GET /workspaces/space/expedition-templates': {
      status: 200,
      body: [{
        id: 'template',
        name: 'Modelo sintético',
        status: 'active',
        currentVersion: 1,
        versions: [version(1, [{ title: 'Minutar', dueInDays: 10 }, { title: 'Expedir', dueInDays: 30 }])],
      }],
    },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });

  await expect(panel.locator('input[type="date"]')).toHaveCount(0);
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Audiência');
  await panel.getByLabel('Determinação').selectOption('Expedir');
  await completeDocumentStep(panel);
  await expect(panel.getByText(/data inicial da expedição \(criação deste conjunto\)/)).toBeVisible();
  await panel.getByLabel('Modelo').selectOption('template');
  await expect(panel.getByText('Conclusão prevista a partir da criação: 18/12/2026')).toBeVisible();
  await expect(panel.getByText(/Exemplo: 10 dias corridos a partir de 08\/12\/2026 → conclusão prevista 18\/12\/2026/)).toBeVisible();

  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.locator('dt', { hasText: /^Origem do prazo$/ }).locator('xpath=following-sibling::dd[1]'))
    .toContainText('Data inicial da expedição conjunta');
  await expect(panel.getByText('Este prazo é gerencial e não substitui prazo processual.')).toBeVisible();
});

test('shows managerial explanation with dates or sem prazo in the task detail', async ({ page }) => {
  const overdue = row({
    id: 'late',
    title: 'Enviar intimação',
    expeditionId: 'exp-late',
    cnj,
    dueAt: '2026-11-20T15:00:00.000Z',
    dueStatus: 'overdue',
    daysUntilDue: -3,
  });
  const vacant = row({
    id: 'loose',
    title: 'Certidão avulsa',
    expeditionId: null,
    cnj,
    dueAt: null,
    dueStatus: 'upcoming',
    daysUntilDue: null,
  });
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': {
      status: 200,
      body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] },
    },
    'GET /workspaces/space/task-catalog': { status: 200, body: catalog },
    'GET /workspaces/space/tasks': {
      status: 200,
      body: {
        ...list,
        items: [vacant, overdue],
        groups: [
          { expeditionId: null, title: null, createdAt: null, origin: null, total: 1, overdue: 0, dueToday: 0, progress: 0 },
          { expeditionId: 'exp-late', title: 'Ofício sintético', createdAt: '2026-11-20T12:00:00.000Z', origin: null, total: 1, overdue: 1, dueToday: 0, progress: 33 },
        ],
        total: 2,
        visibleTotal: 2,
      },
    },
    [`GET /processes/${cnj}`]: {
      status: 200,
      body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] },
    },
    'GET /workspaces/space/work-items/late/stage-history': { status: 200, body: [] },
    'GET /workspaces/space/work-items/loose/stage-history': { status: 200, body: [] },
    'GET /workspaces/space/expeditions/exp-late': {
      status: 200,
      body: {
        id: 'exp-late',
        spaceId: 'space',
        processId: 'process',
        origin: 'Audiência',
        priority: 'medium',
        stage: 'open',
        confidentialityLevel: 0,
        createdAt: '2026-11-20T12:00:00.000Z',
        determination: { id: 'determination', title: 'Ofício sintético', stage: 'open' },
        tasks: [],
      },
    },
  });

  await page.goto('/tasks');

  const overdueCell = page.getByRole('row', { name: /Enviar intimação/ }).locator('.task-due');
  await expect(overdueCell).toHaveAttribute('title', /origem: data inicial da expedição/);
  await expect(overdueCell).toHaveAttribute('title', /data-limite: 20\/11\/2026/);

  const vacantCell = page.getByRole('row', { name: /Certidão avulsa/ }).locator('.task-due');
  await expect(vacantCell).toHaveText('Sem prazo');
  await expect(vacantCell).toHaveAttribute('title', /situação: sem prazo/);
  await expect(vacantCell).toHaveAttribute('title', /origem: criação da tarefa/);

  await page.getByRole('button', { name: 'Ações de Enviar intimação' }).click();
  await page.getByRole('button', { name: 'Detalhes de Enviar intimação' }).click();
  let panel = page.getByRole('dialog', { name: 'Detalhes da tarefa' });
  await expect(panel.getByLabel('Prazo gerencial de cumprimento')).toBeVisible();
  await expect(panel.getByText('Prazo gerencial em dias corridos.')).toBeVisible();
  await expect(panel.getByText(/data inicial da expedição conjunta/)).toBeVisible();
  await expect(panel.getByText(/Data-limite gerencial: 20\/11\/2026/)).toBeVisible();
  await expect(panel.getByText('Este prazo é gerencial e não substitui prazo processual.')).toBeVisible();
  await panel.getByRole('button', { name: 'Fechar' }).click();

  await page.getByRole('button', { name: 'Ações de Certidão avulsa' }).click();
  await page.getByRole('button', { name: 'Detalhes de Certidão avulsa' }).click();
  panel = page.getByRole('dialog', { name: 'Detalhes da tarefa' });
  await expect(panel.getByText(/criação da tarefa avulsa/)).toBeVisible();
  await expect(panel.getByText('Sem prazo gerencial definido.')).toBeVisible();
  await expect(panel.getByText(/ausência de prazo gerencial/)).toBeVisible();
  await expect(panel.getByText('Este prazo é gerencial e não substitui prazo processual.')).toBeVisible();
});

test('explains managerial origin when adding a task to an expedition', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T15:00:00.000Z'));
  await mockApi(page, {
    ...withCreate,
    'GET /workspaces/space/tasks': { status: 200, body: list },
    'GET /workspaces/space/expeditions/exp-late': {
      status: 200,
      body: {
        id: 'exp-late',
        spaceId: 'space',
        processId: 'process',
        origin: 'Audiência',
        priority: 'medium',
        stage: 'open',
        confidentialityLevel: 0,
        createdAt: '2026-11-20T12:00:00.000Z',
        determination: { id: 'determination', title: 'Ofício sintético', stage: 'open' },
        tasks: [],
      },
    },
    'POST /workspaces/space/expeditions/exp-late/tasks': { status: 201, body: { id: 'new' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Ações da expedição Ofício sintético' }).click();
  await page.getByRole('button', { name: 'Dados da expedição Ofício sintético' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Prazo em dias corridos').fill('5');
  await expect(panel.getByText(/data inicial da expedição \(criação deste conjunto\)/)).toBeVisible();
  await expect(panel.getByText('Conclusão prevista a partir da criação: 13/12/2026')).toBeVisible();
  await expect(panel.getByText(/Exemplo: 5 dias corridos a partir de 08\/12\/2026/)).toBeVisible();
  await expect(panel.getByText('Este prazo é gerencial e não substitui prazo processual.')).toBeVisible();
});
