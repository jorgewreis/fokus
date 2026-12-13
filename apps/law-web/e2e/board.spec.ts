import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn } from './support';

const waiting = row({ id: 'waiting', title: 'Preparar mandado', nextStages: [{ code: 'done', name: 'Encerrada' }] });
const finished = row({ id: 'finished', title: 'Certidão pronta', dueStatus: 'closed', stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [] });
const replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [waiting, finished] } },
};

async function openBoard(page: Page) {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Quadro' }).click();
}
const column = (page: Page, name: RegExp) => page.getByRole('region', { name });

test('shows the tasks by stage with the same filters and asks for more of them', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await openBoard(page);
  await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
  await expect(column(page, /^Encerrada: 1 tarefa/).getByRole('button', { name: 'Certidão pronta', exact: true })).toBeVisible();
  await expect(column(page, /^Aberta: 1 tarefa/).locator('.task-board__column-count')).toHaveText('1');
  await expect(column(page, /^Encerrada: 1 tarefa/).locator('.task-board__column-count')).toHaveText('1');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('mine=true') && call.query.includes('pageSize=100'))).toBe(true);
});

test('moves a task by keyboard, announces the transition and recovers a refused move', async ({ page }) => {
  let refuse = true;
  const calls = await mockApi(page, {
    ...replies,
    'PATCH /workspaces/space/work-items/waiting/stage': () => (
      refuse
        ? { status: 409, body: { error: 'invalid_stage_transition' } }
        : { status: 204 }
    ),
  });
  await openBoard(page);
  await page.getByLabel('Ações de Preparar mandado').click();
  await page.getByRole('button', { name: /^Mover para Encerrada$/ }).click();
  const alert = page.getByRole('alert');
  await expect(alert.getByText('“Preparar mandado” não foi movida: a etapa não permite essa mudança.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage')?.body).toEqual({ stage: 'done' });

  refuse = false;
  await alert.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('status').getByText('“Preparar mandado” movida para Encerrada.')).toBeVisible();
  expect(calls.filter((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage')).toHaveLength(2);
});

test('moves a task by dragging and opens the same panel of the list', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'PATCH /workspaces/space/work-items/waiting/stage': { status: 204 },
    'GET /workspaces/space/work-items/waiting/stage-history': { status: 200, body: [] },
  });
  await openBoard(page);
  await page.locator('.task-card', { hasText: 'Preparar mandado' }).dragTo(column(page, /^Encerrada/));
  await expect(page.getByRole('status').getByText('“Preparar mandado” movida para Encerrada.')).toBeVisible();
  expect(calls.filter((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage')).toHaveLength(1);

  await page.getByRole('button', { name: 'Preparar mandado', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Detalhes da tarefa' })).toBeVisible();
});

test('represents missing move permission without offering drag or keyboard moves', async ({ page }) => {
  await mockApi(page, {
    ...replies,
    'GET /auth/authorization': {
      status: 200,
      body: { ...authorization, permissions: ['work.read'] },
    },
  });
  await openBoard(page);
  await expect(page.getByRole('status').getByText(/apresentação sintética/)).toBeVisible();
  await expect(page.getByLabel('Ações de Preparar mandado')).toHaveCount(0);
  await expect(page.locator('.task-card--movable')).toHaveCount(0);
});

test('announces a recoverable permission_denied from the server', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'PATCH /workspaces/space/work-items/waiting/stage': { status: 403, body: { error: 'permission_denied' } },
  });
  await openBoard(page);
  await page.getByLabel('Ações de Preparar mandado').click();
  await page.getByRole('button', { name: /^Mover para Encerrada$/ }).click();
  const alert = page.getByRole('alert');
  await expect(alert.getByText('“Preparar mandado” não foi movida: seu perfil não permite essa mudança.')).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage')?.body).toEqual({ stage: 'done' });
});

test('keeps the cards in sight when the stage catalog cannot be read', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /workspaces/space/task-catalog': { status: 503, body: { error: 'unavailable' } } });
  await openBoard(page);
  await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
  await expect(column(page, /^Encerrada: 1 tarefa/).getByRole('button', { name: 'Certidão pronta', exact: true })).toBeVisible();
});

