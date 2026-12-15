import { test, expect } from '@playwright/test';

// Auditoria no padrão "Página de lista" (REI-792 etapa 4c, terceira página): Visão geral,
// Atividade recente e Controle de acessos funcionam só com teclado. Filtros na ordem do Tab,
// Filtrar e Limpar filtros (só com filtro aplicado), a ação da linha com nome que diz a ação
// e o registro, o detalhe do acesso no drawer com o foco de volta à linha, o foco mantido
// depois de redesenhar a lista, vazio, erro com "Tentar novamente" e as linhas como cartões
// no celular. As páginas só consultam: nenhuma interação envia alteração ao servidor.
// REI-792: Eventos do sistema segue a mesma anatomia (filtros de origem, ação e período), e a
// Visão geral troca os quatro blocos de texto e a fileira de botões por três cartões de atalho
// com os números das últimas 24 horas.

const admin = { id: 'PAD_AUD_KEY', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.audit.view_all', 'platform.security.manage'] };
const access = (id, user, extra = {}) => ({
    id, user, email: `${id.toLowerCase()}@example.test`, user_type: 'cliente', company: 'Empresa Sintética Ltda', product: 'Fokus Law',
    event: 'customer.login_succeeded', status: 'success', created_at: '2026-12-10T13:20:00.000Z', ip_address: '203.0.113.10', user_agent: 'Navegador sintético', ...extra,
});
const event = (id, action, extra = {}) => ({ id, action, actor_name: 'Admin sintético', actor_type: 'platform_admin', created_at: '2026-12-11T12:05:00.000Z', origin_context: 'backoffice', ...extra });
const systemEvent = (id, action, extra = {}) => ({
    id, action, actor_type: 'system', entity_type: 'subscription', entity_id: `SUB_${id}`, company_id: 'CMP_1', company_name: 'Empresa Sintética Ltda',
    reason: 'Aplicação automática da alteração agendada', origin_channel: 'scheduler', origin_context: 'fokus:apply-subscription-changes', correlation_id: null,
    created_at: '2026-12-11T12:05:00+00:00', ...extra,
});

const setup = async (page, { failures = 0, accesses, events, systemEvents, summary, summaryFailures = 0, summaryDelay = 0, profile = admin, lastPage = 1 } = {}) => {
    const state = {
        failures,
        accessRequests: [],
        eventRequests: 0,
        systemEventRequests: [],
        summaryRequests: 0,
        summaryFailures,
        summary: summary ?? { accesses: 1234, login_failures: 7, admin_actions: 1, system_events: 42 },
        systemEvents: systemEvents ?? [
            systemEvent('PAE_1', 'subscription_change_applied'),
            systemEvent('PAE_2', 'billing.payment_status_updated', { actor_type: 'gateway', origin_channel: 'webhook', origin_context: '/api/webhooks/mercado-pago', correlation_id: 'REQ-SINTETICO-1', created_at: '2026-12-10T18:30:00+00:00' }),
            systemEvent('PAE_3', 'billing.reconciliation_alert_opened', { company_id: null, company_name: null, entity_type: 'payment', created_at: '2026-12-01T09:00:00+00:00' }),
        ],
        mutations: [],
        accesses: accesses ?? [
            access('EVT_1', 'Alice Interna', { user_type: 'interno', company: null, product: null, event: 'backoffice.login_succeeded' }),
            access('EVT_2', 'Bruno Cliente', { status: 'failed', event: 'customer.login_failed', created_at: '2026-12-09T10:00:00.000Z' }),
            access('EVT_3', 'Carla Externa', { created_at: '2026-12-01T09:00:00.000Z' }),
        ],
        events: events ?? [
            event('AUD_1', 'backoffice.login_succeeded'),
            event('AUD_2', 'backoffice.companies_viewed', { actor_name: null, actor_type: 'system' }),
            event('AUD_3', 'backoffice.mfa_failed'),
        ],
    };
    const fail = (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: profile } }));
    await page.route((url) => url.pathname.startsWith('/api/backoffice/audit'), async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() !== 'GET') {
            state.mutations.push({ method: request.method(), path: url.pathname });
            return route.fulfill({ status: 405, json: { message: 'Somente leitura.' } });
        }
        if (url.pathname === '/api/backoffice/audit/summary') {
            state.summaryRequests += 1;
            if (summaryDelay) await new Promise((resolve) => setTimeout(resolve, summaryDelay));
            if (state.summaryFailures > 0) { state.summaryFailures -= 1; return fail(route); }
            return route.fulfill({ json: { data: state.summary, meta: { window_hours: 24, from: '2026-12-14T15:00:00+00:00', to: '2026-12-15T15:00:00+00:00' } } });
        }
        if (url.pathname === '/api/backoffice/audit/system-events') {
            state.systemEventRequests.push(Object.fromEntries(url.searchParams));
            if (state.failures > 0) { state.failures -= 1; return fail(route); }
            const actor = url.searchParams.get('actor_type') || '';
            const action = (url.searchParams.get('action') || '').toLocaleLowerCase('pt-BR');
            const from = url.searchParams.get('from') || '';
            const data = state.systemEvents.filter((item) => (!actor || item.actor_type === actor) && (!action || item.action.includes(action)) && (!from || item.created_at.slice(0, 10) >= from));
            const current = Number(url.searchParams.get('page') || 1);
            return route.fulfill({ json: { data, meta: { total: data.length, current_page: current, per_page: 20, last_page: lastPage } } });
        }
        if (url.pathname === '/api/backoffice/audit/access-control') {
            state.accessRequests.push(Object.fromEntries(url.searchParams));
            if (state.failures > 0) { state.failures -= 1; return fail(route); }
            const user = (url.searchParams.get('user') || '').toLocaleLowerCase('pt-BR');
            const status = url.searchParams.get('status') || '';
            const from = url.searchParams.get('from') || '';
            const data = state.accesses.filter((item) => (!user || `${item.user} ${item.email}`.toLocaleLowerCase('pt-BR').includes(user))
                && (!status || item.status === status) && (!from || item.created_at.slice(0, 10) >= from));
            const current = Number(url.searchParams.get('page') || 1);
            return route.fulfill({ json: { data, meta: { total: data.length, current_page: current, per_page: 20, last_page: lastPage } } });
        }
        state.eventRequests += 1;
        if (state.failures > 0) { state.failures -= 1; return fail(route); }
        return route.fulfill({ json: { data: state.events, meta: { total: state.events.length, current_page: 1, per_page: 20, last_page: 1 } } });
    });
    return state;
};

