import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const permissions = ['platform.catalog.manage', 'platform.catalog.publish'];
const law = (status, name = null, requires = []) => ({ status, name, requires });
const module = (id, name, changes = {}) => ({ id, code: id.toLowerCase(), module_code: 'processos', name, status: 'ativo', situation: 'publicado', plan_ids: ['PLN-1'], requires: [], law: law('reconhecido', 'Gestão de Processos'), ...changes });
const review = (changes = {}) => ({
    products: [{ code: 'law', name: 'Fokus Law' }, { code: 'lead', name: 'Fokus Lead' }],
    product: { id: 'PRD-LAW', code: 'law', name: 'Fokus Law', release_version: 'v2.0', version: 2, published_at: '2026-12-10T13:00:00Z', sales: 'bloqueadas' },
    plans: [
        { id: 'PLN-1', code: 'law-cartorio', name: 'Cartório Criminal', status: 'ativo', monthly_amount: 99.5, subscriptions: 1 },
        { id: 'PLN-2', code: 'law-audiencias', name: 'Audiências', status: 'pausado', monthly_amount: 19.9, subscriptions: 0 },
    ],
    modules: [
        module('MOD-1', 'Processos do Cartório', { plan_ids: ['PLN-1', 'PLN-2'] }),
        module('MOD-2', 'Expedições do Cartório', { module_code: 'expedicoes', situation: 'alterado', requires: ['Processos do Cartório'], law: law('reconhecido', 'Gestão de Expedições', ['Gestão de Processos']) }),
        module('MOD-3', 'Audiências do Cartório', { module_code: 'audiencias', plan_ids: [], law: law('sem_correspondencia') }),
        module('MOD-4', 'Tarefas do Escritório', { module_code: 'tarefas', plan_ids: [], status: 'pausado', situation: 'retirado', law: law('portal') }),
    ],
    changes: [
        { type: 'plan', id: 'PLN-1', code: 'law-cartorio', name: 'Cartório Criminal', kind: 'alterado', fields: [{ field: 'monthly_amount', from: 93.5, to: 99.5 }, { field: 'modules', added: ['Réus'], removed: ['Relatórios'] }] },
        { type: 'module', id: 'MOD-2', code: 'expedicoes', name: 'Expedições do Cartório', kind: 'alterado', fields: [{ field: 'name', from: 'Gestão de Expedições', to: 'Expedições do Cartório' }, { field: 'description' }] },
        { type: 'module', id: 'MOD-4', code: 'tarefas', name: 'Tarefas do Escritório', kind: 'retirado', fields: [] },
    ],
    blockers: [],
    law_alerts: [
        { kind: 'sem_correspondencia', module: 'Audiências do Cartório', code: 'audiencias' },
        { kind: 'falta_dependencia', plan: 'Audiências', module: 'Expedições do Cartório', requires: 'Gestão de Processos' },
    ],
    impact: { companies: 2, law_units: 7, price_changes: 1 },
    fingerprint: 'a'.repeat(64),
    publications: [
        { version: 2, release_version: 'v2.0', reason: 'Novo plano', published_at: '2026-12-10T13:00:00Z', published_by: 'Equipe Sintética' },
        { version: 1, release_version: 'v1.0', reason: 'Primeira publicação', published_at: '2026-11-10T13:00:00Z', published_by: null },
    ],
    publications_total: 2,
    ...changes,
});
const upToDate = () => review({ changes: [], impact: { companies: 0, law_units: 0, price_changes: 0 }, product: { ...review().product, sales: 'abertas' } });

const open = async (page, path, { width = 1440, granted = permissions, respond = () => review() } = {}) => {
    const requests = [];
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: { id: 'PAD_CAT', name: 'Admin sintético', role: 'superadministrador', permissions: granted } } }));
    await page.route('**/api/backoffice/catalog/**', (route) => {
        const request = route.request();
        const url = new URL(request.url());
        requests.push({ method: request.method(), path: url.pathname.replace('/api/backoffice/catalog/', ''), query: Object.fromEntries(url.searchParams), body: request.postDataJSON() });
        const answer = respond(requests.at(-1));
        return route.fulfill(answer.status ? { status: answer.status, json: { message: answer.message } } : { json: answer });
    });
    await page.goto(path);
    return requests;
};
const matrix = '/backoffice/catalogo';
const publications = '/backoffice/publicacoes';
const row = (scope, name) => scope.getByRole('row', { name: new RegExp(`^${name}`) });
const metric = (page, label) => page.locator('.backoffice-metric').filter({ hasText: label });
const next = (page) => page.getByRole('region', { name: 'Próxima publicação' });

