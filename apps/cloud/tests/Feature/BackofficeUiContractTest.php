<?php

namespace Tests\Feature;

use Tests\TestCase;

class BackofficeUiContractTest extends TestCase
{
    public function test_backoffice_uses_a_single_router_and_page_lifecycle_contract(): void
    {
        $panel = $this->backofficeShellSource();
        $router = file_get_contents(base_path('public/backoffice/assets/js/backoffice-router.js'));
        $records = file_get_contents(base_path('public/backoffice/assets/js/records-page.js'));

        $this->assertStringContainsString('backoffice-router.js', $panel);
        $this->assertStringContainsString('__backofficeBootstrapResponse', $panel);
        $this->assertSame(1, substr_count($panel, '/backoffice/auth/me'));
        $this->assertStringContainsString('AbortController', $router);
        $this->assertStringContainsString('mount(pageId, page, markup, signal)', $router);
        $this->assertStringContainsString('disposeBackofficeRecordsPage', $router);
        $this->assertStringContainsString('backofficeOwner', $records);
    }

    public function test_shell_images_declare_alt_text_so_decorative_icons_stay_out_of_the_accessibility_tree(): void
    {
        $panel = file_get_contents(base_path('public/backoffice/index.html'));
        preg_match_all('/<img\b[^>]*>/', $panel, $images);

        $this->assertNotEmpty($images[0]);
        foreach ($images[0] as $image) {
            $this->assertMatchesRegularExpression('/\balt="/', $image, 'Imagem sem atributo alt no shell do backoffice: '.preg_replace('/\s+/', ' ', $image));
        }
    }

    public function test_backoffice_logout_uses_the_session_endpoint_and_returns_to_the_public_homepage(): void
    {
        $panel = $this->backofficeShellSource();

        $this->assertStringContainsString('FokusApi.request("/backoffice/auth/logout", { method: "POST" })', $panel);
        // A página pública é a raiz do mesmo domínio: DEV e produção voltam cada um para a sua (REI-793).
        $this->assertStringContainsString('location.assign("/")', $panel);
        $this->assertStringNotContainsString('fokuscloud.com.br', $panel);
        $this->assertStringNotContainsString('window.alert(', $panel);
        $this->assertStringNotContainsString('location.assign("/backoffice/login")', $panel);
        $this->assertStringNotContainsString('fetch("/backoffice/auth/logout"', $panel);
    }

    public function test_shared_contract_and_record_template_are_present(): void
    {
        $sync = file_get_contents(base_path('tools/sync-fokus-styles.mjs'));
        $template = file_get_contents(base_path('docs/templates/backoffice-record-page.html'));

        foreach (['immutableBackofficeContract', 'fs-backoffice-panel-space', 'data-backoffice-overlay="personalizations"'] as $contract) {
            $this->assertStringContainsString($contract, $sync);
        }

        foreach (['fs-page-layout', 'fs-card fs-card-panel', 'fs-filter-form', 'fs-table fs-table-records', 'backoffice-records-drawer'] as $contract) {
            $this->assertStringContainsString($contract, $template);
        }
    }

    public function test_reference_pages_keep_the_shared_record_anatomy(): void
    {
        foreach (['companies', 'products', 'modules'] as $page) {
            $contents = file_get_contents(base_path("public/backoffice/pages/{$page}.html"));
            $this->assertStringContainsString('backoffice-records-page', $contents, $page);
            $this->assertStringContainsString('fs-page-layout', $contents, $page);
            $this->assertStringContainsString('fs-card-panel', $contents, $page);
            $this->assertStringContainsString('fs-table-records', $contents, $page);
            $this->assertStringContainsString('backoffice-records-drawer', $contents, $page);
        }
    }

