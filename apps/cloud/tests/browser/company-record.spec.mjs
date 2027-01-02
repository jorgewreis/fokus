import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const admin = { id: 'PAD_FICHA', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.companies.view', 'platform.companies.manage', 'platform.subscriptions.manage', 'platform.payments.view', 'platform.users.view', 'platform.audit.view_commercial'] };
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

const meta = (total, last_page = 1, current_page = 1) => ({ total, last_page, current_page, per_page: 20 });
const contract = {
    ...record().subscriptions[0], monthly_amount: 2160, base_monthly_amount: 2400, current_period_starts_at: '2026-12-04T03:00:00Z', cancel_at: null,
    items: [{ id: 'ITM-1', name: 'Gestão de Processos', quantity: 1, unit_price: 1200 }, { id: 'ITM-2', name: 'Gestão de Contatos', quantity: 2, unit_price: 480 }],
    history: [{ id: 'CHG-1', type: 'upgrade', status: 'aplicada', reason: 'Inclusão de módulo', effective_at: '2026-12-01T13:00:00Z', created_at: '2026-12-01T13:00:00Z' }],
};
const payments = [
    { id: 'PAG-2', status: 'aguardando_pagamento', amount: 2160, currency: 'BRL', created_at: '2026-12-20T13:00:00Z', paid_at: null, billing_period_starts_at: '2027-01-04T03:00:00Z', billing_period_ends_at: '2027-02-04T03:00:00Z' },
    { id: 'PAG-1', status: 'aprovado', amount: 2400, currency: 'BRL', created_at: '2026-12-04T13:00:00Z', paid_at: '2026-12-04T13:05:00Z', billing_period_starts_at: '2026-12-04T03:00:00Z', billing_period_ends_at: '2027-01-04T03:00:00Z' },
];
const people = [
    { id: 'VNC-1', name: 'Servidora Modelo', email: 'servidora@example.test', role: 'Usuário', status: 'ativo', invitation_expires_at: null, units: [{ id: 'LUN-1', name: '1ª Vara Modelo', role: 'Servidor', status: 'ativo', valid_until: null, delivery: 'aceito' }, { id: 'LUN-2', name: '2ª Vara Modelo', role: 'Estagiário', status: 'ativo', valid_until: '2027-03-31', delivery: 'falhou' }] },
    { id: 'VNC-2', name: 'Pessoa Convidada', email: 'convidada@example.test', role: 'Gestor', status: 'pendente', invitation_expires_at: '2099-12-25T13:00:00Z', units: [] },
];
const auditEvents = [
    { id: 'EVT-1', action: 'backoffice.company_updated', actor_type: 'admin', actor_name: 'Equipe Modelo', created_at: at(30) },
    { id: 'EVT-2', action: 'billing.payment_status_updated', actor_type: 'gateway', actor_name: null, created_at: at(60) },
];

const credits = { state: 'normal', balance: 88, granted: 100, max_courtesy: 1000, grants: [{ id: 'LMC-1', amount: 100, reason: 'Período beta', created_by: 'Equipe Modelo', created_at: at(60), delivered: true }], sales: null };

const open = async (page, { payload = record(), path = '/backoffice/empresa?id=COM-1', width = 1440, permissions = admin.permissions } = {}) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: { ...admin, permissions } } }));
    await page.route('**/api/backoffice/subscriptions/ASS-1', (route) => route.fulfill({ json: contract }));
    await page.route('**/api/backoffice/payments?**', (route) => route.fulfill({ json: { data: payments, meta: meta(2) } }));
    await page.route('**/api/backoffice/companies/COM-1/people?**', (route) => route.fulfill({ json: { data: people, meta: meta(2) } }));
    await page.route('**/api/backoffice/companies/COM-1/audit?**', (route) => route.fulfill({ json: { data: auditEvents, meta: meta(2) } }));
    await page.route('**/message-credits', (route) => route.fulfill({ json: credits }));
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

