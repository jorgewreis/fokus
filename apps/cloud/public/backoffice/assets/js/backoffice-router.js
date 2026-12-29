/*
 * Backoffice page lifecycle.
 *
 * A page fragment is declarative HTML. Its behaviour is supplied by the page
 * registry, which gives the shell one place to cancel requests, remove
 * portalled overlays and release listeners before the next page is mounted.
 */
(() => {
    const ASSET_VERSION = "20261229-publico-revisao";
    const ICON_BASE = "/backoffice/assets/icons/";
    const ICON_VERSION = "20260915-sidebar-icons-v2";

    /*
     * Registro único das páginas do backoffice (REI-792, etapa 4a).
     *
     * Cada página é declarada uma vez, aqui: rota, rótulo, ícone, área do
     * menu, permissão e papel exigidos. A lista de rotas do router, o menu
     * lateral e o menu do celular são gerados a partir deste registro; não existe outra lista de páginas no shell. A ordem da lista é
     * a ordem do menu. O servidor continua sendo quem autoriza: o menu só
     * esconde o que o perfil não pode abrir, e cada endpoint confere a
     * permissão por conta própria.
     *
     * Campos de uma página:
     * - id: identificador estável, igual ao nome do fragmento em pages/<id>.html;
     * - fragment: nome do fragmento, quando páginas da mesma família dividem um só;
     * - route: endereço canônico em /backoffice/<route> (também precisa constar
     *   da lista de routes/web.php, conferida por backoffice:contract:check);
     * - aliases: endereços antigos que continuam abrindo a mesma página;
     * - label e icon: texto e ícone Streamline (PNG em assets/icons) do menu;
     * - group: área do menu (navigationGroups);
     * - module: módulo ES da página, quando ela já saiu do script legado;
     * - permission: permissão da plataforma exigida (context.admin.permissions);
     * - role: papel exigido, para áreas restritas a um papel;
     * - parent: página do menu que fica marcada quando esta, fora do menu, está aberta;
     * - navigation: false só para página que fica fora do menu, com o motivo
     *   em navigationExclusion;
     * - keywords: outras palavras pelas quais a página é achada na paleta de comandos;
     * - commands: ações da página na paleta de comandos (Ctrl+K). Cada uma tem id,
     *   label, trigger (o controle da página que a ação aciona), keywords e, quando
     *   a página restringe a ação, role e permission. O servidor autoriza de novo.
     */
    const navigationGroups = [
        { id: "hoje", label: "Hoje", icon: "Layout-Dashboard--Streamline-Ultimate.png" },
        { id: "clientes", label: "Clientes", icon: "Small-Office-Tall-Building--Streamline-Ultimate.png" },
        { id: "cobranca", label: "Cobrança", icon: "Accounting-Coins--Streamline-Ultimate.png" },
        { id: "catalogo", label: "Catálogo", icon: "Customer-Relationship-Management-List-Document-Share--Streamline-Ultimate.png" },
        { id: "equipe", label: "Equipe e acessos", icon: "Multiple-Actions-Setting--Streamline-Ultimate.png" },
        { id: "saude", label: "Auditoria e saúde", icon: "Lock-1--Streamline-Ultimate.png" },
    ];
    const pageList = [
        { id: "platform-dashboard-final", route: "painel", label: "Hoje", group: "hoje", icon: "Layout-Dashboard--Streamline-Ultimate.png", fragment: "today", module: "/backoffice/assets/js/today-page.js", keywords: "painel início decisão pendente prazo receita" },
        { id: "companies", route: "empresas", label: "Empresas", group: "clientes", icon: "Small-Office-Tall-Building--Streamline-Ultimate.png", module: "/backoffice/assets/js/companies-page.js", commands: [{ id: "nova-empresa", label: "Nova empresa", trigger: "#company-create", keywords: "cadastrar criar cliente", permission: "platform.companies.manage" }] },
        { id: "company-record", route: "empresa", label: "Ficha da empresa", group: "clientes", parent: "companies", icon: "Small-Office-Tall-Building--Streamline-Ultimate.png", module: "/backoffice/assets/js/company-record-page.js", permission: "platform.companies.view", navigation: false, navigationExclusion: "Mostra uma empresa: abre pelo nome dela na lista de Empresas." },
        { id: "users", route: "usuarios", label: "Usuários", group: "clientes", icon: "Single-Man-Actions-Text--Streamline-Ultimate.png", module: "/backoffice/assets/js/users-page.js", permission: "platform.users.view", commands: [{ id: "novo-usuario", label: "Novo usuário", trigger: "#user-invite", keywords: "convidar pessoa conta", role: "superadministrador", permission: "platform.security.manage" }] },
        { id: "product-interests", route: "interesses", aliases: ["product-interests"], label: "Interessados", group: "clientes", icon: "Programming-User-Chat--Streamline-Ultimate.png", permission: "platform.product_interests.manage" },
        { id: "law-suggestions", route: "sugestoes-do-law", label: "Sugestões do Law", group: "clientes", icon: "Common-File-Quill--Streamline-Ultimate.png", fragment: "suggestions", module: "/backoffice/assets/js/suggestions-page.js", permission: "platform.suggestions.manage", keywords: "feedback problema melhoria funcionalidade pedido triagem" },
        { id: "law-beta", route: "beta-do-law", label: "Beta do Law", group: "clientes", icon: "Like-Ribbon-1--Streamline-Ultimate-Regular.png", fragment: "suggestions", module: "/backoffice/assets/js/suggestions-page.js", permission: "platform.suggestions.manage", keywords: "teste participante opinião gratuito", commands: [{ id: "incluir-no-beta", label: "Incluir empresa no beta do Law", trigger: "#beta-add", keywords: "participante teste novo" }] },
        { id: "billing-queue", route: "cobranca", label: "Fila de trabalho", group: "cobranca", icon: "Common-File-Edit--Streamline-Ultimate.png", module: "/backoffice/assets/js/billing-queue-page.js", permission: "platform.payments.view", keywords: "atraso inadimplente pendente vencido" },
        { id: "subscriptions", route: "assinaturas", label: "Assinaturas", group: "cobranca", icon: "Seo-Search--Streamline-Ultimate.png", module: "/backoffice/assets/js/subscriptions-page.js", permission: "platform.subscriptions.manage", commands: [{ id: "nova-assinatura", label: "Nova assinatura", trigger: "#subscription-create-open", keywords: "criar contrato checkout" }] },
        { id: "pagamentos", route: "pagamentos", aliases: ["billing"], label: "Pagamentos", group: "cobranca", icon: "Accounting-Coins--Streamline-Ultimate.png", module: "/backoffice/assets/js/payments-page.js", permission: "platform.payments.view" },
        { id: "refunds", route: "reembolsos", label: "Reembolsos", group: "cobranca", icon: "Ticket-Exchange--Streamline-Ultimate.png", fragment: "pagamentos", module: "/backoffice/assets/js/payments-page.js", permission: "platform.refunds.request", keywords: "estorno devolução" },
        { id: "reconciliation", route: "conciliacao", label: "Conciliação", group: "cobranca", icon: "Common-File-Check--Streamline-Ultimate.png", fragment: "pagamentos", module: "/backoffice/assets/js/payments-page.js", permission: "platform.reconciliation.view", keywords: "divergência conferência" },
        { id: "vouchers", route: "vouchers", label: "Vouchers", group: "cobranca", icon: "Tickets--Streamline-Ultimate.png", module: "/backoffice/assets/js/vouchers-page.js", permission: "platform.vouchers.manage", commands: [{ id: "novo-voucher", label: "Novo voucher", trigger: "#voucher-create", keywords: "criar desconto cupom" }] },
        { id: "catalog-matrix", route: "catalogo", aliases: ["visao-geral-catalogo"], label: "Módulos por plano", group: "catalogo", icon: "Layout-Dashboard-1--Streamline-Ultimate.png", fragment: "catalog", module: "/backoffice/assets/js/catalog-page.js", permission: "platform.catalog.manage", keywords: "visão geral comparar oferta law" },
        { id: "catalog-publications", route: "publicacoes", label: "Publicações", group: "catalogo", icon: "File-Code-2--Streamline-Ultimate.png", fragment: "catalog", module: "/backoffice/assets/js/catalog-page.js", permission: "platform.catalog.manage", keywords: "publicar versão revisar comparar histórico" },
        { id: "products", route: "produtos", label: "Produtos", group: "catalogo", icon: "Shopping-Basket-Edit--Streamline-Ultimate.png", module: "/backoffice/assets/js/products-page.js", role: "superadministrador", commands: [{ id: "novo-produto", label: "Novo produto", trigger: "#product-new", keywords: "criar cadastrar" }] },
        { id: "modules", route: "modulos", aliases: ["modules"], label: "Módulos", group: "catalogo", icon: "Folder-File--Streamline-Ultimate.png", module: "/backoffice/assets/js/modules-page.js", permission: "platform.catalog.manage", commands: [{ id: "novo-modulo", label: "Novo módulo", trigger: "#module-new", keywords: "criar cadastrar" }] },
        { id: "subscription-plans", route: "planos", label: "Planos", group: "catalogo", icon: "Tags-Cash--Streamline-Ultimate.png", module: "/backoffice/assets/js/subscription-plans-page.js", permission: "platform.catalog.manage", commands: [{ id: "novo-plano", label: "Novo plano", trigger: "#plan-new", keywords: "criar oferta preço" }] },
        { id: "team-support", route: "suporte", label: "Suporte", group: "equipe", icon: "Programming-User-Chat--Streamline-Ultimate.png", fragment: "team", module: "/backoffice/assets/js/team-page.js", permission: "platform.companies.manage", keywords: "chamado atendimento law segundo fator recuperação", commands: [{ id: "novo-chamado", label: "Abrir chamado", trigger: "#ticket-open", keywords: "novo registrar atendimento" }] },
        { id: "team-admins", route: "administradores", aliases: ["seguranca"], label: "Administradores", group: "equipe", icon: "Settings-User--Streamline-Ultimate.png", fragment: "team", module: "/backoffice/assets/js/team-page.js", permission: "platform.security.manage", keywords: "equipe conta segurança bloquear suporte law", commands: [{ id: "novo-administrador", label: "Convidar administrador", trigger: "#admin-invite", keywords: "novo criar conta equipe" }] },
        { id: "team-roles", route: "papeis", label: "Papéis", group: "equipe", icon: "Single-Man-Actions-Setting--Streamline-Ultimate.png", fragment: "team", module: "/backoffice/assets/js/team-page.js", permission: "platform.security.manage", keywords: "permissão perfil" },
        { id: "team-sessions", route: "sessoes", aliases: ["sessoes-ativas"], label: "Sessões", group: "equipe", icon: "Browser-Hand--Streamline-Ultimate.png", fragment: "team", module: "/backoffice/assets/js/team-page.js", permission: "platform.security.manage", keywords: "conectado encerrar aparelho" },
        { id: "health", route: "saude", label: "Saúde", group: "saude", icon: "Alarm-Bell--Streamline-Ultimate-Regular.png", module: "/backoffice/assets/js/health-page.js", permission: "platform.audit.view_all", keywords: "serviço rotina parou integração fila law mercado pago e-mail" },
        // Os acessos aparecem só para o superadministrador; o servidor confere em cada consulta.
        { id: "health-trail", route: "auditoria", aliases: ["atividade-recente", "controle-de-acessos"], label: "Trilha de auditoria", group: "saude", icon: "Single-Man-Actions-Time--Streamline-Ultimate.png", fragment: "health", module: "/backoffice/assets/js/health-page.js", permission: "platform.audit.view_commercial", keywords: "atividade acesso login entrada histórico exportar" },
        { id: "health-events", route: "eventos-do-sistema", label: "Eventos do sistema", group: "saude", icon: "Cog--Streamline-Ultimate.png", fragment: "health", module: "/backoffice/assets/js/health-page.js", permission: "platform.audit.view_all", keywords: "rotina gateway mercado pago" },
        { id: "health-notices", route: "avisos-no-law", label: "Avisos no Law", group: "saude", icon: "Alarm-Bell--Streamline-Ultimate-Regular.png", fragment: "health", module: "/backoffice/assets/js/health-page.js", permission: "platform.notices.manage", keywords: "faixa comunicado manutenção instabilidade", commands: [{ id: "novo-aviso", label: "Novo aviso no Law", trigger: "#notice-new", keywords: "publicar comunicado manutenção instabilidade" }] },
        { id: "ui-components", route: "componentes", label: "Componentes", icon: "File-Code-2--Streamline-Ultimate.png", navigation: false, navigationExclusion: "Vitrine interna dos componentes visuais: abre pelo endereço direto e não é área de operação." },
    ];

    const freezeEntry = (entry) => Object.freeze({ ...entry, aliases: Object.freeze([...(entry.aliases || [])]), commands: Object.freeze((entry.commands || []).map((command) => Object.freeze({ ...command }))) });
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

    /** Áreas do menu com as páginas que o perfil pode abrir; área sem página não aparece. */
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

    /**
     * Comandos da paleta (Ctrl+K) para o perfil: primeiro as ações das páginas que ele pode
     * abrir, depois um "ir para" por página do menu. Tudo sai do registro de páginas.
     */
    const commandList = (admin, permissions = admin?.permissions) => {
        const model = navigationModel(admin, permissions);
        const entries = model.flatMap((group) => group.pages.map((page) => ({ group, page })));
        const actions = entries.flatMap(({ group, page }) => page.commands
            .filter((command) => canAccessPage(command, admin, permissions))
            .map((command) => Object.freeze({ id: command.id, kind: "action", label: command.label, hint: page.label, area: group.label, keywords: command.keywords || "", pageId: page.id, href: pageHref(page), trigger: command.trigger })));
        const destinations = entries.map(({ group, page }) => Object.freeze({ id: `ir-${page.route}`, kind: "page", label: page.label, hint: group.label, area: group.label, keywords: `abrir ir para ${page.keywords || ""}`, pageId: page.id, href: pageHref(page) }));
        return Object.freeze([...actions, ...destinations]);
    };

    /** Minúsculas e sem acentos, para "modulo" achar "Módulo". */
    const searchText = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

    /**
     * Comandos que contêm todas as palavras digitadas (no nome, na página, na área ou nas
     * palavras-chave). Vem primeiro o nome que o texto completa sem outra palavra ("modulo" acha "Módulos"
     * antes de "Módulos por plano"), depois o que começa pelo texto e o que tem uma palavra
     * começando por ele; sem texto, devolve todos na ordem do registro.
     */
    const matchCommands = (commands, query) => {
        const text = searchText(query);
        if (!text) return [...commands];
        const words = text.split(/\s+/);
        const rank = (command) => {
            const label = searchText(command.label);
            if (label.startsWith(text)) return label.includes(" ", text.length) ? 1 : 0;
            return label.split(/\s+/).some((word) => word.startsWith(words[0])) ? 2 : 3;
        };
        return commands
            .filter((command) => { const haystack = searchText(`${command.label} ${command.hint} ${command.area} ${command.keywords}`); return words.every((word) => haystack.includes(word)); })
            .map((command, index) => ({ command, index, rank: rank(command) }))
            .sort((first, second) => first.rank - second.rank || first.index - second.index)
            .map((entry) => entry.command);
    };

    const icon = (className, file, size) => `<img class="${className}" src="${escapeHtml(iconSrc(file))}" alt="" width="${size}" height="${size}" />`;

    /** Marca da página aberta ("page") ou de quem a contém ("true"): a área, ou a página de onde a ficha abre. */
    const currentMark = (isPage, contains) => isPage ? ' aria-current="page"' : contains ? ' aria-current="true"' : "";

    const pageLink = (page, activePageId, { sidebar }) => {
        const mark = currentMark(page.id === activePageId, pages[activePageId]?.parent === page.id);
        return `<li><a class="admin-area__page" href="${escapeHtml(pageHref(page))}" data-page-link="${escapeHtml(page.id)}"${sidebar ? ` data-sidebar-item="${escapeHtml(page.id)}"` : ""}${mark}>`
            + `<span class="admin-area__page-label">${escapeHtml(page.label)}</span></a></li>`;
    };

    /** Link da área: leva à primeira página dela que o perfil pode abrir. Com uma página só, é o link da própria página. */
    const areaLink = (group, activePageId, { open = false, sidebar }) => {
        const home = group.pages[0];
        const single = group.pages.length === 1;
        const mark = currentMark(single && home.id === activePageId, pages[activePageId]?.group === group.id);
        // Com o menu recolhido, o nome da área aparece ao passar o ponteiro.
        return `<a class="admin-area__link${open ? " is-open" : ""}" href="${escapeHtml(pageHref(home))}"${sidebar ? ` title="${escapeHtml(group.label)}"` : ""} data-area="${escapeHtml(group.id)}" data-page-link="${escapeHtml(home.id)}"${mark}>`
            + icon("admin-area__icon", group.icon, 22)
            + `<span class="admin-area__label">${escapeHtml(group.label)}</span>`
            + `${sidebar && !single ? icon("admin-area__chevron", "Arrow-Down-1--Streamline-Ultimate.png", 14) : ""}</a>`;
    };

    /** Menu lateral: as áreas do perfil, com as páginas da área aberta (ou da rota negada) logo abaixo dela. */
    const areasMarkup = (model, activePageId, requestedPageId = activePageId) => {
        const openGroup = pages[activePageId || requestedPageId]?.group;
        return `<ul class="admin-areas">${model.map((group) => {
            const open = group.id === openGroup && group.pages.length > 1;
            return `<li>${areaLink(group, activePageId, { open, sidebar: true })}`
                + `${open ? `<ul class="admin-area__pages" data-area-pages="${escapeHtml(group.id)}">${group.pages.map((page) => pageLink(page, activePageId, { sidebar: true })).join("")}</ul>` : ""}</li>`;
        }).join("")}</ul>`;
    };

    /** Menu do celular: todas as áreas em sequência, com as suas páginas; área de página única é só o link. */
    const mobileMarkup = (model, activePageId) => model.map((group) => {
        const id = escapeHtml(group.id);
        if (group.pages.length === 1) return `<section class="admin-mobile-menu__section" data-mobile-area="${id}">${areaLink(group, activePageId, { sidebar: false })}</section>`;
        return `<section class="admin-mobile-menu__section" data-mobile-area="${id}" aria-labelledby="backoffice-mobile-area-${id}">`
            + `<h2 class="admin-mobile-menu__title" id="backoffice-mobile-area-${id}">${escapeHtml(group.label)}</h2>`
            + `<ul class="admin-area__pages">${group.pages.map((page) => pageLink(page, activePageId, { sidebar: false })).join("")}</ul></section>`;
    }).join("");

    /** No celular as abas da área deslizam em uma linha: a página aberta fica à vista. */
    const revealCurrentTab = (root) => {
        const nav = root.querySelector(".backoffice-area-nav");
        const current = nav?.querySelector(".is-active");
        if (current) nav.scrollLeft = current.offsetLeft - nav.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
    };

    /** Abas da área aberta, no alto da página. Com o menu lateral aberto, que já mostra as mesmas páginas, o CSS as esconde. */
    const tabsMarkup = (model, activePageId) => {
        const group = model.find((entry) => entry.pages.some((page) => page.id === activePageId));
        if (!group || group.pages.length === 1) return "";
        return `<nav class="fs-tabs backoffice-list-tabs backoffice-area-nav" aria-label="Seções de ${escapeHtml(group.label)}">${group.pages.map((page) =>
            `<a class="fs-nav-link${page.id === activePageId ? " is-active" : ""}" href="${escapeHtml(pageHref(page))}" data-page-link="${escapeHtml(page.id)}"${currentMark(page.id === activePageId)}>${escapeHtml(page.label)}</a>`).join("")}</nav>`;
    };

    const createAbortError = () => new DOMException("Navegação substituída.", "AbortError");

    class BackofficeRouter {
        constructor({ root, admin, onComponentsReady, onActivePage }) {
            this.root = root;
            this.admin = admin;
            this.onComponentsReady = onComponentsReady;
            // O shell redesenha o menu a partir do registro a cada troca de página.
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
                // O servidor guarda os estilos no navegador por anos: a versão do roteador renova todos a cada publicação.
                const address = new URL(style.getAttribute("href"), location.origin);
                address.searchParams.set("v", ASSET_VERSION);
                link.href = address.href;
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
            const areaTabs = tabsMarkup(navigationModel(this.admin, this.permissions()), pageId);
            pageRoot.querySelectorAll("[data-area-tabs]").forEach((slot) => { slot.outerHTML = areaTabs; });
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
            revealCurrentTab(pageRoot);
            window.initBackofficeRecordsPage?.(pageRoot);

            const context = {
                admin: this.admin,
                api: window.FokusApi,
                areaTabs,
                page: pageId,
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
        areasMarkup,
        mobileMarkup,
        tabsMarkup,
        commands: commandList,
        matchCommands,
    });
    window.BackofficeRouter = {
        create(options) { return new BackofficeRouter(options); },
        version: ASSET_VERSION,
    };
})();
