import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const record = { id: 'record', kind: 'expedition', title: 'Determinação auditada', cnj: '0000001-00.2026.8.05.0001', createdAt: '2026-12-01T12:00:00.000Z', template: { id: 't', name: 'Modelo auditado', version: 1 } };
const lead = { subject: 'lead-synthetic', displayName: 'Chefia Sintética' };

test('hides the audit screen from who is not an audit profile', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'Sem permissão para consultar a auditoria' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Auditoria' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('/audit/'))).toBe(false);
});

test('shows the source version and the draw behind an allocation', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'audit.read'] } },
    'GET /workspaces/space/audit/records': { status: 200, body: [record] },
    'GET /workspaces/space/audit/records/record': { status: 200, body: {
      ...record,
      templateVersion: { number: 1, publishedAt: '2026-11-01T12:00:00.000Z', tasks: [{ position: 1, title: 'Minutar', dueInDays: 4 }] },
      tasks: [{ id: 'task', title: 'Minutar', stage: 'Pendente', assignee: lead, trail: [{
        occurredAt: '2026-12-01T12:00:00.000Z', actor: lead, mode: 'lottery', assignee: lead,
        draw: { seed: 'semente-sintetica', candidates: [{ ...lead, openTasks: 0 }] },
      }] }],
    } },
  });
  await page.goto('/audit');
  await page.getByRole('searchbox').fill('auditada');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('q=auditada'))).toBe(true);
  await page.getByRole('button', { name: /^Determinação auditada/ }).click();
  const detail = page.getByRole('region', { name: 'Auditoria de Determinação auditada' });
  await expect(detail).toContainText('versão 1, publicada em');
  await expect(detail.getByRole('list', { name: 'Conteúdo da versão de origem' })).toContainText('Minutar · 4 dias');
  await expect(detail).toContainText('Sorteio: Chefia Sintética');
  await expect(detail).toContainText('Semente semente-sintetica. Candidatos: Chefia Sintética (0).');
});
