import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

// REI-792 etapa 4a: o registro de páginas do router é a única fonte do menu.
// Para cada perfil, o que ele pode abrir aparece no trilho, no painel e no menu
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
        permissions: [...commercialPermissions, 'platform.audit.view_all', 'platform.security.manage', 'platform.catalog.publish', 'platform.commercial.override', 'platform.reconciliation.manage', 'platform.refunds.manage', 'platform.companies.manage', 'platform.law_support'],
        // Eventos do sistema (REI-792) exige platform.audit.view_all, que o superadministrador tem.
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'catalog-overview', 'products', 'modules', 'subscription-plans', 'subscriptions', 'pagamentos', 'vouchers', 'audit-overview', 'audit-activity', 'audit-access', 'audit-events'],
        groups: ['inicio', 'cadastros', 'catalogo', 'financeiro', 'auditoria'],
    },
    // Superadministrador cujo papel perdeu platform.audit.view_all: abre as outras telas da
    // Auditoria, mas não Eventos do sistema (REI-792).
    'superadministrador sem platform.audit.view_all': {
        admin: { role: 'superadministrador' },
        permissions: [...commercialPermissions, 'platform.security.manage', 'platform.catalog.publish'],
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'catalog-overview', 'products', 'modules', 'subscription-plans', 'subscriptions', 'pagamentos', 'vouchers', 'audit-overview', 'audit-activity', 'audit-access'],
        groups: ['inicio', 'cadastros', 'catalogo', 'financeiro', 'auditoria'],
    },
    administrador_comercial: {
        admin: { role: 'administrador_comercial' },
        permissions: commercialPermissions,
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'catalog-overview', 'modules', 'subscription-plans', 'subscriptions', 'pagamentos', 'vouchers'],
        groups: ['inicio', 'cadastros', 'catalogo', 'financeiro'],
    },
    'somente platform.access': {
        admin: { role: 'administrador_comercial' },
        permissions: ['platform.access'],
        visible: ['platform-dashboard-final', 'companies'],
        groups: ['inicio', 'cadastros'],
    },
};

// O router roda em outro contexto do vm; listas dele viram arrays daqui antes de comparar.
const list = (value) => Array.from(value);
const linkedPages = (markup) => [...markup.matchAll(/data-page-link="([^"]+)"/g)].map((match) => match[1]);
const sidebarItems = (markup) => [...markup.matchAll(/data-sidebar-item="([^"]+)"/g)].map((match) => match[1]);
const navigablePages = Object.values(registry).filter((page) => page.navigation !== false);

test('registro declara rota, rótulo, ícone, grupo e regra de acesso de cada página', () => {
    assert.ok(navigablePages.length >= 15);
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
        Object.fromEntries(['catalogo', 'modules', 'billing', 'seguranca', 'product-interests'].map((route) => [route, aliases[route]])),
        { catalogo: 'products', modules: 'modules', billing: 'pagamentos', seguranca: 'users', 'product-interests': 'product-interests' },
    );
});

test('regras de acesso do registro são as mesmas de antes do trilho', () => {
    const rules = Object.fromEntries(Object.values(registry).map((page) => [page.id, [page.permission ?? null, page.role ?? null]]));
    assert.deepEqual(rules, {
        'platform-dashboard-final': [null, null],
        companies: [null, null],
        // Ficha da empresa, com a permissão do endpoint /companies/{id}/record.
        'company-record': ['platform.companies.view', null],
        users: ['platform.users.view', null],
        'product-interests': ['platform.product_interests.manage', null],
        'catalog-overview': ['platform.catalog.manage', null],
        products: [null, 'superadministrador'],
        modules: ['platform.catalog.manage', null],
        'subscription-plans': ['platform.catalog.manage', null],
        subscriptions: ['platform.subscriptions.manage', null],
        pagamentos: ['platform.payments.view', null],
        vouchers: ['platform.vouchers.manage', null],
        'audit-overview': [null, 'superadministrador'],
        'audit-activity': [null, 'superadministrador'],
        'audit-access': [null, 'superadministrador'],
        // Página nova (REI-792), com a permissão do endpoint /audit/system-events.
        'audit-events': ['platform.audit.view_all', null],
        'ui-components': [null, null],
    });
});

