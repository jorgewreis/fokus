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
  await page.getByRole('button', { name: 'Ações: Prazo vencido, Enviar intimação' }).click();
  await page.getByRole('button', { name: 'Marcar como lido: Prazo vencido, Enviar intimação' }).click();
  await expect(page.getByText('· lido')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Avisos', exact: true })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/notifications/read'))
    .toMatchObject({ csrf: 'csrf-synthetic', body: { keys: [notice.key] } });
});

test('marks a long list as read in requests the API accepts', async ({ page }) => {
  const items = Array.from({ length: 501 }, (_, index) => ({ ...notice, key: `overdue:late-${index}:2026-12-01` }));
  let marked = 0;
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications': () => ({ status: 200, body: { items: items.map((item) => ({ ...item, read: marked === 2 })), unread: marked === 2 ? 0 : 501 } }),
    'POST /workspaces/space/notifications/read': () => { marked += 1; return { status: 204 }; },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (501)' }).click();
  await page.getByRole('button', { name: 'Ações dos avisos' }).click();
  await page.getByRole('button', { name: 'Marcar todos como lidos' }).click();
  await expect(page.getByRole('button', { name: 'Avisos', exact: true })).toBeVisible();
  const sent = calls.filter((call) => call.key === 'POST /workspaces/space/notifications/read');
  expect(sent.map((call) => (call.body as { keys: string[] }).keys.length)).toEqual([500, 1]);
});

test('drops the notices once access to them is refused', async ({ page }) => {
  let refused = false;
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications': () => refused ? { status: 403, body: { code: 'forbidden' } } : { status: 200, body: { items: [notice], unread: 1 } },
    'POST /workspaces/space/notifications/read': () => { refused = true; return { status: 204 }; },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (1)' }).click();
  await expect(page.getByText('Enviar intimação')).toBeVisible();
  await page.getByRole('button', { name: 'Ações dos avisos' }).click();
  await page.getByRole('button', { name: 'Marcar todos como lidos' }).click();
  await expect(page.getByText('Não foi possível carregar os avisos.')).toBeVisible();
  await expect(page.getByText('Enviar intimação')).toHaveCount(0);
});

test('previews the external texts without any way to send them', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications/message-preview': { status: 200, body: {
      sendingEnabled: false, email: { subject: 'Fokus Law · resumo do dia', body: '1 tarefa vencida' },
      messages: [{ key: notice.key, text: 'Fokus Law · tarefa vencida\nRéu: Pessoa Fictícia' }],
    } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos', exact: true }).click();
  await page.getByRole('button', { name: 'Ver prévia' }).click();
  await expect(page.getByText('Réu: Pessoa Fictícia')).toBeVisible();
  await expect(page.getByRole('button', { name: /Enviar/ })).toHaveCount(0);
});

test('drops the preview once it is refused', async ({ page }) => {
  let refused = false;
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications/message-preview': () => refused ? { status: 403, body: { code: 'forbidden' } }
      : { status: 200, body: { sendingEnabled: false, email: null, messages: [{ key: notice.key, text: 'Réu: Pessoa Fictícia' }] } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos', exact: true }).click();
  await page.getByRole('button', { name: 'Ver prévia' }).click();
  await expect(page.getByText('Réu: Pessoa Fictícia')).toBeVisible();
  refused = true;
  await page.getByRole('button', { name: 'Ver prévia' }).click();
  await expect(page.getByText('Não foi possível montar a prévia.')).toBeVisible();
  await expect(page.getByText('Réu: Pessoa Fictícia')).toHaveCount(0);
});
