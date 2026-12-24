import { expect, test } from '@playwright/test';
import { installRgb } from './contrast';
import { expectModalKeyboard } from './modal';
import { mockApi, session, signedIn, type Replies } from './support';

const adminAuth = {
  role: 'administrator' as const, moduleEnabled: true, substitute: false,
  permissions: ['profiles.read', 'profiles.manage'], policies: {},
};

const panelProfiles = [
  { profileCode: 'administrator', displayName: 'Administrador', baseRole: 'administrator', custom: false,
    permissions: ['work.read', 'profiles.read', 'profiles.manage'] },
  { profileCode: 'server', displayName: 'Servidor', baseRole: 'server', custom: false,
    permissions: ['work.read', 'work.create', 'process.read', 'process.create'] },
];

test('creates a unit profile and assigns it to a member through the API', async ({ page }) => {
  const profiles = structuredClone(panelProfiles);
  const members = [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server',
    userIdentifier: 'server-id', cpfLinked: true, profileCode: 'server', profileName: 'Servidor',
    status: 'active', updatedAt: '2026-12-03T10:00:00.000Z',
    profiles: [{ profileCode: 'server', profileName: 'Servidor', role: 'server' }] }];
  const replies: Replies = {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...session, subject: 'admin-synthetic', displayName: 'Admin Sintético' } },
    'GET /auth/authorization': { status: 200, body: adminAuth },
    'GET /authorization/profiles': () => ({ status: 200, body: profiles }),
    'GET /authorization/members': () => ({ status: 200, body: members }),
    'GET /authorization/audit': { status: 200, body: [] },
    'POST /authorization/profiles': (_url, body) => {
      const input = body as { displayName: string; baseRole: string; permissions: string[] };
      profiles.push({ profileCode: 'custom-assistente', displayName: input.displayName, baseRole: input.baseRole,
        custom: true, permissions: input.permissions });
      return { status: 201, body: { profileCode: 'custom-assistente' } };
    },
    'PUT /authorization/members/server-synthetic/profiles': (_url, body) => {
      const input = body as { profileCodes: string[] };
      const names = input.profileCodes.map((code) => profiles.find((item) => item.profileCode === code)!.displayName);
      members[0] = { ...members[0]!, profileCode: input.profileCodes[0]!, profileName: names.join(' + '),
        profiles: input.profileCodes.map((code, index) => ({ profileCode: code, profileName: names[index]!, role: 'server' })) };
      return { status: 204 };
    },
  };
  const calls = await mockApi(page, replies);
  await page.goto('/sistema/perfis');

  await expect(page.getByRole('heading', { name: 'Perfis', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Novo perfil' }).click();
  await page.getByRole('textbox', { name: 'Nome do perfil' }).fill('Assistente de Vara');
  await page.getByLabel('Perfil-base').selectOption('server');
  await page.getByRole('button', { name: 'Criar perfil' }).click();
  await expect(page.getByRole('button', { name: 'Assistente de Vara', pressed: true, exact: true })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /authorization/profiles')?.body).toMatchObject({
    displayName: 'Assistente de Vara', baseRole: 'server',
  });

  await page.goto('/sistema/usuarios');
  await expect(page.getByRole('heading', { name: 'Usuários', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mais ações para Servidora Sintética' }).click();
  await page.getByRole('menuitem', { name: 'Editar perfil' }).click();
  const editor = page.getByRole('dialog', { name: 'Editar perfil' });
  await editor.getByLabel('Assistente de Vara').check();
  await editor.getByRole('button', { name: 'Salvar perfis' }).click();
  await expect(page.getByText('Perfis de Servidora Sintética atualizados e auditados.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PUT /authorization/members/server-synthetic/profiles')?.body)
    .toEqual({ profileCodes: ['server', 'custom-assistente'] });
  expect(calls.find((call) => call.key === 'POST /authorization/profiles')?.csrf).toBe('csrf-synthetic');
  expect(calls.find((call) => call.key === 'PUT /authorization/members/server-synthetic/profiles')?.csrf)
    .toBe('csrf-synthetic');
});

test('summarises the unit with indicators, insight and charts from cpfLinked', async ({ page }) => {
  const members = [
    { subject: 'admin-synthetic', displayName: 'Admin Sintético', role: 'administrator',
      userIdentifier: 'admin-id', cpfLinked: true, profileCode: 'administrator', profileName: 'Administrador',
      status: 'active', updatedAt: '2026-12-08T12:00:00.000Z' },
    { subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server',
      userIdentifier: 'server-id', cpfLinked: false, profileCode: 'server', profileName: 'Servidor',
      status: 'active', updatedAt: '2026-12-08T11:00:00.000Z' },
    { subject: 'server-suspended', displayName: 'Servidor Suspenso', role: 'server',
      userIdentifier: 'suspended-id', cpfLinked: true, profileCode: 'server', profileName: 'Servidor',
      status: 'suspended', updatedAt: '2026-12-07T10:00:00.000Z' },
  ];
  await mockApi(page, {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...session, subject: 'admin-synthetic', displayName: 'Admin Sintético' } },
    'GET /auth/authorization': { status: 200, body: adminAuth },
    'GET /authorization/profiles': { status: 200, body: panelProfiles },
    'GET /authorization/members': { status: 200, body: members },
    'GET /authorization/audit': { status: 200, body: [] },
  });
  await page.goto('/sistema/usuarios');

  const summary = page.getByRole('region', { name: 'Resumo da unidade' });
  await expect(summary.locator('.perm-kpi').filter({ hasText: 'Pessoas na unidade' })).toContainText('3');
  await expect(summary.locator('.perm-kpi').filter({ hasText: 'Contas ativas' })).toContainText('2');
  await expect(summary.locator('.perm-kpi').filter({ hasText: 'Contas suspensas' })).toContainText('1');
  await expect(summary.locator('.perm-kpi').filter({ hasText: 'Sem CPF vinculado' })).toContainText('1');

  await expect(page.getByRole('note').filter({ hasText: 'Insight:' })).toContainText(
    '1 de 3 contas estão suspensas e 1 pessoas ainda não têm CPF vinculado',
  );

  const charts = page.getByRole('region', { name: 'Indicadores da unidade' });
  await expect(charts.getByRole('heading', { name: 'Situação das contas' })).toBeVisible();
  await expect(charts.getByRole('img', { name: '67% das contas ativas' })).toBeVisible();
  await expect(charts.getByText('Ativas')).toBeVisible();
  await expect(charts.getByText('Suspensas')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Matriz de permissões' })).toHaveCount(0);

  await page.goto('/sistema/perfis');
  const profileSummary = page.getByRole('region', { name: 'Resumo dos perfis' });
  await expect(profileSummary.locator('.perm-kpi').first()).toContainText('2');
  await expect(profileSummary.locator('.perm-kpi').filter({ hasText: 'Perfis sem pessoas' })).toContainText('0');
  const profileCharts = page.getByRole('region', { name: 'Indicadores dos perfis' });
  await expect(profileCharts.getByRole('heading', { name: 'Pessoas por perfil' })).toBeVisible();
  await expect(profileCharts.getByRole('listitem').filter({ hasText: 'Servidor' })).toContainText('2');
  await expect(page.getByRole('heading', { name: 'Matriz de permissões' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pessoas da unidade' })).toHaveCount(0);
});

test('lists chief substitutions on a timeline, registers one and ends another (REI-674)', async ({ page }) => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const substitutes = [
    { leadSubject: 'lead-synthetic', leadName: 'Chefia Sintética', substituteSubject: 'server-synthetic', substituteName: 'Servidora Sintética',
      validFrom: day(-2), validUntil: day(10), state: 'active' },
  ];
  const member = (subject: string, name: string, role: 'lead' | 'server') => ({ subject, displayName: name, role,
    userIdentifier: subject, cpfLinked: true, profileCode: role, profileName: role, status: 'active', updatedAt: '2026-12-03T10:00:00.000Z',
    profiles: [{ profileCode: role, profileName: role, role }] });
  const replies: Replies = {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...session, subject: 'admin-synthetic' } },
    'GET /auth/authorization': { status: 200, body: { ...adminAuth, permissions: [...adminAuth.permissions, 'substitutes.manage'] } },
    'GET /authorization/profiles': { status: 200, body: panelProfiles },
    'GET /authorization/members': { status: 200, body: [member('lead-synthetic', 'Chefia Sintética', 'lead'), member('server-synthetic', 'Servidora Sintética', 'server')] },
    'GET /authorization/audit': { status: 200, body: [] },
    'GET /authorization/substitutes': () => ({ status: 200, body: substitutes }),
    'POST /authorization/substitutes': () => ({ status: 204 }),
    'DELETE /authorization/substitutes/lead-synthetic': () => { substitutes.length = 0; return { status: 204 }; },
  };
  const calls = await mockApi(page, replies);
  await page.goto('/sistema/usuarios');

  const card = page.getByRole('region', { name: 'Substituições de chefia' });
  await expect(card.getByText('Servidora Sintética')).toBeVisible();
  await expect(card.getByRole('img', { name: /Em vigor/ })).toBeVisible();

  await card.getByRole('button', { name: 'Nova substituição' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova substituição' });
  await dialog.getByLabel('Substituto').selectOption('server-synthetic');
  await dialog.getByRole('button', { name: 'Registrar substituição' }).click();
  await expect(page.getByText('Substituição registrada e auditada.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /authorization/substitutes')?.body)
    .toMatchObject({ leadSubject: 'lead-synthetic', substituteSubject: 'server-synthetic', validUntil: null });

  await card.getByRole('button', { name: /Mais ações da substituição de Chefia Sintética/ }).click();
  await page.getByRole('menuitem', { name: 'Encerrar substituição' }).click();
  await expect(page.getByText('Substituição encerrada e auditada.')).toBeVisible();
  await expect(card.getByText('Nenhuma substituição neste período.')).toBeVisible();
});

test('the permission windows close with Escape, keep the focus inside and give it back (REI-770)', async ({ page }) => {
  const member = { subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server',
    userIdentifier: 'server-id', cpfLinked: false, profileCode: 'server', profileName: 'Servidor',
    status: 'active', updatedAt: '2026-12-03T10:00:00.000Z', profiles: [{ profileCode: 'server', profileName: 'Servidor', role: 'server' }] };
  await mockApi(page, {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...session, subject: 'admin-synthetic', displayName: 'Admin Sintético' } },
    'GET /auth/authorization': { status: 200, body: { ...adminAuth, permissions: [...adminAuth.permissions, 'substitutes.manage'] } },
    'GET /authorization/profiles': { status: 200, body: panelProfiles },
    'GET /authorization/members': { status: 200, body: [member, { ...member, subject: 'lead-synthetic', displayName: 'Chefia Sintética', role: 'lead', cpfLinked: true, profileCode: 'lead', profileName: 'Chefia',
      profiles: [{ profileCode: 'lead', profileName: 'Chefia', role: 'lead' }] }] },
    'GET /authorization/audit': { status: 200, body: [] },
    'GET /authorization/substitutes': { status: 200, body: [] },
  });

  await page.goto('/sistema/perfis');
  const newProfile = page.getByRole('button', { name: 'Novo perfil' });
  await expectModalKeyboard(page, { open: () => newProfile.click(), dialog: page.getByRole('dialog', { name: 'Criar perfil' }), returnTo: newProfile });
  // A janela é um <dialog> modal: a página atrás fica inerte e um clique no fundo fecha, como antes do Dialog do @fokus/ui.
  await newProfile.click();
  const create = page.getByRole('dialog', { name: 'Criar perfil' });
  await expect(create).toBeVisible();
  expect(await create.evaluate((element) => element instanceof HTMLDialogElement && element.matches(':modal'))).toBe(true);
  await create.getByRole('heading', { name: 'Criar perfil' }).click();
  await expect(create).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(create).toBeHidden();
  await expect(newProfile).toBeFocused();

  await page.goto('/sistema/usuarios');
  const more = page.getByRole('button', { name: 'Mais ações para Servidora Sintética' });
  await expectModalKeyboard(page, {
    open: async () => { await more.click(); await page.getByRole('menuitem', { name: 'Editar perfil' }).click(); },
    dialog: page.getByRole('dialog', { name: 'Editar perfil' }), returnTo: more,
  });
  await page.getByRole('button', { name: 'Servidora Sintética', exact: true }).click();
  const linkCpf = page.getByRole('button', { name: 'Vincular CPF' });
  await expectModalKeyboard(page, { open: () => linkCpf.click(), dialog: page.getByRole('dialog', { name: 'Vincular CPF' }), returnTo: linkCpf });
  const newSubstitution = page.getByRole('region', { name: 'Substituições de chefia' }).getByRole('button', { name: 'Nova substituição' });
  await expectModalKeyboard(page, { open: () => newSubstitution.click(), dialog: page.getByRole('dialog', { name: 'Nova substituição' }), returnTo: newSubstitution });
});

test('draws the people-per-profile bars in one chart color that stands out from the track in both themes', async ({ page }) => {
  await installRgb(page);
  const members = ['a', 'b', 'c'].map((id, index) => ({ subject: `member-${id}`, displayName: `Pessoa ${id}`, role: 'server',
    userIdentifier: id, cpfLinked: true, profileCode: index ? 'server' : 'administrator', profileName: index ? 'Servidor' : 'Administrador',
    status: 'active', updatedAt: '2026-12-03T10:00:00.000Z',
    profiles: [{ profileCode: index ? 'server' : 'administrator', profileName: index ? 'Servidor' : 'Administrador', role: 'server' }] }));
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: adminAuth },
    'GET /authorization/profiles': { status: 200, body: panelProfiles },
    'GET /authorization/members': { status: 200, body: members },
    'GET /authorization/audit': { status: 200, body: [] },
  });
  // Sem escolha salva o tema é claro (REI-888); aqui ele acompanha o sistema emulado.
  await page.addInitScript(() => localStorage.setItem('fokus-law.theme', 'system'));
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.goto('/sistema/perfis');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', scheme);
    const fills = page.locator('.perm-bars__fill');
    await expect(fills).toHaveCount(2);
    const colors = await fills.evaluateAll((items) => items.map((item) => {
      const track = item.parentElement!;
      const rgb = (value: string) => window.lawRgb(value).match(/\d+/g)!.slice(0, 3).map(Number);
      const luminance = ([r, g, b]: number[]) => [r, g, b].map((v) => { const c = v! / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
      const fill = getComputedStyle(item).backgroundColor;
      const [a, b] = [luminance(rgb(fill)), luminance(rgb(getComputedStyle(track).backgroundColor))].sort((x, y) => y - x);
      return { fill: window.lawRgb(fill), ratio: (a! + 0.05) / (b! + 0.05) };
    }));
    // Uma série só: a mesma cor em todas as barras (cor não segue a posição), com 3:1 sobre a trilha (WCAG 1.4.11).
    expect(new Set(colors.map((item) => item.fill)).size, scheme).toBe(1);
    for (const item of colors) expect(item.ratio, scheme).toBeGreaterThanOrEqual(3);
  }
});