const focusedId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName);
const focusIsInside = (page, selector) => page.evaluate((target) => document.querySelector(target)?.contains(document.activeElement) ?? false, selector);

// Avança com Tab até o alvo, sem mouse; falha se passar do limite.
const tabUntil = async (page, locator, { limit = 40, key = 'Tab' } = {}) => {
    for (let step = 0; step < limit; step += 1) {
        if (await locator.evaluate((element) => element === document.activeElement)) return step;
        await page.keyboard.press(key);
    }
    await expect(locator).toBeFocused();
    return limit;
};

const expectAmberRing = async (locator) => {
    const ring = await locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor };
    });
    expect(ring.width).toBe('3px');
    expect(ring.style).toBe('solid');
    // --admin-signal: #ED9B33.
    expect(ring.color).toBe('rgb(237, 155, 51)');
};

const fontFamily = (locator) => locator.evaluate((element) => getComputedStyle(element).fontFamily);
// Sem rolagem lateral: no celular as linhas viram cartões dentro do painel.
const fitsWidth = (locator) => locator.evaluate((element) => element.scrollWidth <= element.clientWidth + 1);

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
    test(`Controle de acessos: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page, { lastPage: 2 });

        await page.goto('/backoffice/controle-de-acessos');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-access');
        const rows = page.locator('#access-body tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alice Interna');
        await expect(rows.first().locator('td[data-label="Origem"]')).toHaveText('Administrador interno');
        // Data e hora em JetBrains Mono, como os números da lista.
        const when = rows.first().locator('td[data-label="Data e hora"]');
        await expect(when).toHaveText('10/12/2026 - 10:20');
        expect(await fontFamily(when)).toContain('JetBrains Mono');
        // Status por tom: o texto diz o resultado; o tom vem de data-tone.
        await expect(rows.first().locator('.backoffice-status[data-tone="success"]')).toHaveText('Sucesso');
        await expect(rows.nth(1).locator('.backoffice-status[data-tone="danger"]')).toHaveText('Falha');
        await expect(page.locator('#access-filters')).toHaveAttribute('role', 'search');
        await expect(page.locator('#access-clear')).toBeHidden();
        await expect(page.locator('#access-summary')).toHaveText('3 registros disponíveis');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(0);
        if (name === 'mobile') expect(await fitsWidth(page.locator('.backoffice-data-table'))).toBe(true);

        // Ordem do Tab: usuário, status, período (os segmentos da data contam como uma parada) e Filtrar.
        const user = page.locator('#access-user');
        await user.focus();
        await expectAmberRing(user);
        const order = ['access-user'];
        for (let step = 0; step < 12 && order.at(-1) !== 'access-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            const id = await focusedId(page);
            if (order.at(-1) !== id) order.push(id);
        }
        expect(order).toEqual(['access-user', 'access-status', 'access-from', 'access-to', 'access-filter-submit']);
        await expectAmberRing(page.locator('#access-filter-submit'));

        // Filtrar pelo usuário com Enter: a consulta leva o filtro e "Limpar filtros" aparece.
        await user.focus();
        await page.keyboard.type('Bruno');
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Bruno Cliente');
        await expect(page.locator('#access-summary')).toHaveText('1 registro disponível');
        expect(state.accessRequests.at(-1)).toMatchObject({ user: 'Bruno', page: '1', per_page: '20' });
        const clear = page.locator('#access-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 12 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(user).toBeFocused();
        await expect(user).toHaveValue('');
        await expect(rows).toHaveCount(3);
        await expect(clear).toBeHidden();
        expect(state.accessRequests.at(-1)).toEqual({ page: '1', per_page: '20' });

        // Ação da linha: botão de ícone de 32px com nome que diz a ação e o registro.
        const details = page.getByRole('button', { name: 'Ver detalhes do acesso de Alice Interna', exact: true });
        await tabUntil(page, details, { limit: 16 });
        await expectAmberRing(details);
        await expect(details).toHaveCSS('width', '32px');
        await expect(details).toHaveCSS('height', '32px');
        await expect(details).toHaveAttribute('title', 'Ver detalhes do acesso');
        await expect(details.locator('img')).toHaveAttribute('alt', '');

        // Detalhe: Enter abre o drawer e o foco entra nele; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        const drawer = page.locator('#access-detail');
        await expect(drawer).toBeVisible();
        await expect(drawer).toHaveClass(/backoffice-list-drawer/);
        await expect(page.locator('#access-detail-description')).toHaveText('Alice Interna · 10/12/2026 - 10:20');
        const ip = drawer.locator('dd.backoffice-mono', { hasText: '203.0.113.10' });
        await expect(ip).toBeVisible();
        expect(await fontFamily(ip)).toContain('JetBrains Mono');
        await expect(drawer.getByText('Login do administrador realizado')).toBeVisible();
        await expect.poll(() => focusIsInside(page, '#access-detail')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await expect(details).toBeFocused();

        // Fechar pelo botão de fechar também devolve o foco à linha que abriu o drawer.
        const second = page.getByRole('button', { name: 'Ver detalhes do acesso de Bruno Cliente', exact: true });
        await tabUntil(page, second, { limit: 4 });
        await page.keyboard.press('Enter');
        await expect(drawer).toBeVisible();
        const close = page.locator('#access-detail-close');
        await tabUntil(page, close, { limit: 6 });
        await page.keyboard.press('Enter');
        await expect(drawer).toBeHidden();
        await expect(second).toBeFocused();

        // Paginação: a próxima página mantém o foco no resumo do rodapé, que anuncia o resultado.
        const next = page.locator('#access-pagination').getByRole('button', { name: 'Próxima página' });
        await tabUntil(page, next, { limit: 12 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#access-page-summary')).toBeFocused();
        await expect.poll(() => state.accessRequests.at(-1)?.page).toBe('2');

        // As páginas só consultam: nenhuma alteração foi enviada.
        expect(state.mutations).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('Controle de acessos: status e período filtram pelo teclado e o vazio explica como sair do filtro', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/controle-de-acessos');
    await expect(page.locator('#access-body tr')).toHaveCount(3);
    await page.locator('#access-status').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#access-status')).toHaveValue('failed');
    // Mudar o status não filtra sozinho: a consulta só sai com Filtrar, como antes.
    expect(state.accessRequests).toHaveLength(1);
    await page.locator('#access-from').fill('2026-12-10');
    await tabUntil(page, page.locator('#access-filter-submit'), { limit: 10 });
    await page.keyboard.press('Enter');
    const empty = page.locator('.backoffice-audit-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum acesso encontrado nos filtros informados.');
    await expect(empty).toContainText('limpe os filtros');
    expect(state.accessRequests.at(-1)).toEqual({ page: '1', per_page: '20', status: 'failed', from: '2026-12-10' });
    await expect(page.locator('#access-summary')).toHaveText('0 registros disponíveis');
    await expect(page.locator('#access-page-summary')).toHaveText('Nenhum registro encontrado.');
    await expect(page.locator('#access-clear')).toBeVisible();
    await page.locator('#access-clear').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#access-body tr')).toHaveCount(3);
    await expect(page.locator('#access-status')).toHaveValue('');
    await expect(page.locator('#access-from')).toHaveValue('');
    await expect(empty).toBeHidden();
});

test('Controle de acessos: lista vazia sem filtro explica quando os acessos aparecem', async ({ page }) => {
    await setup(page, { accesses: [] });
    await page.goto('/backoffice/controle-de-acessos');
    const empty = page.locator('.backoffice-audit-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum acesso registrado.');
    await expect(empty).toContainText('aparecem aqui assim que acontecem');
    await expect(page.locator('#access-clear')).toBeHidden();
    await expect(page.locator('.backoffice-audit-page [data-fs-datatable-loading]')).toBeHidden();
});

test('Controle de acessos: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    const state = await setup(page, { failures: 1 });
    await page.goto('/backoffice/controle-de-acessos');
    const errorState = page.locator('.backoffice-audit-page [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar os acessos.');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('.backoffice-audit-page [data-fs-datatable-loading]')).toBeHidden();
    await expect(page.locator('.backoffice-audit-page [data-fs-datatable-empty]')).toBeHidden();
    await expect(page.locator('#access-body tr')).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(page.locator('#access-body tr')).toHaveCount(3);
    await expect(errorState).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Últimos acessos', level: 2 })).toBeFocused();
    expect(state.accessRequests).toHaveLength(2);
});

test('Controle de acessos: redesenhar a lista com o foco numa linha mantém o foco nela', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/controle-de-acessos');
    await expect(page.locator('#access-body tr')).toHaveCount(3);
    const details = page.getByRole('button', { name: 'Ver detalhes do acesso de Bruno Cliente', exact: true });
    await tabUntil(page, details, { limit: 30 });
    // Um redesenho vindo de fora (filtro reenviado) troca as linhas: o foco volta ao mesmo acesso.
    state.accesses.unshift(access('EVT_0', 'Novo Acesso'));
    await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#access-body tr')).toHaveCount(4);
    await expect(details).toBeFocused();
    // Se o acesso saiu da lista, o foco vai ao título da lista.
    state.accesses = state.accesses.filter((item) => item.id !== 'EVT_2');
    await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#access-body tr')).toHaveCount(3);
    await expect(page.getByRole('heading', { name: 'Últimos acessos', level: 2 })).toBeFocused();
    // Com o foco fora da lista, o redesenho não o move.
    await page.locator('#access-user').focus();
    await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
    await expect.poll(() => state.accessRequests.length).toBe(4);
    await expect(page.locator('#access-body tr')).toHaveCount(3);
    await expect(page.locator('#access-user')).toBeFocused();
});

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
    test(`Atividade recente: lista e atalho para os acessos só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);
        await page.goto('/backoffice/atividade-recente');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-activity');
        const rows = page.locator('#audit-events-body tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toHaveText('Login do administrador realizado');
        await expect(rows.nth(1).locator('td[data-label="Responsável"]')).toHaveText('Sistema');
        const when = rows.first().locator('td[data-label="Data e hora"]');
        await expect(when).toHaveText('11/12/2026 - 09:05');
        expect(await fontFamily(when)).toContain('JetBrains Mono');
        await expect(page.locator('#audit-activity-summary')).toHaveText('3 eventos registrados');
        await expect(page.locator('#audit-activity-page-summary')).toHaveText('Mostrando 1–3 de 3');
        // A atividade não tem filtros (a API só pagina): sem barra de busca e sem ação primária no cabeçalho.
        await expect(page.locator('.backoffice-audit-page [role="search"]')).toHaveCount(0);
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(0);
        if (name === 'mobile') expect(await fitsWidth(page.locator('.backoffice-data-table'))).toBe(true);

        const shortcut = page.getByRole('button', { name: 'Ver acessos', exact: true });
        await shortcut.focus();
        await expectAmberRing(shortcut);
        await page.keyboard.press('Enter');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-access');
        await expect(page).toHaveURL(/\/backoffice\/controle-de-acessos$/);
        await expect(page.locator('#access-body tr')).toHaveCount(3);
        expect(state.eventRequests).toBe(1);
        expect(state.mutations).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('Atividade recente: lista vazia explica quando os eventos aparecem', async ({ page }) => {
    await setup(page, { events: [] });
    await page.goto('/backoffice/atividade-recente');
    const empty = page.locator('.backoffice-audit-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum evento recente encontrado.');
    await expect(page.locator('#audit-activity-page-summary')).toHaveText('Nenhum evento recente encontrado.');
    await expect(page.locator('#audit-events-body tr')).toHaveCount(0);
});

test('Atividade recente: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    const state = await setup(page, { failures: 1 });
    await page.goto('/backoffice/atividade-recente');
    const errorState = page.locator('.backoffice-audit-page [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar os eventos.');
    await expect(errorState).toContainText('Serviço indisponível.');
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(page.locator('#audit-events-body tr')).toHaveCount(3);
    await expect(errorState).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Eventos recentes', level: 2 })).toBeFocused();
    expect(state.eventRequests).toBe(2);
});

