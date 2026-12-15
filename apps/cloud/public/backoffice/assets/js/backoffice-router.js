/*
 * Backoffice page lifecycle.
 *
 * A page fragment is declarative HTML. Its behaviour is supplied by the page
 * registry, which gives the shell one place to cancel requests, remove
 * portalled overlays and release listeners before the next page is mounted.
 */
(() => {
    const ASSET_VERSION = "20261215-rei-798-lote-ui";

    const pages = {
        "platform-dashboard-final": { route: "painel", fragment: "platform-dashboard-final" },
        "catalog-overview": { route: "visao-geral-catalogo", fragment: "catalog-overview", module: "/backoffice/assets/js/catalog-overview-page.js", permission: "platform.catalog.manage" },
        companies: { route: "empresas", fragment: "companies", module: "/backoffice/assets/js/companies-page.js" },
        "subscription-plans": { route: "planos", fragment: "subscription-plans", module: "/backoffice/assets/js/subscription-plans-page.js", permission: "platform.catalog.manage" },
        products: { route: "produtos", fragment: "products", module: "/backoffice/assets/js/products-page.js", role: "superadministrador" },
        modules: { route: "modulos", fragment: "modules", module: "/backoffice/assets/js/modules-page.js", permission: "platform.catalog.manage" },
        subscriptions: { route: "assinaturas", fragment: "subscriptions", module: "/backoffice/assets/js/subscriptions-page.js", permission: "platform.subscriptions.manage" },
        pagamentos: { route: "pagamentos", fragment: "pagamentos", module: "/backoffice/assets/js/payments-page.js", permission: "platform.payments.view" },
        vouchers: { route: "vouchers", fragment: "vouchers", module: "/backoffice/assets/js/vouchers-page.js", permission: "platform.vouchers.manage" },
        users: { route: "usuarios", fragment: "users", module: "/backoffice/assets/js/users-page.js", permission: "platform.users.view" },
        "product-interests": { route: "interesses", fragment: "product-interests", permission: "platform.product_interests.manage" },
        "audit-overview": { route: "auditoria", fragment: "audit-overview", module: "/backoffice/assets/js/audit-page.js", role: "superadministrador" },
        "audit-activity": { route: "atividade-recente", fragment: "audit-activity", module: "/backoffice/assets/js/audit-page.js", role: "superadministrador" },
        "audit-access": { route: "controle-de-acessos", fragment: "audit-access", module: "/backoffice/assets/js/audit-page.js", role: "superadministrador" },
        "ui-components": { route: "componentes", fragment: "ui-components" },
    };

    const routeAliases = {
        painel: "platform-dashboard-final",
        "visao-geral-catalogo": "catalog-overview",
        empresas: "companies",
        planos: "subscription-plans",
        catalogo: "products",
        produtos: "products",
        modulos: "modules",
        modules: "modules",
        assinaturas: "subscriptions",
        pagamentos: "pagamentos",
        billing: "pagamentos",
        vouchers: "vouchers",
        usuarios: "users",
        seguranca: "users",
        interesses: "product-interests",
        "product-interests": "product-interests",
        auditoria: "audit-overview",
        "atividade-recente": "audit-activity",
        "controle-de-acessos": "audit-access",
        componentes: "ui-components",
    };

    const createAbortError = () => new DOMException("Navegação substituída.", "AbortError");

    class BackofficeRouter {
        constructor({ root, sidebarButtons, admin, onComponentsReady }) {
            this.root = root;
            this.sidebarButtons = [...sidebarButtons];
            this.admin = admin;
            this.onComponentsReady = onComponentsReady;
            this.abortController = null;
            this.disposeCurrent = null;
            this.currentPage = null;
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
            return routeAliases[route] || null;
        }

        firstAccessiblePage() {
            return Object.keys(pages).find((pageId) => pageId !== "ui-components" && this.canAccess(pages[pageId])) || null;
        }

        canAccess(page) {
            if (!page) return false;
            if (page.role && this.admin?.role !== page.role) return false;
            if (page.permission && !(window.__backofficePermissions || new Set()).has(page.permission)) return false;
            return true;
        }

        async navigate(pageId, { history: updateHistory = true, popState = false } = {}) {
            if (this.leaveGuard && this.currentPage && !await this.confirmLeave()) {
                // O botão voltar do navegador já trocou o endereço: devolve o da página que ficou.
                const current = pages[this.currentPage];
                if (popState && current) window.history.pushState({ backofficePage: this.currentPage }, "", `/backoffice/${current.route}`);
                return;
            }
            const page = pages[pageId];
            const navigationId = ++this.navigationId;

            this.abortController?.abort();
            this.abortController = new AbortController();
            this.unmountCurrent();

            // Rota negada ou desconhecida mostra o motivo no lugar de abrir outra página (REI-793).
            if (!page || !this.canAccess(page)) {
                this.setActivePage(null);
                this.showRouteState(page ? "denied" : "not-found");
                return;
            }

            const allowedPage = page;
            const allowedPageId = pageId;
            this.setActivePage(allowedPageId);
            this.showLoading();

            if (updateHistory && location.pathname !== `/backoffice/${allowedPage.route}`) {
                window.history.pushState({ backofficePage: allowedPageId }, "", `/backoffice/${allowedPage.route}`);
            }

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

        setActivePage(pageId) {
            const catalogPages = new Set(["catalog-overview", "products", "modules", "subscription-plans"]);
            const auditPages = new Set(["audit-overview", "audit-activity", "audit-access"]);
            this.sidebarButtons.forEach((button) => {
                const group = button.classList.contains("sidebar-group-toggle") ? button.closest("[data-sidebar-group]")?.dataset.sidebarGroup : null;
                const isCatalogGroup = group === "catalog" && catalogPages.has(pageId);
                const isAuditGroup = group === "audit" && auditPages.has(pageId);
                const isCurrent = !group && button.dataset.sidebarItem === pageId;
                button.classList.toggle("active", isCurrent || isCatalogGroup || isAuditGroup);
                if (isCurrent) button.setAttribute("aria-current", "page");
                else button.removeAttribute("aria-current");
            });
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

    window.BackofficePageRegistry = Object.freeze(pages);
    window.BackofficeRouteAliases = Object.freeze(routeAliases);
    window.BackofficeRouter = {
        create(options) { return new BackofficeRouter(options); },
        version: ASSET_VERSION,
    };
})();
