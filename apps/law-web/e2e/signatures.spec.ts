import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn } from './support';

const pending = {
  id: 'sig-1', workItemId: 'draft', title: 'Minutar ofício', expeditionTitle: 'Ofício sintético', cnj: '0000001-00.2026.8.05.0001',
  confidentialityLevel: 0, systemName: 'Sistema externo sintético', requestedBy: 'Servidora Sintética',
  requestedAt: '2026-12-02T12:00:00.000Z', dueAt: null,
};
const blocked = {
  ...pending,
  id: 'sig-blocked',
  title: 'Mandado sintético',
  isDesignatedSigner: false,
};
const registered = {
  ...pending,
  id: 'sig-done',
  title: 'Ofício já baixado',
  outcome: 'registered',
  closedAt: '2026-12-03T18:00:00.000Z',
  closedBy: 'Magistrada Sintética',
};
const settings = { signerSubject: 'judge-synthetic', systemName: 'Sistema externo sintético', signers: [{ subject: 'judge-synthetic', displayName: 'Magistrada Sintética' }] };
const task = row({
  id: 'draft',
  title: 'Minutar ofício',
  stage: { code: 'in_progress', name: 'Em andamento', category: 'active' },
  nextStages: [{ code: 'awaiting_signature', name: 'Aguardando assinatura' }],
});
const waitingTask = row({
  id: 'waiting',
  title: 'Minutar ofício',
  stage: { code: 'awaiting_signature', name: 'Aguardando assinatura', category: 'active' },
  nextStages: [],
  signatureSystemName: 'Sistema externo sintético',
  signatureRequestedBy: 'Servidora Sintética',
  signatureRequestedAt: '2026-12-02T12:00:00.000Z',
});
const replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
  'GET /workspaces/space/signature-settings': { status: 200, body: settings },
  'GET /workspaces/space/work-items/draft/stage-history': { status: 200, body: [] },
  'GET /workspaces/space/work-items/waiting/stage-history': { status: 200, body: [] },
};

