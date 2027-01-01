import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, signedIn, type Call, type Replies } from './support';

// A disposição do Painel geral só orienta a exibição: cada cartão pede os próprios dados à API.
const KEY = 'GET /me/view-preferences/home';
const SAVE = 'PUT /me/view-preferences/home';

const stored = {
  version: 1,
  cards: [
    { id: 'exp.overdue', x: 0, y: 0, w: 3, h: 2 },
    { id: 'proc.total', x: 3, y: 0, w: 3, h: 2 },
    { id: 'pes.total', x: 6, y: 0, w: 3, h: 2 },
  ],
};

const withReplies = (layout: unknown): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read'] } },
  [KEY]: { status: 200, body: layout },
  'GET /home/settings': { status: 200, body: { locked: [], canManage: false } },
  [SAVE]: { status: 204 },
  'GET /processes/summary': { status: 200, body: { total: 640, withNews: 3, noSituation: 1, restricted: 2, recent: 12, situations: [{ label: 'Em andamento', value: 500 }], classes: [], generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /people/summary': { status: 200, body: { total: 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' } },
});

const saved = (calls: Call[]) => calls.filter((call) => call.key === SAVE).map((call) => call.body as typeof stored);

test('abre na raiz com os cartões escolhidos, cada um com a etiqueta do seu módulo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies(stored));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite), Chefia$/, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Processos cadastrados', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pessoas cadastradas', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Início', exact: true })).toBeVisible();
});

test('remove um cartão pelo botão e guarda a disposição', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies(stored));
  await page.goto('/');
  await page.getByRole('button', { name: 'Remover o cartão Pessoas cadastradas' }).click({ force: true });
  await expect(page.getByRole('heading', { name: 'Pessoas cadastradas', level: 2 })).toHaveCount(0);
  await expect.poll(() => saved(calls).length).toBe(1);
  expect(saved(calls)[0]!.cards.map((card) => card.id)).toEqual(['exp.overdue', 'proc.total']);
});

test('adiciona um cartão do catálogo e restaura o padrão', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies(stored));
  await page.goto('/');
  await page.getByRole('button', { name: 'Adicionar cartão' }).click();
  await page.getByRole('button', { name: '+ Pessoas jurídicas' }).click();
  await expect(page.getByRole('heading', { name: 'Pessoas jurídicas', level: 2 })).toBeVisible();
  await expect.poll(() => saved(calls).length).toBe(1);
  expect(saved(calls)[0]!.cards.map((card) => card.id)).toContain('pes.legal');

  // O menu continua aberto depois de adicionar, para trazer vários cartões de uma vez.
  await page.getByRole('button', { name: 'Restaurar disposição padrão' }).click();
  await expect.poll(() => saved(calls).length).toBe(2);
  expect(saved(calls)[1]!.cards).toHaveLength(17);
});

