import { test, expect } from '@playwright/test';
import { chooseRowAction, rowMenuTrigger } from './support/row-actions.mjs';
import { openFilters } from './support/list-filters.mjs';

// Empresas no padrão "Página de lista" (REI-792 etapa 4c, quarta página): a jornada
// inteira funciona só com teclado. Filtros na ordem do Tab, Aplicar e Limpar filtros,
// ações da linha com nome que diz a ação e a empresa, detalhe e edição no drawer com o
// foco de volta à linha, suspender e remover pela confirmação sem campo (alertdialog) e,
// depois de cada redesenho da lista, o foco no botão equivalente da mesma linha ou no
// título da lista quando a linha saiu.

const admin = { id: 'PAD_EMP_KEY', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.companies.view', 'platform.companies.manage'] };
const base = (id, legalName, status, extra = {}) => ({
    id, legal_name: legalName, name: `${legalName.split(' ')[0]} comercial`, document_type: 'cnpj', document_number: '11222333000181',
    status, active_subscriptions: 0, admin_name: `Admin ${legalName.split(' ')[0]}`, admin_email: `${id.toLowerCase()}@example.test`, ...extra,
});

const setup = async (page, { failures = 0, companies } = {}) => {
    const state = {
        failures,
        mutations: [],
        listRequests: 0,
        companies: companies ?? [
            base('CMP_ALPHA', 'Alpha Advocacia Ltda', 'ativa'),
            base('CMP_BETA', 'Beta Imóveis Ltda', 'ativa', { active_subscriptions: 2 }),
            base('CMP_GAMA', 'Gama Consultoria Ltda', 'pendente'),
        ],
    };
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route((url) => url.pathname.startsWith('/api/backoffice/companies'), (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const [, id, action] = url.pathname.replace('/api/backoffice/companies', '').split('/');
        if (!id) {
            state.listRequests += 1;
            if (state.failures > 0) {
                state.failures -= 1;
                return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
            }
            const query = (url.searchParams.get('q') || '').toLocaleLowerCase('pt-BR');
            const status = url.searchParams.get('status') || '';
            const data = state.companies.filter((company) => (!query || company.legal_name.toLocaleLowerCase('pt-BR').includes(query)) && (!status || company.status === status));
            return route.fulfill({ json: { data, meta: { total: data.length, current_page: 1, per_page: 15, last_page: 1 }, summary: {} } });
        }
        const company = state.companies.find((item) => item.id === id);
        if (request.method() === 'GET') {
            return route.fulfill({ json: { company: { ...company, version: 1, subscriptions_count: company.active_subscriptions, created_at: '2026-09-01T12:00:00.000Z', admin: { name: company.admin_name, cpf: '52998224725', email: company.admin_email } } } });
        }
        state.mutations.push({ method: request.method(), id, action: action || null, body: request.postDataJSON?.() ?? null });
        if (request.method() === 'DELETE') state.companies = state.companies.filter((item) => item.id !== id);
        if (action === 'deactivate') company.status = 'suspensa';
        if (action === 'activate') company.status = 'ativa';
        if (request.method() === 'PATCH') company.legal_name = request.postDataJSON().legal_name;
        return route.fulfill({ json: { company } });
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
    test(`Empresas: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);

        await page.goto('/backoffice/empresas');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
        const rows = page.locator('#company-list tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alpha Advocacia Ltda');
        await expect(rows.first().locator('td[data-label="Documento"]')).toContainText('11.222.333/0001-81');
        await expect(page.locator('#company-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#company-filter-clear')).toBeHidden();
        await expect(page.locator('#company-table-summary')).toHaveText('3 empresas encontradas');
        // Status por tom: o texto diz o status; o tom vem de data-tone.
        await expect(rows.first().locator('.backoffice-status[data-tone="success"]')).toHaveText('Ativa');
        await expect(rows.nth(2).locator('.backoffice-status[data-tone="info"]')).toHaveText('Pendente');

        // Cabeçalho com uma única ação primária; depois dela, busca, status e Aplicar.
        const create = page.locator('#company-create');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(1);
        await create.focus();
        await expectAmberRing(create);
        await openFilters(page);
        await create.focus();
        const order = [];
        for (let step = 0; step < 8 && order.at(-1) !== 'company-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['company-query', 'company-filters-toggle', 'company-status', 'company-filter-submit']);
        await expectAmberRing(page.locator('#company-filter-submit'));

        await tabUntil(page, page.locator('#company-query'), { key: 'Shift+Tab', limit: 4 });
        await page.keyboard.type('Gama');
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(page.locator('#company-table-summary')).toHaveText('1 empresa encontrada');
        // Os filtros vão para a URL, como em Assinaturas.
        await expect(page).toHaveURL(/\/backoffice\/empresas\?q=Gama$/);

        // Limpar filtros aparece com filtro ativo e devolve a lista completa, com o foco na busca.
        const clear = page.locator('#company-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 6 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(page.locator('#company-query')).toBeFocused();
        await expect(page.locator('#company-query')).toHaveValue('');
        await expect(rows).toHaveCount(3);
        await expect(clear).toBeHidden();
        await expect(page).toHaveURL(/\/backoffice\/empresas$/);

        // Tabela: a primeira ação da primeira linha vem logo depois da barra de filtros,
        // com nome acessível que diz a ação e a empresa.
        const details = page.getByRole('button', { name: 'Ver dados da empresa Alpha Advocacia Ltda', exact: true });
        const steps = await tabUntil(page, details, { limit: 10 });
        expect(steps).toBeLessThanOrEqual(6);
        await expectAmberRing(details);
        await expect(details).toHaveText('Ver dados');
        await expect(details).toHaveCSS('height', '32px');

        // Detalhe: Enter abre o drawer e o foco entra nele; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        await expect(page.locator('#company-drawer')).toBeVisible();
        await expect(page.locator('#company-view-panel')).toBeVisible();
        await expect(page.locator('#company-drawer-kicker')).toHaveText('Consulta');
        await expect.poll(() => focusIsInside(page, '#company-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#company-drawer')).toBeHidden();
        await expect(details).toBeFocused();

        // Edição: salvar fecha o drawer, a lista é redesenhada e o foco volta ao Editar da mesma linha.
        const edit = page.getByRole('button', { name: 'Editar empresa Alpha Advocacia Ltda', exact: true, includeHidden: true });
        await tabUntil(page, rowMenuTrigger(edit), { limit: 3 });
        await expectAmberRing(rowMenuTrigger(edit));
        await chooseRowAction(page, edit);
        await expect.poll(() => focusIsInside(page, '#company-drawer')).toBe(true);
        await tabUntil(page, page.locator('#company-legal-name'), { limit: 6 });
        await page.keyboard.press('End');
        await page.keyboard.type(' ME');
        await page.keyboard.press('Enter');
        await expect(page.locator('#company-drawer')).toBeHidden();
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Alpha Advocacia Ltda ME');
        await expect(rowMenuTrigger(page.getByRole('button', { name: 'Editar empresa Alpha Advocacia Ltda ME', exact: true, includeHidden: true }))).toBeFocused();
        expect(state.mutations.map(({ method, id }) => `${method} ${id}`)).toEqual(['PATCH CMP_ALPHA']);

        // Suspender: confirmação sem campo (alertdialog). Esc não altera nada.
        const suspend = page.getByRole('button', { name: 'Suspender empresa Alpha Advocacia Ltda ME', exact: true, includeHidden: true });
        await tabUntil(page, rowMenuTrigger(suspend), { limit: 3 });
        await expectAmberRing(rowMenuTrigger(suspend));
        await chooseRowAction(page, suspend);
        const dialog = page.getByRole('alertdialog', { name: 'Suspender esta empresa?' });
        await expect(dialog).toBeVisible();
        // O foco começa em Voltar: Enter por engano não suspende.
        await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(rowMenuTrigger(suspend)).toBeFocused();
        expect(state.mutations).toHaveLength(1);

        // De novo: Tab até Suspender empresa e Enter confirma uma única vez.
        await chooseRowAction(page, suspend);
        await expect(dialog).toBeVisible();
        await tabUntil(page, dialog.getByRole('button', { name: 'Suspender empresa', exact: true }), { limit: 4 });
        await page.keyboard.press('Enter');
        await expect.poll(() => state.mutations.length).toBe(2);
        expect(state.mutations[1]).toMatchObject({ method: 'POST', id: 'CMP_ALPHA', action: 'deactivate' });
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        // O shell transforma a mensagem em toast (a recarga da lista limpa o #company-message depois).
        await expect(page.locator('#backoffice-toast-container')).toContainText('Empresa desativada.');
        await expect(rows.first().locator('.backoffice-status[data-tone="warning"]')).toHaveText('Suspensa');
        // A linha foi redesenhada: o foco vai para a ação equivalente, Reativar, da mesma linha.
        await expect(rowMenuTrigger(page.getByRole('button', { name: 'Reativar empresa Alpha Advocacia Ltda ME', exact: true, includeHidden: true }))).toBeFocused();

        // Remover: a linha sai da lista e o foco vai ao título da lista.
        const remove = page.getByRole('button', { name: 'Excluir empresa Alpha Advocacia Ltda ME', exact: true, includeHidden: true });
        await tabUntil(page, rowMenuTrigger(remove), { limit: 3 });
        await expectAmberRing(rowMenuTrigger(remove));
        await chooseRowAction(page, remove);
        const removeDialog = page.getByRole('alertdialog', { name: 'Remover esta empresa?' });
        await expect(removeDialog).toBeVisible();
        await tabUntil(page, removeDialog.getByRole('button', { name: 'Remover empresa', exact: true }), { limit: 4 });
        await page.keyboard.press('Enter');
        await expect.poll(() => state.mutations.length).toBe(3);
        expect(state.mutations[2]).toMatchObject({ method: 'DELETE', id: 'CMP_ALPHA' });
        await expect(rows).toHaveCount(2);
        await expect(page.getByRole('heading', { name: 'Empresas cadastradas', level: 2 })).toBeFocused();
        expect(state.mutations).toHaveLength(3);
        expect(errors).toEqual([]);
    });
}

test('Empresas: Nova empresa fecha com Esc e devolve o foco ao botão do cabeçalho', async ({ page }) => {
    await setup(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#company-list tr')).toHaveCount(3);
    const create = page.locator('#company-create');
    await create.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => focusIsInside(page, '#company-drawer')).toBe(true);
    await expect(page.locator('#company-form')).toBeVisible();
    await expect(page.locator('#company-drawer-kicker')).toHaveText('Empresas');
    await page.keyboard.press('Escape');
    await expect(page.locator('#company-drawer')).toBeHidden();
    await expect(create).toBeFocused();
});

test('Empresas: status filtra pelo teclado e a lista vazia explica como sair do filtro', async ({ page }) => {
    await setup(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#company-list tr')).toHaveCount(3);
    await openFilters(page);
    await page.locator('#company-status').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    await expect(page.locator('#company-filter-submit')).toBeFocused();
    await page.keyboard.press('Enter');
    const empty = page.locator('.backoffice-companies-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhuma empresa encontrada com os filtros informados.');
    await expect(page.locator('#company-table-summary')).toHaveText('0 empresas encontradas');
    await expect(page.locator('#company-filter-clear')).toBeVisible();
    await expect(page).toHaveURL(/status=suspensa/);
});

test('Empresas: lista vazia sem filtro convida a cadastrar', async ({ page }) => {
    await setup(page, { companies: [] });
    await page.goto('/backoffice/empresas');
    const empty = page.locator('.backoffice-companies-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhuma empresa cadastrada.');
    await expect(empty).toContainText('Use Nova empresa para cadastrar a primeira.');
    await expect(page.locator('#company-filter-clear')).toBeHidden();
});

test('Empresas: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    const state = await setup(page, { failures: 1 });
    await page.goto('/backoffice/empresas');
    const errorState = page.locator('.backoffice-companies-page [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar as empresas.');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('.backoffice-companies-page [data-fs-datatable-loading]')).toBeHidden();
    await expect(page.locator('.backoffice-companies-page [data-fs-datatable-empty]')).toBeHidden();
    await expect(page.locator('#company-list tr')).toHaveCount(0);
    await expect(page.locator('#company-table-summary')).toHaveText('Lista indisponível');
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(page.locator('#company-list tr')).toHaveCount(3);
    await expect(errorState).toBeHidden();
    await expect(page.locator('#company-table-summary')).toHaveText('3 empresas encontradas');
    await expect(page.getByRole('heading', { name: 'Empresas cadastradas', level: 2 })).toBeFocused();
    expect(state.listRequests).toBe(2);
});

test('Empresas: atualização da lista com o foco numa linha mantém o foco nela', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#company-list tr')).toHaveCount(3);
    const edit = page.getByRole('button', { name: 'Editar empresa Beta Imóveis Ltda', exact: true, includeHidden: true });
    await tabUntil(page, rowMenuTrigger(edit), { limit: 22 });
    // Um redesenho vindo de fora (outra aba concluiu a operação, filtro reenviado) troca as linhas.
    state.companies.unshift(base('CMP_NOVA', 'Nova Empresa Ltda', 'ativa'));
    await page.locator('#company-filter-form').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#company-list tr')).toHaveCount(4);
    await expect(rowMenuTrigger(edit)).toBeFocused();
    // O nome, que abre a ficha, também guarda o foco.
    const record = page.getByRole('link', { name: 'Beta Imóveis Ltda', exact: true });
    await record.focus();
    await page.locator('#company-filter-form').evaluate((form) => form.requestSubmit());
    await expect.poll(() => state.listRequests).toBe(3);
    await expect(page.locator('#company-list tr')).toHaveCount(4);
    await expect(page.locator('[data-fs-datatable-loading]')).toBeHidden();
    await expect(record).toBeFocused();
    // Com o foco fora da lista, o redesenho não o move.
    await page.locator('#company-query').focus();
    await page.locator('#company-filter-form').evaluate((form) => form.requestSubmit());
    await expect.poll(() => state.listRequests).toBe(4);
    await expect(page.locator('#company-query')).toBeFocused();
});
