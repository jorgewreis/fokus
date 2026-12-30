import { expect, test } from '@playwright/test';
import { authorization, forecastFrom, mockApi, preferences, signedIn, type Replies } from './support';
import { installRgb } from './contrast';

const cnj = '0000001-59.2026.8.05.0001';
const model = { id: 'model-1', name: 'Enviar Guia para a VEP', status: 'active', currentVersion: 1, versions: [
  { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', points: 3, minimumPriority: 'high', maximumDays: 7, overdueDaysPerLevel: 5, rules: [], stages: [] },
] };
const withPermissions = (...extra: string[]): Replies => ({
  ...signedIn,
  'GET /workspaces/space/task-models': { status: 200, body: [model, { ...model, id: 'old', name: 'Modelo arquivado', status: 'archived' }] },
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...extra, 'work.read', 'work.create', 'work.update', 'process.read'] } },
  [`GET /processes/${cnj}`]: { status: 200, body: {
    className: 'Ação sintética', subjects: ['Assunto sintético'], defendantName: 'Réu Sintético', legalPriorities: [{ code: 'elderly', weight: 0 }],
  } },
  'POST /workspaces/space/standalone-tasks': { status: 201, body: { id: 'new' } },
});

async function open(page: import('@playwright/test').Page) {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  return page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
}

test('asks only for the process and the model, shows the forecast and creates another task of the same case', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00.000Z'));
  const calls = await mockApi(page, { ...withPermissions('work.assign'), 'GET /workspaces/space/deadline-forecast': forecastFrom('2026-12-09T15:00:00.000Z') });
  const panel = await open(page);
  // Tipo, etapa inicial, prazo, pontuação e alocação não são campos: vêm do modelo ou são automáticos.
  for (const label of ['Tipo', 'Etapa inicial', 'Título', 'Prazo de cumprimento (dias corridos)', 'Pontuação da tarefa']) {
    await expect(panel.getByLabel(label)).toHaveCount(0);
  }
  await expect(panel.getByRole('group', { name: 'Alocação' })).toHaveCount(0);
  await expect(panel.getByLabel('Modelo de tarefa').locator('option')).toHaveText(['Escolha o modelo', 'Enviar Guia para a VEP']);

  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Informe o número do processo.');
  await expect(panel.getByRole('alert')).toContainText('Escolha o modelo da tarefa.');
  await expect(panel.getByLabel('Número do processo (CNJ)')).toBeFocused();

  await panel.getByLabel('Número do processo (CNJ)').fill('0000001-00.2026.8.05.0001');
  await expect(panel.getByText('Número CNJ inválido: os dados do processo não são exibidos.')).toBeVisible();
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  const data = panel.getByRole('region', { name: 'Dados do processo' });
  await expect(data).toContainText('Réu Sintético');
  await expect(data).toContainText('Idoso');

  await expect(panel.getByText('A conclusão prevista aparece ao escolher o modelo.')).toBeVisible();
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await expect(panel.getByLabel('Nome da tarefa')).toHaveValue('Código automático - Enviar Guia para a VEP');
  await expect(panel.getByLabel('Nome da tarefa')).toBeDisabled();
  await expect(panel.getByText('Conclusão prevista para 16/12/2026', { exact: true })).toBeVisible();

  await panel.getByRole('button', { name: 'Criar e adicionar outra' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  await expect(panel.locator('.new-task-review')).toContainText('Código automático - Enviar Guia para a VEP');
  await expect(panel.locator('.new-task-review')).toContainText('16/12/2026');
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();

  await expect(panel.getByText('Tarefa “Enviar Guia para a VEP” criada.')).toBeVisible();
  await expect(panel.getByLabel('Número do processo (CNJ)')).toHaveValue(cnj);
  await expect(panel.getByLabel('Modelo de tarefa')).toHaveValue('');
  // O servidor gera o nome e aplica prazo, pontuação, prioridade e alocação; a tarefa nasce pendente.
  expect(calls.find((call) => call.key === 'POST /workspaces/space/standalone-tasks')?.body).toEqual({
    processCnj: cnj, taskModelId: 'model-1',
  });
});

test('moves the forecast when the day changes while the panel stays open', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T02:59:50.000Z') });
  let now = '2026-12-04T02:59:50.000Z';
  await mockApi(page, { ...withPermissions(), 'GET /workspaces/space/task-models': { status: 200, body: [{ ...model, versions: [{ ...model.versions[0], maximumDays: 1 }] }] },
    'GET /workspaces/space/deadline-forecast': (url) => forecastFrom(now)(url) });
  const panel = await open(page);
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await expect(panel.getByText('Conclusão prevista para 04/12/2026', { exact: true })).toBeVisible();
  now = '2026-12-04T03:00:20.000Z';
  await page.clock.fastForward('00:30');
  await expect(panel.getByText('Conclusão prevista para 05/12/2026', { exact: true })).toBeVisible();
});

