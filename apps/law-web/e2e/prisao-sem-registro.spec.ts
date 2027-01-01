import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Prisão sem registro (01/01/2027): o DataJud informa a prisão ou a soltura, e a ficha não. Dados fictícios.
const arrest = { kind: 'arrest', on: '2026-11-02', act: 'prisão preventiva decretada', key: '353:2026-11-02', detained: 0, inherited: false, releasedOn: null };
const release = { kind: 'release', on: '2026-11-20', act: 'prisão revogada', key: '128:2026-11-20', detained: 2, inherited: false, releasedOn: null };
const item = (n: number, custodySignal: object | null) => ({
  id: `p${n}`, cnj: `000000${n}-00.2026.8.05.0001`, className: 'Ação Penal - Procedimento Ordinário', confidentialityLevel: 0, lastConsultedAt: null, lastConsultedSource: null,
  hasNews: false, situationEditable: true, situation: { text: 'Em andamento', movement: null, date: null, origin: 'manual' }, subjects: ['Assunto sintético'],
  createdAt: '2026-12-01T12:00:00.000Z', sector: { id: 's1', name: 'Cartório', since: null, origin: null, act: null }, custodySignal,
});
const items = [item(1, arrest), item(2, release), item(3, null)];
const first = items[0]!.cnj;
const replies = (permissions = ['person.read']): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions.filter((code: string) => code !== 'person.read'), 'process.read', 'process.create', ...permissions] } },
  'GET /processes': (url) => {
    const kind = url.searchParams.get('custody');
    const found = kind ? items.filter((entry) => (entry.custodySignal as { kind?: string } | null)?.kind === kind) : items;
    return { status: 200, body: { processes: found, total: found.length, page: 1, pageSize: 50 } };
  },
  'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's1', name: 'Cartório' }] } },
  'GET /processes/summary': { status: 200, body: { total: 3, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations: [{ label: 'Em andamento', value: 3 }], classes: [{ label: 'Ação Penal', value: 3 }],
    custodySignals: { arrest: 2, release: 1 }, generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /processes/consultation-health': { status: 200, body: { available: true, pending: 0, running: 0, failed: 0, oldestPendingAt: null } },
  'GET /unit/summary': { status: 200, body: { synced: false, syncedAt: null, portalUrl: null } },
  'GET /unit/policies': { status: 200, body: { policies: [], canManage: false } },
  [`GET /processes/${first}`]: { status: 200, body: { id: 'p1', cnj: first, className: null, confidentialityLevel: 0, legalPriorities: [], lockedLegalPriorities: [], subjects: [], subjectCodes: [] } },
  [`GET /processes/${first}/people`]: { status: 200, body: { people: [], formerDefendants: [], defendantsEnabled: true } },
  [`PUT /processes/${first}/custody-signal/review`]: { status: 204 },
});
async function open(page: Page, path: string, width = 1280, answers: Replies = replies()) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, answers);
  await page.goto(path);
  return calls;
}
const row = (page: Page) => page.getByRole('region', { name: 'Cadastro' }).locator('.pd-row', { hasText: 'Situação prisional' });

test('o painel conta os dois tipos e abre a lista de cada um', async ({ page }) => {
  await open(page, '/processos');
  const card = page.getByRole('region', { name: 'Prisões a conferir' });
  await expect(card.getByRole('link', { name: '2 processos com prisão sem registro' })).toHaveAttribute('href', '/processos/acervo?prisao=arrest');
  await expect(card.getByRole('link', { name: '1 processo com soltura sem registro' })).toHaveAttribute('href', '/processos/acervo?prisao=release');
  await expect(card).toContainText('Processo sigiloso não é consultado no DataJud');
});

test('o filtro do Acervo fica no endereço, e a etiqueta explica o andamento', async ({ page }) => {
  await open(page, '/processos/acervo');
  await expect(page.locator('.double-tag')).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Filtrar por prisão sem registro' }).selectOption({ label: 'Soltura sem registro' });
  await expect(page).toHaveURL(/prisao=release/);
  await expect(page.locator('.processes-table tbody tr')).toHaveCount(1);
});

test('a ficha leva ao registro na aba Pessoas', async ({ page }) => {
  await open(page, `/processos/acervo?cnj=${first}`);
  await expect(row(page)).toContainText('O DataJud informa prisão preventiva decretada em 02/11/2026, e nenhum réu consta como preso neste processo. O andamento não diz qual réu.');
  await row(page).getByRole('button', { name: 'Registrar na aba Pessoas' }).click();
  await expect(page.getByRole('tab', { name: /^Pessoas/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /^Pessoas/ })).toBeFocused();
});

test('dizer que não há prisão pede confirmação e envia o andamento conferido', async ({ page }) => {
  const calls = await open(page, `/processos/acervo?cnj=${first}`, 390);
  await row(page).getByRole('button', { name: 'Não há prisão a registrar' }).click();
  await expect(row(page)).toContainText('O aviso volta se o DataJud informar outro andamento de prisão.');
  expect(calls.some((call) => call.key.startsWith('PUT'))).toBe(false);
  expect(await page.getByRole('region', { name: 'Cadastro' }).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const cancel = await row(page).getByRole('button', { name: 'Cancelar' }).boundingBox();
  expect(cancel!.x + cancel!.width).toBeLessThanOrEqual(390 - 20);
  await row(page).getByRole('button', { name: 'Confirmar' }).click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ kind: 'arrest', key: arrest.key });
});

