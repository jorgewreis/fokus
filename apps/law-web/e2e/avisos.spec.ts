import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// REI-840; o conteúdo da central é baixado só ao abrir o sino (REI-879).
const replies: Replies = {
  ...signedIn,
  'GET /notices': { status: 200, body: { unread: 1, tasksUnread: 2, notices: [{ id: 'n1', type: 'test', title: 'Aviso sintético', link: null, read: false, createdAt: '2026-12-21T12:00:00.000Z' }] } },
  'GET /me/notice-preferences': { status: 200, body: [] },
  'GET /me/notice-channels': { status: 200, body: ['email', 'telegram', 'whatsapp'].map((channel) => ({ channel, state: 'ready', recipient: null, lastFailure: null })) },
  'GET /me/notice-contact': { status: 200, body: { available: false, email: null, pending: null } },
  'GET /me/whatsapp': { status: 200, body: { available: false, connected: null, pending: null, link: null, unit: { enabled: false, dailyLimit: 5, balance: 0, ready: false, canManage: false } } },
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

// Pedido do Jorge, 29/12/2026: o que ficou 2 segundos na tela conta como lido, e um clique remove o aviso.
test('marks as read only what stayed on screen for two seconds, and removes a notice with one click', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  let notices = Array.from({ length: 14 }, (_, index) => ({ id: `n${index}`, type: 'calendar_changed', link: null as string | null, read: false,
    title: `Aviso sintético ${index}`, createdAt: '2026-12-27T15:00:00.000Z' }));
  let refused = false;
  const calls = await mockApi(page, { ...replies,
    'GET /notices': () => ({ status: 200, body: { unread: notices.filter((notice) => !notice.read).length, tasksUnread: 0, notices } }),
    'POST /notices/read': (_url, body) => { const { ids } = body as { ids: string[] }; notices = notices.map((notice) => ({ ...notice, read: notice.read || ids.includes(notice.id) })); return { status: 204 }; },
    'POST /notices/dismiss': (_url, body) => {
      if (refused) return { status: 500, body: {} };
      const { ids } = body as { ids: string[] }; notices = notices.filter((notice) => !ids.includes(notice.id)); return { status: 204 };
    } });
  const read = () => calls.filter((call) => call.key === 'POST /notices/read').flatMap((call) => (call.body as { ids: string[] }).ids);
  const tabHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.goto('/expedicoes/tarefas');
  await page.getByRole('button', { name: 'Avisos, 14 novos' }).click();
  const panel = page.getByRole('region', { name: 'Central de avisos' });
  await expect(panel.getByText('Aviso sintético 0', { exact: true })).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(read()).toEqual([]);
  // A aba escondida zera a contagem: ao voltar, são mais 2 segundos inteiros.
  await tabHidden(true);
  await page.waitForTimeout(500);
  await tabHidden(false);
  await page.waitForTimeout(1_200);
  expect(read()).toEqual([]);
  await expect.poll(() => read().includes('n0')).toBe(true);
  expect(read()).not.toContain('n13');
  await expect(panel.locator('[data-notice-id="n0"]')).not.toHaveClass(/is-unread/);
  await panel.locator('[data-notice-id="n13"]').scrollIntoViewIfNeeded();
  await expect.poll(() => read().includes('n13')).toBe(true);
  expect(new Set(read()).size).toBe(read().length);

  const remove = panel.getByRole('button', { name: 'Remover aviso: Aviso sintético 12' });
  const box = (await remove.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await remove.click();
  await expect(panel.locator('[data-notice-id]')).toHaveCount(13);
  await expect(panel.getByRole('button', { name: 'Remover aviso: Aviso sintético 13' })).toBeFocused();
  // A tela remove o aviso antes de o pedido sair.
  await expect.poll(() => calls.find((call) => call.key === 'POST /notices/dismiss')?.body).toEqual({ ids: ['n12'] });
  refused = true;
  await panel.getByRole('button', { name: 'Remover aviso: Aviso sintético 11' }).click();
  await expect(panel.getByText('Não foi possível remover o aviso. Tente de novo.')).toBeVisible();
  await expect(panel.locator('[data-notice-id]')).toHaveCount(13);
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
  await expect(page.locator('.notice-grid__cell')).toHaveCount(42);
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

test('blocks the channels that do not send yet, and says why', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const states = { email: 'ready', telegram: 'no_contact', whatsapp: 'not_configured' } as const;
  const calls = await mockApi(page, { ...replies,
    'GET /me/notice-preferences': { status: 200, body: [{ type: 'invite', channel: 'whatsapp', frequency: 'immediate' }] },
    'GET /me/notice-channels': { status: 200, body: Object.entries(states).map(([channel, state]) => ({ channel, state, recipient: null, lastFailure: null })) },
  });
  await page.goto('/sistema/notificacoes');
  // A escolha antiga em um canal que não envia aparece bloqueada, não como ligada.
  await expect(page.getByRole('button', { name: 'Convites para a unidade por WhatsApp: Indisponível' })).toBeDisabled();
  await expect(page.locator('.notice-grid__cell:disabled')).toHaveCount(28);
  await expect(page.locator('.notice-grid__cell.is-on')).toHaveCount(0);
  await expect(page.getByText('WhatsApp: o envio por este canal ainda não está ligado.')).toBeVisible();
  await expect(page.getByText('Telegram: não há contato seu cadastrado.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Convites para a unidade por E-mail: Desligado/ })).toBeEnabled();
  expect(calls.some((call) => call.key.startsWith('PUT'))).toBe(false);
});

// Jorge, 30/12/2026: cada pessoa cadastra o próprio e-mail, que só vale depois do código enviado a ele.
test('registers the notice e-mail with the code sent to it, even after the page reloads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let contact: { available: boolean; email: string | null; pending: { address: string; expiresAt: string; resendAt: string } | null } = { available: true, email: null, pending: null };
  const calls = await mockApi(page, { ...replies,
    'GET /me/notice-channels': () => ({ status: 200, body: [
      { channel: 'email', state: contact.email ? 'ready' : 'no_contact', recipient: contact.email, lastFailure: null },
      ...['telegram', 'whatsapp'].map((channel) => ({ channel, state: 'not_configured', recipient: null, lastFailure: null })),
    ] }),
    'GET /me/notice-contact': () => ({ status: 200, body: contact }),
    'POST /me/notice-contact': (_url, body) => {
      contact = { ...contact, pending: { address: (body as { address: string }).address, expiresAt: '2026-12-31T12:15:00.000Z', resendAt: '2026-12-31T12:01:00.000Z' } };
      return { status: 200, body: contact };
    },
    'POST /me/notice-contact/verify': (_url, body) => {
      if ((body as { code: string }).code !== '123456') return { status: 422, body: { error: 'contact_code_invalid' } };
      contact = { available: true, email: 'a***@example.test', pending: null };
      return { status: 200, body: contact };
    },
    'DELETE /me/notice-contact': () => { contact = { available: true, email: null, pending: null }; return { status: 200, body: contact }; } });
  await page.goto('/sistema/notificacoes');
  // Só falta o contato: a tela não diz mais que o envio não existe.
  await expect(page.getByText('Escolha como receber cada aviso fora do sistema.')).toBeVisible();
  await expect(page.getByText('E-mail: não há contato seu cadastrado.')).toBeVisible();
  const card = page.getByRole('region', { name: 'Seu e-mail para os avisos' });
  await card.getByRole('textbox', { name: 'E-mail' }).fill(' Ana@Example.test');
  await card.getByRole('button', { name: 'Enviar código' }).click();
  await expect(card.getByRole('status')).toContainText('Código enviado para ana@example.test');
  expect(calls.find((call) => call.key === 'POST /me/notice-contact')?.body).toEqual({ address: 'ana@example.test' });

  await page.reload();
  await expect(card.getByText('ana@example.test')).toBeVisible();
  const code = card.getByRole('textbox', { name: 'Código' });
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await code.fill('000000');
  await card.getByRole('button', { name: 'Confirmar' }).click();
  await expect(card.getByRole('alert')).toContainText('Este código não confere');
  await expect(code).toHaveValue('000000');
  await code.fill('123 456');
  await card.getByRole('button', { name: 'Confirmar' }).click();
  await expect(card.getByText('a***@example.test')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Convites para a unidade por E-mail: Desligado/ })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await card.getByRole('button', { name: 'Retirar' }).click();
  await expect(card.getByRole('textbox', { name: 'E-mail' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Convites para a unidade por E-mail: Sem contato' })).toBeDisabled();
});

// Jorge, 01/01/2027: o endereço dos avisos é o do cadastro; só digita quem quer outro.
test('uses the account e-mail without asking for it, and lets the person leave and come back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const using = { available: true, email: 'a***@example.test', source: 'account', account: 'a***@example.test', pending: null };
  let contact: object = using;
  const calls = await mockApi(page, { ...replies,
    'GET /me/notice-contact': () => ({ status: 200, body: contact }),
    'DELETE /me/notice-contact': () => { contact = { ...using, email: null, source: null }; return { status: 200, body: contact }; },
    'POST /me/notice-contact/account': () => { contact = using; return { status: 200, body: contact }; } });
  await page.goto('/sistema/notificacoes');
  const card = page.getByRole('region', { name: 'Seu e-mail para os avisos' });
  await expect(card).toContainText('Os avisos por e-mail vão para a***@example.test, o e-mail do seu cadastro.');
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await card.getByRole('button', { name: 'Retirar' }).click();
  await expect(card).toContainText('Você retirou o e-mail: os avisos chegam só no sino.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.getByRole('button', { name: 'Usar o do cadastro (a***@example.test)' }).click();
  await expect(card).toContainText('o e-mail do seu cadastro.');
  expect(calls.some((call) => call.key === 'POST /me/notice-contact/account')).toBe(true);
  await card.getByRole('button', { name: 'Usar outro' }).click();
  await expect(card.getByRole('textbox', { name: 'E-mail' })).toBeVisible();
  await card.getByRole('button', { name: 'Cancelar' }).click();
  await expect(card).toContainText('o e-mail do seu cadastro.');
});

test('offers a new code when the previous one expired, with the address kept', async ({ page }) => {
  let pending: { address: string; expiresAt: string; resendAt: string } | null = { address: 'ana@example.test', expiresAt: '2026-12-31T12:15:00.000Z', resendAt: '2026-12-31T12:01:00.000Z' };
  await mockApi(page, { ...replies,
    'GET /me/notice-contact': () => ({ status: 200, body: { available: true, email: null, pending } }),
    'POST /me/notice-contact/verify': () => { pending = null; return { status: 409, body: { error: 'contact_code_expired' } }; } });
  await page.goto('/sistema/notificacoes');
  const card = page.getByRole('region', { name: 'Seu e-mail para os avisos' });
  await card.getByRole('textbox', { name: 'Código' }).fill('123456');
  await card.getByRole('button', { name: 'Confirmar' }).click();
  await expect(card.getByRole('alert')).toContainText('Peça outro');
  await expect(card.getByRole('textbox', { name: 'E-mail' })).toHaveValue('ana@example.test');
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

// Avisos escritos no Fokus Cloud (Jorge, 24/12/2026): faixa acima do topo, em todas as telas, só no período marcado.
test('shows the notices from the Cloud above the top bar on every screen, without counting them as unread', async ({ page }) => {
  const platform = [
    { id: 'LNT_1', kind: 'manutencao', message: 'O sistema fica fora do ar hoje, das 22h às 23h.' },
    { id: 'LNT_2', kind: 'comunicado', message: 'Texto sintético de um comunicado.' },
  ];
  await mockApi(page, { ...replies, 'GET /notices': { status: 200, body: { unread: 0, tasksUnread: 0, notices: [], platform } } });
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(width === 360 ? '/expedicoes/tarefas' : '/sistema/notificacoes');
    const notice = page.getByText('Manutenção programada. O sistema fica fora do ar hoje, das 22h às 23h.');
    await expect(notice).toBeVisible();
    await expect(page.getByText('Comunicado. Texto sintético de um comunicado.')).toBeVisible();
    const [banner, bar] = [(await notice.boundingBox())!, (await page.getByRole('banner').boundingBox())!];
    expect(banner.y + banner.height).toBeLessThanOrEqual(bar.y);
    const band = (await page.locator('.platform-notice').first().boundingBox())!;
    expect(band.x).toBeGreaterThanOrEqual(8);
    expect(band.x + band.width).toBeLessThanOrEqual(width - 8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByRole('button', { name: 'Avisos, nenhum novo' })).toBeVisible();
  }
});

test('leaves no gap at the top without a notice', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  await expect(page.getByRole('button', { name: 'Avisos, 1 novo' })).toBeVisible();
  await expect(page.locator('.platform-notices')).toBeHidden();
});

// Jorge, 01/01/2027: a chefia liga o canal com saldo, e cada pessoa conecta o próprio número com uma mensagem pronta.
test('turns WhatsApp on for the unit, connects a number with a ready message and removes it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let view = { available: true, connected: null as string | null, pending: null as string | null, link: null as string | null, allowed: true,
    unit: { enabled: false, dailyLimit: 5, audience: 'all', balance: 120, ready: true, canManage: true } };
  const calls = await mockApi(page, { ...replies,
    'GET /me/whatsapp': () => ({ status: 200, body: { ...view, link: null } }),
    'PUT /unit/whatsapp': (_url, body) => { view = { ...view, unit: { ...view.unit, ...(body as { enabled: boolean; dailyLimit: number }) } }; return { status: 200, body: view }; },
    'POST /me/whatsapp': () => { view = { ...view, pending: '2027-01-02T12:00:00.000Z' }; return { status: 200, body: { ...view, link: 'https://wa.me/557300000000?text=FOKUS-AAAAAAAAAA' } }; },
    'DELETE /me/whatsapp/pending': () => { view = { ...view, pending: null }; return { status: 200, body: view }; },
    'DELETE /me/whatsapp': () => { view = { ...view, connected: null, pending: null }; return { status: 200, body: view }; } });
  await page.goto('/sistema/notificacoes');
  const unit = page.getByRole('region', { name: 'WhatsApp na unidade' });
  const own = page.getByRole('region', { name: 'Seu WhatsApp para os avisos' });
  await expect(unit).toContainText('Saldo: 120 créditos');
  await expect(own).toHaveCount(0);
  // A tela carrega o estilo dos cartões do Sistema mesmo quando é a primeira a abrir.
  await expect(unit).toHaveCSS('border-top-style', 'solid');
  await unit.getByLabel('Máximo de mensagens por pessoa em 24 horas').fill('3');
  await unit.getByRole('button', { name: 'Ligar o WhatsApp' }).click();
  await expect(page.getByText('WhatsApp ligado na unidade.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PUT /unit/whatsapp')?.body).toEqual({ enabled: true, dailyLimit: 3, audience: 'all' });

  await own.getByRole('button', { name: 'Conectar meu WhatsApp' }).click();
  await own.getByRole('button', { name: 'Cancelar' }).click();
  await own.getByRole('button', { name: 'Conectar meu WhatsApp' }).click();
  const open = own.getByRole('link', { name: 'Abrir o WhatsApp' });
  await expect(open).toHaveAttribute('href', 'https://wa.me/557300000000?text=FOKUS-AAAAAAAAAA');
  for (const target of [open, own.getByRole('button', { name: 'Cancelar' })]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(36);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.WHATSAPP_SHOTS) await page.screenshot({ path: `${process.env.WHATSAPP_SHOTS}/celular.png`, fullPage: true });
  // A mensagem chega pelo WhatsApp, fora desta tela: ela confirma sozinha.
  view = { ...view, connected: '***2222', pending: null };
  await expect(own).toContainText('***2222', { timeout: 8_000 });
  await expect(page.getByText('WhatsApp conectado.')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  if (process.env.WHATSAPP_SHOTS) await page.screenshot({ path: `${process.env.WHATSAPP_SHOTS}/computador.png`, fullPage: true });
  await own.getByRole('button', { name: 'Retirar' }).click();
  await expect(own.getByRole('button', { name: 'Conectar meu WhatsApp' })).toBeVisible();
});

// Jorge, 02/01/2027: nem sempre vale gastar crédito com todos. A administração ou a chefia escolhe quem recebe.
test('limits WhatsApp to the chosen people and tells who was left out', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const names = ['Ana Beatriz Souza Lima', 'Bruno Carvalho', 'Carla Dias Moreira', null];
  let people = names.map((name, index) => ({ subject: `p${index}`, name, connected: index === 1, chosen: false }));
  let view = { available: true, connected: null as string | null, pending: null, link: null, allowed: true,
    unit: { enabled: true, dailyLimit: 5, audience: 'all', balance: 40, ready: true, canManage: true } };
  const calls = await mockApi(page, { ...replies,
    'GET /me/whatsapp': () => ({ status: 200, body: view }),
    'GET /unit/whatsapp/members': () => ({ status: 200, body: people }),
    'PUT /unit/whatsapp': (_url, body) => {
      const { members, ...unit } = body as { members?: string[]; enabled: boolean; dailyLimit: number; audience: string };
      if (members) people = people.map((person) => ({ ...person, chosen: members.includes(person.subject) }));
      view = { ...view, allowed: false, connected: '***2222', unit: { ...view.unit, ...unit } };
      return { status: 200, body: view };
    } });
  await page.goto('/sistema/notificacoes');
  const unit = page.getByRole('region', { name: 'WhatsApp na unidade' });
  await expect(unit.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await unit.getByLabel('Só quem eu escolher').check();
  await expect(unit.getByRole('group', { name: '0 pessoas escolhidas, de 4' })).toBeVisible();
  await expect(unit.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await unit.getByLabel(/Ana Lima/).check();
  await unit.getByLabel(/Bruno Carvalho.*Número conectado/).check();
  await unit.getByLabel(/Ana Lima/).uncheck();
  await expect(unit.getByRole('group', { name: '1 pessoa escolhida, de 4' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.WHATSAPP_SHOTS) await unit.screenshot({ path: `${process.env.WHATSAPP_SHOTS}/escolha.png` });
  await unit.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Ajustes do WhatsApp salvos.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PUT /unit/whatsapp')?.body).toEqual({ enabled: true, dailyLimit: 5, audience: 'chosen', members: ['p1'] });
  await expect(unit.getByLabel(/Bruno Carvalho/)).toBeChecked();
  await expect(page.getByRole('region', { name: 'Seu WhatsApp para os avisos' })).toContainText('você não está na lista');
  await expect(unit.getByRole('button', { name: 'Salvar' })).toBeDisabled();
});
