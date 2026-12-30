import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// Sugestões, problemas e pedidos (Jorge, 29/12/2026), com o destaque e a opinião do período beta.
const suggestion = (id: number, title: string, overrides: Record<string, unknown> = {}) => ({
  id, code: `SG-000${id}`, kind: 'melhoria', module: 'expedicoes', status: 'em_desenvolvimento', title, text: 'Mostrar a pauta de uma semana inteira, com os horários lado a lado.', original: null, reply: null,
  mine: false, published: true, votes: 4, wanted: false, mergedInto: null, createdAt: '2026-12-20T12:00:00.000Z', statusAt: '2026-12-28T12:00:00.000Z', ...overrides,
});
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, lastPage: 1 });
const beta = { startsOn: '2026-12-29', endsOn: '2027-03-29', daysLeft: 90 };
const bell = { unread: 0, tasksUnread: 0, notices: [], platform: [], beta: null as typeof beta | null };
const items = [
  suggestion(3, 'Pauta por semana'),
  suggestion(2, 'Busca de processos fecha sozinha no celular', { kind: 'problema', module: 'processos', status: 'concluida', votes: 9, wanted: true, reply: 'Corrigido na versão de 28/12.' }),
  suggestion(1, 'Consultar o saldo de custas', { kind: 'funcionalidade', module: 'novo', status: 'rejeitada', mine: true, reply: 'O tribunal não oferece esse dado para consulta.' }),
];
const replies: Replies = {
  ...signedIn,
  'GET /notices': { status: 200, body: bell },
  'GET /suggestions': (url) => ({ status: 200, body: pageOf(url.searchParams.get('view') === 'todas' ? items : [suggestion(4, 'Minha ideia', { mine: true, published: false, status: 'recebida', votes: 1 })]) }),
  'POST /suggestions': { status: 201, body: suggestion(5, 'Nova', { mine: true, published: false }) },
  'PUT /suggestions/3/vote': { status: 200, body: suggestion(3, 'Pauta por semana', { wanted: true, votes: 5 }) },
  'POST /suggestions/beta': { status: 204 },
};