// Cartão de atalho da central pelo nome; o painel do menu também tem links com esses rótulos.
const shortcut = (page, title) => page.locator('#audit-shortcuts').getByRole('link', { name: new RegExp(`^${title}`) });

// REI-792: os quatro blocos de texto e a fileira de botões da central viraram três cartões de
// atalho (links) com os números das últimas 24 horas. As asserções do teste anterior continuam
// (selo de retenção, nenhuma ação primária no cabeçalho, anel âmbar no atalho de acessos, Tab de
// acessos para atividade e Enter abrindo a Atividade recente), agora sobre os cartões.
test('Visão geral: cartões de atalho com os números das últimas 24 horas só com teclado', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const state = await setup(page);
    await page.goto('/backoffice/auditoria');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-overview');
    await expect(page.locator('.backoffice-audit-summary__tile')).toHaveCount(0);
    await expect(page.locator('.backoffice-list-header .backoffice-status[data-tone="info"]')).toHaveText('Retenção de acessos: 30 dias');
    await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(0);
    await expect(page.locator('#audit-shortcuts-window')).toHaveText('Os números cobrem as últimas 24 horas.');

    const cards = page.locator('.backoffice-audit-card');
    await expect(cards).toHaveCount(3);
    await expect(cards.locator('.backoffice-audit-card__title')).toHaveText(['Controle de acessos', 'Atividade recente', 'Eventos do sistema']);
    await expect(cards.nth(0)).toHaveAttribute('href', '/backoffice/controle-de-acessos');
    await expect(cards.nth(2)).toHaveAttribute('href', '/backoffice/eventos-do-sistema');
    // Ícones PNG do Streamline, decorativos; nunca caracteres.
    for (const icon of await cards.locator('img.backoffice-audit-card__icon').all()) {
        await expect(icon).toHaveAttribute('alt', '');
        expect(await icon.getAttribute('src')).toMatch(/--Streamline-Ultimate\.png$/);
    }
    // Números no formato pt-BR, em JetBrains Mono; singular e plural no texto de apoio.
    const accessMetric = page.locator('[data-audit-metric="accesses"]');
    await expect(accessMetric).toHaveText('1.234 acessos');
    expect(await fontFamily(accessMetric.locator('.backoffice-audit-card__value'))).toContain('JetBrains Mono');
    await expect(page.locator('[data-audit-metric="login_failures"]')).toHaveText('7 falhas de login');
    await expect(page.locator('[data-audit-metric="admin_actions"]')).toHaveText('1 ação de administrador');
    await expect(page.locator('[data-audit-metric="system_events"]')).toHaveText('42 eventos do sistema');
    await expect(page.locator('#audit-shortcuts')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#audit-summary-error')).toBeHidden();

    const accessShortcut = shortcut(page, 'Controle de acessos');
    await tabUntil(page, accessShortcut, { limit: 60 });
    await expectAmberRing(accessShortcut);
    await page.keyboard.press('Tab');
    await expect(shortcut(page, 'Atividade recente')).toBeFocused();
    await page.keyboard.press('Tab');
    const eventsShortcut = shortcut(page, 'Eventos do sistema');
    await expect(eventsShortcut).toBeFocused();
    await expectAmberRing(eventsShortcut);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-activity');
    await expect(page.locator('#audit-events-body tr')).toHaveCount(3);
    await expect(page).toHaveURL(/\/backoffice\/atividade-recente$/);

    // O cartão de Eventos do sistema abre a página nova pelo teclado.
    await page.goto('/backoffice/auditoria');
    await tabUntil(page, shortcut(page, 'Eventos do sistema'), { limit: 60 });
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-events');
    await expect(page).toHaveURL(/\/backoffice\/eventos-do-sistema$/);
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    expect(state.summaryRequests).toBe(2);
    expect(state.mutations).toEqual([]);
    expect(errors).toEqual([]);
});

