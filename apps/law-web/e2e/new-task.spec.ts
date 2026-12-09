import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, preferences, row, rows, signedIn, type Replies } from './support';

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
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });

  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Informe o número do processo.');
  await expect(panel.getByRole('alert')).toContainText('Informe o título.');
  await expect(panel.getByLabel('Número do processo (CNJ)')).toBeFocused();
  await expect(panel.getByLabel('Título')).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.locator('#new-task-title-error')).toHaveText('Informe o título.');

  await panel.getByLabel('Número do processo (CNJ)').fill('0000001-00.2026.8.05.0001');
  await expect(panel.getByText('Número CNJ inválido: os dados do processo não são exibidos.')).toBeVisible();
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  const data = panel.getByRole('region', { name: 'Dados do processo' });
  await expect(data).toContainText('Réu Sintético');
  await expect(data).toContainText('Idoso');

  await panel.getByLabel('Título').fill('Expedir ofício sintético');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('-1');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.locator('#new-task-days-error')).toHaveText('Informe os dias corridos: um número inteiro, zero ou maior.');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('10');
  await expect(panel.getByText(/^Conclusão prevista: \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  await panel.getByLabel('Pontuação da tarefa').fill('2');
  await expect(panel.getByLabel('Etapa inicial').locator('option')).toHaveText(['Aberta']);
  await expect(panel.getByText(/O sistema verifica primeiro se a tarefa tem regra de alocação/)).toBeVisible();
  await expect(panel.getByRole('radio')).toHaveCount(0);
  await panel.getByLabel('Permitir autoalocação se a tarefa já estiver alocada a outro usuário').check();
  await panel.getByRole('button', { name: 'Criar e adicionar outra' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  await expect(panel).toContainText('Expedir ofício sintético');
  await expect(panel).toContainText('Automática (regra, senão sorteio)');
  await expect(panel).toContainText('Permitida mesmo se outro usuário já estiver alocado');
  await expect(panel.locator('.new-task-review')).toContainText('Pontuação da tarefa');
  await expect(panel.locator('.new-task-review')).toContainText('2');
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();

  await expect(panel.getByText('Tarefa “Expedir ofício sintético” criada.')).toBeVisible();
  await expect(panel.getByLabel('Número do processo (CNJ)')).toHaveValue(cnj);
  await expect(panel.getByLabel('Título')).toHaveValue('');
  expect(calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks')?.body).toEqual({
    processCnj: cnj, title: 'Expedir ofício sintético', taskTypeId: 'type-task', stage: 'open', dueInDays: 10,
    taskPoints: 2, allowSelfClaimWhenAllocated: true,
  });
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('fokus.law.syntheticTaskPoints'))).toBe('2');

  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
});

test('does not offer directed manual allocation to who cannot assign', async ({ page }) => {
  await mockApi(page, withPermissions());
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await expect(panel.getByRole('radio')).toHaveCount(0);
  await expect(panel.getByText(/alocação manual direcionada fica restrita/i)).toBeVisible();
  await expect(panel.getByLabel('Permitir autoalocação se a tarefa já estiver alocada a outro usuário')).toBeVisible();
});

test('offers directed manual allocation to the lead and keeps the self-claim policy toggle', async ({ page }) => {
  const calls = await mockApi(page, withPermissions('work.assign'));
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Título').fill('Ofício direcionado');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('5');
  await panel.getByLabel('Pontuação da tarefa').fill('3');
  await panel.getByLabel('Direcionar manualmente (somente chefia ou administrador)').check();
  await panel.getByLabel('Pessoa responsável').selectOption('server-synthetic');
  await expect(panel.getByLabel('Permitir autoalocação se a tarefa já estiver alocada a outro usuário')).not.toBeChecked();
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  await expect(panel).toContainText('Manual (chefia ou administrador) · Servidora Sintética');
  await expect(panel).toContainText('Impedida enquanto outro usuário estiver alocado');
  await expect(panel.locator('.new-task-review')).toContainText('Pontuação da tarefa');
  await expect(panel.locator('.new-task-review')).toContainText('3');
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks')?.body).toEqual({
    processCnj: cnj, title: 'Ofício direcionado', taskTypeId: 'type-task', stage: 'open', dueInDays: 5,
    taskPoints: 3, assigneeSubject: 'server-synthetic',
  });
});

