import { test, expect } from '@playwright/test';

// Usuários no padrão "Página de lista" (REI-792 etapa 4c, segunda página): a jornada
// inteira funciona só com teclado. Busca na ordem do Tab, Buscar e Limpar filtros, ação
// da linha com nome que diz a ação e a conta, detalhe no drawer com o foco de volta à
// linha, segundo fator redefinido pelo modal (Esc não altera nada, confirmar envia uma
// única vez) e, depois de cada redesenho da lista, o foco no botão da mesma linha ou no
// título da lista.

const admin = { id: 'PAD_USR_KEY', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.users.view', 'platform.security.manage'] };
const account = (id, name, status, extra = {}) => ({ id, name, email: `${id.toLowerCase()}@example.test`, type: 'empresa', profile: 'Gestor', status, company_names: ['Empresa Sintética'], company_count: 1, mfa: { enabled: true, enabled_at: '2026-12-01T00:00:00Z' }, ...extra });

const setup = async (page, { failures = 0, users } = {}) => {
    const state = {
        failures,
        mutations: [],
        listRequests: 0,
        types: new Set(),
        users: users ?? [
            account('USR_ALPHA', 'Alice Modelo', 'ativa'),
            account('USR_BETA', 'Bruno Modelo', 'suspensa'),
            account('USR_CARLA', 'Carla Modelo', 'ativa', { profile: 'Administrador', company_names: [] }),
        ],
    };
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route((url) => url.pathname.startsWith('/api/backoffice/directory/users'), (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const [, type, id, action] = url.pathname.replace('/api/backoffice/directory/users', '').split('/');
        if (!type && request.method() === 'GET') {
            state.listRequests += 1;
            if (state.failures > 0) {
                state.failures -= 1;
                return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
            }
            state.types.add(url.searchParams.get('type'));
            const query = (url.searchParams.get('q') || '').toLocaleLowerCase('pt-BR');
            const data = state.users.filter((user) => !query || `${user.name} ${user.email}`.toLocaleLowerCase('pt-BR').includes(query));
            return route.fulfill({ json: { data, meta: { total: data.length, current_page: 1, per_page: 15, last_page: 1 } } });
        }
        if (!type) {
            state.mutations.push({ method: request.method(), id: null, action: 'invite-external' });
            return route.fulfill({ status: 201, json: { message: 'Convite enviado.' } });
        }
        if (action) {
            state.mutations.push({ method: request.method(), id, action, body: request.postDataJSON() });
            return route.fulfill({ json: { message: 'Segundo fator redefinido.', ticket: 'CH-1' } });
        }
        const user = state.users.find((item) => item.type === type && item.id === id);
        return route.fulfill({ json: { ...user } });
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

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
    test(`Usuários: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);

        await page.goto('/backoffice/usuarios');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'users');
        const rows = page.locator('#users-list tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alice Modelo');
        await expect(rows.first().locator('td[data-label="Perfil e empresas"]')).toContainText('GerenteEmpresa Sintética');
        await expect(rows.nth(2).locator('td[data-label="Perfil e empresas"]')).toContainText('Sem empresa vinculada');
        // As contas da equipe ficam em Equipe e acessos: aqui o servidor devolve só as das empresas.
        expect([...state.types]).toEqual(['empresa']);
        await expect(page.locator('#users-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#users-filter-clear')).toBeHidden();
        await expect(page.locator('#users-table-summary')).toHaveText('3 contas encontradas');
        // Status por tom: o texto diz o status; o tom vem de data-tone.
        await expect(rows.first().locator('.backoffice-status[data-tone="success"]')).toHaveText('Ativo');
        await expect(rows.nth(1).locator('.backoffice-status[data-tone="warning"]')).toHaveText('Suspenso');

        // Cabeçalho com uma única ação primária; depois dela, busca e Buscar.
        const invite = page.locator('#user-invite');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(1);
        await expect(invite).toBeEnabled();
        await invite.focus();
        await expectAmberRing(invite);
        const order = [];
        for (let step = 0; step < 6 && order.at(-1) !== 'users-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['users-query', 'users-filter-submit']);
        await expectAmberRing(page.locator('#users-filter-submit'));

        await tabUntil(page, page.locator('#users-query'), { key: 'Shift+Tab', limit: 3 });
        await page.keyboard.type('Bruno');
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(page.locator('#users-table-summary')).toHaveText('1 conta encontrada');
        // A busca vai para a URL, como em Empresas.
        await expect(page).toHaveURL(/\/backoffice\/usuarios\?q=Bruno$/);

        // Limpar filtros aparece com a busca aplicada e devolve a lista completa, com o foco na busca.
        const clear = page.locator('#users-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 4 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(page.locator('#users-query')).toBeFocused();
        await expect(page.locator('#users-query')).toHaveValue('');
        await expect(rows).toHaveCount(3);
        await expect(clear).toBeHidden();
        await expect(page).toHaveURL(/\/backoffice\/usuarios$/);

        // Tabela: a primeira ação da primeira linha vem logo depois da barra de busca,
        // com nome acessível que diz a ação e a conta; a dica mostra só a ação.
        const details = page.getByRole('button', { name: 'Ver detalhes de Alice Modelo', exact: true });
        const steps = await tabUntil(page, details, { limit: 10 });
        expect(steps).toBeLessThanOrEqual(5);
        await expectAmberRing(details);
        await expect(details).toHaveCSS('width', '32px');
        await expect(details).toHaveCSS('height', '32px');
        await expect(details).toHaveAttribute('title', 'Ver detalhes');

        // Detalhe: Enter abre o drawer e o foco entra nele; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        await expect(page.locator('#user-drawer')).toBeVisible();
        await expect(page.locator('#user-view-panel')).toBeVisible();
        await expect(page.locator('#user-drawer-kicker')).toHaveText('Consulta');
        await expect(page.locator('#user-drawer-title')).toHaveText('Alice Modelo');
        await expect.poll(() => focusIsInside(page, '#user-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#user-drawer')).toBeHidden();
        await expect(details).toBeFocused();

        // Segundo fator: o menu do drawer abre a confirmação. Esc fecha sem alterar nada e devolve o foco à linha.
        const dialog = page.getByRole('dialog', { name: 'Redefinir segundo fator?' });
        const openReset = async () => {
            await page.keyboard.press('Enter');
            await expect.poll(() => focusIsInside(page, '#user-drawer')).toBe(true);
            await tabUntil(page, page.locator('#user-drawer-menu-trigger'), { limit: 6 });
            await page.keyboard.press('Enter');
            await tabUntil(page, page.locator('#user-reset-mfa-item'), { limit: 2 });
            await page.keyboard.press('Enter');
            await expect(dialog).toBeVisible();
            await expect(page.locator('#user-action-reason')).toBeFocused();
        };
        await openReset();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(details).toBeFocused();
        expect(state.mutations).toHaveLength(0);

        // De novo: motivo, Tab até o botão e Enter envia uma única vez.
        await openReset();
        await page.keyboard.type('Motivo sintético do roteiro de teclado.');
        await tabUntil(page, page.locator('#user-action-submit'), { limit: 4 });
        await expectAmberRing(page.locator('#user-action-submit'));
        await page.keyboard.press('Enter');
        await expect(dialog).toBeHidden();
        // O shell transforma a mensagem em toast.
        await expect(page.locator('#backoffice-toast-container')).toContainText('Segundo fator redefinido. Chamado CH-1.');
        await expect(details).toBeFocused();
        expect(state.mutations).toEqual([{ method: 'POST', id: 'USR_ALPHA', action: 'reset-mfa', body: { reason: 'Motivo sintético do roteiro de teclado.' } }]);
        expect(errors).toEqual([]);
    });
}

test('Usuários: Novo usuário fecha com Esc e devolve o foco ao botão do cabeçalho', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/usuarios');
    await expect(page.locator('#users-list tr')).toHaveCount(3);
    const invite = page.locator('#user-invite');
    await invite.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => focusIsInside(page, '#user-drawer')).toBe(true);
    await expect(page.locator('#user-form')).toBeVisible();
    await expect(page.locator('#user-drawer-kicker')).toHaveText('Novo usuário');
    await page.keyboard.press('Escape');
    await expect(page.locator('#user-drawer')).toBeHidden();
    await expect(invite).toBeFocused();
    expect(state.mutations).toHaveLength(0);
});

test('Usuários: busca sem resultado explica como sair do filtro', async ({ page }) => {
    await setup(page);
    await page.goto('/backoffice/usuarios?q=inexistente');
    const empty = page.locator('.backoffice-users-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhuma conta encontrada para a busca.');
    await expect(empty).toContainText('Revise o nome ou o e-mail, ou limpe os filtros para ver todas as contas.');
    await expect(page.locator('#users-query')).toHaveValue('inexistente');
    await expect(page.locator('#users-table-summary')).toHaveText('0 contas encontradas');
    const clear = page.locator('#users-filter-clear');
    await expect(clear).toBeVisible();
    await clear.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#users-list tr')).toHaveCount(3);
    await expect(empty).toBeHidden();
    await expect(page.locator('#users-query')).toBeFocused();
});

test('Usuários: lista vazia sem busca convida a convidar', async ({ page }) => {
    await setup(page, { users: [] });
    await page.goto('/backoffice/usuarios');
    const empty = page.locator('.backoffice-users-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhuma conta cadastrada.');
    await expect(empty).toContainText('Use Novo usuário para convidar a primeira conta.');
    await expect(page.locator('#users-filter-clear')).toBeHidden();
});

test('Usuários: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    const state = await setup(page, { failures: 1 });
    await page.goto('/backoffice/usuarios');
    const errorState = page.locator('.backoffice-users-page [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar os usuários.');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('.backoffice-users-page [data-fs-datatable-loading]')).toBeHidden();
    await expect(page.locator('.backoffice-users-page [data-fs-datatable-empty]')).toBeHidden();
    await expect(page.locator('#users-list tr')).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(page.locator('#users-list tr')).toHaveCount(3);
    await expect(errorState).toBeHidden();
    await expect(page.locator('#users-table-summary')).toHaveText('3 contas encontradas');
    await expect(page.getByRole('heading', { name: 'Contas cadastradas', level: 2 })).toBeFocused();
    expect(state.listRequests).toBe(2);
    expect(state.mutations).toHaveLength(0);
});

test('Usuários: atualização da lista com o foco numa linha mantém o foco nela', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/usuarios');
    await expect(page.locator('#users-list tr')).toHaveCount(3);
    const details = page.getByRole('button', { name: 'Ver detalhes de Bruno Modelo', exact: true });
    await page.locator('#users-query').focus();
    await tabUntil(page, details, { limit: 20 });
    // Um redesenho vindo de fora (busca reenviada) troca as linhas: o foco volta ao mesmo botão.
    state.users.unshift(account('USR_NOVA', 'Nova Conta', 'ativa'));
    await page.locator('#users-filter-form').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#users-list tr')).toHaveCount(4);
    await expect(details).toBeFocused();
    // Com o foco fora da lista, o redesenho não o move.
    await page.locator('#users-query').focus();
    await page.locator('#users-filter-form').evaluate((form) => form.requestSubmit());
    await expect.poll(() => state.listRequests).toBe(3);
    await expect(page.locator('#users-list tr')).toHaveCount(4);
    await expect(page.locator('#users-query')).toBeFocused();
    expect(state.mutations).toHaveLength(0);
});
