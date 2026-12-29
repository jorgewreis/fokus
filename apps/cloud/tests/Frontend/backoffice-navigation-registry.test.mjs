import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

// REI-792 etapa 4a: o registro de páginas do router é a única fonte do menu.
// Para cada perfil, o que ele pode abrir aparece no menu lateral e no menu
// do celular; o que ele não pode abrir não é desenhado e o router recusa.
const source = await readFile(new URL('../../public/backoffice/assets/js/backoffice-router.js', import.meta.url), 'utf8');
const sandbox = { window: {}, DOMException: class extends Error {} };
vm.runInNewContext(source, sandbox);
const { BackofficePageRegistry: registry, BackofficeRouteAliases: aliases, BackofficeNavigation: navigation, BackofficeRouter: Router } = sandbox.window;

// Permissões como a migração de RBAC concede a cada papel (database/migrations).
const commercialPermissions = [
    'platform.access', 'platform.dashboard.view', 'platform.catalog.manage', 'platform.companies.view',
    'platform.subscriptions.manage', 'platform.vouchers.manage', 'platform.audit.view_commercial',
    'platform.payments.view', 'platform.reconciliation.view', 'platform.refunds.request',
    'platform.product_interests.manage', 'platform.users.view',
];
const profiles = {
    superadministrador: {
        admin: { role: 'superadministrador' },
        permissions: [...commercialPermissions, 'platform.audit.view_all', 'platform.security.manage', 'platform.catalog.publish', 'platform.commercial.override', 'platform.reconciliation.manage', 'platform.refunds.manage', 'platform.companies.manage', 'platform.law_support', 'platform.notices.manage', 'platform.suggestions.manage'],
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'law-suggestions', 'law-beta', 'billing-queue', 'subscriptions', 'pagamentos', 'refunds', 'reconciliation', 'vouchers', 'catalog-matrix', 'catalog-publications', 'products', 'modules', 'subscription-plans', 'team-support', 'team-admins', 'team-roles', 'team-sessions', 'health', 'health-trail', 'health-events', 'health-notices'],
        groups: ['hoje', 'clientes', 'cobranca', 'catalogo', 'equipe', 'saude'],
    },
    // Superadministrador cujo papel perdeu platform.audit.view_all: abre só a trilha,
    // sem Saúde nem Eventos do sistema.
    'superadministrador sem platform.audit.view_all': {
        admin: { role: 'superadministrador' },
        permissions: [...commercialPermissions, 'platform.security.manage', 'platform.catalog.publish'],
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'billing-queue', 'subscriptions', 'pagamentos', 'refunds', 'reconciliation', 'vouchers', 'catalog-matrix', 'catalog-publications', 'products', 'modules', 'subscription-plans', 'team-admins', 'team-roles', 'team-sessions', 'health-trail'],
        groups: ['hoje', 'clientes', 'cobranca', 'catalogo', 'equipe', 'saude'],
    },
    administrador_comercial: {
        admin: { role: 'administrador_comercial' },
        permissions: commercialPermissions,
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'billing-queue', 'subscriptions', 'pagamentos', 'refunds', 'reconciliation', 'vouchers', 'catalog-matrix', 'catalog-publications', 'modules', 'subscription-plans', 'health-trail'],
        groups: ['hoje', 'clientes', 'cobranca', 'catalogo', 'saude'],
    },
    'somente platform.access': {
        admin: { role: 'administrador_comercial' },
        permissions: ['platform.access'],
        visible: ['platform-dashboard-final', 'companies'],
        groups: ['hoje', 'clientes'],
    },
};

// O router roda em outro contexto do vm; listas dele viram arrays daqui antes de comparar.
const list = (value) => Array.from(value);
const linkedPages = (markup) => [...markup.matchAll(/data-page-link="([^"]+)"/g)].map((match) => match[1]);
const areaLinks = (markup) => [...markup.matchAll(/data-area="([^"]+)" data-page-link="([^"]+)"/g)].map((match) => [match[1], match[2]]);
const sidebarItems = (markup) => [...markup.matchAll(/data-sidebar-item="([^"]+)"/g)].map((match) => match[1]);
const navigablePages = Object.values(registry).filter((page) => page.navigation !== false);

