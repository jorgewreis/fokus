import { AxeBuilder } from '@axe-core/playwright';
import { test, expect } from '@playwright/test';

// Paleta de comandos: o campo do cabeçalho (Ctrl+K) deixa de só buscar e passa a
// executar. Os comandos saem do registro de páginas (backoffice-router.js) e
// respeitam o perfil; os registros continuam vindo de /api/backoffice/search.
const superAdmin = {
    id: 'PAD_PALETA', name: 'Admin Paleta', role: 'superadministrador',
    permissions: ['platform.access', 'platform.dashboard.view', 'platform.security.manage', 'platform.catalog.manage', 'platform.catalog.publish', 'platform.users.view', 'platform.companies.view', 'platform.companies.manage', 'platform.subscriptions.manage', 'platform.payments.view', 'platform.vouchers.manage', 'platform.product_interests.manage', 'platform.audit.view_all', 'platform.audit.view_commercial', 'platform.reconciliation.view', 'platform.refunds.request'],
};
const emptyList = { data: [], meta: { total: 0, current_page: 1, last_page: 1, per_page: 15 } };

const setup = async (page, { admin = superAdmin, groups = [] } = {}) => {
    const searches = [];
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/search?**', (route) => {
        searches.push(new URL(route.request().url()).searchParams.get('q'));
        return route.fulfill({ json: { groups } });
    });
    for (const path of ['payments', 'refunds', 'reconciliation']) await page.route(`**/api/backoffice/${path}?**`, (route) => route.fulfill({ json: emptyList }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    return { searches };
};

const field = (page) => page.getByRole('combobox', { name: 'Buscar ou executar um comando' });
const palette = (page) => page.locator('#admin-global-search-results');
const chosen = (page) => palette(page).locator('[aria-selected="true"]');
const group = (page, name) => palette(page).getByRole('group', { name, exact: true });

test('Ctrl+K abre a paleta com as ações e as páginas do perfil', async ({ page }) => {
    await setup(page);
    await expect(palette(page)).toBeHidden();
    await page.keyboard.press('Control+k');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(group(page, 'Ações').getByRole('option')).toHaveText([/^Nova empresa/, /^Novo usuário/, /^Nova assinatura/, /^Novo voucher/, /^Novo produto/, /^Novo módulo/, /^Novo plano/, /^Abrir chamado/, /^Convidar administrador/]);
    await expect(group(page, 'Ir para').getByRole('option')).toHaveCount(22);
    // Cada item diz onde fica: a ação mostra a página, a página mostra a área.
    await expect(group(page, 'Ações').getByRole('option', { name: 'Nova assinatura' })).toContainText('Assinaturas');
    await expect(group(page, 'Ir para').getByRole('option', { name: /^Planos/ })).toContainText('Catálogo');
    await expect(page.locator('#admin-global-search-status')).toHaveText('31 comandos. Digite para filtrar ou use as setas para percorrer.');
    // Nada vem escolhido sem texto: Enter não executa ação por engano.
    await expect(chosen(page)).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeVisible();
    // Esc fecha e limpa, sem tirar o foco do campo.
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(field(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(field(page)).toBeFocused();
});

test('passar pelo campo com Tab não abre a paleta nem põe os itens na ordem de teclado', async ({ page }) => {
    await setup(page);
    await field(page).focus();
    await expect(palette(page)).toBeHidden();
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    // Tab sai do campo direto para o próximo controle do cabeçalho e a paleta fecha.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Avisos da plataforma' })).toBeFocused();
    await expect(palette(page)).toBeHidden();
});

test('digitar filtra na hora, sem acento, e Enter executa o primeiro comando', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('modulo');
    await expect(palette(page).getByRole('option')).toHaveText([/^Módulos(?! por)/, /^Módulos por plano/, /^Novo módulo/]);
    await field(page).fill('planos');
    await expect(palette(page).getByRole('option')).toHaveText([/^Planos/, /^Novo plano/]);
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscription-plans');
    await expect(page).toHaveURL(/\/backoffice\/planos$/);
    // Depois de executar, a paleta fecha e o campo fica limpo para o próximo comando.
    await expect(palette(page)).toBeHidden();
    await expect(field(page)).toHaveValue('');
});

test('setas percorrem os itens e Enter no item executa a ação na página dela', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { window.__sameDocument = true; });
    await page.keyboard.press('Control+k');
    await page.keyboard.type('novo');
    const items = palette(page).getByRole('option');
    await expect(chosen(page)).toHaveText(/^Novo usuário/);
    await expect(items).toHaveText([/^Novo usuário/, /^Novo voucher/, /^Novo produto/, /^Novo módulo/, /^Novo plano/, /^Abrir chamado/, /^Convidar administrador/]);
    await page.keyboard.press('ArrowDown');
    await expect(chosen(page)).toHaveText(/^Novo voucher/);
    await page.keyboard.press('ArrowDown');
    await expect(chosen(page)).toHaveText(/^Novo produto/);
    await page.keyboard.press('ArrowDown');
    await expect(chosen(page)).toHaveText(/^Novo módulo/);
    // O foco não sai do campo; o leitor de tela segue o item por aria-activedescendant.
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveAttribute('aria-activedescendant', await chosen(page).getAttribute('id'));
    await page.keyboard.press('ArrowUp');
    await expect(chosen(page)).toHaveText(/^Novo produto/);
    await page.keyboard.press('Enter');
    // "Novo produto": abre Produtos e a gaveta de cadastro, sem recarregar o backoffice.
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'products');
    await expect(page.locator('#product-drawer')).toBeVisible();
    await expect(palette(page)).toBeHidden();
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
});

