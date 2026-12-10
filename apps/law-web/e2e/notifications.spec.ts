import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

const notice = {
  key: 'overdue:late:2026-12-01', type: 'overdue', workItemId: 'late', title: 'Enviar intimação', cnj: '0000001-00.2026.8.05.0001',
  confidentialityLevel: 1, dueAt: '2026-12-01T15:00:00.000Z', daysUntilDue: -3, read: false, firstSeenAt: '2026-12-08T12:12:00.000Z', assigneeName: 'Chefia Sintética',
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
  const inbox = page.getByRole('region', { name: 'Avisos' });
  await expect(inbox.locator('.inbox__note')).toContainText(/não representa ciência formal/);
  await expect(page.getByRole('option', { name: /Prazo vencido: Enviar intimação, não lido/ })).toBeVisible();
  const detail = page.getByRole('complementary', { name: 'Detalhe do aviso' });
  await expect(detail).toContainText('3 dias de atraso');
  await expect(detail).toContainText('Chefia Sintética');
  await expect(detail).toContainText('Não lido');
  await expect(detail).toContainText(/não representa ciência formal/);
  await page.getByRole('button', { name: 'Marcar como lido' }).click();
  const live = page.locator('.inbox__live');
  await expect(live).toContainText(/1 aviso marcado como lido/);
  await expect(live).toContainText(/não registra ciência formal/);
  await expect(page.getByRole('button', { name: 'Não lidos · 0' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Nenhum aviso não lido' })).toBeVisible();
  await page.getByRole('button', { name: 'Todos · 1' }).click();
  await expect(page.getByRole('option', { name: /Prazo vencido: Enviar intimação, lido/ })).toBeVisible();
  await expect(detail).toContainText('Lido');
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
  await expect(page.getByRole('option', { name: /Prazo vencido: Enviar intimação/ })).toBeVisible();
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
      channels: [
        { channel: 'email', state: 'failed', recipient: 'p***@exemplo.invalid', lastFailure: 'http_401' },
        { channel: 'whatsapp', state: 'no_contact', recipient: null, lastFailure: null },
        { channel: 'telegram', state: 'not_configured', recipient: null, lastFailure: null },
      ],
    } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos', exact: true }).click();
  await page.getByRole('button', { name: 'Ações dos avisos' }).click();
  await page.getByRole('button', { name: 'Prévia das mensagens externas' }).click();
  await page.getByRole('button', { name: 'Ver texto de WhatsApp' }).click();
  await expect(page.getByText('Réu: Pessoa Fictícia')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Falha' })).toBeVisible();
  await expect(page.getByText('Você ainda não cadastrou um contato neste canal')).toBeVisible();
  await expect(page.getByText('O provedor recusou as credenciais do canal.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Enviar/ })).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Ações dos avisos' }).click();
  await page.getByRole('button', { name: 'Prévia das mensagens externas' }).click();
  await page.getByRole('button', { name: 'Ver texto de WhatsApp' }).click();
  await expect(page.getByText('Réu: Pessoa Fictícia')).toBeVisible();
  refused = true;
  await page.getByRole('button', { name: 'Atualizar prévia' }).click();
  await expect(page.getByText('Não foi possível montar a prévia.')).toBeVisible();
  await expect(page.getByText('Réu: Pessoa Fictícia')).toHaveCount(0);
});

test('groups the notices by day, shows the chosen one in the detail and filters by type', async ({ page }) => {
  const today = new Date().toISOString();
  const earlier = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const items = [
    { ...notice, firstSeenAt: today },
    { ...notice, key: 'signature:s1', type: 'signature', workItemId: 's1', title: 'Ofício para assinatura', dueAt: null, daysUntilDue: null, firstSeenAt: earlier },
  ];
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/notifications': { status: 200, body: { items, unread: 2 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (2)' }).click();
  await expect(page.getByRole('heading', { name: 'Hoje · 1' })).toBeVisible();
  await page.getByRole('option', { name: /Aguarda a sua assinatura: Ofício para assinatura/ }).click();
  const detail = page.getByRole('complementary', { name: 'Detalhe do aviso' });
  await expect(detail.getByRole('heading', { name: 'Ofício para assinatura' })).toBeVisible();
  await expect(detail).toContainText('Sem prazo');
  await expect(detail).toContainText('Responsável');
  await expect(detail).toContainText('não representa ciência formal');
  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('button', { name: 'Tipo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Prazos · 1' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Assinaturas · 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Filtros' }).click();
  await page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: 'Assinaturas' }).click();
  await expect(page.getByRole('heading', { name: 'Assinaturas · 1' })).toHaveCount(0);
  await expect(page.getByRole('option', { name: /Prazo vencido: Enviar intimação/ })).toBeVisible();
});

