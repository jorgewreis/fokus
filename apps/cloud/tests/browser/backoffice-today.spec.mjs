import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const permissions = ['audit.view_all', 'companies.manage', 'companies.view', 'dashboard.view', 'payments.view', 'reconciliation.view', 'refunds.request', 'security.manage', 'subscriptions.manage', 'users.view', 'vouchers.manage'].map((code) => `platform.${code}`);
const me = { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador', permissions };
const HOUR = 3_600_000;
const bahia = (date) => new Date(date - 3 * HOUR).toISOString().slice(0, 10);
/** Meio-dia na Bahia, tantos dias depois de hoje: o prazo não muda com a hora em que o teste roda. */
const noon = (days) => new Date(Date.parse(`${bahia(Date.now())}T15:00:00Z`) + days * 24 * HOUR).toISOString();
const endOfToday = () => new Date(Date.parse(`${bahia(Date.now())}T03:00:00Z`) + 24 * HOUR - 1000).toISOString();

const item = (area, kind, id, title, company, changes = {}) => ({ id, area, kind, title, note: null, amount: null, company, since: noon(-2), due_at: null, overdue: false, ...changes });
const comarca = { id: 'CMP_COMARCA', name: 'Comarca Modelo' };
const items = () => [
    item('cobranca', 'atraso', 'ASS_1', 'Suspensa por falta de pagamento', { id: 'CMP_DIAS', name: 'Dias e Prado Advocacia' }, { note: 'Em atraso', amount: 320, due_at: noon(-3), overdue: true }),
    item('law', 'unidade', 'LUN_2', 'Plano e módulos sem atualização no Law', comarca, { note: '2ª Vara Modelo', due_at: noon(-1), overdue: true }),
    item('acessos', 'recuperacao', '7', 'Recuperação do segundo fator', comarca, { note: 'Pessoa sem acesso à própria conta', due_at: endOfToday() }),
    item('cobranca', 'reembolso', 'RFD_1', 'Pedido de reembolso', { id: 'CMP_LIMA', name: 'Lima Consultoria' }, { note: 'Erro técnico de cobrança', amount: 160 }),
    item('acessos', 'chamado', '142', 'Chamado de suporte aberto', comarca, { note: 'Módulo Expedições não aparece no menu' }),
];
const today = (changes = {}) => ({
    metrics: { mrr: 18420, mrr_new: 1260, active_subscriptions: 46, new_subscriptions: 3, overdue: { amount: 640, count: 2 }, units: { linked: 11, total: 12, stopped: 1 } },
    decisions: { counts: { cobranca: 2, law: 1, acessos: 2 }, overdue: 2, items: items() },
    upcoming: { renewals: 5, vouchers: 2, company_invitations: 3, admin_invitations: 0 },
    services: [{ code: 'law', state: 'atencao' }, { code: 'mercado_pago', state: 'normal' }, { code: 'email', state: 'normal' }, { code: 'lead_uso', state: 'inativo' }, { code: 'rotinas', state: 'parado' }],
    ...changes,
});

/** Servidor sintético: entrega a página Hoje e deixa cada teste trocar a resposta. */
const open = async (page, path = 'painel', { width = 1440, colorScheme = 'light', admin = me, reply = today() } = {}) => {
    const state = { reply, asked: 0 };
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/dashboard', (route) => {
        state.asked += 1;
        return state.reply ? route.fulfill({ json: state.reply }) : route.fulfill({ status: 503, json: { message: 'Serviço indisponível.' } });
    });
    await page.goto(`/backoffice/${path}`);
    return state;
};
const panel = (page, name) => page.getByRole('region', { name, exact: true });
const rows = (page) => panel(page, 'Precisa de decisão').locator('tbody tr');
const cell = (page, index, label) => rows(page).nth(index).locator(`[data-label="${label}"]`);
const fact = (page, region, term) => panel(page, region).locator('dl > div').filter({ hasText: term }).locator('dd');

test('a página abre com o que espera decisão, do prazo mais curto ao mais longo', async ({ page }) => {
    await open(page, '');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hoje');
    await expect(page.locator('.backoffice-list-header p')).toHaveText('Cinco assuntos esperam uma decisão sua. Dois já passaram do prazo.');
    await expect(rows(page)).toHaveCount(5);
    await expect(cell(page, 0, 'Assunto')).toHaveText('Suspensa por falta de pagamentoR$ 320,00, em atraso');
    await expect(cell(page, 0, 'Empresa')).toHaveText('Dias e Prado Advocacia');
    await expect(cell(page, 1, 'Assunto')).toContainText('2ª Vara Modelo');
    expect(await rows(page).locator('[data-label="Prazo"]').allTextContents()).toEqual(['Vencido', 'Vencido', 'Vence hoje', 'Sem prazo', 'Sem prazo']);
});