test('asks for the completion fields of the type, with an or-condition, before concluding by dragging', async ({ page }) => {
  const task = row({ id: 'send', title: 'Enviar ofício', nextStages: [{ code: 'completed', name: 'Concluída' }] });
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
    'GET /workspaces/space/task-catalog': { status: 200, body: {
      workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'completed', name: 'Concluída', terminal: true }] },
      taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa', customFields: [
        { id: 'canal', code: 'canal', name: 'Canal do envio', fieldType: 'single_select', isRequired: true, moment: 'complete', visibleWhen: null,
          options: [{ code: 'pje', label: 'PJe' }, { code: 'malote', label: 'Malote' }, { code: 'email', label: 'E-mail' }] },
        { id: 'protocolo', code: 'protocolo', name: 'Nº do protocolo', fieldType: 'text', isRequired: true, moment: 'complete', options: [],
          visibleWhen: { connector: 'or', items: [{ fieldId: 'canal', test: 'equals', value: 'malote' }, { fieldId: 'canal', test: 'equals', value: 'pje' }] } },
      ] }],
    } },
    'PATCH /workspaces/space/work-items/send/stage': { status: 204 },
  });
  await openBoard(page);
  await page.locator('.task-card', { hasText: 'Enviar ofício' }).dragTo(column(page, /^Concluída/));
  const dialog = page.getByRole('dialog', { name: 'Concluir tarefa' });
  await expect(dialog.getByLabel('Canal do envio')).toBeVisible();
  await expect(dialog.getByLabel(/Nº do protocolo/)).toHaveCount(0);
  await dialog.getByLabel('Canal do envio').selectOption('malote');
  await expect(dialog.getByLabel(/Nº do protocolo/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect(dialog.getByText('Campo obrigatório.')).toBeVisible();
  expect(calls.some((call) => call.key === 'PATCH /workspaces/space/work-items/send/stage')).toBe(false);
  await dialog.getByLabel(/Nº do protocolo/).fill('0001');
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/send/stage')?.body).toEqual({
    stage: 'completed', customFieldValues: [{ fieldId: 'canal', value: 'malote' }, { fieldId: 'protocolo', value: '0001' }],
  });
});

test('shows only the letters and the last six digits of the task code, with the full code in the tooltip', async ({ page }) => {
  const coded = row({ id: 'coded', title: 'TAR2612092105091234 - Enviar Guia para a VEP', nextStages: [] });
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [coded] } } });
  await openBoard(page);
  const card = page.getByRole('button', { name: 'TAR-091234 - Enviar Guia para a VEP', exact: true });
  await expect(card).toBeVisible();
  await expect(card.locator('[data-tip="ID completo: TAR2612092105091234"]')).toHaveCount(1);
  await expect(page.getByText('TAR2612092105091234')).toHaveCount(0);
});

const threeStages = {
  'GET /workspaces/space/task-catalog': { status: 200, body: {
    workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'review', name: 'Em revisão', terminal: false }, { code: 'done', name: 'Encerrada', terminal: true }] },
    taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }],
  } },
};

