import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// REI-894: o modelo visual conferido em todas as telas, nos dois temas e em quatro larguras.
const everything = [...authorization.permissions, 'work.create', 'process.read', 'process.create', 'work.catalog.manage', 'profiles.read', 'profiles.manage', 'audit.read',
  'agenda.manage', 'absences.manage', 'person.read', 'person.manage', 'process.catalog.manage', 'unit.policies.manage', 'work.assign', 'work.update'];
export const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, role: 'administrator', permissions: everything } },
  'GET /processes/summary': { status: 200, body: { total: 1300, withNews: 3, noSituation: 1, restricted: 2, recent: 12, situations: [{ label: 'Em andamento', value: 610 }, { label: 'Suspenso', value: 148 }], classes: [{ label: 'Ação Penal', value: 700 }], generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /people/summary': { status: 200, body: { total: 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /workspaces/space/audit/records': { status: 200, body: [] },
  'GET /authorization/profiles': { status: 200, body: [{ profileCode: 'server', displayName: 'Servidor', baseRole: 'server', custom: false, permissions: ['work.read'] }] },
  'GET /authorization/members': { status: 200, body: [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server', profileCode: 'server', profileName: 'Servidor', status: 'active', updatedAt: '2026-12-01T12:00:00.000Z' }] },
  'GET /unit/audit': { status: 200, body: { events: [], truncated: false, people: [], topics: [{ id: 'agenda', label: 'Agenda' }] } },
  'GET /me/notice-preferences': { status: 200, body: [] },
  'GET /me/notice-channels': { status: 200, body: ['email', 'telegram', 'whatsapp'].map((channel) => ({ channel, state: 'ready', recipient: null, lastFailure: null })) },
  'GET /agenda/events': { status: 200, body: [] }, 'GET /agenda/absences': { status: 200, body: [] }, 'GET /agenda/absent': { status: 200, body: [] },
};
const ROUTES = ['/', '/expedicoes', '/expedicoes/tarefas', '/expedicoes/listas', '/expedicoes/relatorios', '/expedicoes/configuracao/espacos', '/expedicoes/configuracao/hierarquia', '/expedicoes/configuracao/modelos', '/expedicoes/configuracao/atos', '/expedicoes/configuracao/listas', '/expedicoes/configuracao/numeracao',
  '/processos', '/processos/acervo', '/processos/novo', '/pessoas', '/pessoas/lista', '/sistema/agenda', '/sistema/assinatura', '/sistema/auditoria', '/sistema/notificacoes', '/sistema/paineis', '/sistema/perfis', '/sistema/setores', '/sistema/unidade', '/sistema/usuarios'];

async function open(page: Page, path: string, theme: 'light' | 'dark', width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

for (const path of ROUTES) {
  test(`${path} cabe em telas de 320 a 1920 px, sem rolagem horizontal da página`, async ({ page }) => {
    await open(page, path, 'light', 1920);
    for (const width of [1920, 1180, 768, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), `${width} px`).toBeLessThanOrEqual(width);
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`${path} tem texto legível sobre o vidro, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
      await installRgb(page);
      await open(page, path, theme, 1440, 1000);
      const poor = async () => (await worstContrast(page, page.locator('.app-column'), '.app-column')).filter(({ ratio }) => ratio < 4.5);
      await expect.poll(poor).toEqual([]);
    });
  }
}

test('não busca fonte, imagem nem estilo fora do próprio site', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => { if (['font', 'image', 'stylesheet', 'script'].includes(request.resourceType()) && !/^(http:\/\/127\.0\.0\.1:3400|data:|blob:)/.test(request.url())) outside.push(request.url()); });
  for (const path of ['/', '/expedicoes/tarefas', '/processos']) await open(page, path, 'dark', 1440);
  expect(outside).toEqual([]);
});

test('a busca reaberta logo depois de escolher um tema não abre vazia', async ({ page }) => {
  await open(page, '/expedicoes/tarefas', 'light', 1440);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('tema escuro');
  // Fechar e reabrir no mesmo instante: o aviso de fechamento da primeira vez ainda está a caminho.
  await page.evaluate(() => {
    const press = (key: string, ctrlKey: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
    press('Enter', false);
    press('k', true);
  });
  await expect(page.locator('html')).toHaveAttribute('data-law-theme', 'dark');
  await expect(page.getByRole('combobox')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('combobox')).toBeVisible();
});
