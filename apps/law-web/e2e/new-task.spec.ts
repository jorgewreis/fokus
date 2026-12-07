import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const withPermissions = (...extra: string[]): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...extra, 'work.read', 'work.create', 'work.update', 'process.read'] } },
  [`GET /processes/${cnj}`]: { status: 200, body: {
    className: 'Ação sintética', subjects: ['Assunto sintético'], defendantName: 'Réu Sintético', legalPriorities: [{ code: 'elderly', weight: 0 }],
  } },
  'POST /workspaces/space/standalone-tasks': { status: 201, body: { id: 'new' } },
});

test('shows the case data, forecasts the conclusion and creates another task of the same case', async ({ page }) => {
  const calls = await mockApi(page, withPermissions('work.assign'));
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });

  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByLabel('Título')).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.getByText('Informe o título.')).toBeVisible();

  await panel.getByLabel('Número do processo (CNJ)').fill('0000001-00.2026.8.05.0001');
  await expect(panel.getByText('Número CNJ inválido: os dados do processo não são exibidos.')).toBeVisible();
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  const data = panel.getByRole('region', { name: 'Dados do processo' });
  await expect(data).toContainText('Réu Sintético');
  await expect(data).toContainText('Idoso');

  await panel.getByLabel('Título').fill('Expedir ofício sintético');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('-1');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByText('Informe os dias corridos: um número inteiro, zero ou maior.')).toBeVisible();
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('10');
  await expect(panel.getByText(/^Conclusão prevista: \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  await expect(panel.getByLabel('Etapa inicial').locator('option')).toHaveText(['Aberta']);
  await panel.getByRole('radio', { name: 'Sorteio' }).check();
  await panel.getByRole('button', { name: 'Criar e adicionar outra' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  await expect(panel).toContainText('Expedir ofício sintético');
  await expect(panel).toContainText('Sorteio');
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();

  await expect(panel.getByText('Tarefa “Expedir ofício sintético” criada.')).toBeVisible();
  await expect(panel.getByLabel('Número do processo (CNJ)')).toHaveValue(cnj);
  await expect(panel.getByLabel('Título')).toHaveValue('');
  expect(calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks')?.body).toEqual({
    processCnj: cnj, title: 'Expedir ofício sintético', taskTypeId: 'type-task', stage: 'open', dueInDays: 10, allocation: 'lottery',
  });

  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
});

test('does not offer the manual allocation to who cannot assign', async ({ page }) => {
  await mockApi(page, withPermissions());
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await expect(panel.getByRole('radio')).toHaveCount(3);
  await expect(panel.getByRole('radio', { name: 'Manual' })).toHaveCount(0);
});

test('moves the forecast when the day changes while the panel stays open', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T02:59:50.000Z') });
  await mockApi(page, withPermissions());
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('1');
  await expect(panel.getByText('Conclusão prevista: 04/12/2026')).toBeVisible();
  await page.clock.fastForward('00:30');
  await expect(panel.getByText('Conclusão prevista: 05/12/2026')).toBeVisible();
});


test('review allows editing or cancelling without creating, and accepts zero days', async ({ page }) => {
  const calls = await mockApi(page, withPermissions());
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Título').fill('Conferir registro sintético');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('0');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  await expect(panel).toContainText('0 dias corridos');
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(panel.getByLabel('Título')).toHaveValue('Conferir registro sintético');
  await expect(panel.getByLabel('Título')).toBeFocused();
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
});