test('ação da página já aberta não recarrega a página', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { document.querySelector('[data-backoffice-mount]').dataset.sameMount = 'sim'; });
    await page.keyboard.press('Control+k');
    await page.keyboard.type('nova empresa');
    await palette(page).getByRole('option', { name: 'Nova empresa' }).click();
    await expect(page.locator('#company-drawer')).toBeVisible();
    await expect(page.locator('[data-backoffice-mount]')).toHaveAttribute('data-same-mount', 'sim');
});

test('"estorno" acha Reembolsos, que abre na própria página', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('estorno');
    await expect(palette(page).getByRole('option')).toHaveText([/^Reembolsos/]);
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'refunds');
    await expect(page.locator('#billing-refunds-panel')).toBeVisible();
});

test('registros encontrados no servidor vêm depois dos comandos e abrem sem recarregar', async ({ page }) => {
    const { searches } = await setup(page, { groups: [
        { label: 'Empresas', items: [{ title: 'Empresa Beta', subtitle: 'Empresa · ATIVA', href: '/backoffice/empresa?id=COM_BETA' }] },
        { label: 'Usuários', items: [] },
        { label: 'Assinaturas', items: [{ title: 'Empresa Beta', subtitle: 'Assinatura · Fokus Law · ativa', href: '/backoffice/assinaturas?q=Empresa%20Beta' }] },
    ] });
    await page.evaluate(() => { window.__sameDocument = true; });
    await page.keyboard.press('Control+k');
    await page.keyboard.type('emp');
    // Os comandos aparecem antes de o servidor responder; os registros entram em seguida.
    await expect(palette(page).getByRole('option').first()).toHaveText(/^Empresas/);
    await expect(group(page, 'Empresas').getByRole('option')).toHaveText([/^Empresa Beta/]);
    await expect(palette(page).locator('strong')).toHaveText(['Ir para', 'Ações', 'Empresas', 'Assinaturas']);
    await expect(page.locator('#admin-global-search-status')).toHaveText('4 resultados. Use as setas para percorrer e Enter para abrir.');
    expect(searches).toEqual(['emp']);
    await group(page, 'Empresas').getByRole('option', { name: /Empresa Beta/ }).click();
    await expect(page).toHaveURL(/\/backoffice\/empresa\?id=COM_BETA$/);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'company-record');
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
    await expect(palette(page)).toBeHidden();
});