test('announces waiting, records completion as registered and keeps synthetic history', async ({ page }) => {
  let signed = false;
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/signatures': () => ({ status: 200, body: signed ? [] : [pending] }),
    'POST /workspaces/space/signatures/sig-1/completion': () => { signed = true; return { status: 204 }; },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (1)' }).click();
  await expect(page.getByText('Aguardando', { exact: true })).toBeVisible();
  // O histórico fica recolhido até alguém pedir.
  const history = page.getByRole('list', { name: 'Histórico de Minutar ofício' });
  await expect(history).toBeHidden();
  await page.getByText('Histórico', { exact: true }).click();
  await expect(history).toContainText('Pedido registrado por Servidora Sintética');
  await expect(page.getByText(/não assina, não envia e não armazena/)).toBeVisible();
  await page.getByRole('button', { name: 'Dar baixa em Minutar ofício' }).click();
  await expect(page.getByText('Baixa registrada em “Minutar ofício”.')).toBeVisible();
  await expect(page.getByText('Registrada', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dar baixa em Minutar ofício' })).toHaveCount(0);
  await expect(history).toContainText('Baixa registrada por você');
  expect(calls.find((call) => call.key.endsWith('/completion'))?.csrf).toBe('csrf-synthetic');
});

test('asks for the sector when the signed task also numbers a document', async ({ page }) => {
  const sectors = [{ id: 's-cartorio', name: 'Cartório' }, { id: 's-gabinete', name: 'Gabinete' }];
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/signatures': { status: 200, body: [pending] },
    'GET /workspaces/space/work-items/draft/control-entry': { status: 200, body: { control: null } },
    'GET /workspaces/space/work-items/draft/control-review': { status: 200, body: { review: null } },
    'GET /workspaces/space/work-items/draft/number': { status: 200, body: { numbering: { type: 'Ofício', issued: null, sector: sectors[1], choices: sectors } } },
    'POST /workspaces/space/signatures/sig-1/completion': (_url: URL, body: unknown) => ((body as { numberSectorId?: string } | undefined)?.numberSectorId
      ? { status: 204 } : { status: 409, body: { error: 'number_sector_required' } }),
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (1)' }).click();
  await page.getByRole('button', { name: 'Dar baixa em Minutar ofício' }).click();
  const dialog = page.getByRole('dialog', { name: 'Concluir tarefa' });
  await expect(dialog.getByLabel('Setor que expede: Ofício')).toHaveValue('s-gabinete');
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect(page.getByText('Baixa registrada em “Minutar ofício”.')).toBeVisible();
  expect(calls.findLast((call) => call.key.endsWith('/completion'))?.body).toEqual({ numberSectorId: 's-gabinete' });
});

test('returns a signature with the reason, and it leaves the list', async ({ page }) => {
  let returned = false;
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/signatures': () => ({ status: 200, body: returned ? [] : [pending] }),
    'POST /workspaces/space/signatures/sig-1/return': () => { returned = true; return { status: 204 }; },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (1)' }).click();
  await page.getByRole('button', { name: 'Devolver Minutar ofício' }).click();
  const dialog = page.getByRole('dialog', { name: 'Devolver assinatura' });
  await dialog.getByLabel('O que precisa ser corrigido').fill('Falta o endereço');
  await dialog.getByRole('button', { name: 'Devolver' }).click();
  await expect(page.getByText('“Minutar ofício” foi devolvida.')).toBeVisible();
  expect(calls.find((call) => call.key.endsWith('/return'))?.body).toEqual({ reason: 'Falta o endereço' });
  await expect(page.getByRole('button', { name: 'Devolver Minutar ofício' })).toHaveCount(0);
});

test('shows blocked status and next step when the profile cannot complete', async ({ page }) => {
  await mockApi(page, {
    ...replies,
    'GET /auth/authorization': {
      status: 200,
      body: { ...authorization, permissions: authorization.permissions.filter((code) => code !== 'work.update') },
    },
    'GET /workspaces/space/signatures': { status: 200, body: [pending] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (1)' }).click();
  await expect(page.getByText('Bloqueada', { exact: true })).toBeVisible();
  await expect(page.getByText(/Seu perfil não tem permissão para registrar a baixa\./)).toBeVisible();
  await expect(page.getByText(/Peça a quem tem essa permissão/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dar baixa em Minutar ofício' })).toHaveCount(0);
});

test('keeps waiting, registered and blocked rows distinct with demo fields', async ({ page }) => {
  await mockApi(page, {
    ...replies,
    'GET /workspaces/space/signatures': { status: 200, body: [pending, registered, blocked] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (3)' }).click();
  await expect(page.locator('.signature-card[data-outcome="waiting"]')).toContainText('Aguardando');
  await expect(page.locator('.signature-card[data-outcome="registered"]')).toContainText('Registrada');
  await expect(page.locator('.signature-card[data-outcome="blocked"]')).toContainText('Bloqueada');
  await expect(page.getByRole('button', { name: 'Dar baixa em Minutar ofício' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dar baixa em Ofício já baixado' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dar baixa em Mandado sintético' })).toHaveCount(0);
});

test('saves the default signer and system of the stage', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
    'PUT /workspaces/space/signature-settings': { status: 204 },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas' }).click();
  await page.getByText('Padrão da etapa de assinatura').click();
  await expect(page.getByLabel('Quem assina')).toHaveValue('judge-synthetic');
  await page.getByLabel('Sistema em que se assina').fill('Outro sistema');
  await page.getByRole('button', { name: 'Salvar padrão' }).click();
  await expect(page.getByText('Padrão salvo.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PUT /workspaces/space/signature-settings')?.body)
    .toEqual({ signerSubject: 'judge-synthetic', systemName: 'Outro sistema' });
});

test('asks for the signature of a marked task without implying a send', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'PATCH /workspaces/space/work-items/draft/stage': { status: 204 } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Ações de Minutar ofício' }).click();
  await page.getByRole('button', { name: 'Detalhes de Minutar ofício' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText(/não assina, não envia e não armazena.*Quem assina é o responsável pela tarefa/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Registrar pedido de assinatura' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Enviar para assinatura' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Registrar pedido de assinatura' }).click();
  await expect(panel).toBeHidden();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/draft/stage')?.body)
    .toEqual({ stage: 'awaiting_signature' });
});

test('offers no signature in the menu, the board or the detail of an unmarked task', async ({ page }) => {
  const plain = row({ ...task, nextStages: [{ code: 'completed', name: 'Concluída' }] });
  await mockApi(page, { ...replies, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [plain] } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Ações de Minutar ofício' }).click();
  await expect(page.getByRole('option', { name: /assinatura/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Detalhes de Minutar ofício' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('button', { name: 'Fechar' })).toBeVisible();
  await expect(panel.getByRole('button', { name: /assinatura/i })).toHaveCount(0);
});

test('shows signature situation and next step in the task detail', async ({ page }) => {
  await mockApi(page, {
    ...replies,
    'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [waitingTask] } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Ações de Minutar ofício' }).click();
  await page.getByRole('button', { name: 'Detalhes de Minutar ofício' }).click();
  const panel = page.getByRole('dialog');
  const situation = panel.getByRole('region', { name: 'Situação da assinatura' })
    .or(panel.locator('.signature-stage'));
  await expect(panel.getByRole('heading', { name: 'Situação da assinatura' })).toBeVisible();
  await expect(situation.getByText('Situação:')).toContainText('Aguardando');
  await expect(situation.getByText(/Próximo passo/)).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Histórico da assinatura' })).toContainText('Pedido registrado');
});

test('the lead follows the requests of every signer, without completing them (REI-896)', async ({ page }) => {
  const followed = { ...pending, signerName: 'Magistrada Sintética', isDesignatedSigner: false };
  const calls = await mockApi(page, { ...replies, 'GET /workspaces/space/signatures': (url) => ({ status: 200, body: url.searchParams.get('all') === 'true' ? [followed] : [] }) });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Assinaturas (1)' }).click();
  await expect(page.getByRole('list', { name: 'Assinaturas' })).toContainText('Quem assinaMagistrada Sintética');
  await expect(page.getByText(/A baixa cabe a quem foi indicado para assinar/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Dar baixa/ })).toHaveCount(0);
  expect(calls.some((call) => call.key === 'GET /workspaces/space/signatures' && call.query === '?all=true')).toBe(true);
});

for (const width of [320, 390, 768, 1280]) {
  test(`fits every signature in a card without sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const long = { ...pending, title: 'TAR2612261309447049 - Expedir Carta Precatória', expeditionTitle: 'Carta Expedida', systemName: 'Sistema de origem', dueAt: '2027-01-13T15:00:00.000Z' };
    await mockApi(page, { ...replies, 'GET /workspaces/space/signatures': { status: 200, body: [long, { ...registered, ...{ title: 'TAR2612261309447050 - Expedir Mandado de Intimação' } }, blocked] } });
    await page.goto('/tasks');
    await page.getByRole('button', { name: 'Assinaturas (3)' }).click();
    const cards = page.locator('.signature-card');
    await expect(cards).toHaveCount(3);
    for (const box of await cards.evaluateAll((items) => items.map((item) => ({ right: item.getBoundingClientRect().right, over: item.scrollWidth - item.clientWidth })))) {
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.over).toBeLessThanOrEqual(0);
    }
    expect((await page.getByRole('button', { name: /^Dar baixa em TAR/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}
