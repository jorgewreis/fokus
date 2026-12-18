import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const reader = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
};
const item = {
  id: 'p1', cnj: '0000001-59.2026.8.05.0001', className: 'Ação penal sintética', confidentialityLevel: 0, lastConsultedAt: null,
  lastConsultedSource: null, hasNews: false, situation: null, situationEditable: true, subjects: [], createdAt: '2026-12-01T12:00:00.000Z',
};

test('a broken answer keeps the menu and offers a retry that reads the server again', async ({ page }) => {
  // The first answer misses the list itself: the screen breaks while drawing it (TypeError).
  let broken = true;
  const calls = await mockApi(page, {
    ...reader,
    'GET /processes': () => (broken ? { status: 200, body: { processes: null } } : { status: 200, body: { processes: [item] } }),
  });
  await page.goto('/processos/acervo');

  const alert = page.getByRole('alert').filter({ hasText: 'NÃO FOI POSSÍVEL ABRIR ESTA ÁREA' });
  await expect(alert).toContainText('GESTÃO DE PROCESSOS');
  await expect(alert.getByRole('heading', { name: 'O servidor respondeu em um formato inesperado' })).toBeVisible();
  // Only the area's content is replaced: the side menu and the other modules stay usable.
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  await expect(alert.getByRole('link', { name: 'Voltar ao painel de processos' })).toHaveAttribute('href', '/processos');

  broken = false;
  const before = calls.filter((call) => call.key === 'GET /processes').length;
  await alert.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('button', { name: item.cnj })).toBeVisible();
  expect(calls.filter((call) => call.key === 'GET /processes').length).toBeGreaterThan(before);
});

test('an address without a screen still answers 404 with the not-found page', async ({ page }) => {
  // Pages read the session on the server, so they are dynamic; an unknown address must still be a real 404.
  await mockApi(page, signedIn);
  const response = await page.goto('/endereco-que-nao-existe');
  expect(response?.status()).toBe(404);
});
