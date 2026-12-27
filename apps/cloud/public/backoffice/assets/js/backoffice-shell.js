(() => {
    const pageContent = document.querySelector("#page-content");
    // O mapa de rotas e a versão dos fragmentos ficam só em backoffice-router.js (REI-793).
    /*
     * Navegação: o menu lateral das áreas e o menu do celular são
     * desenhados a partir do registro de páginas do router
     * (window.BackofficeNavigation). O shell não guarda lista de páginas.
     */
    const navigation = window.BackofficeNavigation;
    const shell = document.querySelector(".admin-shell");
    const areasNav = document.querySelector("[data-backoffice-areas]");
    const panelToggle = document.querySelector("[data-backoffice-panel-toggle]");
    const panelToggleIcon = panelToggle?.querySelector("img");
    const mobileMenu = document.querySelector("#backoffice-mobile-navigation");
    const mobileMenuNav = mobileMenu?.querySelector("[data-backoffice-mobile-navigation]");
    const mobileMenuOpen = document.querySelector("[data-backoffice-mobile-open]");
    const mobileMenuClose = mobileMenu?.querySelector("[data-backoffice-mobile-close]");
    // Menu aberto em telas largas; em tablet e notebook começa recolhido, só com os ícones.
    const widePanelQuery = window.matchMedia("(min-width: 1280px)");
    const panelIcons = {
        expanded: "/backoffice/assets/icons/Sidebar-Collapes--Streamline-Ultimate.png?v=20260915-sidebar-icons-v2",
        collapsed: "/backoffice/assets/icons/Sidebar-Expand--Streamline-Ultimate.png?v=20260915-sidebar-icons-v2",
    };
    let navigationModel = [];
    let activeNavigation = { activePageId: null, requestedPageId: null };
    let panelChoice = null;

    function setPanelState(state) {
        shell.dataset.panelState = state;
        const expanded = state === "expanded";
        panelToggle?.setAttribute("aria-expanded", String(expanded));
        panelToggle?.setAttribute("aria-label", expanded ? "Recolher menu" : "Expandir menu");
        if (panelToggleIcon) panelToggleIcon.src = expanded ? panelIcons.expanded : panelIcons.collapsed;
    }

    function syncPanelToViewport() {
        setPanelState(panelChoice || (widePanelQuery.matches ? "expanded" : "collapsed"));
    }

    // Localização na barra superior: área, página que contém a aberta e a própria página.
    const locationTrail = document.querySelector("[data-backoffice-location]");
    function renderLocation() {
        const pages = window.BackofficePageRegistry;
        const page = pages[activeNavigation.activePageId || activeNavigation.requestedPageId];
        const area = navigation.groups.find((group) => group.id === page?.group)?.label;
        const labels = [area, pages[page?.parent]?.label, page?.label].filter(Boolean).filter((label, index, all) => all.indexOf(label) === index);
        locationTrail.replaceChildren(...labels.flatMap((label, index) => {
            const item = document.createElement("span");
            item.textContent = label;
            if (!index) return [item];
            const separator = document.createElement("img");
            separator.src = "/backoffice/assets/icons/Arrow-Down-1--Streamline-Ultimate.png?v=20260915-sidebar-icons-v2";
            separator.alt = "";
            return [separator, item];
        }));
    }

    function renderNavigation() {
        const { activePageId, requestedPageId } = activeNavigation;
        renderLocation();
        areasNav.innerHTML = navigation.areasMarkup(navigationModel, activePageId, requestedPageId);
        if (mobileMenu?.open) mobileMenuNav.innerHTML = navigation.mobileMarkup(navigationModel, activePageId);
    }

    function closeMobileMenu({ restoreFocus = true } = {}) {
        if (!mobileMenu?.open) return;
        if (!restoreFocus) mobileMenu.dataset.skipFocusRestore = "true";
        mobileMenu.close();
    }

    // Só o clique comum vira navegação interna; Ctrl, Shift, botão do meio e
    // "abrir em nova aba" seguem o link normal, que o servidor também atende.
    async function handleNavigationClick(event) {
        const link = event.target.closest("a[data-page-link]");
        if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const pageId = link.dataset.pageLink;
        const fromTabs = pageContent.contains(link);
        if (mobileMenu?.contains(link)) closeMobileMenu({ restoreFocus: false });
        await window.__backofficeRouter?.navigate(pageId);
        // A aba clicada saiu da tela com a página anterior: o foco segue na aba da página que abriu.
        if (fromTabs && document.activeElement === document.body) pageContent.querySelector('.backoffice-list-tabs [aria-current="page"]')?.focus();
    }

    areasNav.addEventListener("click", handleNavigationClick);
    mobileMenuNav?.addEventListener("click", handleNavigationClick);
    pageContent.addEventListener("click", handleNavigationClick);
    panelToggle?.addEventListener("click", () => {
        panelChoice = shell.dataset.panelState === "expanded" ? "collapsed" : "expanded";
        setPanelState(panelChoice);
    });
    widePanelQuery.addEventListener("change", () => {
        panelChoice = null;
        syncPanelToViewport();
    });
    mobileMenuOpen?.addEventListener("click", () => {
        mobileMenuNav.innerHTML = navigation.mobileMarkup(navigationModel, activeNavigation.activePageId);
        mobileMenu.showModal();
        mobileMenuOpen.setAttribute("aria-expanded", "true");
        (mobileMenuNav.querySelector('[aria-current="page"]') || mobileMenuClose)?.focus();
    });
    mobileMenuClose?.addEventListener("click", () => closeMobileMenu());
    // Clique no fundo escurecido (fora da caixa do diálogo) fecha o menu, como o Esc.
    mobileMenu?.addEventListener("click", (event) => {
        if (event.target !== mobileMenu) return;
        const box = mobileMenu.getBoundingClientRect();
        const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
        if (outside) closeMobileMenu();
    });
    mobileMenu?.addEventListener("close", () => {
        // O conteúdo sai junto para não duplicar os links do painel na página.
        mobileMenuNav.innerHTML = "";
        mobileMenuOpen?.setAttribute("aria-expanded", "false");
        const skipFocusRestore = mobileMenu.dataset.skipFocusRestore === "true";
        delete mobileMenu.dataset.skipFocusRestore;
        if (!skipFocusRestore) mobileMenuOpen?.focus();
    });
    syncPanelToViewport();
    // Uma conta só na página: no menu lateral ou, no celular, no menu do cabeçalho.
    const compactQuery = window.matchMedia("(max-width: 760px)");
    const account = document.querySelector("[data-backoffice-account]");
    const placeAccount = () => {
        if (compactQuery.matches) mobileMenu.querySelector("[data-backoffice-account-slot]").append(account);
        else areasNav.before(account);
    };
    placeAccount();
    compactQuery.addEventListener("change", () => {
        if (!compactQuery.matches) closeMobileMenu({ restoreFocus: false });
        placeAccount();
    });

    // Data do dia, no formato do Fokus Law: "Dom, 27 dez 2026".
    const today = new Date();
    const datePart = (options) => new Intl.DateTimeFormat("pt-BR", options).format(today).replace(".", "");
    const weekday = datePart({ weekday: "short" });
    const headerDate = document.querySelector("[data-backoffice-date]");
    headerDate.dateTime = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    headerDate.textContent = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${datePart({ day: "2-digit" })} ${datePart({ month: "short" })} ${today.getFullYear()}`;

    function initFokusStylesComponents() {
        const definitions = [
            ["tooltip", window.FokusStyles?.Tooltip],
            ["modal", window.FokusStyles?.Modal],
            ["offcanvas", window.FokusStyles?.Offcanvas],
            ["datatable", window.FokusStyles?.DataTable],
            ["pagination", window.FokusStyles?.Pagination],
            ["select", window.FokusStyles?.Select],
            ["spinner", window.FokusStyles?.Spinner],
        ];

        definitions.forEach(([name, Constructor]) => {
            if (Constructor) {
                window.FokusStyles.core.autoInit(name, Constructor);
            }
        });
    }

    window.refreshFokusDataTables = function (container = document) {
        container.querySelectorAll?.('[data-fs="datatable"]').forEach((element) => {
            window.FokusStyles?.DataTable?.getInstance(element)?.refresh();
        });
    };

    window.__adminHeaderNotifications = [];
    const adminHeaderEscape = (value) => String(value ?? "").replace(/[&<>'"]/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#039;","\"":"&quot;"}[char]));
    const adminHeaderDisplayName = (value) => String(value || "Administrador").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(" ") || "Administrador";
    const adminHeaderSetUser = (admin) => {
        const name = String(admin?.name || "Administrador").trim();
        const words = name.split(/\s+/).filter(Boolean);
        document.querySelector("#dashboard-user-name").textContent = adminHeaderDisplayName(name);
        document.querySelector("#dashboard-user-role").textContent = String(admin?.role_name || admin?.role || "Administrador");
        document.querySelector("#dashboard-user-initials").textContent = words.slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "AD";
    };
    const adminHeaderHideToast = () => {
        const toast = document.querySelector("#admin-header-toast");
        toast.classList.remove("is-visible");
        window.setTimeout(() => { toast.hidden = true; }, 220);
    };
    const adminHeaderShowToast = () => {
        const toast = document.querySelector("#admin-header-toast");
        const content = document.querySelector("#admin-header-toast-content");
        const items = window.__adminHeaderNotifications || [];
        content.innerHTML = items.length
            ? `<strong>Notificações</strong><ul>${items.map((item) => `<li><b>${adminHeaderEscape(item.label || "Aviso da plataforma")}</b><span>${adminHeaderEscape(item.description || "")}</span></li>`).join("")}</ul>`
            : `<strong>Notificações</strong><p>Você não tem nenhuma notificação.</p>`;
        toast.hidden = false;
        window.requestAnimationFrame(() => toast.classList.add("is-visible"));
    };
    // Muda quando a sessão é suspensa: resposta de aviso pedida antes disso é descartada.
    let adminHeaderGeneration = 0;
    // O link "Pular para o conteúdo" foca a área da página sem mudar o endereço:
    // um #hash dispararia popstate e o roteador recarregaria a página.
    document.querySelector("[data-skip-to-content]").addEventListener("click", (event) => {
        event.preventDefault();
        const target = pageContent.querySelector("h1") || pageContent;
        if (target !== pageContent && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target.focus();
    });
    document.querySelector(".admin-notifications-button").addEventListener("click", adminHeaderShowToast);
    document.querySelector(".admin-header-toast-close").addEventListener("click", adminHeaderHideToast);
    const adminHeaderUserDetails = document.querySelector(".admin-user-details");
    const adminHeaderUserMenu = document.querySelector("#admin-user-menu");
    adminHeaderUserDetails.addEventListener("click", () => { const open = adminHeaderUserMenu.hidden; adminHeaderUserMenu.hidden = !open; adminHeaderUserDetails.setAttribute("aria-expanded", String(open)); });
    document.addEventListener("click", (event) => { if (!event.target.closest(".admin-account")) { adminHeaderUserMenu.hidden = true; adminHeaderUserDetails.setAttribute("aria-expanded", "false"); } });
    // Tema (REI-792, etapa 6): grupo de rádio no menu da conta. theme-boot.js, carregado no
    // <head>, aplica e guarda a escolha; aqui só o controle. Setas mudam a escolha e o foco
    // (padrão de radiogroup da WAI-ARIA), Espaço e Enter confirmam; só o item marcado entra no Tab.
    const themeOptions = [...document.querySelectorAll("[data-backoffice-theme-option]")];
    const syncThemeOptions = () => {
        const choice = window.FokusBackofficeTheme?.getChoice() || "system";
        themeOptions.forEach((option) => {
            const checked = option.dataset.backofficeThemeOption === choice;
            option.setAttribute("aria-checked", String(checked));
            option.tabIndex = checked ? 0 : -1;
        });
    };
    const chooseTheme = (option) => {
        window.FokusBackofficeTheme?.setChoice(option.dataset.backofficeThemeOption);
        syncThemeOptions();
    };
    themeOptions.forEach((option, index) => {
        option.addEventListener("click", () => chooseTheme(option));
        option.addEventListener("keydown", (event) => {
            const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
            if (step) {
                event.preventDefault();
                const next = themeOptions[(index + step + themeOptions.length) % themeOptions.length];
                chooseTheme(next);
                next.focus();
            } else if (event.key === "Home" || event.key === "End") {
                event.preventDefault();
                const next = themeOptions[event.key === "Home" ? 0 : themeOptions.length - 1];
                chooseTheme(next);
                next.focus();
            }
        });
    });
    window.addEventListener("fokus:backoffice-theme", syncThemeOptions);
    syncThemeOptions();
    // Escape fecha o menu da conta e devolve o foco ao botão que o abriu.
    adminHeaderUserMenu.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        // Dentro do menu do celular, o Esc fecha só a conta, não o diálogo.
        event.preventDefault();
        adminHeaderUserMenu.hidden = true;
        adminHeaderUserDetails.setAttribute("aria-expanded", "false");
        adminHeaderUserDetails.focus();
    });
    const adminLogoutButton = document.querySelector("[data-dashboard-logout]");
    adminLogoutButton.addEventListener("click", async () => {
        if (adminLogoutButton.disabled) return;
        adminLogoutButton.disabled = true;
        try {
            await FokusApi.request("/backoffice/auth/logout", { method: "POST" });
            window.dispatchEvent(new Event("fokus:platform-logout"));
            location.assign("/");
        } catch (error) {
            adminLogoutButton.disabled = false;
            window.FokusToast?.show(error?.message || "Não foi possível encerrar a sessão do Backoffice. Tente novamente.", "danger");
        }
    });
    window.__adminHeaderReady = true;
    // O topo só busca os avisos; nome e papel vêm da sessão já validada (REI-793).
    const loadAdminHeaderData = async () => {
        const generation = adminHeaderGeneration;
        const response = await FokusApi.request("/backoffice/alerts");
        if (generation !== adminHeaderGeneration) return;
        window.__adminHeaderNotifications = response.alerts || [];
        document.querySelector(".admin-notifications-button").classList.toggle("has-notifications", window.__adminHeaderNotifications.length > 0);
    };
    window.addEventListener("fokus:backoffice-suspend", () => {
        adminHeaderGeneration++;
        window.__adminHeaderNotifications = [];
        document.querySelector(".admin-notifications-button").classList.remove("has-notifications");
        const toast = document.querySelector("#admin-header-toast");
        toast.hidden = true;
        toast.classList.remove("is-visible");
        document.querySelector("#admin-header-toast-content").replaceChildren();
        adminHeaderUserMenu.hidden = true;
        adminHeaderUserDetails.setAttribute("aria-expanded", "false");
    });
    window.addEventListener("fokus:backoffice-revalidated", (event) => {
        adminHeaderSetUser(event.detail);
        loadAdminHeaderData().catch(() => {});
    });

    async function hydrateAdmin() {
        try {
            const response = window.__backofficeBootstrapResponse;
            if (!response?.admin) throw new Error("Não autorizado.");
            window.__backofficePermissions = new Set(response?.admin?.permissions || []);
            window.__backofficeAdmin = response.admin;
            // O menu mostra só o que o perfil pode abrir; quem autoriza é o servidor.
            navigationModel = navigation.model(response.admin, window.__backofficePermissions);
            renderNavigation();
            adminHeaderSetUser(response.admin);
            return response.admin;
        } catch (error) {
            location.replace("/?acesso=administrativo");
            return null;
        }
    }

    (async () => {
        const admin = await hydrateAdmin();
        if (!admin) return;

        window.__backofficeAuthorized = true;
        document.documentElement.dataset.backofficeAuth = "authorized";
        window.__backofficeRouter = window.BackofficeRouter.create({
            root: pageContent,
            admin,
            onComponentsReady: initFokusStylesComponents,
            onActivePage: (state) => {
                activeNavigation = state;
                renderNavigation();
            },
        });
        loadAdminHeaderData().catch(() => {});
        window.__backofficeRouter.start();
    })();
})();