test('persists the self-claim flag on the server and blocks Assumir unless the list allows reclaim (REI-671)', async ({ page }) => {
  const items = [...rows];
  let created = 0;
  const calls = await mockApi(page, {
    ...withPermissions('work.assign'),
    'GET /workspaces/space/tasks': () => ({
      status: 200,
      body: { ...list, items: [...items], total: items.length, visibleTotal: items.length },
    }),
    'POST /workspaces/space/standalone-tasks': (_url, body) => {
      created += 1;
      const id = `created-${created}`;
      const payload = body as {
        title: string;
        assigneeSubject?: string;
        allowSelfClaimWhenAllocated?: boolean;
      };
      items.push(row({
        id,
        title: payload.title,
        allowSelfClaimWhenAllocated: Boolean(payload.allowSelfClaimWhenAllocated),
        assignee: payload.assigneeSubject
          ? { subject: payload.assigneeSubject, displayName: 'Servidora Sintética' }
          : null,
      }));
      return { status: 201, body: { id } };
    },
    'POST /workspaces/space/work-items/created-1/allocation': { status: 409, body: { error: 'already_allocated' } },
    'POST /workspaces/space/work-items/created-2/allocation': {
      status: 200,
      body: { assigneeSubject: 'lead-synthetic', origin: 'self_claim', pending: false },
    },
  });

  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  let panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Título').fill('Bloqueada para autoalocação');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('3');
  await panel.getByLabel('Direcionar manualmente (somente chefia ou administrador)').check();
  await panel.getByLabel('Pessoa responsável').selectOption('server-synthetic');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks'
    && (call.body as { title?: string }).title === 'Bloqueada para autoalocação')?.body)
    .toEqual({
      processCnj: cnj, title: 'Bloqueada para autoalocação', taskTypeId: 'type-task', stage: 'open', dueInDays: 3,
      taskPoints: 1, assigneeSubject: 'server-synthetic',
    });

  await page.getByRole('checkbox', { name: 'Selecionar Bloqueada para autoalocação' }).check({ force: true });
  await expect(page.getByRole('button', { name: /^Assumir/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Selecionar Bloqueada para autoalocação' }).uncheck({ force: true });

  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Título').fill('Permitida para autoalocação');
  await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('3');
  await panel.getByLabel('Direcionar manualmente (somente chefia ou administrador)').check();
  await panel.getByLabel('Pessoa responsável').selectOption('server-synthetic');
  await panel.getByLabel('Permitir autoalocação se a tarefa já estiver alocada a outro usuário').check();
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks'
    && (call.body as { title?: string }).title === 'Permitida para autoalocação')?.body)
    .toEqual({
      processCnj: cnj, title: 'Permitida para autoalocação', taskTypeId: 'type-task', stage: 'open', dueInDays: 3,
      taskPoints: 1, assigneeSubject: 'server-synthetic', allowSelfClaimWhenAllocated: true,
    });

  await page.getByRole('checkbox', { name: 'Selecionar Permitida para autoalocação' }).check({ force: true });
  await expect(page.getByRole('button', { name: 'Assumir (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Assumir (1)' }).click();
  await expect(page.getByText('1 de 1 tarefa atualizada.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/work-items/created-2/allocation')?.body)
    .toEqual({ mode: 'self_claim' });
  expect(calls.some((call) => call.key === 'POST /workspaces/space/work-items/created-1/allocation')).toBe(false);
});

test('moves the forecast when the day changes while the panel stays open', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T02:59:50.000Z') });
  await mockApi(page, withPermissions());
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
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
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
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
  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
});

test('keeps values while correcting, focuses the first invalid field and guards unsaved edits', async ({ page }) => {
  await mockApi(page, withPermissions());
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Título').fill('Registro sintético incompleto');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Informe os dias corridos: um número inteiro, zero ou maior.');
  await expect(panel.getByLabel('Prazo de cumprimento (dias corridos)')).toBeFocused();
  await expect(panel.getByLabel('Número do processo (CNJ)')).toHaveValue(cnj);
  await expect(panel.getByLabel('Título')).toHaveValue('Registro sintético incompleto');

  page.once('dialog', (dialog) => dialog.dismiss());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Título')).toHaveValue('Registro sintético incompleto');

  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`review text is readable against its surface in ${theme} theme`, async ({ page }) => {
    await mockApi(page, {
      ...withPermissions(),
      'GET /me/view-preferences/tasks': { status: 200, body: { ...preferences, theme } },
    });
    await page.goto('/tasks');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    await page.getByRole('button', { name: 'Nova', exact: true }).click();
    await page.getByRole('button', { name: 'Nova tarefa' }).click();
    const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
    await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
    await panel.getByLabel('Título').fill('Conferir registro sintético');
    await panel.getByLabel('Prazo de cumprimento (dias corridos)').fill('0');
    await panel.getByRole('button', { name: 'Criar', exact: true }).click();
    const review = panel.locator('.new-task-review');
    await expect(review.getByRole('heading', { name: 'Conferir tarefa' })).toBeVisible();
    const colors = await review.evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      text: Array.from(element.querySelectorAll('h3, p, dt, dd')).map((child) => ({
        label: child.textContent, color: getComputedStyle(child).color,
      })),
    }));
    // The surface is opaque, so text is measured against its actual computed background.
    const luminance = (color: string) => {
      const match = color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
      expect(match, `Expected opaque RGB color: ${color}`).not.toBeNull();
      const [red, green, blue] = match!.slice(1).map(Number).map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const background = luminance(colors.background);
    expect(colors.text.length).toBeGreaterThan(4);
    for (const item of colors.text) {
      const foreground = luminance(item.color);
      const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      expect(contrast, `${theme}: ${item.label} (${item.color} on ${colors.background})`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test('loads the registered task models from the server and sends only the model terms', async ({ page }) => {
  const model = { id: 'model-1', name: 'Certificar trânsito em julgado', status: 'active', currentVersion: 1, versions: [
    { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', points: 3, minimumPriority: 'high', maximumDays: 7, overdueDaysPerLevel: 5, rules: [], stages: [] },
  ] };
  const calls = await mockApi(page, { ...withPermissions(), 'GET /workspaces/space/task-models': { status: 200, body: [model, { ...model, id: 'old', name: 'Modelo arquivado', status: 'archived' }] } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await expect(panel.getByLabel('Modelo de tarefa').locator('option')).toHaveText(['Sem modelo', 'Certificar trânsito em julgado']);
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await expect(panel.getByLabel('Título')).toHaveValue('Certificar trânsito em julgado');
  await expect(panel.getByLabel('Prazo de cumprimento (dias corridos)')).toHaveValue('7');
  await expect(panel.getByLabel('Prazo de cumprimento (dias corridos)')).toHaveJSProperty('readOnly', true);
  await expect(panel.getByLabel('Pontuação da tarefa')).toHaveValue('3');
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks')?.body).toEqual({
    processCnj: cnj, title: 'Certificar trânsito em julgado', taskTypeId: 'type-task', stage: 'open', taskModelId: 'model-1',
  });
});