test('summarises the inbox with indicators and an insight', async ({ page }) => {
  const items = [notice, { ...notice, key: 'overdue:late2:2026-12-01', workItemId: 'late2', read: true }];
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications': () => ({ status: 200, body: { items, unread: 1 } }),
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (1)' }).click();
  await expect(page.getByRole('heading', { name: 'Caixa de entrada' })).toBeVisible();
  await expect(page.getByText('de 2 no total')).toBeVisible();
  await expect(page.getByText(/1 aviso não lido/)).toBeVisible();
});

test('moves the focused notice with the keyboard and marks it as read', async ({ page }) => {
  const items = [
    { ...notice, key: 'overdue:late:2026-12-01', firstSeenAt: '2026-12-08T14:00:00.000Z' },
    {
      ...notice,
      key: 'signature:s1',
      type: 'signature',
      workItemId: 's1',
      title: 'Ofício para assinatura',
      dueAt: null,
      daysUntilDue: null,
      firstSeenAt: '2026-12-08T12:00:00.000Z',
    },
  ];
  let readKeys: string[] = [];
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications': () => ({
      status: 200,
      body: {
        items: items.map((item) => ({ ...item, read: readKeys.includes(item.key) })),
        unread: items.length - readKeys.length,
      },
    }),
    'POST /workspaces/space/notifications/read': (_url, body) => {
      const keys = (body as { keys: string[] }).keys;
      readKeys = [...new Set([...readKeys, ...keys])];
      return { status: 204 };
    },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (2)' }).click();
  const first = page.getByRole('option', { name: /Prazo vencido: Enviar intimação, não lido/ });
  await first.focus();
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const second = page.getByRole('option', { name: /Aguarda a sua assinatura: Ofício para assinatura, não lido/ });
  await expect(second).toBeFocused();
  await expect(page.getByRole('complementary', { name: 'Detalhe do aviso' })).toContainText('Ofício para assinatura');
  await page.keyboard.press('r');
  await expect(page.getByText(/1 aviso marcado como lido/)).toBeVisible();
  await page.getByRole('button', { name: /Todos ·/ }).click();
  await expect(page.getByRole('option', { name: /Aguarda a sua assinatura: Ofício para assinatura, lido/ })).toBeVisible();
});

test('shows the empty inbox without suggesting formal ciência', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/notifications': { status: 200, body: { items: [], unread: 0 } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos', exact: true }).click();
  const inbox = page.getByRole('region', { name: 'Avisos' });
  await expect(inbox.getByText('Nenhum aviso')).toBeVisible();
  await expect(inbox).toContainText(/não representam ciência formal/);
  await expect(inbox.locator('.inbox__note')).toContainText(/não representa ciência formal/);
});

test('shows the sector nobody serves and points to the Setores page (REI-684)', async ({ page }) => {
  const sectorNotice = {
    key: 'sector_unattended:s-gab', type: 'sector_unattended', workItemId: 's-gab', title: 'Gabinete', cnj: '', confidentialityLevel: 0, dueAt: null,
    daysUntilDue: null, read: false, firstSeenAt: '2026-12-10T11:00:00.000Z', assigneeName: null,
    sector: { id: 's-gab', name: 'Gabinete', headTitle: 'Magistrado', processCount: 2 },
  };
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/notifications': { status: 200, body: { items: [sectorNotice], unread: 1 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Avisos (1)' }).click();
  await expect(page.getByRole('option', { name: /Setor sem responsável: Gabinete, não lido/ })).toBeVisible();
  const detail = page.getByRole('complementary', { name: 'Detalhe do aviso' });
  await expect(detail).toContainText('Chefe: Magistrado');
  await expect(detail).toContainText('Processos no setor');
  await expect(detail).toContainText('Chefia, no mesmo dia');
  await expect(detail.getByRole('link', { name: 'Definir responsável em Setores' })).toHaveAttribute('href', '/processos/configuracao/setores');
});