test('Visão geral: número que o perfil não pode ver não aparece, nem como zero', async ({ page }) => {
    await setup(page, { summary: { accesses: 0, login_failures: null, admin_actions: null, system_events: 3 } });
    await page.goto('/backoffice/auditoria');
    await expect(page.locator('[data-audit-metric="system_events"]')).toHaveText('3 eventos do sistema');
    // Zero é um número de verdade e aparece; null não mostra número nem zero.
    await expect(page.locator('[data-audit-metric="accesses"]')).toHaveText('0 acessos');
    await expect(page.locator('[data-audit-metric="login_failures"]')).toBeHidden();
    await expect(page.locator('[data-audit-metric="admin_actions"]')).toBeHidden();
    await expect(page.locator('[data-audit-metric="admin_actions"]')).toHaveText('');
    // A descrição continua e o cartão segue como link.
    const activity = shortcut(page, 'Atividade recente');
    await expect(activity.locator('.backoffice-audit-card__text')).toHaveText('Ações dos administradores no backoffice.');
    await activity.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-activity');
});

test('Visão geral: sem platform.audit.view_all o cartão de Eventos do sistema não aparece, como no menu', async ({ page }) => {
    const profile = { ...admin, id: 'PAD_AUD_SEM_VIEW_ALL', permissions: ['platform.audit.view_commercial', 'platform.security.manage'] };
    const state = await setup(page, { profile, summary: { accesses: 12, login_failures: null, admin_actions: 2, system_events: null } });
    await page.goto('/backoffice/auditoria');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-overview');
    await expect(page.locator('[data-audit-card="audit-events"]')).toBeHidden();
    await expect(page.locator('.backoffice-audit-card:visible')).toHaveCount(2);
    await expect(shortcut(page, 'Eventos do sistema')).toHaveCount(0);
    await expect(page.locator('[data-page-link="audit-events"], [href="/backoffice/eventos-do-sistema"]:visible')).toHaveCount(0);
    await expect(page.locator('[data-audit-metric="accesses"]')).toHaveText('12 acessos');
    await expect(page.locator('[data-audit-metric="login_failures"]')).toBeHidden();
    // O Tab vai de Atividade recente direto para fora da central, sem parar no cartão oculto.
    await shortcut(page, 'Atividade recente').focus();
    await page.keyboard.press('Tab');
    expect(await focusIsInside(page, '[data-audit-card="audit-events"]')).toBe(false);
    // Pelo endereço direto, a página nova explica que o perfil não tem acesso.
    await page.goto('/backoffice/eventos-do-sistema');
    await expect(page.locator('[data-backoffice-route-state="denied"]')).toBeVisible();
    expect(state.systemEventRequests).toHaveLength(0);
});

