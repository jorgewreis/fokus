import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

const notice = {
  key: 'overdue:late:2026-12-01', type: 'overdue', workItemId: 'late', title: 'Enviar intimação', cnj: '0000001-00.2026.8.05.0001',
  confidentialityLevel: 1, dueAt: '2026-12-01T15:00:00.000Z', daysUntilDue: -3, read: false,
};

test('counts what is unread and marks it as read', async ({ page }) => {
  let read = false;
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications': () => ({ status: 200, body: { items: [{ ...notice, read }], unread: read ? 0 : 1 } }),
    'POST /workspaces/space/notifications/read': () => { read = true; return { status: 204 }; },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (1)' }).click();
  await expect(page.getByText('Prazo vencido')).toBeVisible();
  await page.getByRole('button', { name: 'Marcar como lido: Prazo vencido, Enviar intimação' }).click();
  await expect(page.getByText('· lido')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Avisos', exact: true })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/notifications/read'))
    .toMatchObject({ csrf: 'csrf-synthetic', body: { keys: [notice.key] } });
});