test('the forecast is the date counted by the server, and without it no date is guessed', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00.000Z'));
  // O recesso empurra o prazo: a tela mostra a data do servidor, e não a soma dos dias.
  const answered = { status: 200, body: { dueAt: '2027-01-21T15:00:00.000Z' } };
  let reply: { status: number; body: unknown } = answered;
  const calls = await mockApi(page, { ...withPermissions(), 'GET /workspaces/space/deadline-forecast': () => reply });
  let panel = await open(page);
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await expect(panel.getByText('Conclusão prevista para 21/01/2027', { exact: true })).toBeVisible();
  expect(calls.find((call) => call.key === 'GET /workspaces/space/deadline-forecast')?.query).toMatch(/^\?days=\d+&rule=CPP_798$/);

  reply = { status: 403, body: { error: 'permission_denied' } };
  await page.reload();
  panel = await open(page);
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await expect(panel.getByText(/^Prazo de \d+ dias corridos, pela agenda da unidade$/)).toBeVisible();
  await expect(panel.getByText(/Conclusão prevista para/)).toHaveCount(0);
});

test('review allows editing or cancelling without creating', async ({ page }) => {
  const calls = await mockApi(page, withPermissions());
  const panel = await open(page);
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir tarefa' })).toBeFocused();
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(panel.getByLabel('Modelo de tarefa')).toHaveValue('model-1');
  await expect(panel.getByLabel('Modelo de tarefa')).toBeFocused();
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog', { name: 'Descartar edições?' }).getByRole('button', { name: 'Descartar' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/standalone-tasks')).toHaveLength(0);
});

test('keeps values while correcting, focuses the first invalid field and guards unsaved edits', async ({ page }) => {
  await mockApi(page, withPermissions());
  const panel = await open(page);
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Escolha o modelo da tarefa.');
  await expect(panel.getByLabel('Modelo de tarefa')).toBeFocused();
  await expect(panel.getByLabel('Número do processo (CNJ)')).toHaveValue(cnj);

  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog', { name: 'Descartar edições?' }).getByRole('button', { name: 'Continuar editando' }).click();
  await expect(panel).toBeVisible();

  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog', { name: 'Descartar edições?' }).getByRole('button', { name: 'Descartar' }).click();
  await expect(panel).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`review text is readable against its surface in ${theme} theme`, async ({ page }) => {
    await mockApi(page, {
      ...withPermissions(),
      'GET /me/view-preferences/tasks': { status: 200, body: preferences },
    });
    await installRgb(page);
    await page.addInitScript((choice) => localStorage.setItem('fokus-law.theme', choice), theme);
    await page.goto('/tasks');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    await page.getByRole('button', { name: 'Nova tarefa' }).click();
    const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
    await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
    await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
    await panel.getByRole('button', { name: 'Criar', exact: true }).click();
    const review = panel.locator('.new-task-review');
    await expect(review.getByRole('heading', { name: 'Conferir tarefa' })).toBeVisible();
    const colors = await review.evaluate((element) => ({
      background: window.lawRgb(getComputedStyle(element).backgroundColor),
      text: Array.from(element.querySelectorAll('h3, p, dt, dd')).map((child) => ({
        label: child.textContent, color: window.lawRgb(getComputedStyle(child).color),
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

test('asks in the page itself before discarding edits, starting on the safe answer (Etapa 4e)', async ({ page }) => {
  await mockApi(page, withPermissions());
  const panel = await open(page);
  const field = panel.getByLabel('Número do processo (CNJ)');
  await field.fill(cnj);

  // Escape on a panel with edits asks first, like the Cancelar button.
  await page.keyboard.press('Escape');
  const question = page.getByRole('alertdialog', { name: 'Descartar edições?' });
  await expect(question).toContainText('Há edições não salvas.');
  await expect(question.getByRole('button', { name: 'Continuar editando' })).toBeFocused();

  // Escape on the question keeps the edits and gives the focus back to the field.
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(field).toHaveValue(cnj);
  await expect(field).toBeFocused();

  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await question.getByRole('button', { name: 'Descartar' }).click();
  await expect(question).toHaveCount(0);
  await expect(panel).toHaveCount(0);
});

test('asks the forecast with the process when the competence decides the count, and says which count was used', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00.000Z'));
  const byCompetence = { ...model, versions: [{ ...model.versions[0], deadlineRule: 'COMPETENCE' }] };
  const calls = await mockApi(page, { ...withPermissions(), 'GET /workspaces/space/task-models': { status: 200, body: [byCompetence] },
    'GET /workspaces/space/deadline-forecast': (url) => ({ status: 200, body: url.searchParams.has('cnj') ? { dueAt: '2026-12-18T15:00:00.000Z', rule: 'CPC_219' } : { dueAt: '2026-12-16T15:00:00.000Z', rule: 'CPP_798' } }) });
  const panel = await open(page);
  await panel.getByLabel('Modelo de tarefa').selectOption('model-1');
  await expect(panel.getByText('Conclusão prevista para 16/12/2026', { exact: true })).toBeVisible();
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await expect(panel.getByText('Conclusão prevista para 18/12/2026', { exact: true })).toBeVisible();
  expect(calls.findLast((call) => call.key === 'GET /workspaces/space/deadline-forecast')?.query).toBe(`?days=7&rule=COMPETENCE&cnj=${cnj}`);
  await panel.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(panel.locator('.new-task-review')).toContainText('em dias úteis, pela competência do processo');
});
