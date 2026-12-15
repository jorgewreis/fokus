import { test, expect } from '@playwright/test';

// Auditoria no padrão "Página de lista" (REI-792 etapa 4c, terceira página): Visão geral,
// Atividade recente e Controle de acessos funcionam só com teclado. Filtros na ordem do Tab,
// Filtrar e Limpar filtros (só com filtro aplicado), a ação da linha com nome que diz a ação
// e o registro, o detalhe do acesso no drawer com o foco de volta à linha, o foco mantido
// depois de redesenhar a lista, vazio, erro com "Tentar novamente" e as linhas como cartões
// no celular. As páginas só consultam: nenhuma interação envia alteração ao servidor.

const admin = { id: 'PAD_AUD_KEY', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.audit.view_all', 'platform.security.manage'] };
const access = (id, user, extra = {}) => ({
    id, user, email: `${id.toLowerCase()}@example.test`, user_type: 'cliente', company: 'Empresa Sintética Ltda', product: 'Fokus Law',
    event: 'customer.login_succeeded', status: 'success', created_at: '2026-12-10T13:20:00.000Z', ip_address: '203.0.113.10', user_agent: 'Navegador sintético', ...extra,
});
const event = (id, action, extra = {}) => ({ id, action, actor_name: 'Admin sintético', actor_type: 'platform_admin', created_at: '2026-12-11T12:05:00.000Z', origin_context: 'backoffice', ...extra });

const setup = async (page, { failures = 0, accesses, events, lastPage = 1 } = {}) => {
    const state = {
        failures,
        accessRequests: [],
        eventRequests: 0,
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
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route((url) => url.pathname.startsWith('/api/backoffice/audit'), (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() !== 'GET') {
            state.mutations.push({ method: request.method(), path: url.pathname });
            return route.fulfill({ status: 405, json: { message: 'Somente leitura.' } });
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

test('Visão geral: resumo e atalhos da central só com teclado', async ({ page }) => {
    await setup(page);
    await page.goto('/backoffice/auditoria');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-overview');
    await expect(page.locator('.backoffice-audit-summary__tile')).toHaveCount(4);
    await expect(page.locator('.backoffice-audit-summary__value')).toHaveText(['30 dias', 'Usuários', 'Plataforma', 'Superadmin']);
    await expect(page.locator('.backoffice-list-header .backoffice-status[data-tone="info"]')).toHaveText('Retenção de acessos: 30 dias');
    await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(0);
    const accessShortcut = page.getByRole('button', { name: 'Controle de acessos', exact: true });
    await tabUntil(page, accessShortcut, { limit: 60 });
    await expectAmberRing(accessShortcut);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Atividade recente', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'audit-activity');
    await expect(page.locator('#audit-events-body tr')).toHaveCount(3);
});
