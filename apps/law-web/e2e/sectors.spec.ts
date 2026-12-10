import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const person = (subject: string, displayName: string) => ({ subject, displayName, active: true });
const sectors = [
  { id: 's-cartorio', name: 'Cartório', headTitle: 'Diretor de Secretaria', status: 'active', responsible: person('ana', 'Ana Sintética'), deputy: person('bruno', 'Bruno Sintético'),
    queue: [person('ana', 'Ana Sintética'), person('bruno', 'Bruno Sintético')], inUse: 14, health: 'complete' },
  { id: 's-gabinete', name: 'Gabinete', headTitle: 'Magistrado', status: 'active', responsible: null, deputy: null, queue: [], inUse: 0, health: 'no_responsible' },
];
const members = [
  { subject: 'ana', displayName: 'Ana Sintética', role: 'lead' },
  { subject: 'bruno', displayName: 'Bruno Sintético', role: 'server' },
  { subject: 'carla', displayName: 'Carla Sintética', role: 'server' },
];
const manager = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
  'GET /workspaces/space/sectors': { status: 200, body: sectors },
  'GET /workspaces/space/members': { status: 200, body: members },
  'PUT /workspaces/space/sectors/s-gabinete': { status: 200, body: { ...sectors[1], responsible: person('ana', 'Ana Sintética') } },
  'DELETE /workspaces/space/sectors/s-cartorio': { status: 204 },
};

test('lists the sectors, flags the one nobody serves and shows the head title', async ({ page }) => {
  await mockApi(page, manager);
  await page.goto('/settings/sectors');
  await expect(page.getByRole('heading', { name: 'Setores', level: 1 })).toBeVisible();
  const list = page.getByRole('navigation', { name: 'Setores cadastrados' });
  await expect(list).toContainText('Cartório');
  await expect(list).toContainText('Diretor de Secretaria');
  await expect(list).toContainText('Magistrado');
  await expect(page.locator('.sectors-alert')).toContainText('Gabinete está sem responsável ativo nem suplente');
  const editor = page.getByRole('form', { name: 'Setor Cartório' });
  await expect(editor.getByLabel('Cargo do chefe do setor')).toHaveValue('Diretor de Secretaria');
  await expect(editor.getByRole('list').getByRole('listitem')).toHaveCount(2);
  await expect(editor).toContainText('Usado em 14 expedições');
});

test('saves the responsible of a sector and archives another', async ({ page }) => {
  const calls = await mockApi(page, manager);
  await page.goto('/settings/sectors');
  await page.getByRole('button', { name: /Gabinete/ }).click();
  const editor = page.getByRole('form', { name: 'Setor Gabinete' });
  await editor.getByLabel(/Chefe do setor/).selectOption('ana');
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/sectors/s-gabinete')?.body)
    .toEqual({ name: 'Gabinete', headTitle: 'Magistrado', responsibleSubject: 'ana', deputySubject: null, queue: [] });

  await page.getByRole('button', { name: /Cartório/ }).click();
  await page.getByRole('form', { name: 'Setor Cartório' }).getByRole('button', { name: 'Arquivar' }).click();
  await expect.poll(() => calls.some((call) => call.key === 'DELETE /workspaces/space/sectors/s-cartorio')).toBe(true);
});

test('keeps the queue order and refuses the same person as responsible and deputy', async ({ page }) => {
  await mockApi(page, manager);
  await page.goto('/settings/sectors');
  const editor = page.getByRole('form', { name: 'Setor Cartório' });
  await editor.getByRole('button', { name: 'Descer Ana Sintética na fila' }).click();
  await expect(editor.getByRole('listitem').first()).toContainText('Bruno Sintético');
  await editor.getByLabel('Pessoa a incluir na fila').selectOption('carla');
  await editor.getByRole('button', { name: 'Incluir na fila' }).click();
  await expect(editor.getByRole('listitem')).toHaveCount(3);
  await editor.getByLabel('Suplente').selectOption('ana');
  await expect(editor).toContainText('Responsável e suplente devem ser pessoas diferentes');
  await expect(editor.getByRole('button', { name: 'Salvar' })).toBeDisabled();
});

test('shows no permission without the catalog permission', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/settings/sectors');
  await expect(page.getByText('Sem permissão para configurar os setores')).toBeVisible();
});
