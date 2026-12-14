import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// REI-727: botões e páginas para convidar ou cadastrar pessoas, só para chefia e administrador.
const base = { moduleEnabled: true, substitute: false, policies: {} };
const lead = { ...base, role: 'lead' as const, permissions: ['work.read', 'profiles.read', 'audit.read', 'members.invite'] };
const server = { ...base, role: 'server' as const, permissions: ['work.read', 'profiles.read'] };
const shots = process.env.INVITE_SHOTS_DIR;

const members = [
  { subject: 'lead-synthetic', userIdentifier: 'lead-synthetic', cpfLinked: true, displayName: 'Chefia Sintética', role: 'lead', profileCode: 'lead', profileName: 'Chefia', profiles: [{ profileCode: 'lead', profileName: 'Chefia', role: 'lead' }], status: 'active', updatedAt: '2026-12-10T12:00:00.000Z' },
];
const invitations = {
  available: true,
  items: [
    { invitationId: 'i1', kind: 'register', displayName: 'Maria Sintética', emailMasked: 'm***@example.test', roleCode: 'server', invitedBySubject: 'lead-synthetic', createdAt: '2026-12-11T13:00:00.000Z', expiresAt: '2026-12-12T13:00:00.000Z', state: 'pending' },
    { invitationId: 'i2', kind: 'invite', displayName: null, emailMasked: 'j***@example.test', roleCode: 'lead', invitedBySubject: 'lead-synthetic', createdAt: '2026-12-08T13:00:00.000Z', expiresAt: '2026-12-09T13:00:00.000Z', state: 'expired' },
  ],
};

function replies(authorization: object, extra: Replies = {}): Replies {
  return {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: authorization },
    'GET /authorization/profiles': { status: 200, body: [] },
    'GET /authorization/members': { status: 200, body: members },
    'GET /authorization/audit': { status: 200, body: [] },
    'GET /authorization/substitutes': { status: 200, body: [] },
    'GET /authorization/invitations': { status: 200, body: invitations },
    ...extra,
  };
}

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-12-11T12:00:00-03:00')); });

