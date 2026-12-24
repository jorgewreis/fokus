import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const admin = { id: 'PAD_FICHA', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.companies.view', 'platform.companies.manage', 'platform.subscriptions.manage'] };
const at = (minutes) => new Date(Date.parse('2026-12-24T14:15:00Z') - minutes * 60_000).toISOString();
const delivery = (id, minutes, status = 'aceito', reason = null, http_status = 200, kind = 'resumo') => ({ id, kind, status, reason, http_status, attempted_at: at(minutes) });
const modules = (late) => ['Gestão de Processos', 'Gestão de Contatos', 'Gestão de Expedições'].map((name, index) => ({ code: `m${index}`, name, status: 'active', state: late && index === 2 ? 'aguardando' : 'recebido' }));
const outdated = { id: 'LUN-2', name: '2ª Vara Modelo', status: 'ativo', time_zone: 'America/Bahia', state: 'desatualizada', people: 15, pending_people: 1, last_accepted_at: at(1040), modules: modules(true), deliveries: [delivery('d1', 0, 'falhou', 'sem_resposta', null), delivery('d2', 15, 'falhou', 'recusado', 503), delivery('d3', 1040)] };
const updated = { ...outdated, state: 'atualizada', pending_people: 0, last_accepted_at: at(-1), modules: modules(false), deliveries: [delivery('d0', -1), ...outdated.deliveries] };
const record = () => ({
    company: { id: 'COM-1', legal_name: 'Comarca Modelo', status: 'ativa', created_at: '2026-04-10T12:00:00Z', document_type: 'cnpj', document_masked: '**.***.***/****-95', admin: { name: 'Administração Modelo', email_masked: 'a***@example.test' } },
    people: 41,
    subscriptions: [{ id: 'ASS-1', product_code: 'law', product_name: 'Fokus Law', plan_name: 'Law Institucional', status: 'ativa', billing_cycle: 'monthly', monthly_amount: 2400, current_period_ends_at: '2027-01-04T03:00:00Z' }],
    activity: [{ id: 'PAG-1', type: 'pagamento', status: 'aprovado', amount: 2400, at: '2026-12-04T13:00:00Z' }, { id: 'CHG-1', type: 'upgrade', status: 'aplicada', amount: null, at: '2026-12-01T13:00:00Z' }],
    law: {
        enabled: true,
        contract: { plan_code: 'institucional', plan_name: 'Law Institucional', status: 'active', started_on: '2026-12-04', valid_until: '2027-01-03', grace_until: null, modules: modules(true) },
        units: [
            { ...outdated, id: 'LUN-1', name: '1ª Vara Modelo', state: 'atualizada', people: 18, pending_people: 0, last_accepted_at: at(0), modules: modules(false), deliveries: [delivery('e1', 0)] },
            outdated,
            { ...outdated, id: 'LUN-3', name: 'Secretaria Unificada', state: 'sem_vinculo', people: 8, pending_people: 0, last_accepted_at: null, modules: [], deliveries: [] },
        ],
    },
    can_resend: true,
});

const open = async (page, { payload = record(), path = '/backoffice/empresa?id=COM-1', width = 1440 } = {}) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/companies/COM-1/record', (route) => typeof payload === 'function' ? payload(route) : route.fulfill({ json: payload }));
    await page.goto(path);
};

test('o nome na lista abre a ficha e o botão voltar retorna à lista', async ({ page }) => {
    await page.route('**/api/backoffice/companies?**', (route) => route.fulfill({ json: { data: [{ id: 'COM-1', legal_name: 'Comarca Modelo', document_type: 'cnpj', document_number: '12345678000195', status: 'ativa', active_subscriptions: 1 }], meta: { total: 1, current_page: 1, last_page: 1 }, summary: {} } }));
    await open(page, { path: '/backoffice/empresas' });
    await page.getByRole('link', { name: 'Comarca Modelo' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Comarca Modelo' })).toBeVisible();
    await expect(page).toHaveURL(/\/backoffice\/empresa\?id=COM-1$/);
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Empresas' })).toBeVisible();
});

test('o resumo mostra o contrato e leva à unidade com problema', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('R$ 2.400,00').first()).toBeVisible();
    await expect(page.getByText('03/01/2027')).toBeVisible();
    await page.getByRole('button', { name: 'Ver unidade' }).click();
    await expect(page.getByRole('tab', { name: 'Unidades' })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/aba=unidades/);
    await expect(page.getByRole('heading', { name: 'Módulos da 2ª Vara Modelo' })).toBeVisible();
    await expect(page.getByText('O Law não respondeu')).toBeVisible();
    await expect(page.getByText('O Law recusou o envio (503)')).toBeVisible();
});

