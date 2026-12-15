import { test, expect } from '@playwright/test';

// Usuários no padrão "Página de lista" (REI-792 etapa 4c, segunda página): a jornada
// inteira funciona só com teclado. Busca na ordem do Tab, Buscar e Limpar filtros,
// ações da linha com nome que diz a ação e a conta, detalhe e edição no drawer com o
// foco de volta à linha, bloqueio pelo modal com motivo (Esc não altera nada, confirmar
// envia uma única vez) e, depois de cada redesenho da lista, o foco no botão
// equivalente da mesma linha ou no título da lista.

const admin = { id: 'PAD_USR_KEY', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.users.view', 'platform.security.manage'] };
const internal = (id, name, status, extra = {}) => ({ id, name, email: `${id.toLowerCase()}@example.test`, type: 'plataforma', role: 'administrador_comercial', status, company_count: 0, ...extra });

const setup = async (page, { failures = 0, users } = {}) => {
    const state = {
        failures,
        mutations: [],
        listRequests: 0,
        users: users ?? [
            internal('PAD_ALPHA', 'Alice Interna', 'ativo'),
            internal('PAD_BETA', 'Bruno Interno', 'bloqueado'),
            { id: 'USR_CARLA', name: 'Carla Externa', email: 'carla@example.test', type: 'empresa', status: 'ativa', profile: 'Administrador', company_names: ['Empresa Sintética'], company_count: 1 },
        ],
    };
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route((url) => url.pathname.startsWith('/api/backoffice/directory/users'), (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const [, type, id] = url.pathname.replace('/api/backoffice/directory/users', '').split('/');
        if (!type && request.method() === 'GET') {
            state.listRequests += 1;
            if (state.failures > 0) {
                state.failures -= 1;
                return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
            }
            const query = (url.searchParams.get('q') || '').toLocaleLowerCase('pt-BR');
            const data = state.users.filter((user) => !query || `${user.name} ${user.email}`.toLocaleLowerCase('pt-BR').includes(query));
            return route.fulfill({ json: { data, meta: { total: data.length, current_page: 1, per_page: 15, last_page: 1 } } });
        }
        if (!type) {
            state.mutations.push({ method: request.method(), id: null, action: 'invite-external' });
            return route.fulfill({ status: 201, json: { message: 'Convite enviado.' } });
        }
        const user = state.users.find((item) => item.type === type && item.id === id);
        return route.fulfill({ json: { ...user } });
    });
    await page.route((url) => url.pathname.startsWith('/api/backoffice/admins/'), (route) => {
        const request = route.request();
        const [id, action] = new URL(request.url()).pathname.replace('/api/backoffice/admins/', '').split('/');
        state.mutations.push({ method: request.method(), id, action, body: request.postDataJSON?.() ?? null });
        const user = state.users.find((item) => item.id === id);
        if (action === 'block') user.status = 'bloqueado';
        if (action === 'unblock') user.status = 'ativo';
        if (action === 'deactivate') user.status = 'desativado';
        if (action === 'profile') user.name = request.postDataJSON().name;
        return route.fulfill({ json: { message: action === 'profile' ? 'Dados atualizados.' : 'Ação registrada.' } });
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
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alice Interna');
        await expect(rows.first().locator('td[data-label="Tipo"]')).toHaveText('Usuário interno - FokusCloud');
        await expect(rows.nth(2).locator('td[data-label="Perfil ou vínculos"]')).toContainText('Empresa Sintética');
        await expect(page.locator('#users-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#users-filter-clear')).toBeHidden();
        await expect(page.locator('#users-table-summary')).toHaveText('3 contas encontradas');
        // Status por tom: o texto diz o status; o tom vem de data-tone.
        await expect(rows.first().locator('.backoffice-status[data-tone="success"]')).toHaveText('Ativo');
        await expect(rows.nth(1).locator('.backoffice-status[data-tone="warning"]')).toHaveText('Bloqueado');
        // Conta externa: só "Ver detalhes" na linha; as ações de segurança são das contas internas.
        await expect(rows.nth(2).locator('[data-user-action]')).toHaveCount(1);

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
        const details = page.getByRole('button', { name: 'Ver detalhes de Alice Interna', exact: true });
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
        await expect(page.locator('#user-drawer-title')).toHaveText('Alice Interna');
        await expect.poll(() => focusIsInside(page, '#user-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#user-drawer')).toBeHidden();
        await expect(details).toBeFocused();

        // Edição: salvar fecha o drawer, a lista é redesenhada e o foco volta ao Editar da mesma linha.
        const edit = page.getByRole('button', { name: 'Editar conta de Alice Interna', exact: true });
        await tabUntil(page, edit, { limit: 3 });
        await page.keyboard.press('Enter');
        await expect.poll(() => focusIsInside(page, '#user-drawer')).toBe(true);
        await expect(page.locator('#user-drawer-kicker')).toHaveText('Edição interna');
        await tabUntil(page, page.locator('#user-name'), { limit: 6 });
        await page.keyboard.press('End');
        await page.keyboard.type(' Silva');
        await page.keyboard.press('Enter');
        await expect(page.locator('#user-drawer')).toBeHidden();
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alice Interna Silva');
        await expect(page.getByRole('button', { name: 'Editar conta de Alice Interna Silva', exact: true })).toBeFocused();
        expect(state.mutations.map(({ method, id, action }) => `${method} ${id} ${action}`)).toEqual(['PATCH PAD_ALPHA profile']);

        // Bloquear: o modal pede motivo. Esc fecha sem alterar nada e devolve o foco ao botão.
        const block = page.getByRole('button', { name: 'Bloquear conta de Alice Interna Silva', exact: true });
        await tabUntil(page, block, { limit: 3 });
        await expectAmberRing(block);
        await expect(block).toHaveAttribute('title', 'Bloquear');
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Bloquear conta' });
        await expect(dialog).toBeVisible();
        await expect(page.locator('#user-action-reason')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(block).toBeFocused();
        expect(state.mutations).toHaveLength(1);

        // De novo: motivo, Tab até Confirmar e Enter envia uma única vez.
        await page.keyboard.press('Enter');
        await expect(dialog).toBeVisible();
        await expect(page.locator('#user-action-reason')).toBeFocused();
        await page.keyboard.type('Motivo sintético do roteiro de teclado.');
        await tabUntil(page, page.locator('#user-action-submit'), { limit: 4 });
        await expectAmberRing(page.locator('#user-action-submit'));
        await page.keyboard.press('Enter');
        await expect.poll(() => state.mutations.length).toBe(2);
        expect(state.mutations[1]).toMatchObject({ method: 'POST', id: 'PAD_ALPHA', action: 'block', body: { reason: 'Motivo sintético do roteiro de teclado.' } });
        await expect(dialog).toBeHidden();
        // O shell transforma a mensagem em toast.
        await expect(page.locator('#backoffice-toast-container')).toContainText('Ação de segurança concluída.');
        await expect(rows.first().locator('.backoffice-status[data-tone="warning"]')).toHaveText('Bloqueado');
        // A linha foi redesenhada: o foco vai para a ação equivalente, Desbloquear, da mesma linha.
        await expect(page.getByRole('button', { name: 'Desbloquear conta de Alice Interna Silva', exact: true })).toBeFocused();
        expect(state.mutations).toHaveLength(2);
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
    const edit = page.getByRole('button', { name: 'Editar conta de Bruno Interno', exact: true });
    await page.locator('#users-query').focus();
    await tabUntil(page, edit, { limit: 20 });
    // Um redesenho vindo de fora (busca reenviada) troca as linhas: o foco volta ao mesmo botão.
    state.users.unshift(internal('PAD_NOVA', 'Nova Conta Interna', 'ativo'));
    await page.locator('#users-filter-form').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#users-list tr')).toHaveCount(4);
    await expect(edit).toBeFocused();
    // Com o foco fora da lista, o redesenho não o move.
    await page.locator('#users-query').focus();
    await page.locator('#users-filter-form').evaluate((form) => form.requestSubmit());
    await expect.poll(() => state.listRequests).toBe(3);
    await expect(page.locator('#users-list tr')).toHaveCount(4);
    await expect(page.locator('#users-query')).toBeFocused();
    expect(state.mutations).toHaveLength(0);
});