// 01/01/2027: no iPhone, o botão quebrava para a esquerda da barra e o menu abria para fora da tela.
for (const width of [320, 393, 600, 800, 1024, 1280]) {
  test(`o menu de adicionar cartão cabe inteiro em ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    const calls = await mockApi(page, { ...withReplies(stored), 'GET /home/settings': { status: 200, body: { locked: [], canManage: true } } });
    await page.goto('/');
    await page.getByRole('button', { name: 'Adicionar cartão' }).click();
    const panel = page.locator('#home-add-panel');
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    const trigger = (await page.getByRole('button', { name: 'Adicionar cartão' }).boundingBox())!;
    expect(box.y - (trigger.y + trigger.height)).toBeGreaterThanOrEqual(0);
    expect(box.y - (trigger.y + trigger.height)).toBeLessThanOrEqual(24);
    await panel.getByRole('button', { name: '+ Pessoas jurídicas' }).click();
    await expect.poll(() => saved(calls).length).toBe(1);
  });
}

test('painel vazio explica como voltar a ter cartões', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies({ version: 1, cards: [] }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Nenhum cartão no painel' })).toBeVisible();
});

const SETTINGS = 'GET /home/settings';
const DEFAULT = 'PUT /home/unit-default';

test('cartão travado pela chefia não tem botão de remover e mostra o cadeado', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, { ...withReplies(stored), [SETTINGS]: { status: 200, body: { locked: ['exp.overdue'], canManage: false } } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remover o cartão Vencidas' })).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Cartão fixado pela chefia' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remover o cartão Processos cadastrados' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Travar o cartão/ })).toHaveCount(0);
});

test('quem gere o catálogo trava um cartão e salva o padrão da unidade', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, { ...withReplies(stored), [SETTINGS]: { status: 200, body: { locked: [], canManage: true } }, [DEFAULT]: { status: 204 } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Travar o cartão Vencidas' }).click({ force: true });
  await page.getByRole('button', { name: 'Adicionar cartão' }).click();
  await page.getByRole('button', { name: /Salvar esta disposição como padrão e travar/ }).click();
  await expect.poll(() => calls.filter((call) => call.key === DEFAULT).length).toBe(1);
  const body = calls.find((call) => call.key === DEFAULT)!.body as { cards: { id: string }[]; locked: string[] };
  expect(body.locked).toEqual(['exp.overdue']);
  expect(body.cards.map((card) => card.id)).toContain('exp.overdue');
});

test('renomeia um cartão e guarda o título', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies(stored));
  await page.goto('/');
  await page.getByRole('button', { name: 'Renomear o cartão Pessoas cadastradas' }).click({ force: true });
  await page.getByRole('textbox', { name: /Novo título/ }).fill('Contatos da unidade');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Contatos da unidade', level: 2 })).toBeVisible();
  await expect.poll(() => saved(calls).length).toBe(1);
  expect(saved(calls)[0]!.cards.find((card: { id: string }) => card.id === 'pes.total')).toMatchObject({ title: 'Contatos da unidade' });
});

test('restaurar a disposição padrão mantém o cartão travado fora do padrão do sistema', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, { ...withReplies(stored), [SETTINGS]: { status: 200, body: { locked: ['proc.restricted'], canManage: false } } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Adicionar cartão' }).click();
  await page.getByRole('button', { name: 'Restaurar disposição padrão' }).click();
  await expect.poll(() => saved(calls).length).toBe(1);
  expect(saved(calls)[0]!.cards.map((card: { id: string }) => card.id)).toContain('proc.restricted');
});

test('a trava marcada pela chefia só impede a remoção depois de salva', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, { ...withReplies(stored), [SETTINGS]: { status: 200, body: { locked: ['exp.overdue'], canManage: true } } });
  await page.goto('/');
  // Destravar na tela ainda não salvou nada: a API seguiria recusando a remoção.
  await page.getByRole('button', { name: 'Destravar o cartão Vencidas' }).click({ force: true });
  await expect(page.getByRole('button', { name: 'Remover o cartão Vencidas' })).toHaveCount(0);
});

test('filtra o número de um cartão de Expedições por tipo e prioridade, mostra o selo e guarda o filtro', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const replies: Replies = {
    ...withReplies(stored),
    'GET /workspaces/all/tasks': (url) => ({ status: 200, body: { ...list, total: url.searchParams.get('priority') === 'high' ? 2 : 5, quickCounts: { ...list.quickCounts, overdue: 5 } } }),
  };
  const calls = await mockApi(page, replies);
  await page.goto('/');
  const card = page.locator('[data-card="exp.overdue"]');
  await expect(card.getByText('Filtrado')).toHaveCount(0);
  await page.getByRole('button', { name: 'Filtrar o cartão Vencidas' }).click({ force: true });
  const panel = page.getByRole('dialog', { name: 'Filtro do cartão Vencidas' });
  await panel.getByLabel('Prioridade').selectOption('high');
  await panel.getByLabel('Tipo').selectOption('task');
  await expect(card.getByText('Filtrado')).toBeVisible();
  await expect(card.getByText('Tipo: Tarefa · Prioridade: Alta')).toBeVisible();
  await expect(card.locator('.central-kpi__value')).toContainText('2');
  await expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/all/tasks' && call.query.includes('due=overdue') && call.query.includes('priority=high') && call.query.includes('type=task'))).toBe(true);
  await expect.poll(() => (saved(calls).at(-1)?.cards.find((item) => item.id === 'exp.overdue') as { filter?: unknown } | undefined)?.filter).toEqual({ type: 'task', priority: 'high' });

  await panel.getByRole('button', { name: 'Limpar filtro' }).click();
  await expect(card.getByText('Filtrado')).toHaveCount(0);
  await expect.poll(() => (saved(calls).at(-1)?.cards.find((item) => item.id === 'exp.overdue') as { filter?: unknown } | undefined)?.filter).toBeUndefined();
});

test('os cartões de lista e o de situação não têm botão de filtro', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const layout = { version: 1, cards: [
    { id: 'exp.deadlines', x: 0, y: 0, w: 6, h: 4 },
    { id: 'proc.situations', x: 6, y: 0, w: 4, h: 4 },
    { id: 'proc.total', x: 0, y: 4, w: 3, h: 2 },
  ] };
  await mockApi(page, withReplies(layout));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Processos por situação', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filtrar o cartão Processos cadastrados' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Filtrar o cartão Processos por situação' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filtrar o cartão Prazos dos últimos 15 dias' })).toHaveCount(0);
});

test('cartões de Sistema mostram os números de usuários e de alterações de acesso', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const layout = { version: 1, cards: ['sis.members', 'sis.suspended', 'sis.withoutCpf', 'sis.profiles', 'sis.accessChanges']
    .map((id, index) => ({ id, x: (index % 4) * 3, y: Math.floor(index / 4) * 2, w: 3, h: 2 })) };
  await mockApi(page, {
    ...withReplies(layout),
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'profiles.read', 'audit.read'] } },
    'GET /authorization/summary': { status: 200, body: { members: 18, suspended: 2, withoutCpf: 3, profiles: 7, accessChanges: 11, generatedAt: '2026-12-10T12:00:00.000Z' } },
  });
  await page.goto('/');
  for (const [title, value] of [['Usuários ativos', '18'], ['Usuários suspensos', '2'], ['Usuários sem CPF vinculado', '3'], ['Perfis de acesso', '7'], ['Alterações de acesso', '11']] as const) {
    const card = page.locator('[data-card]').filter({ has: page.getByRole('heading', { name: title, level: 2 }) });
    await expect(card).toContainText(value);
    await expect(card).toContainText('Sistema');
  }
});

test('sem permissão de Sistema o painel não oferece nem consulta os cartões de Sistema', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, withReplies(stored));
  await page.goto('/');
  await page.getByRole('button', { name: 'Adicionar cartão' }).click();
  await expect(page.getByRole('button', { name: /Usuários ativos/ })).toHaveCount(0);
  expect(calls.some((call) => call.key === 'GET /authorization/summary')).toBe(false);
});

test('filtra os cartões de Processos por situação e classe e os de Pessoas por tipo de documento', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const layout = { version: 1, cards: [
    { id: 'proc.total', x: 0, y: 0, w: 3, h: 2 },
    { id: 'pes.total', x: 3, y: 0, w: 3, h: 2 },
  ] };
  const summary = { total: 640, withNews: 3, noSituation: 1, restricted: 2, recent: 12, situations: [{ label: 'Em andamento', value: 500 }, { label: 'Suspenso', value: 20 }, { label: null, value: 1 }], classes: [{ label: 'Ação penal', value: 600 }], generatedAt: '2026-12-10T12:00:00.000Z' };
  const calls = await mockApi(page, {
    ...withReplies(layout),
    'GET /processes/summary': (url) => ({ status: 200, body: url.searchParams.get('situation') ? { ...summary, total: 20 } : summary }),
    'GET /people/summary': (url) => ({ status: 200, body: { total: url.searchParams.get('document') ? 2 : 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' } }),
  });
  await page.goto('/');
  const proc = page.locator('[data-card="proc.total"]');
  await expect(proc.locator('.central-kpi__value')).toContainText('640');
  await page.getByRole('button', { name: 'Filtrar o cartão Processos cadastrados' }).click({ force: true });
  const panel = page.getByRole('dialog', { name: 'Filtro do cartão Processos cadastrados' });
  await expect(panel.getByLabel('Situação').locator('option')).toHaveText(['Todos', 'Em andamento', 'Suspenso']);
  await panel.getByLabel('Situação').selectOption('Suspenso');
  await expect(proc.getByText('Situação: Suspenso')).toBeVisible();
  await expect(proc.locator('.central-kpi__value')).toContainText('20');
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes/summary' && call.query.includes('situation=Suspenso'))).toBe(true);
  await expect.poll(() => (saved(calls).at(-1)?.cards.find((item) => item.id === 'proc.total') as { filter?: unknown } | undefined)?.filter).toEqual({ situation: 'Suspenso' });

  await page.getByRole('button', { name: 'Filtrar o cartão Pessoas cadastradas' }).click({ force: true });
  await page.getByRole('dialog', { name: 'Filtro do cartão Pessoas cadastradas' }).getByLabel('Documento').selectOption('cpf');
  const pes = page.locator('[data-card="pes.total"]');
  await expect(pes.getByText('Documento: CPF')).toBeVisible();
  await expect(pes.locator('.central-kpi__value')).toContainText('2');
});

test('não mostra no Painel geral os cartões do módulo que o plano da unidade não inclui (REI-703)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, {
    ...withReplies(stored),
    'GET /unit/summary': { status: 200, body: { synced: true, syncedAt: '2026-12-11T12:00:00.000Z', portalUrl: null, availability: {
      planName: 'Gestão de Processos', status: 'active', modules: [{ code: 'processos', status: 'active' }, { code: 'expedicoes', status: 'active' }], offers: { contatos: ['Cartório Criminal'] },
    } } },
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Processos cadastrados', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pessoas cadastradas', level: 2 })).toHaveCount(0);
});

for (const finger of [false, true]) {
  test.describe(`segurar para mover, ${finger ? 'com o dedo' : 'com o mouse'}`, () => {
    test.use({ hasTouch: finger, viewport: { width: 1280, height: 900 } });
    test('o cartão só sai do lugar depois de dois segundos', async ({ page, browserName }) => {
      test.skip(finger && browserName !== 'chromium', 'o toque real só é simulado pelo protocolo do Chromium');
      const calls = await mockApi(page, withReplies(stored));
      await page.goto('/');
      const card = page.locator('[data-card="exp.overdue"]');
      const handle = card.locator('.home-card__handle').first();
      await expect(handle).toBeAttached();
      await page.waitForLoadState('networkidle');
      const box = (await handle.boundingBox())!;
      const start = { x: Math.round(box.x + 6), y: Math.round(box.y + box.height / 2) };
      const touch = finger ? await page.context().newCDPSession(page) : null;
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => touch!.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] });
      const down = async () => { if (finger) await send('touchStart', start.x, start.y); else { await page.mouse.move(start.x, start.y); await page.mouse.down(); } };
      const drag = async (dx: number, dy = 0) => { for (let step = 1; step <= 6; step += 1) { const [x, y] = [Math.round(start.x + (dx * step) / 6), Math.round(start.y + (dy * step) / 6)]; if (finger) await send('touchMove', x, y); else await page.mouse.move(x, y); } };
      const up = async () => { if (finger) await send('touchEnd'); else await page.mouse.up(); };

      // Mover antes da hora é rolar a página.
      await down();
      await drag(0, -60);
      await page.waitForTimeout(2300);
      await expect(card).not.toHaveClass(/react-draggable-dragging/);
      await up();
      expect(saved(calls)).toHaveLength(0);
      await page.evaluate(() => window.scrollTo(0, 0));

      await down();
      await expect(handle).toHaveAttribute('data-holding', '');
      await expect(handle).toHaveAttribute('data-held', '');
      await drag(320);
      await expect(card).toHaveClass(/react-draggable-dragging/);
      await up();
      await expect.poll(() => saved(calls).length).toBe(1);
      await expect(handle).not.toHaveAttribute('data-held');
    });
  });
}