test('registro declara rota, rótulo, ícone, grupo e regra de acesso de cada página', () => {
    assert.ok(navigablePages.length >= 18);
    const groupIds = navigation.groups.map((group) => group.id);
    for (const page of Object.values(registry)) {
        assert.match(page.route, /^[a-z0-9-]+$/, page.id);
        assert.ok(page.label, page.id);
        assert.match(page.icon, /--Streamline-Ultimate(-Bold|-Regular)?\.png$/, page.id);
        assert.equal(aliases[page.route], page.id, `${page.route} deve abrir ${page.id}`);
        for (const alias of page.aliases) assert.equal(aliases[alias], page.id, `${alias} deve abrir ${page.id}`);
        if (page.navigation === false) assert.ok(page.navigationExclusion, `${page.id} precisa explicar por que fica fora do menu`);
        else assert.ok(groupIds.includes(page.group), `${page.id} em grupo inexistente`);
    }
    // Fora do menu só a ficha, que abre pela lista de Empresas, e a vitrine de componentes.
    assert.deepEqual(Object.values(registry).filter((page) => page.navigation === false).map((page) => page.id), ['company-record', 'ui-components']);
    // Endereços antigos continuam válidos (REI-793).
    assert.deepEqual(
        Object.fromEntries(['visao-geral-catalogo', 'modules', 'billing', 'seguranca', 'sessoes-ativas', 'product-interests'].map((route) => [route, aliases[route]])),
        { 'visao-geral-catalogo': 'catalog-matrix', modules: 'modules', billing: 'pagamentos', seguranca: 'team-admins', 'sessoes-ativas': 'team-sessions', 'product-interests': 'product-interests' },
    );
});

test('regras de acesso do registro são as dos endpoints de cada página', () => {
    const rules = Object.fromEntries(Object.values(registry).map((page) => [page.id, [page.permission ?? null, page.role ?? null]]));
    assert.deepEqual(rules, {
        'platform-dashboard-final': [null, null],
        companies: [null, null],
        // Ficha da empresa, com a permissão do endpoint /companies/{id}/record.
        'company-record': ['platform.companies.view', null],
        users: ['platform.users.view', null],
        'team-support': ['platform.companies.manage', null],
        'team-admins': ['platform.security.manage', null],
        'team-roles': ['platform.security.manage', null],
        'team-sessions': ['platform.security.manage', null],
        'product-interests': ['platform.product_interests.manage', null],
        'catalog-matrix': ['platform.catalog.manage', null],
        'catalog-publications': ['platform.catalog.manage', null],
        products: [null, 'superadministrador'],
        modules: ['platform.catalog.manage', null],
        'subscription-plans': ['platform.catalog.manage', null],
        subscriptions: ['platform.subscriptions.manage', null],
        'billing-queue': ['platform.payments.view', null],
        pagamentos: ['platform.payments.view', null],
        // Eram abas de Pagamentos; cada uma ficou com a permissão da sua consulta.
        refunds: ['platform.refunds.request', null],
        reconciliation: ['platform.reconciliation.view', null],
        vouchers: ['platform.vouchers.manage', null],
        // Cada página pede a permissão da rota que a alimenta.
        health: ['platform.audit.view_all', null],
        'health-trail': ['platform.audit.view_commercial', null],
        'health-events': ['platform.audit.view_all', null],
        'health-notices': ['platform.notices.manage', null],
        'law-suggestions': ['platform.suggestions.manage', null],
        'law-beta': ['platform.suggestions.manage', null],
        'ui-components': [null, null],
    });
});