    public function test_catalog_navigation_order_and_users_placement_are_current(): void
    {
        // O menu é gerado do registro de páginas do router (REI-792 etapa 4a): a
        // ordem do registro é a ordem do menu.
        $panel = $this->backofficeShellSource();
        $router = (string) file_get_contents(base_path('public/backoffice/assets/js/backoffice-router.js'));
        $users = strpos($router, $this->backofficeRegistryEntry('users'));
        $overview = strpos($router, $this->backofficeRegistryEntry('catalog-matrix'));
        $products = strpos($router, $this->backofficeRegistryEntry('products'));
        $modules = strpos($router, $this->backofficeRegistryEntry('modules'));
        $plans = strpos($router, $this->backofficeRegistryEntry('subscription-plans'));

        $areas = array_map(fn (string $area): int|false => strpos($router, '{ id: "'.$area.'", label: "'), ['hoje', 'clientes', 'cobranca', 'catalogo', 'equipe', 'saude']);
        $this->assertNotContains(false, $areas, 'O menu tem as seis áreas.');
        $this->assertSame(collect($areas)->sort()->values()->all(), $areas, 'As áreas seguem a ordem aprovada.');
        // As contas das empresas ficam em Clientes; as da equipe, em Equipe e acessos.
        $this->assertStringContainsString('group: "clientes"', $this->backofficeRegistryEntry('users'));
        $this->assertLessThan($overview, $users, 'Usuários deve anteceder o Catálogo.');
        foreach (['team-support' => 'suporte', 'team-admins' => 'administradores', 'team-roles' => 'papeis', 'team-sessions' => 'sessoes'] as $page => $route) {
            $entry = $this->backofficeRegistryEntry($page);
            $this->assertStringContainsString('group: "equipe"', $entry);
            $this->assertStringContainsString($page === 'team-support' ? 'permission: "platform.companies.manage"' : 'permission: "platform.security.manage"', $entry);
            $this->get('/backoffice/'.$route)->assertRedirect('/?acesso=administrativo');
        }
        $this->assertLessThan($products, $overview, 'Módulos por plano deve anteceder Produtos.');
        $this->assertLessThan($modules, $products, 'Produtos deve anteceder Módulos.');
        $this->assertLessThan($plans, $modules, 'Módulos deve anteceder Planos.');
        foreach (['catalog-matrix' => 'Módulos por plano', 'catalog-publications' => 'Publicações', 'products' => 'Produtos', 'modules' => 'Módulos', 'subscription-plans' => 'Planos'] as $pageId => $label) {
            $entry = $this->backofficeRegistryEntry($pageId);
            $this->assertStringContainsString('label: "'.$label.'"', $entry);
            $this->assertStringContainsString('group: "catalogo"', $entry);
        }
        $this->assertStringNotContainsString('Publicações e versões', $panel.$router);
        $this->assertStringContainsString('permission: "platform.catalog.manage"', $this->backofficeRegistryEntry('catalog-matrix'));
        $this->assertStringNotContainsString('navigation: false', $this->backofficeRegistryEntry('catalog-matrix'));
        // Nenhuma lista de páginas ou permissões duplicada no shell.
        $this->assertStringNotContainsString('data-sidebar-item=', $panel);
        $this->assertStringNotContainsString('data-platform-permission', $panel);
        $this->assertStringNotContainsString('data-platform-role', $panel);
    }

    public function test_catalog_review_pages_have_permission_gated_routes_and_the_old_address_still_opens(): void
    {
        foreach (['catalog-matrix' => 'catalogo', 'catalog-publications' => 'publicacoes'] as $page => $route) {
            $entry = $this->backofficeRegistryEntry($page);
            $this->assertStringContainsString('route: "'.$route.'"', $entry);
            $this->assertStringContainsString('permission: "platform.catalog.manage"', $entry);
            $this->get('/backoffice/'.$route)->assertRedirect('/?acesso=administrativo');
        }
        $this->assertStringContainsString('aliases: ["visao-geral-catalogo"]', $this->backofficeRegistryEntry('catalog-matrix'));
        $this->get('/backoffice/visao-geral-catalogo')->assertRedirect('/?acesso=administrativo');
        // A publicação do catálogo tem um caminho só: a revisão em Publicações.
        $this->assertStringNotContainsString('/publish', file_get_contents(base_path('public/backoffice/assets/js/products-page.js')));
    }

    public function test_users_page_uses_requested_column_widths_actions_and_shared_pagination(): void
    {
        $markup = file_get_contents(base_path('public/backoffice/pages/users.html'));
        $module = file_get_contents(base_path('public/backoffice/assets/js/users-page.js'));

        $this->assertStringContainsString('id="user-invite" type="button" disabled>Novo usuário</button>', $markup);
        $this->assertStringContainsString('<h1 id="users-page-title">Usuários</h1>', $markup);
        $this->assertStringContainsString('<h1 id="modules-page-title">Módulos</h1>', file_get_contents(base_path('public/backoffice/pages/modules.html')));
        $this->assertStringContainsString('Ver detalhes de ${user.name', $module);
        // Só as contas das empresas: as da equipe ficam em Administradores.
        $this->assertStringContainsString('type: "empresa"', $module);
        $this->assertStringNotContainsString('/backoffice/admins', $module);
        $this->assertStringContainsString('data-label="Perfil e empresas"><strong>${esc(profile)}</strong>', $module);
        $this->assertStringContainsString('company_names', $module);
        $this->assertStringContainsString('Encerrado', $module);
        $this->assertStringContainsString('id="user-external-role"', $markup);
        $this->assertMatchesRegularExpression('/<thead>\s*<tr><th class="fs-width-600".*?<th class="fs-width-500".*?<th class="fs-width-300".*?<th class="fs-width-400"/s', $markup);
        foreach (['fs-width-600" data-label="Usuário', 'fs-width-500" data-label="Perfil e empresas', 'fs-width-300" data-label="Status', 'fs-width-400" data-label="Ações'] as $cell) {
            $this->assertStringContainsString($cell, $module);
        }
        // A ação da linha tem o nome escrito, e não só um ícone (REI-941).
        $this->assertStringContainsString('<span>Ver detalhes</span></button>', $module);
        // REI-793: a paginação vem do componente único; a página só informa o atributo de clique.
        $pager = file_get_contents(base_path('public/backoffice/assets/js/backoffice-pagination.js'));
        $this->assertStringContainsString('import { compact } from "./backoffice-pagination.js";', $module);
        $this->assertStringContainsString('compact({ attribute: "data-users-page", current: page, last: last })', $module);
        $this->assertStringContainsString('closest("[data-users-page]")', $module);
        $this->assertStringNotContainsString('fs-page-item', $module);
        $this->assertStringContainsString('<li class="fs-page-item is-active"><button class="fs-page-link" type="button" aria-current="page" aria-label="Página ${current} de ${last}">', $pager);
        $this->assertStringContainsString('${attribute}="${escapeAttribute(value(page))}"', $pager);
    }
}
