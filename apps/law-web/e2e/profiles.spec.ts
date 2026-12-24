import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// One profile of each type over the same identified synthetic process. The permissions mirror the
// role defaults of the API; the server tests enforce them over the data.
const testProcess = '0000001-59.2026.8.05.0001';
const server = ['work.read', 'work.create', 'work.update', 'process.read', 'process.create'];
const lead = [...server, 'work.assign', 'work.confirm_assignment', 'work.catalog.manage', 'profiles.read', 'substitutes.manage', 'audit.read'];
const judge = [...lead, 'process.inclusions.manage'];
const administrator = [...lead, 'profiles.manage', 'unit.policies.manage'];
// REI-699: the rail lists the modules; the panel lists the pages of the current module.
const leadModules = ['Expedições', 'Processos', 'Sistema'];
const leadAreas = ['Painel', 'Tarefas e expedições', 'Quadro', 'Calendário', 'Relatórios', 'Modelos', 'Numeração', 'Espaços e etapas', 'Hierarquia de tipos', 'Atos', '+ Nova expedição'];

const profiles = [
  { role: 'judge', permissions: judge, modules: leadModules, areas: leadAreas, manual: true },
  { role: 'administrator', permissions: administrator, modules: leadModules, areas: leadAreas, manual: true },
  { role: 'lead', permissions: lead, modules: leadModules, areas: leadAreas, manual: true },
  // Sem profiles.read nem audit.read, Gestão do Sistema mostra só a Agenda (REI-716).
  { role: 'server', permissions: server, modules: ['Expedições', 'Processos', 'Sistema'], areas: ['Painel', 'Tarefas e expedições', 'Quadro', 'Calendário', 'Relatórios', '+ Nova expedição'], manual: false },
] as const;

const signedInAs = (role: string, permissions: readonly string[], moduleEnabled = true): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, role, permissions, moduleEnabled } },
  [`GET /processes/${testProcess}`]: { status: 200, body: { className: 'Ação sintética', subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
});

for (const profile of profiles) {
  test(`offers the ${profile.role} profile only its areas and actions`, async ({ page }) => {
    const calls = await mockApi(page, signedInAs(profile.role, profile.permissions));
    await page.goto('/tasks');
    const rail = page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: /^(Expedições|Processos|Pessoas|Sistema)$/ });
    await expect(rail).toHaveCount(profile.modules.length);
    for (const [index, name] of profile.modules.entries()) await expect(rail.nth(index)).toHaveAccessibleName(name);
    const navigation = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(navigation.locator('.module-panel__link, .module-panel__action')).toHaveText([...profile.areas]);

    await page.getByRole('button', { name: 'Nova', exact: true }).click();
    await page.getByRole('button', { name: 'Nova tarefa' }).click();
    const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
    await panel.getByLabel('Número do processo (CNJ)').fill(testProcess);
    await expect(panel.getByRole('region', { name: 'Dados do processo' })).toContainText('Réu Sintético');

    // Without the permission to assign, the unit members are not even requested.
    expect(calls.some((call) => call.key === 'GET /workspaces/space/members')).toBe(profile.manual);
    expect(calls.filter((call) => !call.key.startsWith('GET '))).toEqual([]);
  });
}

test('keeps the module out of the menu of who has no access to it', async ({ page }) => {
  const calls = await mockApi(page, signedInAs('lead', lead, false));
  await page.goto('/tasks');

  await expect(page.getByRole('heading', { name: 'Sem permissão para consultar tarefas' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: /Central|Gestão de Expedições|Regras|Auditoria/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Expedições', exact: true })).toHaveCount(0);
  expect(calls.some((call) => call.key.startsWith('GET /workspaces'))).toBe(false);
});