test('moves the card at once and keeps it there when the server accepts', async ({ page }) => {
  let release: (() => void) | undefined;
  let moved = false;
  await mockApi(page, {
    ...replies,
    'GET /workspaces/space/tasks': () => ({ status: 200, body: { ...list, items: [
      moved ? { ...waiting, stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [] } : waiting, finished,
    ] } }),
    'PATCH /workspaces/space/work-items/waiting/stage': () => {
      moved = true;
      return { status: 204, hold: new Promise<void>((resolve) => { release = resolve; }) };
    },
  });
  await openBoard(page);
  await page.locator('.task-card', { hasText: 'Preparar mandado' }).dragTo(column(page, /^Encerrada/));
  // Before the server answers, the card and the counts already show the move, and the card says it is waiting.
  const card = column(page, /^Encerrada: 2 tarefas/).locator('.task-card', { hasText: 'Preparar mandado' });
  await expect(card).toHaveAttribute('aria-busy', 'true');
  await expect(column(page, /^Aberta: 0 tarefas/)).toBeVisible();
  await expect.poll(() => release !== undefined).toBe(true);
  release?.();
  await expect(page.getByRole('status').getByText('“Preparar mandado” movida para Encerrada.')).toBeVisible();
  await expect(card).not.toHaveAttribute('aria-busy');
  await expect(column(page, /^Encerrada: 2 tarefas/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
});

test('brings the card back to its column when the server refuses the move', async ({ page }) => {
  let release: (() => void) | undefined;
  await mockApi(page, {
    ...replies,
    'PATCH /workspaces/space/work-items/waiting/stage': () => ({
      status: 409, body: { error: 'invalid_stage_transition' }, hold: new Promise<void>((resolve) => { release = resolve; }),
    }),
  });
  await openBoard(page);
  await page.locator('.task-card', { hasText: 'Preparar mandado' }).dragTo(column(page, /^Encerrada/));
  await expect(column(page, /^Encerrada: 2 tarefas/)).toBeVisible();
  await expect.poll(() => release !== undefined).toBe(true);
  release?.();
  await expect(page.getByRole('alert').getByText('“Preparar mandado” não foi movida: a etapa não permite essa mudança.')).toBeVisible();
  await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
  await expect(column(page, /^Encerrada: 1 tarefa/)).toBeVisible();
});

test('marks where the dragged card may go and moves one indicator to the column under it', async ({ page }) => {
  await mockApi(page, { ...replies, ...threeStages });
  await openBoard(page);
  const open = column(page, /^Aberta/);
  const review = column(page, /^Em revisão/);
  const done = column(page, /^Encerrada/);
  await expect(review).toBeVisible();
  const card = page.locator('.task-card', { hasText: 'Preparar mandado' });
  // Grab it by the middle, as dragTo does: a drag does not start from the title button.
  await card.hover();
  await page.mouse.down();
  await done.hover({ position: { x: 40, y: 60 } });
  await expect(card).toHaveClass(/is-dragging/);
  await expect(done).toHaveClass(/task-board__column--allowed/);
  await expect(review).toHaveClass(/task-board__column--blocked/);
  await expect(open).not.toHaveClass(/task-board__column--(allowed|blocked)/);
  await expect(page.locator('.task-board__drop')).toHaveCount(1);
  await expect(done.locator('.task-board__drop--allowed')).toHaveCount(1);

  await review.hover({ position: { x: 40, y: 60 } });
  await expect(page.locator('.task-board__drop')).toHaveCount(1);
  await expect(review.locator('.task-board__drop--blocked')).toHaveCount(1);

  await page.mouse.up();
  await expect(page.locator('.task-board__drop')).toHaveCount(0);
  await expect(page.locator('.task-board__column--allowed, .task-board__column--blocked')).toHaveCount(0);
  await expect(page.getByText('“Preparar mandado” não pode ir para Em revisão a partir de Aberta.')).toBeVisible();
});

for (const reduced of [false, true]) {
  test(`${reduced ? 'skips' : 'runs'} the glide of the card between columns ${reduced ? 'with' : 'without'} reduced motion`, async ({ page }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page, { ...replies, 'PATCH /workspaces/space/work-items/waiting/stage': { status: 409, body: { error: 'invalid_stage_transition' } } });
    await openBoard(page);
    // Records the transforms Motion wrote on the cards: an animation passes through many in-between values, an
    // instant layout change only writes the offset of each card that moved (the dragged one and its neighbour).
    await page.locator('.task-board').evaluate((board) => {
      const values = new Set<string>();
      (window as unknown as { glide: Set<string> }).glide = values;
      new MutationObserver((records) => {
        for (const record of records) {
          const card = record.target as HTMLElement;
          if (card.classList.contains('task-card') && card.style.transform && card.style.transform !== 'none') values.add(card.style.transform);
        }
      }).observe(board, { subtree: true, attributes: true, attributeFilter: ['style'] });
    });
    await page.locator('.task-card', { hasText: 'Preparar mandado' }).dragTo(column(page, /^Encerrada/));
    await expect(page.getByRole('alert').getByText(/não foi movida/)).toBeVisible();
    await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
    await page.waitForTimeout(600);
    const values = await page.evaluate(() => (window as unknown as { glide: Set<string> }).glide.size);
    // Going there and coming back: two layout changes, each moving two cards.
    if (reduced) expect(values).toBeLessThanOrEqual(6);
    else expect(values).toBeGreaterThan(12);
  });
}

test('offers to undo a move in a notice and moves the task back (Etapa 4e)', async ({ page }) => {
  let stage = 'open';
  const moved = () => (stage === 'done'
    ? { ...waiting, stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [{ code: 'open', name: 'Aberta' }] }
    : waiting);
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/tasks': () => ({ status: 200, body: { ...list, items: [moved(), finished] } }),
    'PATCH /workspaces/space/work-items/waiting/stage': (_url, body) => {
      stage = (body as { stage: string }).stage;
      return { status: 204 };
    },
  });
  await openBoard(page);
  await page.getByLabel('Ações de Preparar mandado').click();
  await page.getByRole('button', { name: /^Mover para Encerrada$/ }).click();
  const notice = page.locator('.law-toast', { hasText: '“Preparar mandado” movida para Encerrada.' });
  await expect(notice).toBeVisible();
  await expect(column(page, /^Encerrada: 2 tarefas/)).toBeVisible();

  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => calls.filter((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage').map((call) => call.body))
    .toEqual([{ stage: 'done' }, { stage: 'open' }]);
  const back = page.locator('.law-toast', { hasText: '“Preparar mandado” movida para Aberta.' });
  await expect(back).toBeVisible();
  // Undoing is not offered again for the undo itself.
  await expect(back.getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
  await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();

  await back.getByRole('button', { name: 'Fechar aviso' }).click();
  await expect(back).toHaveCount(0);
});

test('lets a notice go by itself, but not while the pointer holds it (Etapa 4e)', async ({ page }) => {
  await page.clock.install();
  await mockApi(page, { ...replies, 'PATCH /workspaces/space/work-items/waiting/stage': { status: 204 } });
  await openBoard(page);
  await page.getByLabel('Ações de Preparar mandado').click();
  await page.getByRole('button', { name: /^Mover para Encerrada$/ }).click();
  const notice = page.locator('.law-toast', { hasText: 'movida para Encerrada' });
  await expect(notice).toBeVisible();

  await notice.hover();
  await page.clock.runFor(15000);
  await expect(notice).not.toHaveAttribute('inert');

  await page.mouse.move(0, 0);
  await page.clock.runFor(11000);
  // Leaving: Motion marks the notice inert while it animates out. The fake clock moves performance.now() but not the
  // animation timeline, so the way out itself is not awaited here.
  await expect(notice).toHaveAttribute('inert', '');
});
