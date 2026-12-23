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
  { subject: 'dora', displayName: 'Dora Sintética', role: 'server' },
];
const manager = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.catalog.manage'] } },
  'GET /workspaces/space/sectors': { status: 200, body: sectors },
  'GET /sector-move-acts': { status: 200, body: { entrySectorId: 's-cartorio', sectors: [{ id: 's-cartorio', name: 'Cartório' }, { id: 's-gabinete', name: 'Gabinete' }, { id: 's-custodia', name: 'Central de Custódia' }],
    acts: [{ act: 'Despacho', enabled: true, sectorId: 's-cartorio' }, { act: 'Conclusão', enabled: true, sectorId: 's-gabinete' }, { act: 'Auto de prisão', enabled: true, sectorId: null }] } },
  'GET /workspaces/space/members': { status: 200, body: members },
  'PUT /workspaces/space/sectors/s-gabinete': { status: 200, body: { ...sectors[1], responsible: person('ana', 'Ana Sintética') } },
  'DELETE /workspaces/space/sectors/s-cartorio': { status: 204 },
};

test('keeps the old addresses working and shows Setores in Sistema between Unidade and Assinatura', async ({ page }) => {
  await mockApi(page, manager);
  for (const old of ['/settings/sectors', '/processos/configuracao/setores']) {
    await page.goto(old);
    await expect(page).toHaveURL(/\/sistema\/setores$/);
    await expect(page.getByRole('heading', { name: 'Setores', level: 1 })).toBeVisible();
  }
  const links = await page.getByRole('navigation').getByRole('link').allInnerTexts();
  const names = links.map((text) => text.trim());
  expect(names.indexOf('Setores')).toBeGreaterThan(names.indexOf('Unidade'));
  if (names.includes('Assinatura')) expect(names.indexOf('Setores')).toBeLessThan(names.indexOf('Assinatura'));
});

test('lists the sectors, flags the one nobody serves and shows the head title', async ({ page }) => {
  await mockApi(page, manager);
  await page.goto('/sistema/setores');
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
  await page.goto('/sistema/setores');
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
  await page.goto('/sistema/setores');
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
  await page.goto('/sistema/setores');
  await expect(page.getByText('Sem permissão para configurar os setores')).toBeVisible();
});

test('offers a servidor already in another sector only as blocked, but not the lead (REI-702)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...manager,
    'GET /workspaces/space/sectors': { status: 200, body: [
      sectors[0],
      { ...sectors[1], responsible: person('dora', 'Dora Sintética'), health: 'no_deputy' },
    ] },
    'PUT /workspaces/space/sectors/s-cartorio': { status: 409, body: { error: 'person_in_another_sector', reason: 'Gabinete' } },
  });
  await page.goto('/sistema/setores');
  const editor = page.getByRole('form', { name: 'Setor Cartório' });
  // Dora já atua no Gabinete e é servidora: aparece, mas travada. Ana é chefia e segue livre.
  await expect(editor.getByLabel('Suplente').getByRole('option', { name: 'Dora Sintética · já atua em Gabinete' })).toBeDisabled();
  await expect(editor.getByLabel('Suplente').getByRole('option', { name: 'Ana Sintética' })).toBeEnabled();
  await expect(editor.getByLabel('Pessoa a incluir na fila').getByRole('option', { name: 'Carla Sintética' })).toBeEnabled();
  // A API também recusa, e a tela diz em qual setor a pessoa já atua.
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect(editor.getByRole('alert')).toContainText('já atua em Gabinete');
  expect(calls.some((call) => call.key === 'PUT /workspaces/space/sectors/s-cartorio')).toBe(true);
});

test('warns about an old sector link that breaks the one-sector rule (REI-702)', async ({ page }) => {
  await mockApi(page, {
    ...manager,
    'GET /workspaces/space/sectors': { status: 200, body: [
      { ...sectors[0], queue: [person('ana', 'Ana Sintética'), { ...person('bruno', 'Bruno Sintético'), alsoIn: ['Gabinete'] }] },
      sectors[1],
    ] },
  });
  await page.goto('/sistema/setores');
  await expect(page.getByRole('form', { name: 'Setor Cartório' })).toContainText('Bruno Sintético também atua em Gabinete');
});

test('shows no permission with only the expedition catalog permission (REI-702)', async ({ page }) => {
  await mockApi(page, { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } } });
  await page.goto('/sistema/setores');
  await expect(page.getByText('Sem permissão para configurar os setores')).toBeVisible();
});

test('sends each act to a sector of the unit, whatever its name, and changes the entry sector (REI-932)', async ({ page }) => {
  const rules = manager['GET /sector-move-acts'].body;
  const calls = await mockApi(page, {
    ...manager,
    'PUT /sector-move-acts': { status: 200, body: { acts: rules.acts.map((item) => ({ ...item, sectorId: item.sectorId ?? 's-custodia' })) } },
    'PUT /process-sectors/entry': { status: 200, body: { sectors: rules.sectors, entrySectorId: 's-custodia' } },
  });
  await page.goto('/sistema/setores');
  const panel = page.getByRole('region', { name: 'Movimentação dos processos' });
  await expect(panel.getByLabel('Setor de destino de Conclusão')).toHaveValue('s-gabinete');
  // Destino arquivado: a tela avisa e o ato só volta a mover depois da escolha.
  await expect(panel).toContainText('Há ato sem setor de destino');
  await panel.getByLabel('Setor de destino de Auto de prisão').selectOption({ label: 'Central de Custódia' });
  await expect(panel).not.toContainText('Há ato sem setor de destino');
  expect(calls.findLast((call) => call.key === 'PUT /sector-move-acts')?.body).toEqual({ acts: [rules.acts[0], rules.acts[1], { act: 'Auto de prisão', enabled: true, sectorId: 's-custodia' }] });

  await expect(panel.getByRole('button', { name: 'Adicionar ato' })).toBeDisabled();
  await panel.getByLabel('Novo ato', { exact: true }).fill('Decisão');
  await panel.getByLabel('Setor de destino do novo ato').selectOption('s-gabinete');
  await panel.getByRole('button', { name: 'Adicionar ato' }).click();
  await expect(panel.getByLabel('Novo ato', { exact: true })).toHaveValue('');
  expect((calls.findLast((call) => call.key === 'PUT /sector-move-acts')?.body as { acts: unknown[] }).acts.at(-1)).toEqual({ act: 'Decisão', enabled: true, sectorId: 's-gabinete' });

  // Concluso é situação, não ato: a tela explica e mantém o que foi digitado (REI-933).
  await page.route('**/sector-move-acts', (route) => route.request().method() === 'PUT' ? route.fulfill({ status: 422, json: { error: 'act_is_state' } }) : route.fallback());
  await panel.getByLabel('Novo ato', { exact: true }).fill('Conclusos');
  await panel.getByLabel('Setor de destino do novo ato').selectOption('s-gabinete');
  await panel.getByRole('button', { name: 'Adicionar ato' }).click();
  await expect(panel.getByRole('alert')).toContainText('O ato é "Conclusão"');
  await expect(panel.getByLabel('Novo ato', { exact: true })).toHaveValue('Conclusos');

  await panel.getByLabel('Setor inicial').selectOption('s-custodia');
  await expect(panel.getByLabel('Setor inicial')).toHaveValue('s-custodia');
  expect(calls.find((call) => call.key === 'PUT /process-sectors/entry')?.body).toEqual({ sectorId: 's-custodia' });
});
