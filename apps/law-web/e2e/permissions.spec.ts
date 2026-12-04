import { expect, test } from '@playwright/test';
import { mockApi, session, signedIn, type Replies } from './support';

test('creates a unit profile and assigns it to a member through the API', async ({ page }) => {
  const profiles = [
    { profileCode: 'administrator', displayName: 'Administrador', baseRole: 'administrator', custom: false,
      permissions: ['work.read', 'profiles.read', 'profiles.manage'] },
    { profileCode: 'server', displayName: 'Servidor', baseRole: 'server', custom: false,
      permissions: ['work.read', 'work.create', 'process.read', 'process.create'] },
  ];
  const members = [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server',
    profileCode: 'server', profileName: 'Servidor', status: 'active', updatedAt: '2026-12-03T10:00:00.000Z' }];
  const replies: Replies = {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...session, subject: 'admin-synthetic', displayName: 'Admin Sintético' } },
    'GET /auth/authorization': { status: 200, body: {
      role: 'administrator', moduleEnabled: true, substitute: false, permissions: ['profiles.read', 'profiles.manage'], policies: {},
    } },
    'GET /authorization/profiles': () => ({ status: 200, body: profiles }),
    'GET /authorization/members': () => ({ status: 200, body: members }),
    'GET /authorization/audit': { status: 200, body: [] },
    'POST /authorization/profiles': (_url, body) => {
      const input = body as { displayName: string; baseRole: string; permissions: string[] };
      profiles.push({ profileCode: 'custom-assistente', displayName: input.displayName, baseRole: input.baseRole,
        custom: true, permissions: input.permissions });
      return { status: 201, body: { profileCode: 'custom-assistente' } };
    },
    'PATCH /authorization/members/server-synthetic/profile': (_url, body) => {
      const input = body as { profileCode: string };
      const profile = profiles.find((item) => item.profileCode === input.profileCode)!;
      members[0] = { ...members[0]!, profileCode: input.profileCode, profileName: profile.displayName };
      return { status: 204 };
    },
  };
  const calls = await mockApi(page, replies);
  await page.goto('/settings/permissions');

  await expect(page.getByRole('heading', { name: 'Perfis e permissões' })).toBeVisible();
  await page.getByRole('button', { name: 'Novo perfil' }).click();
  await page.getByRole('textbox', { name: 'Nome do perfil' }).fill('Assistente de Vara');
  await page.getByLabel('Perfil-base').selectOption('server');
  await page.getByRole('button', { name: 'Criar perfil' }).click();
  await expect(page.getByRole('tab', { name: 'Assistente de Vara' })).toHaveAttribute('aria-selected', 'true');
  expect(calls.find((call) => call.key === 'POST /authorization/profiles')?.body).toMatchObject({
    displayName: 'Assistente de Vara', baseRole: 'server',
  });

  await page.getByLabel('Perfil de Servidora Sintética').selectOption('custom-assistente');
  await expect(page.getByText('Perfil de Servidora Sintética atualizado e auditado.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PATCH /authorization/members/server-synthetic/profile')?.body)
    .toEqual({ profileCode: 'custom-assistente' });
  expect(calls.find((call) => call.key === 'POST /authorization/profiles')?.csrf).toBe('csrf-synthetic');
  expect(calls.find((call) => call.key === 'PATCH /authorization/members/server-synthetic/profile')?.csrf)
    .toBe('csrf-synthetic');
});