test('o resumo mostra os chamados abertos e leva a eles', async ({ page }) => {
    const support = { open: 6, tickets: [{ id: 142, code: 'CH-0142', subject: 'Expedições não aparece no menu', unit: '2ª Vara Modelo', opened_at: at(60) }] };
    const ticket = { id: 142, code: 'CH-0142', subject: 'Expedições não aparece no menu', status: 'aberto', opened_at: at(60), resolved_at: null, company: { id: 'COM-1', name: 'Comarca Modelo' }, unit: { id: 'LUN-2', name: '2ª Vara Modelo', linked: true }, details: null, resolution: null, opened_by: 'Equipe Modelo', resolved_by: null };
    await page.route('**/api/backoffice/support/tickets/142', (route) => route.fulfill({ json: { ticket, history: [] } }));
    await open(page, { payload: { ...record(), support } });
    const panel = page.getByRole('region', { name: 'Chamados', exact: true });
    await expect(panel).toContainText('6 abertos');
    await expect(panel).toContainText('Expedições não aparece no menu');
    await expect(panel.getByRole('link', { name: 'Abrir chamado' })).toHaveAttribute('href', '/backoffice/suporte?empresa=COM-1');
    await panel.getByRole('link', { name: 'CH-0142' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Suporte' })).toBeVisible();
    await expect(page).toHaveURL(/suporte\?chamado=142$/);
    await expect(page.getByRole('region', { name: /CH-0142/ })).toContainText('2ª Vara Modelo');
});

test('quem não atende empresas não vê os chamados no resumo', async ({ page }) => {
    await open(page, { payload: { ...record(), support: null } });
    await expect(page.getByRole('region', { name: 'Cadastro', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Chamados', exact: true })).toHaveCount(0);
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

const supported = (support) => ({ ...record(), support: { open: 1, tickets: [], by_unit: { 'LUN-1': 142 }, law_account: true, ...support } });
test('abrir no Law aproveita o chamado aberto da unidade ou leva a abrir um', async ({ page }) => {
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades&unidade=LUN-1', payload: supported() });
    const modules = page.getByRole('region', { name: 'Módulos da 1ª Vara Modelo' });
    await expect(modules.getByRole('link', { name: 'Abrir no Law' })).toHaveAttribute('href', '/backoffice/suporte?chamado=142&entrar=1');
    await page.getByRole('button', { name: '2ª Vara Modelo', exact: true }).click();
    await expect(page).toHaveURL(/aba=unidades&unidade=LUN-2$/);
    await expect(page.getByRole('link', { name: 'Abrir no Law' })).toHaveAttribute('href', '/backoffice/suporte?empresa=COM-1&unidade=LUN-2&entrar=1');
    await page.getByRole('tab', { name: 'Contrato' }).click();
    await expect(page).toHaveURL(/id=COM-1&aba=contrato$/);
});

test('abrir no Law só aparece para quem pode entrar, e diz o que falta', async ({ page }) => {
    const path = '/backoffice/empresa?id=COM-1&aba=unidades';
    await open(page, { path, payload: supported({ law_account: false }) });
    await expect(page.getByText('Para abrir a unidade no Law, vincule a sua conta de suporte em Administradores.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir no Law' })).toHaveCount(0);
    for (const payload of [supported({ law_account: null }), { ...record(), support: null }]) {
        await open(page, { path, payload });
        await expect(page.getByRole('heading', { name: 'Módulos da 2ª Vara Modelo' })).toBeVisible();
        await expect(page.getByText('Abrir no Law')).toHaveCount(0);
        await expect(page.getByText('Para abrir a unidade no Law')).toHaveCount(0);
    }
    // Empresa que não recebe chamado novo: só entra quem já tem um aberto para a unidade.
    const suspended = supported();
    suspended.company.status = 'suspensa';
    await open(page, { path, payload: suspended });
    await expect(page.getByRole('heading', { name: 'Módulos da 2ª Vara Modelo' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir no Law' })).toHaveCount(0);
    await page.getByRole('button', { name: '1ª Vara Modelo', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Abrir no Law' })).toBeVisible();
});

const freeUnits = {
    state: 'normal', linked: 2,
    units: [
        { id: 'comarca-modelo/vara-3', name: '3ª Vara Modelo', organization: 'Comarca Modelo', people: 0 },
        { id: 'comarca-modelo/vara-4', name: '4ª Vara Modelo', organization: 'Comarca Modelo', people: 18 },
        { id: 'comarca-nova/vara-1', name: 'Vara Nova', organization: 'Comarca Nova', people: 1 },
    ],
};
const openLink = async (page, answer, options = {}) => {
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades', ...options });
    await page.route('**/law-units/LUN-3/link', answer);
    await page.getByRole('button', { name: 'Secretaria Unificada' }).click();
    return page.getByRole('region', { name: 'Ligar Secretaria Unificada ao Law' });
};

test('ligar uma unidade ao Law pede confirmação e mostra a unidade ligada', async ({ page }) => {
    const sent = [];
    const panel = await openLink(page, async (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: freeUnits });
        sent.push(route.request().postDataJSON());
        return route.fulfill({ json: { accepted: true, unit: { ...updated, id: 'LUN-3', name: 'Secretaria Unificada', people: 8 } } });
    });
    const select = panel.getByLabel('Unidade no Fokus Law');
    await expect(select.locator('optgroup')).toHaveCount(2);
    await select.selectOption('comarca-modelo/vara-4');
    await expect(panel.getByText('Organização: Comarca Modelo. 18 pessoas já têm acesso a esta unidade no Law.')).toBeVisible();
    await panel.getByRole('button', { name: 'Ligar ao Law' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('4ª Vara Modelo (Comarca Modelo)');
    await expect(dialog).toContainText('8 pessoas desta unidade recebem acesso a ela');
    await expect(dialog).toContainText('No Law, 18 pessoas já usam esta unidade: confirme que é a mesma.');
    await expect(dialog).toContainText('não pode ser desfeita por esta tela');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(sent).toEqual([]);
    await panel.getByRole('button', { name: 'Ligar ao Law' }).click();
    await dialog.getByRole('button', { name: 'Ligar unidade' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Secretaria Unificada foi ligada à unidade 4ª Vara Modelo (Comarca Modelo) do Law' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Módulos da Secretaria Unificada' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Reenviar Secretaria Unificada' })).toBeVisible();
    expect(sent).toEqual([{ law_unit: 'comarca-modelo/vara-4' }]);
});

test('recusa ao ligar mostra o motivo e atualiza as unidades livres', async ({ page }) => {
    let asked = 0;
    const panel = await openLink(page, (route) => {
        if (route.request().method() === 'POST') return route.fulfill({ status: 409, json: { message: 'Esta unidade do Law já está ligada a outra unidade do Cloud.' } });
        return route.fulfill({ json: ++asked === 1 ? freeUnits : { ...freeUnits, units: freeUnits.units.slice(1) } });
    });
    await panel.getByLabel('Unidade no Fokus Law').selectOption('comarca-modelo/vara-3');
    await panel.getByRole('button', { name: 'Ligar ao Law' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Ligar unidade' }).click();
    await expect(page.getByRole('alert')).toContainText('já está ligada a outra unidade do Cloud');
    await expect(panel.locator('option', { hasText: '3ª Vara Modelo' })).toHaveCount(0);
    await expect(panel.getByLabel('Unidade no Fokus Law')).toHaveValue('');
});

test('sem confirmação do servidor, a tela pede para conferir antes de repetir', async ({ page }) => {
    const panel = await openLink(page, (route) => route.request().method() === 'GET' ? route.fulfill({ json: freeUnits }) : route.fulfill({ status: 500, json: { message: 'Falha sintética' } }));
    await panel.getByLabel('Unidade no Fokus Law').selectOption('comarca-modelo/vara-3');
    await panel.getByRole('button', { name: 'Ligar ao Law' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Ligar unidade' }).click();
    await expect(page.getByRole('alert')).toContainText('Não houve confirmação do servidor. Recarregue a ficha');
});

for (const [name, answer, text] of [
    ['sem unidade livre', { state: 'normal', linked: 2, units: [] }, 'Todas as unidades do Law já estão ligadas'],
    ['Law sem unidades', { state: 'normal', linked: 0, units: [] }, 'O Law ainda não tem unidades ativas'],
    ['Law fora do ar', { state: 'sem_resposta', linked: 0, units: [] }, 'O Law não respondeu'],
    ['Law que recusa a consulta', { state: 'recusado', linked: 0, units: [] }, 'O Law recusou a consulta'],
]) {
    test(`ligar ao Law com ${name} explica o que fazer`, async ({ page }) => {
        const panel = await openLink(page, (route) => route.fulfill({ json: answer }));
        await expect(panel).toContainText(text);
        await expect(panel.getByRole('button', { name: 'Ligar ao Law' })).toHaveCount(0);
        await expect(panel.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(answer.state === 'normal' ? 0 : 1);
    });
}

test('quem só consulta e unidade inativa não oferecem a ligação', async ({ page }) => {
    let asked = 0;
    const answer = (route) => { asked++; return route.fulfill({ json: freeUnits }); };
    await openLink(page, answer, { payload: { ...record(), can_resend: false } });
    await expect(page.getByText('ainda não foi ligada a uma unidade do Law')).toBeVisible();
    const inactive = record();
    inactive.law.units = inactive.law.units.map((unit) => unit.id === 'LUN-3' ? { ...unit, status: 'inativo' } : unit);
    await openLink(page, answer, { payload: inactive });
    await expect(page.getByText('Reative a unidade para ligá-la.')).toBeVisible();
    expect(asked).toBe(0);
});

for (const [width, theme] of [[1280, 'dark'], [360, 'light']]) {
    test(`ligação acessível e sem rolagem lateral em ${width}px, tema ${theme}`, async ({ page }) => {
        const panel = await openLink(page, (route) => route.fulfill({ json: freeUnits }), { width });
        await panel.getByLabel('Unidade no Fokus Law').selectOption('comarca-modelo/vara-4');
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
        await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => {}))));
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([]);
    });
}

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
        for (const [tab, ready] of [['Resumo', 'O que aconteceu'], ['Unidades', 'Unidades no Fokus Law'], ['Contrato', 'Fokus Law'], ['Pagamentos', 'Pagamentos'], ['Pessoas', 'Pessoas da empresa'], ['Auditoria', 'Auditoria da empresa']]) {
            await page.getByRole('tab', { name: tab }).click();
            await expect(page.getByRole('heading', { name: ready, exact: true })).toBeVisible();
            await expect(page.getByText('Carregando', { exact: false })).toHaveCount(0);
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

const row = (page, name) => page.getByRole('row').filter({ hasText: name });

test('o contrato mostra itens, desconto e mudanças da assinatura', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: 'Contrato' }).click();
    await expect(page).toHaveURL(/aba=contrato/);
    const panel = page.getByRole('region', { name: 'Fokus Law' });
    await expect(panel).toContainText('Law Institucional');
    await expect(panel).toContainText('R$ 2.160,00');
    await expect(panel).toContainText('R$ 240,00 por mês');
    await expect(panel).toContainText('2 × R$ 480,00');
    await expect(panel).toContainText('Inclusão de módulo');
    await page.getByRole('link', { name: 'Abrir em Assinaturas' }).click();
    await expect(page).toHaveURL(/\/backoffice\/assinaturas\?q=Comarca/);
});

test('os pagamentos pedem só a empresa da ficha e trocam de página', async ({ page }) => {
    const asked = [];
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=pagamentos' });
    await expect(row(page, 'R$ 2.400,00')).toContainText('Pago');
    await page.route('**/api/backoffice/payments?**', (route) => { asked.push(new URL(route.request().url()).searchParams); return route.fulfill({ json: { data: payments, meta: meta(25, 2, Number(asked.at(-1).get('page'))) } }); });
    await page.reload();
    await page.getByRole('button', { name: 'Próxima página' }).click();
    await expect(page.getByRole('button', { name: 'Página 2 de 2' })).toBeFocused();
    expect(asked.map((params) => [params.get('company_id'), params.get('page')])).toEqual([['COM-1', '1'], ['COM-1', '2']]);
});

test('as pessoas mostram a lotação por unidade e a situação do envio', async ({ page }) => {
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=pessoas' });
    await expect(row(page, 'Servidora Modelo')).toContainText('2ª Vara Modelo');
    await expect(row(page, 'Servidora Modelo')).toContainText('Estagiário, até 31/03/2027');
    await expect(row(page, 'Servidora Modelo')).toContainText('O Law não recebeu');
    await expect(row(page, 'Pessoa Convidada')).toContainText('Convite pendente');
    await expect(row(page, 'Pessoa Convidada')).toContainText('Sem unidade');
});

test('a auditoria esconde as consultas até a pessoa pedir', async ({ page }) => {
    const asked = [];
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=auditoria' });
    await expect(row(page, 'Cadastro da empresa alterado')).toContainText('Equipe Modelo');
    await expect(row(page, 'Situação do pagamento atualizada')).toContainText('Mercado Pago');
    await page.route('**/api/backoffice/companies/COM-1/audit?**', (route) => { asked.push(new URL(route.request().url()).searchParams.get('views')); return route.fulfill({ json: { data: [...auditEvents, { id: 'EVT-3', action: 'backoffice.company_viewed', actor_type: 'admin', actor_name: 'Equipe Modelo', created_at: at(90) }], meta: meta(3) } }); });
    await page.getByText('Mostrar consultas').click();
    await expect(page.getByRole('checkbox', { name: 'Mostrar consultas' })).toBeChecked();
    await expect(row(page, 'Ficha da empresa aberta')).toBeVisible();
    expect(asked).toEqual(['1']);
});

test('cada aba aparece só para quem pode consultar o assunto', async ({ page }) => {
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await open(page, { permissions: ['platform.companies.view'], path: '/backoffice/empresa?id=COM-1&aba=pessoas' });
    await expect(page.getByRole('tab')).toHaveText(['Resumo', 'Unidades']);
    await expect(page.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('aria-selected', 'true');
    expect(requests.filter((url) => /people|payments|audit|subscriptions/.test(new URL(url).pathname))).toEqual([]);
});

test('a falha de uma aba não derruba a ficha e pode ser repetida', async ({ page }) => {
    let requests = 0;
    await open(page);
    await page.route('**/api/backoffice/companies/COM-1/people?**', (route) => ++requests === 1 ? route.fulfill({ status: 500, json: { message: 'Falha sintética' } }) : route.fulfill({ json: { data: [], meta: meta(0) } }));
    await page.getByRole('tab', { name: 'Pessoas' }).click();
    await expect(page.getByRole('alert')).toContainText('Falha sintética');
    await expect(page.getByRole('heading', { level: 1, name: 'Comarca Modelo' })).toBeVisible();
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByText('Nenhuma pessoa vinculada a esta empresa.')).toBeVisible();
});

test('o resumo avisa a inadimplência e leva aos pagamentos', async ({ page }) => {
    const overdue = record();
    overdue.subscriptions[0].status = 'inadimplente';
    overdue.activity.push({ id: 'CNV-1', type: 'convite', status: 'vencido', amount: null, at: at(5000) }, { id: 'COM-1', type: 'cadastro', status: 'concluido', amount: null, at: at(9000) });
    await open(page, { payload: overdue });
    await expect(page.getByText('Convite enviado')).toBeVisible();
    await expect(page.getByText('Empresa cadastrada')).toBeVisible();
    await expect(page.getByText('A assinatura do Fokus Law está inadimplente.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver pagamentos' }).click();
    await expect(page.getByRole('tab', { name: 'Pagamentos' })).toHaveAttribute('aria-selected', 'true');
});

test('o estilo da página acompanha a versão do roteador, para o navegador não usar o antigo', async ({ page }) => {
    await open(page);
    const style = page.locator('link[data-page-css]');
    await expect(style).toHaveCount(1);
    // O index.html retira as tags de script depois de carregá-las: a versão é lida do arquivo servido.
    const version = /backoffice-router\.js\?v=([\w-]+)/.exec(await (await page.request.get('/backoffice/index.html')).text())[1];
    expect(new URL(await style.getAttribute('href'), page.url()).searchParams.get('v')).toBe(version);
});

test('conceder créditos do WhatsApp pede confirmação e não se repete depois de uma falha de rede', async ({ page }) => {
    const sent = [];
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades', width: 390 });
    const panel = page.getByRole('region', { name: 'Créditos do WhatsApp' });
    await expect(panel).toContainText('Saldo: 88 créditos, de 100 recebidos.');
    await expect(panel).toContainText('Período beta');
    await page.route('**/message-credits', (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        sent.push(route.request().postDataJSON());
        return sent.length === 1 ? route.abort() : route.fulfill({ json: { ...credits, state: 'sem_resposta', balance: null, granted: null, grants: [{ ...credits.grants[0], id: 'LMC-2', amount: 50, delivered: false }, ...credits.grants] } });
    });
    await panel.getByLabel('Quantidade de créditos').fill('50');
    await panel.getByLabel('Motivo (só a equipe vê)').fill('Teste do envio');
    for (let attempt = 0; attempt < 2; attempt++) {
        await panel.getByRole('button', { name: 'Conceder cortesia' }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Conceder', exact: true }).click();
        await expect.poll(() => sent.length).toBe(attempt + 1);
        await expect(panel.getByRole(attempt === 0 ? 'alert' : 'status').last()).toBeVisible();
    }
    expect(sent[0]).toMatchObject({ amount: 50, reason: 'Teste do envio' });
    expect(sent[1]).toEqual(sent[0]);
    await expect(panel).toContainText('O Law ainda não confirmou; o envio se repete a cada 5 minutos.');
    await expect(panel.getByText('Aguardando o Law')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include('#company-record-credits').analyze()).violations).toEqual([]);
});

test('a ficha mostra o pacote mensal, as compras e as devoluções de créditos', async ({ page }) => {
    const order = { kind: 'top_up', credits: 500, amount: 50, created_at: at(60), paid_at: at(50), expires_at: '2027-12-30T12:00:00Z', refund_amount: null, revoked_credits: null, refund_refused: false, delivered: true };
    const sales = { pack: { credits: 200, amount: 20, created_at: at(60), confirmed: false }, received: 120, refunded: 38, orders: [
        { ...order, id: 'LCO-5', status: 'aguardando_pagamento', paid_at: null, expires_at: null, delivered: false },
        { ...order, id: 'LCO-4', kind: 'monthly', credits: 200, amount: 20, status: 'pago', delivered: false },
        { ...order, id: 'LCO-3', status: 'devolvido', refund_amount: 38, revoked_credits: 380 },
        { ...order, id: 'LCO-2', status: 'devolvendo', refund_refused: true },
        { ...order, id: 'LCO-1', status: 'estornado', revoked_credits: 1 },
    ] };
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades', width: 360 });
    await page.route('**/message-credits', (route) => route.fulfill({ json: { ...credits, sales } }));
    await page.reload();
    const panel = page.getByRole('region', { name: 'Compras de créditos' });
    await expect(panel).toContainText(/Pacote mensal: 200 créditos por R\$\s20,00/);
    await expect(panel).toContainText('O Mercado Pago ainda não confirmou o valor novo da fatura.');
    await expect(panel).toContainText(/Recebido: R\$\s120,00\. Devolvido: R\$\s38,00\./);
    await expect(panel.getByRole('listitem')).toHaveText([/Aguardando pagamento/, /Pacote mensal.*Aguardando o Law receber.*Paga/, /R\$\s38,00 devolvidos, por 380 créditos sem uso.*Devolvida/, /recusou a devolução.*Devolução em andamento/, /1 crédito retirado do saldo.*Desfeita no Mercado Pago/]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include('#company-record-credit-sales').analyze()).violations).toEqual([]);
});

test('quem só consulta empresas vê o saldo, sem conceder', async ({ page }) => {
    await open(page, { path: '/backoffice/empresa?id=COM-1&aba=unidades', payload: { ...record(), can_resend: false } });
    const panel = page.getByRole('region', { name: 'Créditos do WhatsApp' });
    await expect(panel).toContainText('Saldo: 88 créditos');
    await expect(panel.getByRole('button')).toHaveCount(0);
    // Sem a permissão de pagamentos, o servidor não manda as compras.
    await expect(page.getByRole('region', { name: 'Compras de créditos' })).toHaveCount(0);
});