test('os prazos futuros dizem quantos dias faltam', async ({ page }) => {
    const reply = today();
    reply.decisions = { counts: { cobranca: 3 }, overdue: 0, items: [[1, noon(-1)], [4, null], [9, new Date().toISOString()]].map(([days, since], index) => item('cobranca', 'atraso', `ASS_${index}`, 'Pagamento recusado', comarca, { due_at: noon(days), since })) };
    await open(page, 'painel', { reply });

    await expect(page.locator('.backoffice-list-header p')).toHaveText('Três assuntos esperam uma decisão sua. Nenhum passou do prazo.');
    expect(await rows(page).locator('[data-label="Prazo"]').allTextContents()).toEqual(['Vence amanhã', 'Em 4 dias', 'Em 9 dias']);
    await expect(cell(page, 1, 'Desde')).toHaveText('Sem registro');
    await expect(cell(page, 2, 'Desde')).toHaveText(/^Hoje, \d{2}:\d{2}$/);
});

test('cada assunto leva ao registro em que se resolve', async ({ page }) => {
    await open(page);

    const links = rows(page).getByRole('link');
    await expect(links).toHaveCount(5);
    expect(await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')))).toEqual([
        '/backoffice/empresa?id=CMP_DIAS&aba=contrato', '/backoffice/empresa?id=CMP_COMARCA&aba=unidades&unidade=LUN_2', '/backoffice/suporte', '/backoffice/reembolsos?id=RFD_1', '/backoffice/suporte?chamado=142',
    ]);
    await expect(links.nth(4)).toHaveAccessibleName('Atender chamado de Comarca Modelo');
    await links.nth(4).click();
    await expect(page).toHaveURL(/\/backoffice\/suporte\?chamado=142$/);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'team-support');
});

