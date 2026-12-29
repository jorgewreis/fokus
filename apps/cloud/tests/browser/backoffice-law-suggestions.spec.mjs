import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const me = { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador', permissions: ['platform.audit.view_all', 'platform.companies.view', 'platform.suggestions.manage'] };
const comarca = { id: 'CMP_COMARCA', name: 'Comarca Modelo' };
const suggestion = (id, title, changes = {}) => ({
    id, code: `SG-000${id}`, kind: 'melhoria', module: 'expedicoes', status: 'recebida', votes: 1, original: { title, text: 'A Maria da 1ª Vara precisa ver a pauta de uma semana inteira.' },
    public_title: null, public_text: null, published: false, reply: null, tracker_url: null, merged_into: null, author: 'Bia Lima', unit: '1ª Vara', company: comarca, page_path: null, app_version: null,
    created_at: '2026-12-29T12:00:00+00:00', status_at: '2026-12-29T12:00:00+00:00', handled_by: null, ...changes,
});
const items = () => [
    suggestion(2, 'A busca não abre', { kind: 'problema', page_path: '/processos', app_version: '1.42.0' }),
    suggestion(1, 'Pauta por semana', { votes: 4, status: 'planejada', published: true, public_title: 'Pauta por semana', public_text: 'Mostrar a pauta de uma semana inteira.' }),
];
const page1 = (data, extra) => ({ data, meta: { current_page: 1, per_page: 20, total: data.length, last_page: 1 }, ...extra });
const beta = () => page1([{ id: 1, rating: 'pode_melhorar', comment: 'A pauta podia abrir mais rápido.', author: 'Bia Lima', company: comarca, created_at: '2026-12-29T12:00:00+00:00' }], {
    participants: [{ id: 7, company: comarca, starts_on: '2026-12-29', ends_on: '2027-03-29', state: 'ativo' }], companies: [comarca, { id: 'CMP_OUTRA', name: 'Outra Comarca' }],
});

const open = async (page, { width = 1440, colorScheme = 'light', admin = me, route: address = 'sugestoes-do-law', replies = {} } = {}) => {
    const state = { asked: [], sent: [] };
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/**', (route) => {
        const url = new URL(route.request().url());
        const key = `${route.request().method()} ${url.pathname.replace('/api/backoffice', '')}`;
        state[key.startsWith('GET') ? 'asked' : 'sent'].push(key.startsWith('GET') ? `${key}${url.search}` : [key, route.request().postDataJSON()]);
        const reply = replies[key] ?? {
            'GET /auth/me': { admin }, 'GET /law-suggestions': page1(items(), { counts: { recebida: 1, planejada: 1 } }), 'GET /law-suggestions/beta': beta(),
            'GET /law-suggestions/1': { suggestion: items()[1] }, 'GET /law-suggestions/2': { suggestion: items()[0] },
            'POST /law-suggestions/1/decide': { suggestion: items()[1] }, 'POST /law-suggestions/2/decide': { suggestion: items()[0] }, 'POST /law-suggestions/2/merge': { suggestion: items()[0] },
            'POST /law-suggestions/beta': { message: 'Empresa incluída no beta.' }, 'POST /law-suggestions/beta/7/end': { message: 'Participação encerrada.' },
        }[key];
        if (typeof reply === 'function') return reply(route);
        return reply ? route.fulfill({ json: reply }) : route.fallback();
    });
    await page.goto(`/backoffice/${address}`);
    return state;
};
const row = (page, name) => page.getByRole('row').filter({ hasText: name });
const answer = (page, name) => page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click();

test('a lista abre no que espera análise e a busca vale para todas as situações', async ({ page }) => {
    const { asked } = await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sugestões do Law');
    await expect(row(page, 'A busca não abre')).toContainText('Problema');
    await expect(row(page, 'Pauta por semana')).toContainText('Visível a todos');
    expect(asked).toContain('GET /law-suggestions?status=recebida&page=1');
    await page.getByRole('searchbox').fill('pauta');
    await page.getByRole('searchbox').press('Enter');
    await expect.poll(() => asked).toContain('GET /law-suggestions?search=pauta&page=1');
});

test('mostrar a todos pede conferência e envia o texto da equipe', async ({ page }) => {
    const { sent } = await open(page);
    await page.getByRole('button', { name: 'SG-0002' }).click();
    await expect(page.locator('#suggestion-title')).toBeFocused();
    const form = page.getByRole('form', { name: 'Avaliar SG-0002' });
    await expect(form.getByLabel('Texto público')).toHaveValue('A Maria da 1ª Vara precisa ver a pauta de uma semana inteira.');
    await form.getByLabel('Situação').selectOption('Em análise');
    await form.getByLabel('Título público').fill('Busca de processos');
    await form.getByLabel('Texto público').fill('A busca de processos não abre no celular.');
    await form.getByLabel('Mostrar a todas as unidades, sem o nome do autor').check();
    await form.getByRole('button', { name: 'Salvar avaliação' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Confira se não citam pessoa, unidade ou processo.');
    await answer(page, 'Mostrar a todos');
    await expect(page.getByRole('status').filter({ hasText: 'Sugestão salva.' })).toBeVisible();
    expect(sent).toEqual([['POST /law-suggestions/2/decide', { status: 'em_analise', published: true, public_title: 'Busca de processos', public_text: 'A busca de processos não abre no celular.', reply: null, tracker_url: null }]]);
});

test('rejeitar exige o motivo', async ({ page }) => {
    const { sent } = await open(page);
    await page.getByRole('button', { name: 'SG-0002' }).click();
    const form = page.getByRole('form', { name: 'Avaliar SG-0002' });
    await form.getByLabel('Situação').selectOption('Rejeitada');
    await form.getByRole('button', { name: 'Salvar avaliação' }).click();
    await expect(form.getByLabel('Motivo da rejeição')).toBeFocused();
    expect(sent).toEqual([]);
    await form.getByLabel('Motivo da rejeição').fill('O tribunal não oferece esse dado.');
    await form.getByRole('button', { name: 'Salvar avaliação' }).click();
    await expect.poll(() => sent.length).toBe(1);
});

test('unir manda o código da principal, e a recusa do servidor aparece', async ({ page }) => {
    const { sent } = await open(page, { replies: { 'POST /law-suggestions/2/merge': (route) => route.fulfill({ status: 409, json: { message: 'SG-0001 também é repetida.' } }) } });
    await page.getByRole('button', { name: 'SG-0002' }).click();
    await page.getByRole('button', { name: 'Unir a outra igual' }).click();
    await page.getByLabel('Código da sugestão principal').fill('SG-0001');
    await page.getByRole('button', { name: 'Unir', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('SG-0001 também é repetida.');
    expect(sent).toEqual([['POST /law-suggestions/2/merge', { into: 'SG-0001' }]]);
});

test('o beta inclui empresa, mostra opiniões e encerra com confirmação', async ({ page }) => {
    const { sent } = await open(page, { route: 'beta-do-law' });
    await expect(page.getByRole('listitem').filter({ hasText: 'A pauta podia abrir mais rápido.' })).toContainText('Pode melhorar');
    await page.getByRole('button', { name: 'Incluir empresa' }).click();
    await page.getByRole('form', { name: 'Incluir empresa no beta' }).getByRole('combobox').selectOption('Outra Comarca');
    await page.getByLabel('Início').fill('2027-01-04');
    await page.getByLabel('Fim do período gratuito').fill('2027-04-04');
    await page.getByRole('button', { name: 'Incluir', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Empresa incluída no beta.' })).toBeVisible();
    await page.getByRole('button', { name: 'Encerrar a participação de Comarca Modelo' }).click();
    await answer(page, 'Encerrar participação');
    await expect(page.getByRole('status').filter({ hasText: 'Participação encerrada.' })).toBeVisible();
    expect(sent.map(([key]) => key)).toEqual(['POST /law-suggestions/beta', 'POST /law-suggestions/beta/7/end']);
    expect(sent[0][1]).toEqual({ company_id: 'CMP_OUTRA', starts_on: '2027-01-04', ends_on: '2027-04-04' });
});

test('sem a permissão, as páginas não abrem nem aparecem no menu', async ({ page }) => {
    const { asked } = await open(page, { admin: { ...me, permissions: ['platform.audit.view_all'] } });
    await expect(page.locator('#page-content')).not.toContainText('Sugestões do Law');
    await expect(page.locator('[data-sidebar-item="law-suggestions"]')).toHaveCount(0);
    expect(asked.filter((call) => call.includes('law-suggestions'))).toEqual([]);
});

for (const [width, colorScheme] of [[1440, 'dark'], [768, 'light'], [360, 'dark'], [360, 'light']]) {
    test(`sugestões e beta: acessíveis e sem rolagem lateral em ${width}px, tema ${colorScheme}`, async ({ page }) => {
        for (const [address, action] of [['sugestoes-do-law', 'SG-0002'], ['beta-do-law', 'Incluir empresa']]) {
            await open(page, { width, colorScheme, route: address });
            await page.getByRole('button', { name: action }).click();
            await expect(page.locator('#page-content form.team-form').first()).toBeVisible();
            const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
            expect(violations.map(({ id, nodes }) => [address, id, nodes.map(({ target }) => target.join(' '))])).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        }
    });
}
