import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Etapa 5 (REI-777): o axe-core confere cada tela nas regras WCAG 2.2 A e AA, nos temas claro e escuro.
// Complementa o quality.spec.ts, que confere nomes, título, teclado e largura estreita.
const everything = [...authorization.permissions, 'work.create', 'process.read', 'process.create', 'work.catalog.manage',
  'profiles.read', 'profiles.manage', 'audit.read', 'agenda.manage', 'absences.manage', 'person.read', 'person.manage',
  'process.catalog.manage', 'unit.policies.manage', 'work.assign', 'work.update'];
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, role: 'administrator', permissions: everything } },
  'GET /workspaces/space/audit/records': { status: 200, body: [] },
  'GET /authorization/profiles': { status: 200, body: [{ profileCode: 'server', displayName: 'Servidor', baseRole: 'server', custom: false, permissions: ['work.read'] }] },
  'GET /authorization/members': { status: 200, body: [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server', profileCode: 'server', profileName: 'Servidor', status: 'active', updatedAt: '2026-12-01T12:00:00.000Z' }] },
  'GET /authorization/audit': { status: 200, body: [] },
  'GET /unit/audit': { status: 200, body: { events: [], truncated: false, people: [], topics: [{ id: 'agenda', label: 'Agenda' }] } },
  'GET /agenda/events': { status: 200, body: [] },
  'GET /agenda/absences': { status: 200, body: [] },
  'GET /agenda/absent': { status: 200, body: [] },
  'GET /me/notice-preferences': { status: 200, body: [] },
  'GET /me/notice-channels': { status: 200, body: ['email', 'telegram', 'whatsapp'].map((channel) => ({ channel, state: channel === 'email' ? 'no_contact' : 'not_configured', recipient: null, lastFailure: null })) },
  'GET /me/notice-contact': { status: 200, body: { available: true, email: null, pending: { address: 'ana@example.test', expiresAt: '2026-12-31T12:15:00.000Z', resendAt: '2026-12-31T12:01:00.000Z' } } },
};

const routes = [
  '/',
  '/expedicoes',
  '/expedicoes/tarefas',
  '/expedicoes/listas',
  '/expedicoes/relatorios',
  '/expedicoes/configuracao/espacos',
  '/expedicoes/configuracao/hierarquia',
  '/expedicoes/configuracao/modelos',
  '/expedicoes/configuracao/atos',
  '/expedicoes/configuracao/listas',
  '/expedicoes/configuracao/numeracao',
  '/processos',
  '/processos/acervo',
  '/processos/novo',
  '/pessoas',
  '/pessoas/lista',
  '/sistema/agenda',
  '/sistema/assinatura',
  '/sistema/auditoria',
  '/sistema/notificacoes',
  '/sistema/paineis',
  '/sistema/perfis',
  '/sistema/setores',
  '/sistema/unidade',
  '/sistema/usuarios',
  '/sistema/usuarios/cadastrar',
  '/sistema/usuarios/convidar',
];

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

type Violation = { id: string; impact: string | null; help: string; targets: string[] };

async function violations(page: Page): Promise<Violation[]> {
  const result = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return result.violations.map((item) => ({
    id: item.id,
    impact: item.impact ?? null,
    help: item.help,
    targets: item.nodes.slice(0, 5).map((node) => node.target.join(' ')),
  }));
}

for (const scheme of ['light', 'dark'] as const) {
  for (const route of routes) {
    test(`${route} (${scheme === 'light' ? 'claro' : 'escuro'}) passa no axe WCAG 2.2 AA`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      // Sem escolha salva o tema é claro (REI-888): o escuro precisa ser escolhido.
      await page.addInitScript((theme) => localStorage.setItem('fokus-law.theme', theme), scheme);
      await mockApi(page, replies);
      await page.goto(route);
      await expect(page.locator('html')).toHaveAttribute('data-law-theme', scheme);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await violations(page)).toEqual([]);
    });
  }
}

// REI-883: a varredura acima é com o menu expandido; aqui, com ele recolhido no trilho de ícones.
test.describe('menu recolhido', () => {
  // O menu lateral só existe em tela larga.
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  for (const scheme of ['light', 'dark'] as const) {
    for (const route of ['/', '/processos', '/expedicoes/tarefas']) {
      test(`${route} (${scheme === 'light' ? 'claro' : 'escuro'}, menu recolhido) passa no axe WCAG 2.2 AA`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.addInitScript((theme) => localStorage.setItem('fokus-law.theme', theme), scheme);
        await mockApi(page, replies);
        await page.goto(route);
        await page.getByRole('button', { name: 'Recolher menu' }).click();
        await expect(page.getByRole('button', { name: 'Expandir menu' })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-law-theme', scheme);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await violations(page)).toEqual([]);
      });
    }
  }
});
