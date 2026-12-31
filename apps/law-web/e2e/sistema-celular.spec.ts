import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

/** Telas do Sistema no celular: linguagem de quem administra a vara, sem código de evento, de permissão ou de rota. */
const reader = { role: 'administrator' as const, moduleEnabled: true, substitute: false, policies: {},
  permissions: ['work.read', 'process.read', 'profiles.read', 'profiles.manage', 'work.catalog.manage', 'unit.policies.manage'] };
const profile = (profileCode: string, displayName: string, permissions: string[]) => ({ profileCode, displayName, baseRole: profileCode, custom: false, status: 'active', permissions, memberCount: 1 });
const person = { subject: 'ana', displayName: 'Ana Clara Souza Lima', enabled: false, absent: false, productionUnits: 0, pendingTasks: 8, elapsedSinceLastDraw: null };
const table = (kind: string, active: number, items: number) => ({ kind, active, removed: 0, lastSuccessAt: '2026-12-25T19:00:00.000Z',
  lastRun: { status: 'ok', startedAt: '2026-12-25T19:00:00.000Z', finishedAt: '2026-12-25T19:00:05.000Z', items, deactivated: 0, version: '2026-04-09 14:49:21', error: null } });
const queue = (source: string, total: number) => ({ source, status: 'done', total });
const integrations = { consultations: { available: true, sources: ['datajud', 'djen'], counts: [queue('datajud', 15), queue('djen', 20)], failures: [], failed: [], oldestPendingAt: null,
  restrictedProcesses: 2, refresh: { enabled: true, maxAgeHours: 24, workerIntervalMs: 60_000 } }, tpu: { configured: true, tables: [table('class', 697, 849), table('subject', 4986, 5650), table('movement', 891, 976)] } };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: reader },
    'GET /unit/integrations': { status: 200, body: integrations },
    'GET /unit/production/distribution': { status: 200, body: { active: false, policyVersionId: null, countingStartsAt: null, pendingLimit: null, people: [person] } },
    'GET /authorization/profiles': { status: 200, body: [profile('server', 'Servidor', ['work.read']), profile('lead', 'Chefia', ['work.read', 'agenda.manage']), profile('judge', 'Magistrada', ['work.read'])] },
    'GET /authorization/members': { status: 200, body: [] },
    'GET /authorization/audit': { status: 200, body: [{ occurredAt: '2026-12-26T12:39:00.000Z', action: 'authorization.profile.permissions.updated', resourceId: 'server', actorSubject: 'USR-01SINTETICO',
      text: 'Ana Lima alterou as permissões de Servidor, que passou a ter 23 permissões.', eventData: {} }] },
  });
});

const fits = async (page: import('@playwright/test').Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(402);

test('Integrações só oferece nova tentativa quando há falha, e escreve datas e números em português', async ({ page }) => {
  await page.goto('/sistema/integracoes');
  await expect(page.getByText('4.986 em uso')).toBeVisible();
  await expect(page.getByText('849 itens ao todo · versão do CNJ de 09/04/2026')).toBeVisible();
  await expect(page.getByRole('button', { name: /Tentar de novo/ })).toHaveCount(0);
  await fits(page);
});

test('Distribuição diz como o sorteio funciona hoje, sem rota de API nem botão que não responde', async ({ page }) => {
  await page.goto('/sistema/distribuicao');
  await expect(page.getByText('O sorteio por produção ainda não está em uso')).toBeVisible();
  await expect(page.getByText('8 tarefas abertas')).toBeVisible();
  await expect(page.getByText('Ana Lima')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/POST|décimos|API/);
  await expect(page.getByRole('button', { name: 'Simular distribuição' })).toHaveCount(0);
  await fits(page);
});

test('Perfis conta as alterações em português e mostra um perfil por vez', async ({ page }) => {
  await page.goto('/sistema/perfis');
  await expect(page.getByText('Ana Lima alterou as permissões de Servidor')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/authorization|USR-/);
  const row = page.getByRole('row', { name: /Gerenciar feriados/ });
  await expect(row.getByRole('button')).toHaveCount(1);
  await expect(row.getByRole('button', { name: /para Servidor$/ })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Chefia', exact: true }).click();
  await expect(row.getByRole('button', { name: /para Chefia$/ })).toHaveAttribute('aria-pressed', 'true');
  await fits(page);
});

test('Painéis da ficha cabe na tela', async ({ page }) => {
  await page.goto('/sistema/paineis');
  await expect(page.getByRole('row').filter({ hasText: 'Dados' })).toContainText('Todos que abrem a ficha');
  await fits(page);
});
