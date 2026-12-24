import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// REI-840; o conteúdo da central é baixado só ao abrir o sino (REI-879).
const replies: Replies = {
  ...signedIn,
  'GET /notices': { status: 200, body: { unread: 1, tasksUnread: 2, notices: [{ id: 'n1', type: 'test', title: 'Aviso sintético', link: null, read: false, createdAt: '2026-12-21T12:00:00.000Z' }] } },
  'GET /me/notice-preferences': { status: 200, body: [] },
  'POST /notices/read': { status: 204 },
};

test('opens the notices from the bell, marks them as read and closes on Escape', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  const bell = page.getByRole('button', { name: 'Avisos, 1 novo' });
  await bell.click();
  const panel = page.getByRole('region', { name: 'Central de avisos' });
  await expect(panel).toContainText('Aviso sintético');
  await expect(panel.getByRole('link', { name: '2 avisos de tarefas não lidos' })).toBeVisible();
  await expect(panel).toHaveCSS('position', 'absolute');
  await panel.getByRole('button', { name: 'Marcar todos como lidos' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /notices/read')?.body).toEqual({ ids: ['n1'] });
  await panel.getByRole('tab', { name: 'Preferências' }).click();
  await expect(panel.getByRole('button', { name: 'Enviar aviso de teste' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(bell).toBeFocused();
});