test('Visão geral: carregamento em esqueleto e erro com um só "Tentar novamente"', async ({ page }) => {
    const state = await setup(page, { summaryFailures: 1, summaryDelay: 600 });
    await page.goto('/backoffice/auditoria');
    // Enquanto os números carregam, o lugar deles tem esqueleto e os cartões já funcionam.
    await expect(page.locator('#audit-shortcuts')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-audit-metric="accesses"] .backoffice-skeleton')).toBeVisible();
    const errorBox = page.locator('#audit-summary-error');
    await expect(errorBox).toBeVisible();
    await expect(errorBox).toHaveAttribute('role', 'alert');
    await expect(page.locator('#audit-shortcuts')).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(1);
    // Os números mostram um traço, com "indisponível" para o leitor de tela.
    const accessMetric = page.locator('[data-audit-metric="accesses"]');
    await expect(accessMetric.locator('.backoffice-audit-card__value')).toHaveText('—');
    await expect(accessMetric.locator('.backoffice-audit-card__value')).toHaveAttribute('aria-hidden', 'true');
    await expect(accessMetric.locator('.fs-u-visually-hidden')).toHaveText('indisponível');
    await expect(shortcut(page, 'Controle de acessos.*indisponível')).toBeVisible();
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(accessMetric).toHaveText('1.234 acessos');
    await expect(errorBox).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Central de auditoria', level: 2 })).toBeFocused();
    expect(state.summaryRequests).toBe(2);

    // Com erro, os cartões continuam como links.
    state.summaryFailures = 1;
    await page.goto('/backoffice/auditoria');
    await expect(errorBox).toBeVisible();
    await shortcut(page, 'Controle de acessos').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-access');
    expect(state.mutations).toEqual([]);
});

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
    test(`Eventos do sistema: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page, { lastPage: 2 });

        await page.goto('/backoffice/eventos-do-sistema');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-events');
        await expect(page.getByRole('heading', { name: 'Eventos do sistema', level: 1 })).toBeVisible();
        const rows = page.locator('#system-events-body tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alteração agendada da assinatura aplicada');
        await expect(rows.first().locator('td[data-label="Contexto"]')).toHaveText('Rotina agendada');
        const when = rows.first().locator('td[data-label="Data e hora"]');
        await expect(when).toHaveText('11/12/2026 - 09:05');
        expect(await fontFamily(when)).toContain('JetBrains Mono');
        // Origem por tom: o texto diz a origem; o tom vem de data-tone.
        await expect(rows.first().locator('.backoffice-status[data-tone="neutral"]')).toHaveText('Sistema');
        await expect(rows.nth(1).locator('.backoffice-status[data-tone="info"]')).toHaveText('Gateway');
        await expect(page.locator('#system-events-filters')).toHaveAttribute('role', 'search');
        await expect(page.locator('#system-events-clear')).toBeHidden();
        await expect(page.locator('#system-events-summary')).toHaveText('3 eventos registrados');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(0);
        if (name === 'mobile') expect(await fitsWidth(page.locator('.backoffice-data-table'))).toBe(true);
        expect(state.systemEventRequests[0]).toEqual({ page: '1', per_page: '20' });

        // Ordem do Tab: origem, ação, período e Filtrar.
        const actor = page.locator('#system-events-actor');
        await actor.focus();
        await expectAmberRing(actor);
        const order = ['system-events-actor'];
        for (let step = 0; step < 12 && order.at(-1) !== 'system-events-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            const id = await focusedId(page);
            if (order.at(-1) !== id) order.push(id);
        }
        expect(order).toEqual(['system-events-actor', 'system-events-action', 'system-events-from', 'system-events-to', 'system-events-filter-submit']);

        // Origem pelo teclado: mudar o select não consulta; a consulta sai com Filtrar.
        await actor.focus();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await expect(actor).toHaveValue('gateway');
        expect(state.systemEventRequests).toHaveLength(1);
        await tabUntil(page, page.locator('#system-events-filter-submit'), { limit: 10 });
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(rows.first().locator('.backoffice-status')).toHaveText('Gateway');
        expect(state.systemEventRequests.at(-1)).toEqual({ page: '1', per_page: '20', actor_type: 'gateway' });
        const clear = page.locator('#system-events-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 4 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        // Limpar filtros zera os campos e devolve o foco ao primeiro filtro.
        await expect(actor).toBeFocused();
        await expect(actor).toHaveValue('');
        await expect(rows).toHaveCount(3);
        await expect(clear).toBeHidden();
        expect(state.systemEventRequests.at(-1)).toEqual({ page: '1', per_page: '20' });

        // Ação com Enter no campo: o trecho vai na consulta.
        const action = page.locator('#system-events-action');
        await action.focus();
        await page.keyboard.type('billing');
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(2);
        expect(state.systemEventRequests.at(-1)).toEqual({ page: '1', per_page: '20', action: 'billing' });
        await clear.focus();
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(3);

        // Ação da linha: botão de ícone de 32px com nome que diz a ação e o registro.
        const details = page.getByRole('button', { name: 'Ver detalhes do evento Situação do pagamento atualizada (Gateway, 10/12/2026 - 15:30)', exact: true });
        await tabUntil(page, details, { limit: 20 });
        await expectAmberRing(details);
        await expect(details).toHaveCSS('width', '32px');
        await expect(details).toHaveCSS('height', '32px');
        await expect(details).toHaveAttribute('title', 'Ver detalhes do evento');
        await expect(details.locator('img')).toHaveAttribute('alt', '');

        // Detalhe: Enter abre o drawer; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        const drawer = page.locator('#system-event-detail');
        await expect(drawer).toBeVisible();
        await expect(drawer).toHaveClass(/backoffice-list-drawer/);
        await expect(page.locator('#system-event-detail-description')).toHaveText('Situação do pagamento atualizada · 10/12/2026 - 15:30');
        const code = drawer.locator('dd.backoffice-mono', { hasText: 'billing.payment_status_updated' });
        await expect(code).toBeVisible();
        expect(await fontFamily(code)).toContain('JetBrains Mono');
        await expect(drawer.locator('dd.backoffice-mono', { hasText: 'REQ-SINTETICO-1' })).toBeVisible();
        await expect(drawer.getByText('Aviso do gateway')).toBeVisible();
        await expect.poll(() => focusIsInside(page, '#system-event-detail')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await expect(details).toBeFocused();

        // Fechar pelo botão de fechar também devolve o foco à linha.
        const third = page.getByRole('button', { name: /^Ver detalhes do evento Alerta de conciliação aberto/ });
        await tabUntil(page, third, { limit: 4 });
        await page.keyboard.press('Enter');
        await expect(drawer).toBeVisible();
        await expect(drawer.getByText('Não se aplica')).toBeVisible();
        await tabUntil(page, page.locator('#system-event-detail-close'), { limit: 6 });
        await page.keyboard.press('Enter');
        await expect(drawer).toBeHidden();
        await expect(third).toBeFocused();

        // Paginação: a próxima página mantém o foco no resumo do rodapé.
        const next = page.locator('#system-events-pagination').getByRole('button', { name: 'Próxima página' });
        await tabUntil(page, next, { limit: 12 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#system-events-page-summary')).toBeFocused();
        await expect.poll(() => state.systemEventRequests.at(-1)?.page).toBe('2');

        expect(state.mutations).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('Eventos do sistema: vazio explica o motivo com e sem filtro', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/eventos-do-sistema');
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    await page.locator('#system-events-from').fill('2026-12-12');
    await page.locator('#system-events-filter-submit').focus();
    await page.keyboard.press('Enter');
    const empty = page.locator('.backoffice-audit-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum evento encontrado nos filtros informados.');
    await expect(empty).toContainText('limpe os filtros');
    await expect(page.locator('#system-events-summary')).toHaveText('0 eventos registrados');
    await expect(page.locator('#system-events-page-summary')).toHaveText('Nenhum evento encontrado.');
    expect(state.systemEventRequests.at(-1)).toEqual({ page: '1', per_page: '20', from: '2026-12-12' });
    await page.locator('#system-events-clear').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    await expect(page.locator('#system-events-from')).toHaveValue('');
    await expect(empty).toBeHidden();

    state.systemEvents = [];
    await page.locator('#system-events-filters').evaluate((form) => form.requestSubmit());
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum evento do sistema registrado.');
    await expect(empty).toContainText('aparecem aqui assim que acontecem');
    await expect(page.locator('#system-events-clear')).toBeHidden();
    await expect(page.locator('.backoffice-audit-page [data-fs-datatable-loading]')).toBeHidden();
});

test('Eventos do sistema: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    const state = await setup(page, { failures: 1 });
    await page.goto('/backoffice/eventos-do-sistema');
    const errorState = page.locator('.backoffice-audit-page [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar os eventos do sistema.');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('.backoffice-audit-page [data-fs-datatable-loading]')).toBeHidden();
    await expect(page.locator('#system-events-body tr')).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    await expect(errorState).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Eventos registrados', level: 2 })).toBeFocused();
    expect(state.systemEventRequests).toHaveLength(2);
    expect(state.mutations).toEqual([]);
});

test('Eventos do sistema: redesenhar a lista com o foco numa linha mantém o foco nela', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/eventos-do-sistema');
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    const details = page.getByRole('button', { name: /^Ver detalhes do evento Situação do pagamento atualizada/ });
    await tabUntil(page, details, { limit: 30 });
    state.systemEvents.unshift(systemEvent('PAE_0', 'usage_ingestion_denied', { actor_type: 'gateway' }));
    await page.locator('#system-events-filters').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#system-events-body tr')).toHaveCount(4);
    await expect(details).toBeFocused();
    state.systemEvents = state.systemEvents.filter((item) => item.id !== 'PAE_2');
    await page.locator('#system-events-filters').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    await expect(page.getByRole('heading', { name: 'Eventos registrados', level: 2 })).toBeFocused();
    await page.locator('#system-events-action').focus();
    await page.locator('#system-events-filters').evaluate((form) => form.requestSubmit());
    await expect.poll(() => state.systemEventRequests.length).toBe(4);
    await expect(page.locator('#system-events-body tr')).toHaveCount(3);
    await expect(page.locator('#system-events-action')).toBeFocused();
});