test('sem comando nem registro, a paleta diz que nada foi encontrado', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('zzzz');
    await expect(palette(page)).toContainText('Nenhum resultado encontrado.');
    await expect(page.locator('#admin-global-search-status')).toHaveText('Nenhum resultado encontrado.');
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
});

test('o perfil só vê os comandos do que pode abrir e executar', async ({ page }) => {
    await setup(page, { admin: { id: 'PAD_COMERCIAL', name: 'Comercial', role: 'administrador_comercial', permissions: ['platform.access', 'platform.dashboard.view', 'platform.companies.view', 'platform.users.view', 'platform.subscriptions.manage'] } });
    await page.keyboard.press('Control+k');
    await expect(group(page, 'Ações').getByRole('option')).toHaveText([/^Nova assinatura/]);
    await expect(group(page, 'Ir para').getByRole('option')).toHaveText([/^Hoje/, /^Empresas/, /^Usuários/, /^Assinaturas/]);
    await field(page).fill('novo usuario');
    await expect(palette(page)).toContainText('Nenhum resultado encontrado.');
});

test('ação indisponível na página é avisada e não some em silêncio', async ({ page }) => {
    await setup(page);
    // A página chega com o botão desativado: a paleta abre a página e avisa, sem forçar o clique.
    await page.route('**/backoffice/pages/vouchers.html?**', async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace('id="voucher-create"', 'id="voucher-create" disabled');
        await route.fulfill({ response, body });
    });
    await page.route('**/api/backoffice/vouchers?**', (route) => route.fulfill({ json: emptyList }));
    await page.keyboard.press('Control+k');
    await page.keyboard.type('novo voucher');
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'vouchers');
    await expect(page.locator('#backoffice-toast-container')).toContainText('Novo voucher não está disponível agora nesta página.');
    await expect(page.locator('#voucher-drawer')).toBeHidden();
});

test('em tela estreita a paleta cabe na tela e os itens têm área de toque', async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 760, height: 600 });
    await field(page).click();
    await expect(palette(page)).toBeVisible();
    const box = await palette(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(760);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    const item = await palette(page).getByRole('option').first().boundingBox();
    expect(item.height).toBeGreaterThanOrEqual(44);
});

test('falha na busca de registros avisa e mantém os comandos', async ({ page }) => {
    await setup(page);
    await page.route('**/api/backoffice/search?**', (route) => route.fulfill({ status: 500, json: { message: 'falha' } }));
    await page.keyboard.press('Control+k');
    await page.keyboard.type('planos');
    await expect(page.locator('#backoffice-toast-container')).toContainText('Não foi possível buscar os registros.');
    await expect(palette(page).getByRole('option')).toHaveText([/^Planos/, /^Novo plano/]);
});

test('registros que chegam depois não mudam o item escolhido', async ({ page }) => {
    await setup(page);
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/backoffice/search?**', async (route) => {
        await released;
        await route.fulfill({ json: { groups: [{ label: 'Empresas', items: [{ title: 'Empresa Beta', subtitle: 'Empresa', href: '/backoffice/empresa?id=COM_BETA' }] }] } });
    });
    await page.keyboard.press('Control+k');
    const requested = page.waitForRequest('**/api/backoffice/search?**');
    await page.keyboard.type('emp');
    await page.keyboard.press('ArrowDown');
    await requested;
    release();
    await expect(group(page, 'Empresas').getByRole('option')).toHaveCount(1);
    await expect(palette(page).getByRole('option', { name: 'Nova empresa' })).toHaveAttribute('aria-selected', 'true');
});

for (const theme of ['light', 'dark']) test(`paleta aberta sem violações de acessibilidade, tema ${theme}`, async ({ page }) => {
    await setup(page);
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => {}))));
    const { violations } = await new AxeBuilder({ page }).include('.admin-final-header').analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([]);
});
