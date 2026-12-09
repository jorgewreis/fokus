import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const lead = {
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: {
      ...authorization,
      role: 'lead',
      permissions: [...authorization.permissions, 'work.catalog.manage'],
    },
  },
};

test('distinguishes a suggestion from a confirmed allocation and allows cancelling', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/distribution-preview');

  await expect(page.getByRole('heading', { name: 'Distribuição de tarefas' })).toBeVisible();
  await expect(page.getByText(/Modo ponderado operacional indisponível/i)).toBeVisible();
  await expect(page.getByText(/Esta tarefa: 3,78 pontos/)).toBeVisible();
  await page.getByLabel('Pontuação da tarefa').fill('5');
  await expect(page.getByText(/Esta tarefa: 4,11 pontos/)).toBeVisible();
  await page.getByRole('button', { name: 'Simular distribuição' }).click();

  const outcome = page.locator('.distribution-preview__outcome');
  await expect(outcome.getByRole('strong')).toContainText('Sugestão:');
  await expect(outcome).toContainText('4,11 pontos pela fórmula (ct + pt + pp + p) / (total possível / 5)');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toBeVisible();

  await page.getByRole('button', { name: 'Confirmar nesta prévia' }).click();
  await expect(outcome.getByRole('strong')).toHaveText('Confirmação simulada');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
  await expect(outcome.getByRole('strong')).not.toContainText('Sugestão:');
  await expect(outcome).toContainText('aprovação humana continua obrigatória');

  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await expect(outcome.getByRole('strong')).toContainText('Sugestão:');
  await page.getByRole('button', { name: 'Cancelar prévia' }).click();
  await expect(outcome.getByRole('strong')).toHaveText('Prévia cancelada');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
});

test('explains conflict and empty selection with review alternatives and no silent assignment', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/distribution-preview');

  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await page.getByRole('button', { name: 'Simular conflito' }).click();
  const outcome = page.locator('.distribution-preview__outcome');
  await expect(outcome.getByRole('strong')).toHaveText('Conflito de alocação simulado');
  await expect(outcome).toHaveAttribute('data-kind', 'conflict');
  await expect(outcome).toContainText('Motivo');
  await expect(outcome).toContainText('sugestão antiga não pode ser confirmada');
  await expect(outcome).toContainText('Revisão');
  await expect(outcome).toContainText('aprovação humana continua obrigatória');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Alternativas de revisão' })).toBeVisible();

  for (const name of [/Ana \(exemplo\)/, /Bruno \(exemplo\)/, /Carla \(exemplo\)/]) {
    await page.getByRole('checkbox', { name }).uncheck();
  }
  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await expect(outcome.getByRole('strong')).toHaveText('Nenhuma pessoa selecionada');
  await expect(outcome).toHaveAttribute('data-kind', 'empty');
  await expect(outcome).toContainText('Marque participantes elegíveis');
  await expect(page.getByRole('button', { name: 'Revisar habilitados' })).toBeVisible();

  await page.getByRole('checkbox', { name: /Bruno \(exemplo\)/ }).check();
  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await expect(outcome.getByRole('strong')).toContainText('Sugestão:');
  await page.getByLabel('Limite de pendências').fill('3');
  await expect(outcome.getByRole('strong')).toHaveText('Critérios alterados');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
});

test('explains ineligibility without assigning when only blocked people are selected', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/distribution-preview');

  for (const name of [/Ana \(exemplo\)/, /Bruno \(exemplo\)/, /Carla \(exemplo\)/]) {
    await page.getByRole('checkbox', { name }).uncheck();
  }
  await page.getByRole('checkbox', { name: /Gisele \(exemplo\)/ }).check();
  await page.getByRole('checkbox', { name: /Heitor \(exemplo\)/ }).check();
  await expect(page.getByText('Sem acesso ao processo neste exemplo.')).toBeVisible();
  await expect(page.getByText('Não habilitado pela chefia para receber tarefas neste exemplo.')).toBeVisible();

  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  const outcome = page.locator('.distribution-preview__outcome');
  await expect(outcome.getByRole('strong')).toHaveText('Nenhum responsável elegível');
  await expect(outcome).toHaveAttribute('data-kind', 'unavailable');
  await expect(outcome).toContainText('Gisele (exemplo)');
  await expect(outcome).toContainText('Heitor (exemplo)');
  await expect(outcome).toContainText('aprovação humana continua obrigatória');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Alternativas de revisão' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar nesta prévia' })).toHaveCount(0);
});

test('uses the task score defined in synthetic creation inside the preview formula', async ({ page }) => {
  await mockApi(page, {
    ...lead,
    'GET /auth/authorization': {
      status: 200,
      body: {
        ...authorization,
        role: 'lead',
        permissions: [...authorization.permissions, 'work.catalog.manage', 'work.create', 'process.read'],
      },
    },
    'GET /processes/0000001-59.2026.8.05.0001': {
      status: 200,
      body: {
        className: 'Ação sintética', subjects: ['Assunto sintético'], defendantName: 'Réu Sintético',
        legalPriorities: [{ code: 'elderly', weight: 0 }],
      },
    },
    'POST /workspaces/space/standalone-tasks': { status: 201, body: { id: 'new' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Número do processo (CNJ)').fill('0000001-59.2026.8.05.0001');
  await panel.getByLabel('Título').fill('Tarefa com pontuação sintética');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('3');
  await panel.getByLabel('Pontuação da tarefa').fill('4');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect.poll(() =>
    page.evaluate(() => sessionStorage.getItem('fokus.law.syntheticTaskPoints'))).toBe('4');

  await page.goto('/distribution-preview');
  await expect(page.getByText(/Modo ponderado operacional indisponível/i)).toBeVisible();
  await expect(page.getByLabel('Pontuação da tarefa')).toHaveValue('4');
  await expect(page.getByText(/Esta tarefa: 4,0 pontos/)).toBeVisible();
});