test('módulos por plano mostram o que cada código libera no Law e a situação', async ({ page }) => {
    const requests = await open(page, matrix);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'catalog-matrix');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Módulos por plano');
    await expect(page.getByRole('navigation', { name: 'Seções de Catálogo' }).getByRole('link')).toHaveText(['Módulos por plano', 'Publicações', 'Produtos', 'Módulos', 'Planos']);
    await expect(page.getByRole('columnheader')).toHaveText([/^Módulo$/, /Cartório CriminalR\$\s99,50/, /AudiênciasPausado/, /O que libera no Law/, /Situação/]);

    const works = row(page, 'Expedições do Cartório');
    await expect(works.getByRole('cell')).toHaveText(['Incluído', 'Não incluído', /Gestão de Expedições\s*Exige Gestão de Processos/, 'Alterado']);
    await expect(works).toContainText('Depende de Processos do Cartório');
    await expect(row(page, 'Audiências do Cartório')).toContainText('Sem correspondência');
    await expect(row(page, 'Tarefas do Escritório')).toContainText('Law de advocacia, no portal');
    await expect(row(page, 'Tarefas do Escritório')).toContainText('Sai do catálogo');

    await expect(metric(page, 'Versão publicada')).toContainText('v2.0');
    await expect(metric(page, 'Alterações no rascunho')).toContainText('3');
    await expect(metric(page, 'Empresas afetadas')).toHaveText(/2\s*7 unidades do Law/);
    await expect(page.locator('.catalog-notice')).toContainText('novas contratações ficam bloqueadas');
    await expect(page.locator('.catalog-notice')).toContainText('Os contratos vigentes mantêm os módulos e o preço');
    const alerts = page.getByRole('region', { name: 'Conferência com o Law' });
    await expect(alerts).toContainText('O código audiencias não corresponde a nenhum módulo do Law, e quem contrata não recebe nada dele lá: Audiências do Cartório.');
    await expect(alerts).toContainText('No plano Audiências, falta Gestão de Processos');
    expect(requests[0]).toMatchObject({ path: 'review', query: {} });
});

test('trocar de produto fica no endereço, e a revisão abre no mesmo produto', async ({ page }) => {
    const lead = review({ product: { ...review().product, id: 'PRD-LEAD', code: 'lead', name: 'Fokus Lead' }, modules: [module('MOD-9', 'Funil', { law: null })], law_alerts: [] });
    const requests = await open(page, matrix, { respond: ({ query }) => query.product === 'lead' ? lead : review() });
    await page.getByLabel('Produto').selectOption('lead');
    await expect(row(page, 'Funil')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'O que libera no Law' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Conferência com o Law' })).toHaveCount(0);
    await expect(page).toHaveURL(/\/catalogo\?produto=lead$/);
    await page.getByRole('link', { name: 'Revisar e publicar' }).click();
    await expect(page).toHaveURL(/\/publicacoes\?produto=lead$/);
    await expect(page.getByLabel('Produto')).toHaveValue('lead');
    expect(requests.at(-1).query).toEqual({ product: 'lead' });
});

test('o endereço antigo da visão geral abre os módulos por plano', async ({ page }) => {
    await open(page, '/backoffice/visao-geral-catalogo');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'catalog-matrix');
});