test('reenviar atualiza a unidade uma única vez e avisa o resultado', async ({ page }) => {
    let requests = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades' });
    await page.route('**/law-units/LUN-2/resend', async (route) => { requests++; await gate; await route.fulfill({ json: { accepted: true, unit: updated } }); });
    const button = page.getByRole('button', { name: 'Reenviar 2ª Vara Modelo' });
    await button.click();
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await button.click({ force: true });
    release();
    await expect(page.getByRole('status').filter({ hasText: 'O Law recebeu os dados da 2ª Vara Modelo.' })).toBeVisible();
    await expect(page.getByText('Desatualizada')).toHaveCount(0);
    await expect(button).toBeFocused();
    expect(requests).toBe(1);
});

test('falha no reenvio mantém a unidade desatualizada e explica', async ({ page }) => {
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades' });
    await page.route('**/law-units/LUN-2/resend', (route) => route.fulfill({ json: { accepted: false, unit: outdated } }));
    await page.getByRole('button', { name: 'Reenviar 2ª Vara Modelo' }).click();
    await expect(page.getByRole('alert')).toContainText('O Law não confirmou todos os dados da 2ª Vara Modelo');
    await expect(page.getByText('Desatualizada')).toBeVisible();
});

test('quem só consulta não vê o botão de reenviar', async ({ page }) => {
    await open(page, { payload: { ...record(), can_resend: false }, path: '/backoffice/empresa?id=COM-1&aba=unidades' });
    await expect(page.getByText('Desatualizada')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Reenviar/ })).toHaveCount(0);
});

test('erro ao carregar oferece nova tentativa, e empresa sem Law tem estado próprio', async ({ page }) => {
    let requests = 0;
    const empty = { ...record(), subscriptions: [], activity: [], law: { enabled: true, contract: null, units: [] } };
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades', payload: (route) => ++requests === 1 ? route.fulfill({ status: 500, json: { message: 'Falha sintética' } }) : route.fulfill({ json: empty }) });
    await expect(page.getByRole('alert')).toContainText('Falha sintética');
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByText('Esta empresa ainda não tem unidades do Fokus Law.')).toBeVisible();
});

test('endereço sem empresa explica o que fazer', async ({ page }) => {
    await open(page, { path: '/backoffice/empresa' });
    await expect(page.getByRole('alert')).toContainText('Abra a ficha pela lista de empresas');
});

for (const [width, theme] of [[1440, 'light'], [375, 'light'], [1440, 'dark']]) {
    test(`ficha acessível e sem rolagem lateral em ${width}px, tema ${theme}`, async ({ page }) => {
        await open(page, { width });
        for (const tab of ['Resumo', 'Unidades']) {
            await page.getByRole('tab', { name: tab }).click();
            await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
            await expect(page.getByRole('tabpanel')).toBeVisible();
            // Os painéis são contêineres de consulta: sem largura definida, encolhem até quase zero.
            const gap = await page.evaluate(() => { const box = (selector) => document.querySelector(selector).getBoundingClientRect().width; return box('.backoffice-list-header') - box('#company-record-panel'); });
            expect(Math.abs(gap)).toBeLessThanOrEqual(1);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
            // A aba troca de cor em 0,2 s: no meio da transição o texto e o fundo se cruzam e o axe mediria cores de passagem.
            await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => {}))));
            const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
            expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([]);
            if (process.env.FICHA_CAPTURAS) await page.screenshot({ path: `${process.env.FICHA_CAPTURAS}/${tab}-${width}-${theme}.png`, fullPage: true });
        }
    });
}

test('as setas trocam de aba', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: 'Resumo' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Unidades' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Unidades' })).toHaveAttribute('aria-selected', 'true');
});