test('shows the invite and register buttons and the pending list to the lead', async ({ page }) => {
  await mockApi(page, replies(lead));
  await page.goto('/sistema/usuarios');

  await expect(page.getByRole('link', { name: 'Convidar pessoa' })).toHaveAttribute('href', '/sistema/usuarios/convidar');
  await expect(page.getByRole('link', { name: 'Cadastrar pessoa' })).toHaveAttribute('href', '/sistema/usuarios/cadastrar');
  const pending = page.getByRole('region', { name: /Convites pendentes/ });
  await expect(pending).toContainText('Maria Sintética');
  await expect(pending).toContainText('m***@example.test');
  await expect(pending.getByText('Convite pendente', { exact: true })).toBeVisible();
  await expect(pending.getByText('Convite vencido', { exact: true })).toBeVisible();
  if (shots) { await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/1-usuarios-botoes.png`, fullPage: true }); }
});

test('hides the buttons from a server and when the Cloud link is not configured', async ({ page }) => {
  await mockApi(page, replies(server, { 'GET /authorization/invitations': { status: 403, body: { error: 'permission_denied' } } }));
  await page.goto('/sistema/usuarios');
  await expect(page.getByRole('heading', { name: 'Usuários', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Convidar pessoa' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Cadastrar pessoa' })).toHaveCount(0);

  const other = await page.context().newPage();
  await mockApi(other, replies(lead, { 'GET /authorization/invitations': { status: 200, body: { available: false, items: [] } } }));
  await other.goto('/sistema/usuarios');
  await expect(other.getByRole('heading', { name: 'Usuários', exact: true })).toBeVisible();
  await expect(other.getByRole('link', { name: 'Cadastrar pessoa' })).toHaveCount(0);
});

test('denies the pages to a server and explains when the link is off', async ({ page }) => {
  await mockApi(page, replies(server, { 'GET /authorization/invitations': { status: 403, body: { error: 'permission_denied' } } }));
  await page.goto('/sistema/usuarios/cadastrar');
  await expect(page.locator('.pf-alert')).toContainText('Você não tem permissão');
  await expect(page.getByRole('button', { name: /Cadastrar e enviar/ })).toHaveCount(0);

  const other = await page.context().newPage();
  await mockApi(other, replies(lead, { 'GET /authorization/invitations': { status: 200, body: { available: false, items: [] } } }));
  await other.goto('/sistema/usuarios/convidar');
  await expect(other.locator('.pf-alert')).toContainText('ainda não foi ativado');
});

test('registers a person: validates the fields, sends the request and confirms', async ({ page }) => {
  const calls = await mockApi(page, replies(lead, { 'POST /authorization/registrations': { status: 201, body: { expiresInHours: 24 } } }));
  await page.goto('/sistema/usuarios/cadastrar');
  const form = page.getByRole('form', { name: 'Cadastrar pessoa' });
  await expect(form.getByRole('option', { name: 'Administrador' })).toHaveCount(0);
  if (shots) { await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/2-cadastrar.png`, fullPage: true }); }

  await form.getByRole('button', { name: 'Cadastrar e enviar e-mail' }).click();
  await expect(form.getByText('Informe o nome completo.')).toBeVisible();
  await expect(form.getByText('Informe o CPF.')).toBeVisible();
  await expect(form.getByText('Informe o e-mail.')).toBeVisible();
  // O nome do campo é só o rótulo; o erro e a ajuda entram como descrição.
  const cpf = form.getByRole('textbox', { name: 'CPF', exact: true });
  await expect(cpf).toHaveAttribute('aria-invalid', 'true');
  await expect(cpf).toHaveAccessibleDescription('Informe o CPF.');
  await expect(form.getByRole('combobox', { name: 'Perfil na unidade', exact: true })).toHaveAccessibleDescription(/atribuídos depois, em Usuários\.$/);
  expect(calls.some((call) => call.key === 'POST /authorization/registrations')).toBe(false);

  // Ao sair do campo, a mensagem aparece sem esperar o envio.
  await form.getByLabel('CPF').fill('11111111111');
  await form.getByLabel('Nome completo').focus();
  await expect(form.getByText('Esse CPF não é válido.')).toBeVisible();
  await form.getByLabel('E-mail').fill('maria@');
  await form.getByLabel('Nome completo').focus();
  await expect(form.getByText('Esse e-mail não é válido.')).toBeVisible();

  await form.getByLabel('Nome completo').fill('Maria da Silva');
  await form.getByLabel('CPF').fill('52998224725');
  await expect(form.getByLabel('CPF')).toHaveValue('529.982.247-25');
  await form.getByLabel('E-mail').fill('maria@example.test');
  await form.getByLabel('Perfil na unidade').selectOption('lead');
  if (shots) { await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/3-cadastrar-preenchido.png`, fullPage: true }); }
  await form.getByRole('button', { name: 'Cadastrar e enviar e-mail' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Pessoa cadastrada' })).toContainText('Pessoa cadastrada');
  await expect(page.getByRole('status').filter({ hasText: 'maria@example.test' })).toContainText('maria@example.test');
  const sent = calls.find((call) => call.key === 'POST /authorization/registrations');
  expect(sent?.csrf).toBe('csrf-synthetic');
  expect(sent?.body).toEqual({ name: 'Maria da Silva', cpf: '52998224725', email: 'maria@example.test', role: 'lead' });
  if (shots) { await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/4-cadastrado.png`, fullPage: true }); }
});

test('invites by e-mail and shows the Cloud refusal in plain words', async ({ page }) => {
  const calls = await mockApi(page, replies(lead, {
    'POST /authorization/invitations': { status: 404, body: { error: 'cloud_refused', reason: 'Não há conta no Fokus Cloud com este e-mail. Use "Cadastrar pessoa" para criar a conta.' } },
  }));
  await page.goto('/sistema/usuarios/convidar');
  const form = page.getByRole('form', { name: 'Convidar pessoa' });
  await expect(form.getByLabel('Nome completo')).toHaveCount(0);
  await form.getByLabel('E-mail').fill('sem-conta@example.test');
  await form.getByRole('button', { name: 'Enviar convite' }).click();

  await expect(page.locator('.pf-alert')).toContainText('Use "Cadastrar pessoa"');
  expect(calls.find((call) => call.key === 'POST /authorization/invitations')?.body).toEqual({ email: 'sem-conta@example.test', role: 'server' });
  if (shots) { await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/5-convidar-erro.png`, fullPage: true }); }
});

test('lets the administrator pick the administrator profile', async ({ page }) => {
  await mockApi(page, replies({ ...lead, role: 'administrator', permissions: [...lead.permissions, 'profiles.manage'] }));
  await page.goto('/sistema/usuarios/convidar');
  await expect(page.getByRole('option', { name: 'Administrador' })).toHaveCount(1);
});