for (const [name, profile] of Object.entries(profiles)) {
    test(`paridade do menu para ${name}`, () => {
        const permissions = new Set(profile.permissions);
        const model = navigation.model(profile.admin, permissions);
        assert.deepEqual(list(model.map((group) => group.id)), profile.groups, 'grupos do trilho');

        // Trilho: um módulo por grupo, apontando para a primeira página dele.
        const rail = navigation.railMarkup(model, null);
        assert.deepEqual(linkedPages(rail), list(model.map((group) => group.pages[0].id)));

        // Painel: cada grupo, aberto pela própria página inicial, lista as páginas do perfil.
        const fromPanel = list(model).flatMap((group) => {
            const panel = navigation.panelMarkup(model, group.pages[0].id);
            assert.match(panel, new RegExp(`data-panel-group="${group.id}"`));
            assert.equal((panel.match(/aria-current="page"/g) || []).length, 1, `${group.id}: um item atual`);
            return sidebarItems(panel);
        });
        assert.deepEqual(fromPanel, profile.visible, 'páginas alcançáveis pelo painel');

        // Menu do celular: todos os grupos de uma vez, com as mesmas páginas.
        assert.deepEqual(linkedPages(navigation.mobileMarkup(model, null)), profile.visible, 'páginas do menu do celular');

        const router = Router.create({ root: {}, admin: profile.admin, onComponentsReady() {} });
        sandbox.window.__backofficePermissions = permissions;
        for (const page of navigablePages) {
            const allowed = profile.visible.includes(page.id);
            assert.equal(router.canAccess(page), allowed, `${page.id}: router e menu concordam`);
            if (!allowed) {
                for (const markup of [rail, navigation.mobileMarkup(model, null), ...list(model).map((group) => navigation.panelMarkup(model, group.pages[0].id))]) {
                    assert.ok(!linkedPages(markup).includes(page.id), `${page.id} não pode ser desenhada para ${name}`);
                    assert.ok(!markup.includes(`href="/backoffice/${page.route}"`), `${page.route} não pode ter link para ${name}`);
                }
            }
        }
        // Rota pedida sem acesso: o painel mostra o grupo dela (se o perfil tem o grupo) sem item atual.
        for (const page of navigablePages.filter((entry) => !profile.visible.includes(entry.id))) {
            const panel = navigation.panelMarkup(model, null, page.id);
            assert.ok(!panel.includes('aria-current'), `${page.id}: nada marcado como atual`);
            assert.ok(!sidebarItems(panel).includes(page.id));
        }
        assert.equal(router.firstAccessiblePage(), profile.visible[0]);
        assert.equal(router.canAccess(registry['ui-components']), true, 'vitrine segue acessível pelo endereço direto');
        delete sandbox.window.__backofficePermissions;
    });
}

test('a ficha da empresa mantém Empresas marcada no painel, sem dizer que é a página atual', () => {
    const model = navigation.model(profiles.superadministrador.admin, new Set(profiles.superadministrador.permissions));
    const panel = navigation.panelMarkup(model, 'company-record');
    assert.match(panel, /class="admin-panel__link is-active" href="\/backoffice\/empresas"[^>]*aria-current="true"/);
    assert.ok(!panel.includes('aria-current="page"'));
    assert.match(navigation.railMarkup(model, 'company-record'), /is-active"[^>]*data-rail-group="cadastros"/);
});

test('rótulos e rotas saem escapados no HTML do menu', () => {
    const model = [{ id: 'x', label: '<b>"Grupo"</b>', icon: 'a.png', pages: [{ id: 'p"1', route: 'r', label: '<script>&', icon: 'b.png' }] }];
    const markup = navigation.panelMarkup(model, 'p"1') + navigation.railMarkup(model, null) + navigation.mobileMarkup(model, null);
    assert.ok(!markup.includes('<script>'));
    assert.ok(!markup.includes('<b>'));
    assert.match(markup, /&lt;script&gt;&amp;/);
    assert.match(markup, /data-page-link="p&quot;1"/);
});