test('o filtro por área fica no endereço e resiste a recarregar', async ({ page }) => {
    await open(page);
    const filters = panel(page, 'Precisa de decisão').getByRole('group', { name: 'Área' });
    await expect(filters.getByRole('button')).toHaveText(['Tudo5', 'Cobrança2', 'Law1', 'Acessos2']);

    await filters.getByRole('button', { name: /^Law/ }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(page).toHaveURL(/\/backoffice\/painel\?area=law$/);
    await page.reload();
    await expect(filters.getByRole('button', { name: /^Law/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await filters.getByRole('button', { name: /^Tudo/ }).click();
    await expect(page).toHaveURL(/\/backoffice\/painel$/);
    await expect(rows(page)).toHaveCount(5);
});

test('pelo teclado, o filtro mostra o foco e responde à barra de espaço', async ({ page }) => {
    await open(page);

    const law = panel(page, 'Precisa de decisão').getByRole('button', { name: /^Law/ });
    await panel(page, 'Precisa de decisão').getByRole('button', { name: /^Tudo/ }).focus();
    for (let step = 0; step < 2; step += 1) await page.keyboard.press('Tab');
    await expect(law).toBeFocused();
    expect(await law.evaluate((element) => { const { outlineStyle, outlineWidth } = getComputedStyle(element); return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2; })).toBe(true);
    await page.keyboard.press('Space');
    await expect(law).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
});

test('uma área com mais itens do que a lista mostra leva à página dela', async ({ page }) => {
    const reply = today();
    reply.decisions.counts.cobranca = 34;
    await open(page, 'painel', { reply });
    const footer = panel(page, 'Precisa de decisão').locator('.backoffice-list-panel__footer');

    await expect(footer).toHaveText('2 de 34 em Cobrança. Ver a fila de cobrança');
    await expect(footer.getByRole('link')).toHaveAttribute('href', '/backoffice/cobranca');
    await page.getByRole('button', { name: /^Acessos/ }).click();
    await expect(footer).toHaveCount(0);
});

test('os números dizem o que mudou no mês, e os próximos dias levam às listas', async ({ page }) => {
    await open(page);

    const metrics = page.locator('.backoffice-metric');
    await expect(metrics.locator('dt')).toHaveText(['Receita recorrente', 'Assinaturas ativas', 'Em atraso', 'Unidades ligadas ao Law']);
    await expect(metrics.locator('dd strong')).toHaveText(['R$ 18.420,00', '46', 'R$ 640,00', '11']);
    await expect(metrics.locator('dd span')).toHaveText(['R$ 1.260,00 de assinaturas novas neste mês', '3 novas neste mês', '2 assinaturas', 'de 12 cadastradas; 1 parada']);
    await expect(fact(page, 'Vencem nos próximos 7 dias', 'Renovações de assinatura')).toHaveText('5');
    await expect(fact(page, 'Vencem nos próximos 7 dias', 'Convites de administradores sem aceite')).toHaveText('0');
    await expect(panel(page, 'Vencem nos próximos 7 dias').getByRole('link', { name: 'Vouchers que expiram' })).toHaveAttribute('href', '/backoffice/vouchers');
    await expect(fact(page, 'Situação dos serviços', 'Fokus Law')).toHaveText('Atenção');
    await expect(fact(page, 'Situação dos serviços', 'Rotinas agendadas')).toHaveText('Parado');
    await expect(panel(page, 'Situação dos serviços').getByRole('link', { name: 'Ver saúde' })).toHaveAttribute('href', '/backoffice/saude');
});

test('sem nada a decidir, a página diz isso; sem permissão, a parte some', async ({ page }) => {
    const quiet = today({ metrics: { mrr: 0, mrr_new: 0, active_subscriptions: 0, new_subscriptions: 0, overdue: { amount: 0, count: 0 }, units: { linked: 0, total: 0, stopped: 0 } } });
    quiet.decisions = { counts: { cobranca: 0, law: 0, acessos: 0 }, overdue: 0, items: [] };
    const state = await open(page, 'painel', { reply: quiet });
    await expect(page.locator('.backoffice-list-header p')).toHaveText('Nada espera uma decisão sua agora.');
    await expect(panel(page, 'Precisa de decisão')).toContainText('Nenhum assunto pendente.');
    await expect(page.locator('.backoffice-metric dd span')).toHaveText(['Nenhuma assinatura nova neste mês', 'Nenhuma nova neste mês', '0 assinaturas', 'Nenhuma cadastrada']);

    state.reply = today({ services: null, upcoming: { renewals: null, vouchers: null, company_invitations: null, admin_invitations: null } });
    state.reply.metrics = { ...state.reply.metrics, overdue: null, units: null };
    state.reply.decisions = { counts: {}, overdue: 0, items: [] };
    await page.reload();
    await expect(page.locator('.backoffice-metric')).toHaveCount(2);
    await expect(page.locator('.backoffice-list-header p')).toHaveText('Os números do dia.');
    await expect(page.locator('.today-page section')).toHaveCount(0);
});

test('com uma área só, o filtro não aparece, e quem não vê empresas abre a lista de assinaturas', async ({ page }) => {
    const reply = today();
    reply.decisions = { counts: { cobranca: 1 }, overdue: 1, items: items().slice(0, 1) };
    await open(page, 'painel', { reply, admin: { ...me, role: 'administrador_comercial', permissions: ['platform.dashboard.view', 'platform.subscriptions.manage'] } });

    await expect(page.locator('.backoffice-list-header p')).toHaveText('Um assunto espera uma decisão sua. Já passou do prazo.');
    await expect(page.getByRole('group', { name: 'Área' })).toHaveCount(0);
    await expect(rows(page).getByRole('link')).toHaveAttribute('href', '/backoffice/assinaturas?q=Dias%20e%20Prado%20Advocacia');
});

test('a falha ao carregar oferece tentar de novo', async ({ page }) => {
    const state = await open(page, 'painel', { reply: null });
    await expect(page.getByRole('alert')).toHaveText('Serviço indisponível.');

    state.reply = today();
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(rows(page)).toHaveCount(5);
    expect(state.asked).toBe(2);
});

for (const [width, colorScheme] of [[1440, 'light'], [1280, 'dark'], [768, 'light'], [360, 'dark'], [320, 'light']]) {
    test(`a página cabe em ${width} px no tema ${colorScheme} e passa na verificação de acessibilidade`, async ({ page }) => {
        await open(page, 'painel', { width, colorScheme });
        await expect(rows(page)).toHaveCount(5);

        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        const { violations } = await new AxeBuilder({ page }).include('.today-page').analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))])).toEqual([]);
        await rows(page).first().getByRole('link').focus();
        await page.keyboard.press('Tab');
        await expect(rows(page).nth(1).getByRole('link')).toBeFocused();
        expect(await rows(page).nth(1).getByRole('link').evaluate((link) => getComputedStyle(link).outlineWidth)).toBe('3px');
    });
}
