/*
 * Backoffice page lifecycle.
 *
 * A page fragment is declarative HTML. Its behaviour is supplied by the page
 * registry, which gives the shell one place to cancel requests, remove
 * portalled overlays and release listeners before the next page is mounted.
 */
(() => {
    const ASSET_VERSION = "20261224-ficha-da-empresa";
    const ICON_BASE = "/backoffice/assets/icons/";
    const ICON_VERSION = "20260915-sidebar-icons-v2";

    /*
     * Registro único das páginas do backoffice (REI-792, etapa 4a).
     *
     * Cada página é declarada uma vez, aqui: rota, rótulo, ícone, grupo do
     * trilho, permissão e papel exigidos. A lista de rotas do router, o trilho,
     * o painel de módulos e o menu do celular são gerados a partir deste
     * registro; não existe outra lista de páginas no shell. A ordem da lista é
     * a ordem do menu. O servidor continua sendo quem autoriza: o menu só
     * esconde o que o perfil não pode abrir, e cada endpoint confere a
     * permissão por conta própria.
     *
     * Campos de uma página:
     * - id: identificador estável, igual ao nome do fragmento em pages/<id>.html;
     * - route: endereço canônico em /backoffice/<route> (também precisa constar
     *   da lista de routes/web.php, conferida por backoffice:contract:check);
     * - aliases: endereços antigos que continuam abrindo a mesma página;
     * - label e icon: texto e ícone Streamline (PNG em assets/icons) do menu;
     * - group: grupo do trilho (navigationGroups);
     * - module: módulo ES da página, quando ela já saiu do script legado;
     * - permission: permissão da plataforma exigida (context.admin.permissions);
     * - role: papel exigido, para áreas restritas a um papel;
     * - parent: página do menu que fica marcada quando esta, fora do menu, está aberta;
     * - navigation: false só para página que fica fora do menu, com o motivo
     *   em navigationExclusion.
     */
    const navigationGroups = [
        { id: "inicio", label: "Início", icon: "Layout-Dashboard--Streamline-Ultimate.png" },
        { id: "cadastros", label: "Cadastros", icon: "Small-Office-Tall-Building--Streamline-Ultimate.png" },
        { id: "catalogo", label: "Catálogo", icon: "Customer-Relationship-Management-List-Document-Share--Streamline-Ultimate.png" },
        { id: "financeiro", label: "Financeiro", icon: "Accounting-Coins--Streamline-Ultimate.png" },
        { id: "auditoria", label: "Auditoria", icon: "Lock-1--Streamline-Ultimate.png" },
    ];

    const pageList = [
        { id: "platform-dashboard-final", route: "painel", label: "Dashboard", group: "inicio", icon: "Layout-Dashboard--Streamline-Ultimate.png" },
        { id: "companies", route: "empresas", label: "Empresas", group: "cadastros", icon: "Small-Office-Tall-Building--Streamline-Ultimate.png", module: "/backoffice/assets/js/companies-page.js" },
        { id: "company-record", route: "empresa", label: "Ficha da empresa", group: "cadastros", parent: "companies", icon: "Small-Office-Tall-Building--Streamline-Ultimate.png", module: "/backoffice/assets/js/company-record-page.js", permission: "platform.companies.view", navigation: false, navigationExclusion: "Mostra uma empresa: abre pelo nome dela na lista de Empresas." },
        { id: "users", route: "usuarios", aliases: ["seguranca"], label: "Usuários", group: "cadastros", icon: "Multiple-Actions-Setting--Streamline-Ultimate.png", module: "/backoffice/assets/js/users-page.js", permission: "platform.users.view" },
        { id: "product-interests", route: "interesses", aliases: ["product-interests"], label: "Interessados", group: "cadastros", icon: "Programming-User-Chat--Streamline-Ultimate.png", permission: "platform.product_interests.manage" },
        { id: "catalog-overview", route: "visao-geral-catalogo", label: "Visão geral", group: "catalogo", icon: "Layout-Dashboard-1--Streamline-Ultimate.png", module: "/backoffice/assets/js/catalog-overview-page.js", permission: "platform.catalog.manage" },
        { id: "products", route: "produtos", aliases: ["catalogo"], label: "Produtos", group: "catalogo", icon: "Shopping-Basket-Edit--Streamline-Ultimate.png", module: "/backoffice/assets/js/products-page.js", role: "superadministrador" },
        { id: "modules", route: "modulos", aliases: ["modules"], label: "Módulos", group: "catalogo", icon: "Folder-File--Streamline-Ultimate.png", module: "/backoffice/assets/js/modules-page.js", permission: "platform.catalog.manage" },
        { id: "subscription-plans", route: "planos", label: "Planos", group: "catalogo", icon: "Tags-Cash--Streamline-Ultimate.png", module: "/backoffice/assets/js/subscription-plans-page.js", permission: "platform.catalog.manage" },
        { id: "subscriptions", route: "assinaturas", label: "Assinaturas", group: "financeiro", icon: "Seo-Search--Streamline-Ultimate.png", module: "/backoffice/assets/js/subscriptions-page.js", permission: "platform.subscriptions.manage" },
        { id: "pagamentos", route: "pagamentos", aliases: ["billing"], label: "Pagamentos", group: "financeiro", icon: "Accounting-Coins--Streamline-Ultimate.png", module: "/backoffice/assets/js/payments-page.js", permission: "platform.payments.view" },
        { id: "vouchers", route: "vouchers", label: "Vouchers", group: "financeiro", icon: "Tickets--Streamline-Ultimate.png", module: "/backoffice/assets/js/vouchers-page.js", permission: "platform.vouchers.manage" },
        { id: "audit-overview", route: "auditoria", label: "Visão geral", group: "auditoria", icon: "Lock-1--Streamline-Ultimate.png", module: "/backoffice/assets/js/audit-page.js", role: "superadministrador" },
        { id: "audit-activity", route: "atividade-recente", label: "Atividade recente", group: "auditoria", icon: "Single-Man-Actions-Time--Streamline-Ultimate.png", module: "/backoffice/assets/js/audit-page.js", role: "superadministrador" },
        { id: "audit-access", route: "controle-de-acessos", label: "Controle de acessos", group: "auditoria", icon: "Single-Man-Actions-Key--Streamline-Ultimate.png", module: "/backoffice/assets/js/audit-page.js", role: "superadministrador" },
        // Eventos do sistema (REI-792): a permissão é a mesma do endpoint /audit/system-events.
        { id: "audit-events", route: "eventos-do-sistema", label: "Eventos do sistema", group: "auditoria", icon: "Cog--Streamline-Ultimate.png", module: "/backoffice/assets/js/audit-page.js", permission: "platform.audit.view_all" },
        { id: "ui-components", route: "componentes", label: "Componentes", icon: "File-Code-2--Streamline-Ultimate.png", navigation: false, navigationExclusion: "Vitrine interna dos componentes visuais: abre pelo endereço direto e não é área de operação." },
    ];

    const freezeEntry = (entry) => Object.freeze({ ...entry, aliases: Object.freeze([...(entry.aliases || [])]) });
    const pages = Object.freeze(Object.fromEntries(pageList.map((page) => [page.id, freezeEntry({ fragment: page.id, ...page })])));
    const groups = Object.freeze(navigationGroups.map((group) => Object.freeze({ ...group })));
    // Lista de rotas aceitas pelo router (whitelist), gerada do registro.
    const routeAliases = Object.freeze(Object.fromEntries(Object.values(pages).flatMap((page) => [page.route, ...page.aliases].map((route) => [route, page.id]))));

    const hasPermission = (permissions, permission) => {
        if (!permissions) return false;
        if (typeof permissions.has === "function") return permissions.has(permission);
        return Array.isArray(permissions) && permissions.includes(permission);
    };

    /** Regra única de acesso: papel exigido e permissão exigida, quando declarados. */
    const canAccessPage = (page, admin, permissions = admin?.permissions) => {
        if (!page) return false;
        if (page.role && admin?.role !== page.role) return false;
        if (page.permission && !hasPermission(permissions, page.permission)) return false;
        return true;
    };

    /** Grupos do trilho com as páginas que o perfil pode abrir; grupo sem página não aparece. */
    const navigationModel = (admin, permissions = admin?.permissions) => groups
        .map((group) => Object.freeze({
            ...group,
            pages: Object.freeze(Object.values(pages).filter((page) => page.navigation !== false && page.group === group.id && canAccessPage(page, admin, permissions))),
        }))
        .filter((group) => group.pages.length > 0);

    const pageForRoute = (route) => routeAliases[route] || null;
    const pageHref = (page) => `/backoffice/${page.route}`;
    const iconSrc = (file) => `${ICON_BASE}${file}?v=${ICON_VERSION}`;
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", "\"": "&quot;" })[character]);

    /** Grupo mostrado no painel: o da página aberta (ou negada), senão o primeiro do perfil. */
    const panelGroup = (model, pageId) => model.find((group) => group.id === pages[pageId]?.group) || model[0] || null;

    const pageLink = (page, activePageId, { className, sidebar }) => {
        const current = page.id === activePageId;
        const parent = !current && pages[activePageId]?.parent === page.id;
        return `<li><a class="${className}${current || parent ? " is-active" : ""}" href="${escapeHtml(pageHref(page))}" data-page-link="${escapeHtml(page.id)}"${sidebar ? ` data-sidebar-item="${escapeHtml(page.id)}"` : ""}${current ? ' aria-current="page"' : parent ? ' aria-current="true"' : ""}>`
            + `<img class="${className}-icon" src="${escapeHtml(iconSrc(page.icon))}" alt="" width="18" height="18" />`
            + `<span class="${className}-label">${escapeHtml(page.label)}</span></a></li>`;
    };

    /** Trilho: um círculo por grupo, que leva à primeira página do grupo que o perfil pode abrir. */
    const railMarkup = (model, activePageId) => {
        const currentGroup = pages[activePageId]?.group;
        return `<ul class="admin-rail__list">${model.map((group) => {
            const home = group.pages[0];
            const current = group.id === currentGroup;
            return `<li><a class="admin-rail__module${current ? " is-active" : ""}" href="${escapeHtml(pageHref(home))}" data-rail-group="${escapeHtml(group.id)}" data-page-link="${escapeHtml(home.id)}"${current ? ' aria-current="true"' : ""}>`
                + `<img class="admin-rail__icon" src="${escapeHtml(iconSrc(group.icon))}" alt="" width="22" height="22" />`
                + `<span class="admin-rail__label">${escapeHtml(group.label)}</span></a></li>`;
        }).join("")}</ul>`;
    };

    /** Painel de módulos: título do grupo e as páginas dele, com aria-current na página aberta. */
    const panelMarkup = (model, activePageId, requestedPageId = activePageId) => {
        const group = panelGroup(model, activePageId || requestedPageId);
        if (!group) return "";
        return `<p class="admin-panel__title">${escapeHtml(group.label)}</p>`
            + `<ul class="admin-panel__list" data-panel-group="${escapeHtml(group.id)}">${group.pages.map((page) => pageLink(page, activePageId, { className: "admin-panel__link", sidebar: true })).join("")}</ul>`;
    };

    /** Menu do celular: todos os grupos em sequência, cada um com as suas páginas (como no Law). */
    const mobileMarkup = (model, activePageId) => model.map((group) => `<section class="admin-mobile-menu__section" aria-labelledby="backoffice-mobile-group-${escapeHtml(group.id)}">`
        + `<h2 class="admin-panel__title" id="backoffice-mobile-group-${escapeHtml(group.id)}">${escapeHtml(group.label)}</h2>`
        + `<ul class="admin-panel__list">${group.pages.map((page) => pageLink(page, activePageId, { className: "admin-panel__link", sidebar: false })).join("")}</ul></section>`).join("");

    const createAbortError = () => new DOMException("Navegação substituída.", "AbortError");

    class BackofficeRouter {
        constructor({ root, admin, onComponentsReady, onActivePage }) {
            this.root = root;
            this.admin = admin;
            this.onComponentsReady = onComponentsReady;
            // O shell redesenha trilho e painel a partir do registro a cada troca de página.
            this.onActivePage = onActivePage;
            this.abortController = null;
            this.disposeCurrent = null;
            this.currentPage = null;
            this.currentSearch = "";
            this.navigationId = 0;
            this.leaveGuard = null;
            this.leavePending = null;
            this.handlePopState = this.handlePopState.bind(this);
        }

        // Uma página pode pedir confirmação antes de sair (por exemplo, com o arquivo
        // de um lote de códigos ainda não confirmado). A guarda devolve true para sair.
        setLeaveGuard(guard) {
            this.leaveGuard = typeof guard === "function" ? guard : null;
            return () => {
                if (this.leaveGuard === guard) this.leaveGuard = null;
            };
        }

        async confirmLeave() {
            if (!this.leaveGuard || !this.currentPage) return true;
            if (this.leavePending) return false;
            this.leavePending = Promise.resolve().then(() => this.leaveGuard());
            try {
                return Boolean(await this.leavePending);
            } catch {
                return false;
            } finally {
                this.leavePending = null;
            }
        }

        start() {
            window.addEventListener("popstate", this.handlePopState);
            return this.navigate(this.pageFromLocation(), { history: false });
        }

        stop() {
            window.removeEventListener("popstate", this.handlePopState);
            this.abortController?.abort();
            this.unmountCurrent();
        }

        pageFromLocation() {
            const route = location.pathname.split("/").filter(Boolean).pop();
            if (!route || route === "backoffice" || route === "index.html") return "platform-dashboard-final";
            // Endereço desconhecido vira "página não encontrada", sem trocar de página em silêncio (REI-793).
            return pageForRoute(route);
        }

        firstAccessiblePage() {
            return navigationModel(this.admin, this.permissions())[0]?.pages[0]?.id || null;
        }

        permissions() {
            return window.__backofficePermissions || new Set();
        }

        canAccess(page) {
            return canAccessPage(page, this.admin, this.permissions());
        }

        async navigate(pageId, { history: updateHistory = true, popState = false, search = "" } = {}) {
            if (this.leaveGuard && this.currentPage && !await this.confirmLeave()) {
                // O botão voltar do navegador já trocou o endereço: devolve o da página que ficou.
                const current = pages[this.currentPage];
                if (popState && current) window.history.pushState({ backofficePage: this.currentPage }, "", `/backoffice/${current.route}${this.currentSearch}`);
                return;
            }
            const page = pages[pageId];
            const navigationId = ++this.navigationId;

            this.abortController?.abort();
            this.abortController = new AbortController();
            this.unmountCurrent();

            // Rota negada ou desconhecida mostra o motivo no lugar de abrir outra página (REI-793).
            if (!page || !this.canAccess(page)) {
                this.setActivePage(null, page ? pageId : null);
                this.showRouteState(page ? "denied" : "not-found");
                return;
            }

            const allowedPage = page;
            const allowedPageId = pageId;
            this.setActivePage(allowedPageId);
            this.showLoading();

            // search leva o que a página precisa para abrir, como ?id= na ficha da empresa.
            const address = `/backoffice/${allowedPage.route}`;
            if (updateHistory && (location.pathname !== address || (search && location.search !== search))) {
                window.history.pushState({ backofficePage: allowedPageId }, "", `${address}${search}`);
            }
            this.currentSearch = location.search;

            try {
                const response = await fetch(`/backoffice/pages/${allowedPage.fragment}.html?v=${ASSET_VERSION}`, {
                    signal: this.abortController.signal,
                    credentials: "same-origin",
                    cache: "no-store",
                });
                if (!response.ok) throw new Error(`Página não encontrada: ${allowedPageId}`);
                const markup = await response.text();
                if (navigationId !== this.navigationId) throw createAbortError();
                await this.mount(allowedPageId, allowedPage, markup, this.abortController.signal);
            } catch (error) {
                if (error?.name === "AbortError") return;
                if (navigationId !== this.navigationId) return;
                this.showError(allowedPageId, error);
            }
        }

        async mount(pageId, page, markup, signal) {
            // Keep the loading state visible until the module is available: a
            // rendered button must never be offered before its handlers exist.
            const module = page.module ? await import(`${page.module}?v=${ASSET_VERSION}`) : null;
            if (signal.aborted) throw createAbortError();
            const template = document.createElement("template");
            template.innerHTML = markup;
            const styles = [...template.content.querySelectorAll("link[data-page-css]")];
            const scripts = [...template.content.querySelectorAll("script")];
            styles.forEach((style) => style.remove());
            scripts.forEach((script) => script.remove());

            document.querySelectorAll("link[data-page-css]").forEach((style) => style.remove());
            styles.forEach((style) => {
                const link = document.createElement("link");
                link.rel = "stylesheet";
                link.dataset.pageCss = pageId;
                link.href = style.href;
                document.head.append(link);
            });

            const owner = `${pageId}-${this.navigationId}`;
            const pageRoot = document.createElement("div");
            pageRoot.dataset.backofficeMount = "";
            pageRoot.dataset.backofficeOwner = owner;
            pageRoot.style.display = "contents";
            pageRoot.inert = true;
            pageRoot.setAttribute("aria-busy", "true");
            pageRoot.append(template.content.cloneNode(true));
            const status = document.createElement("div");
            status.className = "fs-alert fs-alert-info";
            status.setAttribute("role", "status");
            status.setAttribute("aria-live", "polite");
            status.textContent = "Carregando página…";
            this.root.replaceChildren(status, pageRoot);
            this.root.dataset.backofficePage = pageId;
            this.root.dataset.backofficeOwner = owner;
            this.currentPage = pageId;
            this.currentRoot = pageRoot;
            window.FokusForm?.enhance(pageRoot);
            this.onComponentsReady?.(pageRoot);
            window.initBackofficeRecordsPage?.(pageRoot);

            const context = {
                admin: this.admin,
                api: window.FokusApi,
                permissions: window.__backofficePermissions || new Set(),
                router: this,
                root: pageRoot,
                signal,
                version: ASSET_VERSION,
            };

            if (module) {
                const disposer = await module.mount?.(pageRoot, context);
                if (signal.aborted) {
                    if (typeof disposer === "function") disposer();
                    else module.unmount?.();
                    throw createAbortError();
                }
                this.disposeCurrent = typeof disposer === "function" ? disposer : module.unmount;
                pageRoot.inert = false;
                pageRoot.removeAttribute("aria-busy");
                status.remove();
                return;
            }

            // Compatibility bridge for existing fragments. New pages use a page
            // module; this bridge keeps established API flows operational while
            // they are moved out of their historical inline fragments.
            await this.runLegacyScripts(scripts);
            if (signal.aborted) throw createAbortError();
            // Some legacy initializers create an overlay after their first
            // mount. Run the owner-aware cleanup once more so duplicate IDs
            // cannot survive a route transition.
            window.initBackofficeRecordsPage?.(pageRoot);
            this.disposeCurrent = () => {};
            pageRoot.inert = false;
            pageRoot.removeAttribute("aria-busy");
            status.remove();
        }

        async runLegacyScripts(scripts) {
            for (const source of scripts) {
                const script = document.createElement("script");
                [...source.attributes].forEach((attribute) => script.setAttribute(attribute.name, attribute.value));
                if (source.src) {
                    await new Promise((resolve, reject) => {
                        script.addEventListener("load", resolve, { once: true });
                        script.addEventListener("error", reject, { once: true });
                        script.src = source.src;
                        document.body.append(script);
                    });
                    script.remove();
                    continue;
                }
                script.textContent = source.textContent;
                document.body.append(script);
                script.remove();
            }
        }

        unmountCurrent() {
            if (!this.currentPage) return;
            try {
                this.disposeCurrent?.();
            } finally {
                window.disposeBackofficeRecordsPage?.(this.currentRoot || this.root);
                document.querySelectorAll("link[data-page-css]").forEach((style) => style.remove());
                this.root.replaceChildren();
                delete this.root.dataset.backofficePage;
                delete this.root.dataset.backofficeOwner;
                this.currentPage = null;
                this.currentRoot = null;
                this.disposeCurrent = null;
            }
        }

        /** pageId é a página aberta (null em rota negada ou desconhecida); requestedPageId, a pedida. */
        setActivePage(pageId, requestedPageId = pageId) {
            this.activePageId = pageId;
            this.onActivePage?.({ activePageId: pageId, requestedPageId });
        }

        showLoading() {
            this.root.inert = false;
            this.root.removeAttribute("aria-busy");
            this.root.innerHTML = '<div class="fs-alert fs-alert-info" role="status" aria-live="polite" aria-busy="true">Carregando página…</div>';
        }

        showRouteState(kind) {
            const copy = kind === "denied"
                ? { title: "Você não tem acesso a esta página", text: "O seu perfil não inclui esta área do backoffice. Se precisar dela, peça acesso a um superadministrador." }
                : { title: "Página não encontrada", text: "Este endereço não corresponde a nenhuma página do backoffice. Confira o link ou use o menu lateral." };
            const fallback = this.firstAccessiblePage();
            const main = document.createElement("main");
            main.className = "fs-container-fluid backoffice-route-state";
            main.dataset.backofficeRouteState = kind;
            main.setAttribute("aria-labelledby", "backoffice-route-state-title");
            const card = document.createElement("section");
            card.className = "fs-card fs-card-panel";
            const body = document.createElement("div");
            body.className = "fs-card-body fs-u-d-flex fs-u-flex-column fs-u-gap-3";
            const heading = document.createElement("h1");
            heading.id = "backoffice-route-state-title";
            heading.tabIndex = -1;
            heading.textContent = copy.title;
            const text = document.createElement("p");
            text.textContent = copy.text;
            body.append(heading, text);
            if (fallback) {
                const button = document.createElement("button");
                button.className = "fs-btn fs-btn-primary fs-u-align-self-start";
                button.type = "button";
                button.textContent = "Ir para a página inicial";
                button.addEventListener("click", () => this.navigate(fallback), { once: true });
                body.append(button);
            }
            card.append(body);
            main.append(card);
            this.root.inert = false;
            this.root.removeAttribute("aria-busy");
            this.root.replaceChildren(main);
            heading.focus({ preventScroll: true });
        }

        showError(pageId, error) {
            this.root.inert = false;
            this.root.removeAttribute("aria-busy");
            this.root.innerHTML = '<div class="fs-alert fs-alert-danger" role="alert"><p>Não foi possível abrir esta página.</p><button class="fs-btn fs-btn-outline-primary" type="button">Tentar novamente</button></div>';
            this.root.querySelector("button")?.addEventListener("click", () => this.navigate(pageId, { history: false }), { once: true });
            console.error(error);
        }

        handlePopState() {
            this.navigate(this.pageFromLocation(), { history: false, popState: true });
        }
    }

    window.BackofficePageRegistry = pages;
    window.BackofficeRouteAliases = routeAliases;
    window.BackofficeNavigation = Object.freeze({
        groups,
        canAccess: canAccessPage,
        model: navigationModel,
        pageForRoute,
        pageHref,
        panelGroup,
        railMarkup,
        panelMarkup,
        mobileMarkup,
    });
    window.BackofficeRouter = {
        create(options) { return new BackofficeRouter(options); },
        version: ASSET_VERSION,
    };
})();
