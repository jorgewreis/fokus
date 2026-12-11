import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Call, type Replies } from './support';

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
  [SAVE]: { status: 204 },
  'GET /processes/summary': { status: 200, body: { total: 640, withNews: 3, noSituation: 1, restricted: 2, recent: 12, situations: [{ label: 'Em andamento', value: 500 }], classes: [], generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /people/summary': { status: 200, body: { total: 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' } },
});

const saved = (calls: Call[]) => calls.filter((call) => call.key === SAVE).map((call) => call.body as typeof stored);

test('abre na raiz com os cartões escolhidos, cada um com a etiqueta do seu módulo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies(stored));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Painel geral', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Processos cadastrados', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pessoas cadastradas', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vencidas', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pendências', level: 2 })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Módulos' }).getByRole('link', { name: 'Início', exact: true })).toBeVisible();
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
  expect(saved(calls)[1]!.cards).toHaveLength(9);
});

test('painel vazio explica como voltar a ter cartões', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, withReplies({ version: 1, cards: [] }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Nenhum cartão no painel' })).toBeVisible();
});
