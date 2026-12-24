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
  await expect(panel.getByRole('link', { name: 'Configurar notificações' })).toHaveAttribute('href', '/sistema/notificacoes');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(bell).toBeFocused();
});

test('changes how each notice arrives, channel by channel, and undoes what was not saved', async ({ page }) => {
  let refused = false;
  let saved = [{ type: 'invite', channel: 'whatsapp', frequency: 'immediate' }, { type: 'tasks', channel: 'email', frequency: 'digest' }];
  const calls = await mockApi(page, { ...replies,
    'GET /me/notice-preferences': () => ({ status: 200, body: saved }), 'POST /notices/test': { status: 204 },
    'PUT /me/notice-preferences': (_url, body) => {
      if (refused) return { status: 500, body: {} };
      const [next] = (body as { preferences: typeof saved }).preferences;
      saved = [...saved.filter((item) => item.type !== next!.type || item.channel !== next!.channel), next!];
      return { status: 204 };
    } });
  await page.goto('/sistema/notificacoes');
  const cell = (name: RegExp) => page.getByRole('button', { name });
  await expect(page.locator('.notice-grid__cell')).toHaveCount(21);
  await cell(/^Convites para a unidade por WhatsApp: Na hora/).click();
  await expect(cell(/^Convites para a unidade por WhatsApp: Resumo do dia/)).toBeVisible();
  await expect(page.locator('.notice-grid__status')).toContainText('Preferência salva');
  expect(calls.find((call) => call.key === 'PUT /me/notice-preferences')?.body).toEqual({ preferences: [{ type: 'invite', channel: 'whatsapp', frequency: 'digest' }] });
  // Avisos de tarefas não têm "Na hora".
  await cell(/^Avisos de tarefas por E-mail: Resumo do dia\. Trocar para Desligado/).click();
  await expect(cell(/^Avisos de tarefas por E-mail: Desligado\. Trocar para Resumo do dia/)).toBeVisible();
  refused = true;
  await cell(/^Convites para a unidade por WhatsApp: Resumo do dia/).click();
  await expect(page.locator('.notice-grid__status')).toContainText('não foi possível salvar');
  await expect(cell(/^Convites para a unidade por WhatsApp: Resumo do dia/)).toBeVisible();
  await page.getByRole('button', { name: 'Enviar aviso de teste' }).click();
  await expect(page.locator('.notice-grid__status')).toContainText('Aviso de teste enviado');
});

test('keeps the bell panel inside the phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  await page.getByRole('button', { name: 'Avisos, 1 novo' }).click();
  const box = (await page.getByRole('region', { name: 'Central de avisos' }).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});
