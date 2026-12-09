import { expect, test, type Page } from '@playwright/test';
import { LAW_SIGNATURE_STAGE } from '@fokus/contracts';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';

const catalog = {
  workflow: {
    stages: [
      { code: 'open', name: 'Aberta', terminal: false },
      { code: 'doing', name: 'Em andamento', terminal: false },
      { code: LAW_SIGNATURE_STAGE, name: 'Aguardando assinatura', terminal: false },
      { code: 'done', name: 'Encerrada', terminal: true },
      { code: 'cancelled', name: 'Cancelada', terminal: true },
    ],
  },
  taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }],
};

const open = row({
  id: 'late',
  title: 'Enviar intimação',
  expeditionId: 'exp-late',
  cnj,
  stage: { code: 'open', name: 'Aberta', category: 'open' },
  nextStages: [{ code: 'doing', name: 'Em andamento' }],
});

const replies = (): Replies => ({
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] },
  },
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [open] } },
  'GET /workspaces/space/task-catalog': { status: 200, body: catalog },
  'GET /workspaces/space/work-items/late/stage-history': { status: 200, body: [] },
  [`GET /processes/${cnj}`]: { status: 404, body: { error: 'not_found' } },
});

async function openDetail(page: Page) {
  await page.getByRole('button', { name: 'Ações de Enviar intimação' }).click();
  await page.getByRole('button', { name: 'Detalhes de Enviar intimação' }).click();
  return page.getByRole('dialog', { name: 'Detalhes da tarefa' });
}

test('detail shows current, next and blocked stages with text reasons', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page);
  const progress = panel.getByRole('region', { name: 'Progresso das etapas' });

  await expect(progress).toBeVisible();
  await expect(progress.getByRole('status')).toContainText('Progresso 1 de 4');
  await expect(progress.getByRole('status')).toContainText('Atual: Aberta');
  await expect(progress.getByRole('status')).toContainText('Próxima: Em andamento');

  const current = progress.getByRole('listitem', { name: 'Aberta: Atual' });
  const next = progress.getByRole('listitem', { name: 'Em andamento: Próxima' });
  const blocked = progress.getByRole('listitem', {
    name: 'Encerrada: Bloqueada. Não disponível a partir de «Aberta».',
  });

  await expect(current).toBeVisible();
  await expect(next).toBeVisible();
  await expect(blocked).toBeVisible();
  await expect(blocked).toContainText('Não disponível a partir de «Aberta».');
  await expect(progress.getByText('Cancelada')).toHaveCount(0);
});

test('keyboard can focus stage steps and read block reasons', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page);
  const progress = panel.getByRole('region', { name: 'Progresso das etapas' });
  const first = progress.getByRole('listitem').first();
  const blocked = progress.getByRole('listitem', {
    name: 'Encerrada: Bloqueada. Não disponível a partir de «Aberta».',
  });

  await first.focus();
  await expect(first).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(blocked).toBeFocused();
  await expect(blocked).toContainText('Bloqueada');
  await expect(blocked).toContainText('Não disponível a partir de «Aberta».');
});

test('mobile keeps stage progress readable without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page);
  const progress = panel.getByRole('region', { name: 'Progresso das etapas' });
  await expect(progress.getByRole('status')).toContainText('Atual: Aberta');
  await expect(progress.getByText('Bloqueada').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