test('se o andamento mudou, a ficha explica e relê', async ({ page }) => {
  await open(page, `/processos/acervo?cnj=${first}`, 1280, { ...replies(), [`PUT /processes/${first}/custody-signal/review`]: { status: 409, body: { error: 'custody_signal_changed' } } });
  await row(page).getByRole('button', { name: 'Não há prisão a registrar' }).click();
  await row(page).getByRole('button', { name: 'Confirmar' }).click();
  await expect(row(page).getByRole('status')).toHaveText('O andamento mudou desde que a ficha foi aberta.');
  await expect(row(page).getByRole('status')).toBeFocused();
});

test('com o teclado, o foco acompanha cada passo da conferência', async ({ page }) => {
  await open(page, `/processos/acervo?cnj=${first}`);
  const ask = row(page).getByRole('button', { name: 'Não há prisão a registrar' });
  await ask.focus(); await page.keyboard.press('Enter');
  await expect(row(page).getByRole('group', { name: 'Não há prisão a registrar' })).toBeFocused();
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  await expect(ask).toBeFocused();
});

test('conferido na lista filtrada, o processo sai da lista, e a ficha segue aberta com o resultado', async ({ page }) => {
  let reviewed = false;
  const answers = replies();
  const listing = answers['GET /processes'] as (url: URL) => { status: number; body: { processes: typeof items } };
  await open(page, '/processos/acervo?prisao=arrest', 1280, { ...answers,
    'GET /processes': (url) => {
      const all = listing(url).body.processes;
      const found = reviewed ? (url.searchParams.get('custody') ? [] : all.map((entry) => ({ ...entry, custodySignal: entry.cnj === first ? null : entry.custodySignal }))) : all;
      return { status: 200, body: { processes: found, total: found.length, page: 1, pageSize: 50 } };
    },
    [`PUT /processes/${first}/custody-signal/review`]: () => { reviewed = true; return { status: 204 }; } });
  await page.locator('.processes-table tbody tr').getByText(first).click();
  await row(page).getByRole('button', { name: 'Não há prisão a registrar' }).click();
  await row(page).getByRole('button', { name: 'Confirmar' }).click();
  await expect(row(page).getByRole('status')).toContainText('Conferência registrada.');
  await expect(page.locator('.processes-table tbody tr')).toHaveCount(0);
  await expect(page.getByRole('searchbox', { name: /Buscar por/ }).first()).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/cnj=/);
});

test('registrada a prisão no Acervo sem filtro, a lista e a ficha deixam de apontá-la', async ({ page }) => {
  let registered = false;
  const person = { personId: 'pessoa', fullName: 'Pessoa Sintética', nature: 'natural', role: 'defendant', hasTaxId: true, detained: false, custodySituation: 'released', indictedOn: null, linkedAt: '2026-12-01T12:00:00.000Z' };
  const custodies = { personId: 'pessoa', fullName: 'Pessoa Sintética', detained: false, situation: 'released', custodies: [] };
  const path = `/processes/${first}/people/pessoa/custodies`;
  await open(page, '/processos/acervo', 1280, { ...replies(),
    'GET /processes': () => ({ status: 200, body: { processes: items.map((entry) => (registered && entry.cnj === first ? { ...entry, custodySignal: null } : entry)), total: 3, page: 1, pageSize: 50 } }),
    [`GET /processes/${first}/people`]: { status: 200, body: { people: [person], formerDefendants: [], defendantsEnabled: true } },
    [`GET ${path}`]: { status: 200, body: custodies },
    [`POST ${path}`]: () => { registered = true; return { status: 200, body: custodies }; } });
  await page.locator('.processes-table tbody tr').getByText(first).click();
  await row(page).getByRole('button', { name: 'Registrar na aba Pessoas' }).click();
  await page.getByRole('button', { name: /^Situação prisional de Pessoa Sintética/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Situação prisional' });
  await dialog.getByRole('button', { name: /Registrar prisão/ }).first().click();
  await dialog.getByLabel(/Data da prisão/).fill('2026-11-02');
  await dialog.getByRole('button', { name: /^(Salvar|Registrar)/ }).last().click();
  await expect(page.locator('.processes-table tbody tr', { hasText: first }).locator('.double-tag')).toHaveCount(0);
});

test('quem não lê Pessoas vê o aviso sem as ações', async ({ page }) => {
  await open(page, `/processos/acervo?cnj=${first}`, 1280, replies([]));
  await expect(row(page)).toContainText('Prisão sem registro');
  await expect(row(page).getByRole('button')).toHaveCount(0);
});

for (const width of [360, 768]) {
  test(`a etiqueta e a linha da ficha cabem em ${width} px`, async ({ page }) => {
    await open(page, '/processos/acervo', width);
    await expect(page.locator('.double-tag').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goto(`/processos/acervo?cnj=${first}`);
    await expect(row(page)).toBeVisible();
    expect(await row(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`contraste da linha da ficha no tema ${theme}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, `/processos/acervo?cnj=${first}`);
    await expect(row(page)).toBeVisible();
    await expect.poll(async () => (await worstContrast(page, row(page), '.pd-sheet')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });
}
