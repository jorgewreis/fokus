import { expect, test, type Page } from '@playwright/test';
import { LAW_SIGNATURE_STAGE } from '@fokus/contracts';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const processBody = {
  organizationId: 'org', unitId: 'unit', id: 'process', cnj,
  defendantName: 'Réu Sintético', confidentialityLevel: 1,
  className: 'Ação sintética', subjects: ['Assunto sintético'],
  legalPriorities: [{ code: 'elderly', weight: 0 }], createdAt: '2026-11-01T12:00:00.000Z',
};

const open = row({
  id: 'late', title: 'Enviar intimação', expeditionId: 'exp-late', cnj,
  type: { code: 'oficio', name: 'Ofício' },
  confidentialityLevel: 1, legalPriorities: ['elderly'],
  dueStatus: 'overdue', daysUntilDue: -3, dueAt: '2026-12-01T15:00:00.000Z',
  assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
  nextStages: [{ code: LAW_SIGNATURE_STAGE, name: 'Assinatura' }],
});

const closed = row({
  id: 'done', title: 'Certidão pronta', cnj, dueStatus: 'closed',
  stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [],
});

const replies = (extra: Replies = {}): Replies => ({
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] },
  },
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [open, closed] } },
  'GET /workspaces/space/work-items/late/stage-history': { status: 200, body: [] },
  'GET /workspaces/space/work-items/done/stage-history': { status: 200, body: [] },
  [`GET /processes/${cnj}`]: { status: 200, body: processBody },
  [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
  [`GET /processes/${cnj}/movement-links`]: { status: 200, body: { links: [], suggestions: [], candidates: [] } },
  'GET /workspaces/space/signature-settings': {
    status: 200,
    body: {
      signerSubject: 'lead-synthetic',
      systemName: 'Sistema externo sintético',
      signers: [{ subject: 'lead-synthetic', displayName: 'Chefia Sintética' }],
    },
  },
  ...extra,
});

async function openDetail(page: Page, title: string) {
  await page.getByRole('button', { name: `Ações de ${title}` }).click();
  await page.getByRole('button', { name: `Detalhes de ${title}` }).click();
  return page.getByRole('dialog', { name: 'Detalhes da tarefa' });
}

async function assertHierarchy(page: Page, panel: ReturnType<Page['getByRole']>) {
  const header = panel.getByRole('region', { name: 'Contexto do processo' });
  await expect(header).toBeVisible();
  await expect(header.getByText('Processo', { exact: true })).toBeVisible();
  await expect(header.locator('.panel-detail-header__cnj-number')).toHaveText(cnj);
  await expect(header.getByLabel('Sigilo 1 · Segredo de justiça')).toBeVisible();
  await expect(header).toContainText('Ação sintética');
  await expect(header).toContainText('Ofício');
  await expect(header).toContainText('Situação: Aberta');
  await expect(header).toContainText('Servidora Sintética');
  await expect(panel.getByRole('region', { name: 'Dados do processo' })).toContainText('Réu Sintético');
  await expect(panel.getByRole('button', { name: 'Registrar pedido de assinatura' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Salvar alterações' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
}

test('desktop detail header shows process identity, type, situation and primary action', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page, 'Enviar intimação');
  await assertHierarchy(page, panel);
});

test('mobile detail header keeps the same hierarchy without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page, 'Enviar intimação');
  await assertHierarchy(page, panel);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('closed task keeps Fechar as the available primary action', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page, 'Certidão pronta');
  const header = panel.getByRole('region', { name: 'Contexto do processo' });
  await expect(header.locator('.panel-detail-header__cnj-number')).toHaveText(cnj);
  await expect(header).toContainText('Situação: Encerrada');
  await expect(panel.getByRole('button', { name: 'Salvar alterações' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Registrar pedido de assinatura' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Fechar' })).toBeVisible();
});