test('a próxima publicação diz o que muda, quem é afetado e publica o que foi revisado', async ({ page }) => {
    let published = false;
    const requests = await open(page, publications, { respond: ({ method }) => {
        if (method === 'POST') { published = true; return { version: 3, release_version: 'v3.0' }; }
        return published ? upToDate() : review();
    } });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Publicações');
    await expect(row(next(page), 'Cartório Criminal')).toContainText(/Preço mensal: de R\$\s93,50 para R\$\s99,50/);
    await expect(row(next(page), 'Cartório Criminal')).toContainText('Módulos: entra Réus; sai Relatórios');
    await expect(row(next(page), 'Expedições do Cartório')).toContainText('Nome: de “Gestão de Expedições” para “Expedições do Cartório”');
    await expect(row(next(page), 'Expedições do Cartório')).toContainText('Descrição alterada');
    await expect(row(next(page), 'Tarefas do Escritório')).toContainText('Sai do catálogo');
    await expect(next(page)).toContainText('2 empresas têm contrato com o que muda, e 7 unidades do Law estão ligadas a elas');
    await expect(next(page)).toContainText('Os contratos vigentes mantêm os módulos e o preço');
    await expect(next(page).getByRole('link', { name: '2 alertas do Law' })).toHaveAttribute('href', '/backoffice/catalogo?produto=law');

    await next(page).getByLabel('Major').check();
    await next(page).getByLabel('Motivo').fill('Reajuste anual');
    await next(page).getByRole('button', { name: 'Publicar Fokus Law' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Catálogo publicado na versão v3.0.' })).toBeVisible();
    await expect(next(page)).toContainText('Nada a publicar');
    await expect(next(page).getByRole('button', { name: /Publicar/ })).toHaveCount(0);
    expect(requests.filter(({ method }) => method === 'POST')).toEqual([{ method: 'POST', path: 'PRD-LAW/publish', query: {}, body: { fingerprint: 'a'.repeat(64), release_type: 'major', reason: 'Reajuste anual' } }]);
});

test('se o catálogo mudou depois da revisão, a tela avisa e mostra as alterações novas', async ({ page }) => {
    let refused = false;
    const other = review({ changes: [{ type: 'module', id: 'MOD-7', code: 'novo', name: 'Módulo recém-criado', kind: 'incluido', fields: [] }], fingerprint: 'b'.repeat(64) });
    await open(page, publications, { respond: ({ method }) => {
        if (method === 'POST') { refused = true; return { status: 409, message: 'O catálogo mudou depois da sua revisão.' }; }
        return refused ? other : review();
    } });
    await next(page).getByRole('button', { name: 'Publicar Fokus Law' }).click();
    await expect(page.getByRole('alert')).toContainText('O catálogo mudou depois da sua revisão.');
    await expect(row(next(page), 'Módulo recém-criado')).toContainText('Novo');
});

test('impedimentos nomeiam o item e tiram o botão; sem permissão, a tela só consulta', async ({ page }) => {
    const blocked = review({ blockers: [{ message: 'Plano publicado contém funcionalidade indisponível.', item: 'Fokus Law - Expedientes' }] });
    await open(page, publications, { respond: () => blocked });
    await expect(next(page)).toContainText('Fokus Law - Expedientes: Plano publicado contém funcionalidade indisponível.');
    await expect(next(page).getByRole('button', { name: /Publicar/ })).toHaveCount(0);

    await page.unrouteAll();
    await open(page, publications, { granted: ['platform.catalog.manage'] });
    await expect(row(next(page), 'Cartório Criminal')).toBeVisible();
    await expect(next(page)).toContainText('O seu perfil consulta o catálogo, mas não publica');
    await expect(next(page).getByRole('button', { name: /Publicar/ })).toHaveCount(0);
});

test('versões são comparadas entre si ou com o rascunho, com a escolha no endereço', async ({ page }) => {
    const respond = ({ path, query }) => path === 'review' ? review()
        : { changes: query.to === 'rascunho' ? [] : [{ type: 'plan', id: 'PLN-1', code: 'law-cartorio', name: 'Cartório Criminal', kind: 'incluido', fields: [] }] };
    const requests = await open(page, publications, { respond });
    const history = page.getByRole('region', { name: 'Versões publicadas' });
    await expect(row(history, 'v1.0')).toContainText('Não informado');
    await expect(row(history, 'v1.0').getByRole('button')).toHaveCount(0);
    await row(history, 'v2.0').getByRole('button', { name: 'O que mudou na versão v2.0' }).click();
    const compare = page.getByRole('region', { name: 'Comparar versões' });
    await expect(compare.getByRole('heading')).toBeFocused();
    await expect(row(compare, 'Cartório Criminal')).toContainText('Novo');
    await expect(page).toHaveURL(/\?produto=law&de=1&para=2$/);
    expect(requests.at(-1)).toMatchObject({ path: 'PRD-LAW/compare', query: { from: '1', to: '2' } });
    await compare.getByRole('combobox', { name: 'Com' }).selectOption('rascunho');
    await expect(compare).toContainText('Nenhuma diferença');
    await page.reload();
    await expect(page.getByRole('region', { name: 'Comparar versões' }).getByRole('combobox', { name: 'Com' })).toHaveValue('rascunho');
});

test('falha ao carregar permite tentar de novo', async ({ page }) => {
    let fail = true;
    await open(page, matrix, { respond: () => fail ? { status: 503, message: 'Catálogo indisponível.' } : review() });
    await expect(page.getByRole('alert')).toContainText('Catálogo indisponível.');
    fail = false;
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(row(page, 'Processos do Cartório')).toBeVisible();
});

test('pausar plano ou módulo avisa quantas empresas e unidades usam o item', async ({ page }) => {
    const item = { id: 'MOD-1', product_id: 'PRD-LAW', product_name: 'Fokus Law', name: 'Processos', code: 'processos-advocacia', status: 'ativo', publication_state: 'publicado', segments: ['advocacia'], capabilities: [], dependencies: [], incompatibilities: [], personalizations: [], monthly_price: 10, version: 1 };
    const plan = { id: 'PLN-1', product_id: 'PRD-LAW', product_name: 'Fokus Law', name: 'Advocacia', base_name: 'Advocacia', full_name: 'Fokus Law - Advocacia', code: 'law-advocacia', status: 'ativo', publication_state: 'publicado', segment: 'advocacia', modules: [], monthly_amount: 10, annual_amount: 100 };
    let fail = false;
    await open(page, '/backoffice/', { respond: ({ path }) => path.endsWith('/impact') ? (fail ? { status: 503, message: 'Indisponível.' } : { companies: 3, law_units: 1 }) : { products: [] } });
    await page.route('**/api/backoffice/catalog', (route) => route.fulfill({ json: { products: [{ id: 'PRD-LAW', name: 'Fokus Law', code: 'law', status: 'ativo', modules: [item], plans: [plan] }], publications: [], options: {} } }));

    await page.goto('/backoffice/modulos');
    await page.getByRole('button', { name: /^Pausar publicação/ }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('3 empresas têm este módulo no contrato, com 1 unidade ligada ao Law.');
    await expect(dialog).toContainText('No Law de advocacia, dentro do portal, o acesso a ele é cortado na hora.');
    await page.keyboard.press('Escape');

    await page.goto('/backoffice/planos');
    await page.getByRole('button', { name: /^Pausar plano/ }).click();
    await expect(dialog).toContainText('3 empresas têm este plano no contrato, com 1 unidade ligada ao Law. Os contratos vigentes continuam.');
    await page.keyboard.press('Escape');
    fail = true;
    await page.getByRole('button', { name: /^Pausar plano/ }).click();
    await expect(dialog).toContainText('Não foi possível conferir quantas empresas têm este plano.');
});

test('publicar em Produtos leva à revisão do produto', async ({ page }) => {
    const product = { id: 'PRD-LAW', name: 'Fokus Law', code: 'law', status: 'ativo', version: 1, display_order: 1, publication_pending: true, published_catalog_version: 2, release_version: 'v2.0' };
    await open(page, '/backoffice/', { respond: ({ path }) => path === 'products' ? { products: [product] } : review() });
    await page.goto('/backoffice/produtos');
    await page.getByRole('button', { name: 'Revisar e publicar o catálogo Fokus Law', exact: true }).click();
    await expect(page).toHaveURL(/\/publicacoes\?produto=law$/);
    await expect(next(page)).toBeVisible();
});

test('a auditoria nomeia a revisão e a publicação do catálogo', async ({ page }) => {
    await page.route('**/api/backoffice/audit?**', (route) => route.fulfill({ json: { data: ['backoffice.catalog_review_viewed', 'backoffice.catalog_published'].map((action) => ({ action, actor_name: 'Admin sintético' })), meta: { total: 2, current_page: 1, last_page: 1, per_page: 20 } } }));
    await open(page, '/backoffice/atividade-recente');
    await expect(page.locator('#audit-events-body').getByRole('rowheader')).toHaveText(['Revisão do catálogo visualizada', 'Catálogo publicado']);
});

for (const [name, path] of [['módulos por plano', matrix], ['publicações', `${publications}?produto=law&de=1&para=2`]]) {
    test(`${name}: acessível nos dois temas e sem rolagem lateral`, async ({ page }) => {
        const respond = ({ path: called }) => called === 'review' ? review() : { changes: review().changes };
        for (const [width, theme] of [[1440, 'light'], [1024, 'dark'], [390, 'light'], [320, 'dark']]) {
            await page.emulateMedia({ colorScheme: theme });
            await open(page, path, { width, respond });
            await expect(page.getByRole('row').nth(1)).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`).toBe(true);
            const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
            expect(violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))]), `${width} ${theme}`).toEqual([]);
            await page.unrouteAll();
        }
    });
}