test('mostra o andamento, a resposta e quem mais precisa', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/sugestoes');
  const card = page.getByRole('listitem').filter({ hasText: 'Pauta por semana' });
  await expect(card.getByRole('list', { name: 'Etapa 4 de 5: Em desenvolvimento' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'fecha sozinha' })).toContainText('Corrigida');
  await expect(page.getByRole('listitem').filter({ hasText: 'saldo de custas' })).toContainText('O tribunal não oferece esse dado para consulta.');
  await card.getByRole('button', { name: 'Também preciso' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /suggestions/3/vote')?.body).toEqual({ wanted: true });
  await expect(page.getByRole('heading', { name: /achando do Fokus Law/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect(page).toHaveURL(/\/sugestoes\?ver=minhas$/);
  await expect(page.getByRole('listitem').filter({ hasText: 'Minha ideia' })).toContainText('Só você vê');
  await page.getByLabel('Tipo').selectOption('Problema');
  await expect.poll(() => calls.filter((call) => call.key === 'GET /suggestions').at(-1)?.query).toContain('view=minhas&kind=problema');
});

test('a situação fica no topo do cartão, ao lado do tipo, também no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { ...replies, 'GET /suggestions': { status: 200, body: pageOf([suggestion(1, 'Módulo de Audiências', { kind: 'funcionalidade', module: 'novo', status: 'em_analise', mine: true }), ...items.slice(0, 1)]) } });
  await page.goto('/sugestoes');
  for (const [title, kind, status] of [['Módulo de Audiências', 'Nova funcionalidade', 'Em análise'], ['Pauta por semana', 'Melhoria', 'Em desenvolvimento']] as const) {
    const card = page.getByRole('listitem').filter({ hasText: title });
    const [type, label, whole] = await Promise.all([card.getByText(kind, { exact: true }).boundingBox(), card.getByText(status, { exact: true }).boundingBox(), card.boundingBox()]);
    expect(Math.abs((type!.y + type!.height / 2) - (label!.y + label!.height / 2))).toBeLessThan(4);
    expect(whole!.x + whole!.width - label!.x - label!.width).toBeLessThan(24);
  }
  // Com zoom ou em tela muito estreita, a etiqueta mais longa desce em vez de cobrir o tipo.
  await mockApi(page, { ...replies, 'GET /suggestions': { status: 200, body: pageOf([suggestion(1, 'Módulo de Audiências', { kind: 'funcionalidade', module: 'novo' })]) } });
  for (const width of [280, 320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/sugestoes');
    const [type, label] = await Promise.all([page.locator('.sg-card__kind').evaluate((node) => { const range = document.createRange(); range.selectNodeContents(node); const { right, bottom } = range.getBoundingClientRect(); return { right, bottom }; }), page.locator('.sg-status').boundingBox()]);
    expect(type.right <= label!.x || type.bottom <= label!.y, `${width}px`).toBe(true);
  }
});

test('envia um problema com a tela de onde a pessoa veio, sem perder o texto na falha', async ({ page }) => {
  let down = true;
  const calls = await mockApi(page, { ...replies, 'POST /suggestions': () => (down ? { status: 502, body: { error: 'cloud_unavailable' } } : { status: 201, body: suggestion(5, 'Nova', { mine: true }) }) });
  await page.goto('/expedicoes/tarefas');
  if (await page.getByRole('button', { name: 'Abrir menu de navegação' }).isVisible()) await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  await page.getByRole('navigation', { name: /Navegação/ }).getByRole('link', { name: 'Sugestões' }).click();
  await page.getByRole('button', { name: 'Nova sugestão' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova sugestão' });
  await expect(dialog.getByText('Parecidas já publicadas.')).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'Problema' }).check();
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(dialog.getByText('Escolha onde isso acontece.')).toBeVisible();
  await dialog.getByLabel('Onde').selectOption('Expedições');
  await dialog.getByLabel('Título').fill('Quadro não abre');
  await expect(dialog.getByText('Parecidas já publicadas.')).toBeVisible();
  await dialog.getByLabel('Conte melhor').fill('Some no processo 8000123-45.2026.8.05.0103.');
  await expect(dialog.getByText('Retire o número de processo')).toBeVisible();
  await dialog.getByLabel('Conte melhor').fill('O quadro fica em branco ao trocar de setor.');
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Seu texto continua aqui');
  await expect(dialog.getByLabel('Conte melhor')).toHaveValue('O quadro fica em branco ao trocar de setor.');
  down = false;
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('SG-0005 enviada.')).toBeVisible();
  await expect(page).toHaveURL(/ver=minhas/);
  const sent = calls.filter((call) => call.key === 'POST /suggestions').map((call) => call.body as Record<string, unknown>);
  expect(sent[1]).toMatchObject({ kind: 'problema', module: 'expedicoes', title: 'Quadro não abre', pagePath: '/expedicoes/tarefas' });
  expect(sent[1]!.requestId).toBe(sent[0]!.requestId);
});

test('Escape só descarta o texto depois de perguntar', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/sugestoes');
  await page.getByRole('button', { name: 'Nova sugestão' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova sugestão' });
  await dialog.getByLabel('Título').fill('Quadro');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Descartar' }).click();
  await expect(dialog).toBeHidden();
});

test('no período beta, o menu destaca a página, e a opinião vai com um toque', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'GET /notices': { status: 200, body: { ...bell, beta } } });
  await page.goto('/expedicoes/tarefas');
  if (await page.getByRole('button', { name: 'Abrir menu de navegação' }).isVisible()) await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  await page.getByRole('link', { name: 'Beta: dê sua opinião 90 dias restantes' }).click();
  await expect(page.getByText('Sua unidade está no período beta até 29/03/2027 (90 dias restantes).')).toBeVisible();
  await page.getByRole('button', { name: 'Pode melhorar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Opinião recebida.' })).toBeVisible();
  await page.getByLabel('Quer contar mais? (opcional)').fill('A pauta podia abrir mais rápido.');
  await page.getByRole('button', { name: 'Enviar comentário' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comentário recebido.' })).toBeVisible();
  const sent = calls.filter((call) => call.key === 'POST /suggestions/beta').map((call) => call.body as Record<string, unknown>);
  expect(sent.map(({ rating, comment }) => [rating, comment])).toEqual([['pode_melhorar', undefined], ['pode_melhorar', 'A pauta podia abrir mais rápido.']]);
  expect(sent[0]!.requestId).toBe(sent[1]!.requestId);
});

test('com o menu recolhido, o atalho do beta fica dentro do trilho e guarda o nome', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, { ...replies, 'GET /notices': { status: 200, body: { ...bell, beta } } });
  await page.goto('/expedicoes/tarefas');
  await page.getByRole('button', { name: 'Recolher menu' }).click();
  const link = page.getByRole('link', { name: 'Beta: dê sua opinião, 90 dias restantes' });
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect.poll(async () => Math.round((await nav.boundingBox())!.width)).toBe(88);
  const [inner, outer] = [(await link.boundingBox())!, (await nav.boundingBox())!];
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  await expect(nav.getByRole('button', { name: 'Sair' })).toBeInViewport({ ratio: 1 });
});

test('sem o Cloud, a página explica e oferece nova tentativa', async ({ page }) => {
  let down = true;
  await mockApi(page, { ...replies, 'GET /suggestions': () => (down ? { status: 503, body: { error: 'invitations_unavailable' } } : { status: 200, body: pageOf([]) }) });
  await page.goto('/sugestoes');
  await expect(page.getByText('Não foi possível carregar as sugestões')).toBeVisible({ timeout: 15_000 });
  down = false;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByText('Nada por aqui ainda')).toBeVisible();
});

for (const [width, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'dark'], [320, 'light']] as const) {
  test(`cabe na tela e é acessível em ${width}px, tema ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await mockApi(page, { ...replies, 'GET /notices': { status: 200, body: { ...bell, beta } } });
    await page.goto('/sugestoes');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    await expect(page.getByRole('listitem').filter({ hasText: 'Pauta por semana' })).toBeVisible();
    for (const open of [false, true]) {
      if (open) { await page.getByRole('button', { name: 'Nova sugestão' }).click(); await expect(page.getByRole('dialog', { name: 'Nova sugestão' })).toBeVisible(); }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page }).include(open ? '.sg-dialog' : '.sg-page').analyze();
      expect(violations.map(({ id, nodes }) => [open, id, nodes.map(({ target }) => target.join(' '))])).toEqual([]);
    }
  });
}