for (const [name, profile] of Object.entries(profiles)) {
    test(`paridade do menu para ${name}`, () => {
        const permissions = new Set(profile.permissions);
        const model = navigation.model(profile.admin, permissions);
        assert.deepEqual(list(model.map((group) => group.id)), profile.groups, 'áreas do menu');

        // Menu: um link por área, que leva à primeira página dela que o perfil pode abrir.
        const closed = navigation.areasMarkup(model, null);
        assert.deepEqual(areaLinks(closed), list(model.map((group) => [group.id, group.pages[0].id])));
        assert.deepEqual(sidebarItems(closed), [], 'sem página aberta, nenhuma área abre');

        // Só a área da página aberta mostra as páginas dela; área de página única é o próprio link.
        const reachable = list(model).flatMap((group) => {
            const markup = navigation.areasMarkup(model, group.pages[0].id);
            assert.equal((markup.match(/aria-current="page"/g) || []).length, 1, `${group.id}: um item atual`);
            const single = group.pages.length === 1;
            assert.equal(markup.includes(`data-area-pages="${group.id}"`), !single);
            return single ? [group.pages[0].id] : sidebarItems(markup);
        });
        assert.deepEqual(reachable, profile.visible, 'páginas alcançáveis pelo menu');

        // Menu do celular: todas as áreas de uma vez, com as mesmas páginas.
        assert.deepEqual(linkedPages(navigation.mobileMarkup(model, null)), profile.visible, 'páginas do menu do celular');

        const router = Router.create({ root: {}, admin: profile.admin, onComponentsReady() {} });
        sandbox.window.__backofficePermissions = permissions;
        for (const page of navigablePages) {
            const allowed = profile.visible.includes(page.id);
            assert.equal(router.canAccess(page), allowed, `${page.id}: router e menu concordam`);
            if (!allowed) {
                for (const markup of [closed, navigation.mobileMarkup(model, null), ...list(model).map((group) => navigation.areasMarkup(model, group.pages[0].id))]) {
                    assert.ok(!linkedPages(markup).includes(page.id), `${page.id} não pode ser desenhada para ${name}`);
                    assert.ok(!markup.includes(`href="/backoffice/${page.route}"`), `${page.route} não pode ter link para ${name}`);
                }
            }
        }
        // Rota pedida sem acesso: a área dela abre (se o perfil tem a área) sem item atual.
        for (const page of navigablePages.filter((entry) => !profile.visible.includes(entry.id))) {
            const markup = navigation.areasMarkup(model, null, page.id);
            assert.ok(!markup.includes('aria-current'), `${page.id}: nada marcado como atual`);
            assert.ok(!sidebarItems(markup).includes(page.id));
        }
        assert.equal(router.firstAccessiblePage(), profile.visible[0]);
        assert.equal(router.canAccess(registry['ui-components']), true, 'vitrine segue acessível pelo endereço direto');
        delete sandbox.window.__backofficePermissions;
    });
}

test('a ficha da empresa mantém Clientes e Empresas marcadas, sem dizer que são a página atual', () => {
    const model = navigation.model(profiles.superadministrador.admin, new Set(profiles.superadministrador.permissions));
    const markup = navigation.areasMarkup(model, 'company-record');
    assert.match(markup, /data-area="clientes"[^>]*aria-current="true"/);
    assert.match(markup, /data-sidebar-item="companies" aria-current="true"/);
    assert.ok(!markup.includes('aria-current="page"'));
    // Com uma página só na área, o próprio link da área fica marcado.
    const minimal = navigation.model({ role: 'administrador_comercial' }, new Set(['platform.companies.view']));
    assert.match(navigation.areasMarkup(minimal, 'company-record'), /data-area="clientes"[^>]*aria-current="true"/);
});

test('as abas da área trazem as páginas que o perfil pode abrir e marcam a atual', () => {
    const open = (permissions) => navigation.model(profiles.administrador_comercial.admin, new Set(permissions));
    const markup = navigation.tabsMarkup(open(commercialPermissions), 'refunds');
    assert.match(markup, /^<nav [^>]*aria-label="Seções de Cobrança"/);
    assert.deepEqual(linkedPages(markup), ['billing-queue', 'subscriptions', 'pagamentos', 'refunds', 'reconciliation', 'vouchers']);
    assert.deepEqual([...markup.matchAll(/data-page-link="([^"]+)" aria-current="page"/g)].map((match) => match[1]), ['refunds']);
    assert.deepEqual(linkedPages(navigation.tabsMarkup(open(['platform.payments.view']), 'pagamentos')), ['billing-queue', 'pagamentos']);
    // Com uma página só na área, não há o que alternar.
    assert.equal(navigation.tabsMarkup(open(['platform.vouchers.manage']), 'vouchers'), '');
});

test('rótulos e rotas saem escapados no HTML do menu', () => {
    const item = { id: 'p"1', route: 'r', label: '<script>&', icon: 'b.png' };
    const model = [{ id: 'x', label: '<b>"Área"</b>', icon: 'a.png', pages: [item, { ...item, id: 'p2' }] }];
    const markup = navigation.areasMarkup(model, null) + navigation.mobileMarkup(model, null) + navigation.tabsMarkup(model, 'p2');
    assert.ok(!markup.includes('<script>'));
    assert.ok(!markup.includes('<b>'));
    assert.match(markup, /&lt;script&gt;&amp;/);
    assert.match(markup, /data-page-link="p&quot;1"/);
});
