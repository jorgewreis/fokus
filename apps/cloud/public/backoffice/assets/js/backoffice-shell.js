(() => {
    const pageContent = document.querySelector("#page-content");
    // O mapa de rotas e a versão dos fragmentos ficam só em backoffice-router.js (REI-793).
    /*
     * Navegação (REI-792, etapa 4a): trilho de módulos, painel e menu do
     * celular são desenhados a partir do registro de páginas do router
     * (window.BackofficeNavigation). O shell não guarda lista de páginas.
     */
    const navigation = window.BackofficeNavigation;
    const shell = document.querySelector(".admin-shell");
    const railNav = document.querySelector("[data-backoffice-rail]");
    const panelNav = document.querySelector("[data-backoffice-panel]");
    const panelToggle = document.querySelector("[data-backoffice-panel-toggle]");
    const panelToggleIcon = panelToggle?.querySelector("img");
    const mobileMenu = document.querySelector("#backoffice-mobile-navigation");
    const mobileMenuNav = mobileMenu?.querySelector("[data-backoffice-mobile-navigation]");
    const mobileMenuOpen = document.querySelector("[data-backoffice-mobile-open]");
    const mobileMenuClose = mobileMenu?.querySelector("[data-backoffice-mobile-close]");
    // Painel aberto em telas largas; em tablet e notebook começa recolhido.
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
        panelToggle?.setAttribute("aria-label", expanded ? "Recolher painel de navegação" : "Expandir painel de navegação");
        if (panelToggleIcon) panelToggleIcon.src = expanded ? panelIcons.expanded : panelIcons.collapsed;
    }

    function syncPanelToViewport() {
        setPanelState(panelChoice || (widePanelQuery.matches ? "expanded" : "collapsed"));
    }

    function renderNavigation() {
        const { activePageId, requestedPageId } = activeNavigation;
        railNav.innerHTML = navigation.railMarkup(navigationModel, activePageId);
        panelNav.innerHTML = navigation.panelMarkup(navigationModel, activePageId, requestedPageId);
        if (mobileMenu?.open) mobileMenuNav.innerHTML = navigation.mobileMarkup(navigationModel, activePageId);
    }

    function closeMobileMenu({ restoreFocus = true } = {}) {
        if (!mobileMenu?.open) return;
        if (!restoreFocus) mobileMenu.dataset.skipFocusRestore = "true";
        mobileMenu.close();
    }

    // Só o clique comum vira navegação interna; Ctrl, Shift, botão do meio e
    // "abrir em nova aba" seguem o link normal, que o servidor também atende.
    function handleNavigationClick(event) {
        const link = event.target.closest("a[data-page-link]");
        if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const pageId = link.dataset.pageLink;
        if (mobileMenu?.contains(link)) closeMobileMenu({ restoreFocus: false });
        window.__backofficeRouter?.navigate(pageId);
    }

    railNav.addEventListener("click", handleNavigationClick);
    panelNav.addEventListener("click", handleNavigationClick);
    mobileMenuNav?.addEventListener("click", handleNavigationClick);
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
    window.matchMedia("(max-width: 760px)").addEventListener("change", (event) => {
        if (!event.matches) closeMobileMenu({ restoreFocus: false });
    });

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
    const adminHeaderSearch = document.querySelector(".admin-global-search input");
    const adminSearchResults = document.querySelector("#admin-global-search-results");
    const adminSearchStatus = document.querySelector("#admin-global-search-status");
    const adminSearchShortcut = document.querySelector(".admin-global-search-shortcut");
    let adminHeaderSearchTimer;
    let adminHeaderGeneration = 0;
    // A lista de resultados abre e fecha sempre por aqui, para o campo anunciar o estado (aria-expanded).
    const adminSearchSetOpen = (open) => {
        adminSearchResults.hidden = !open;
        adminHeaderSearch.setAttribute("aria-expanded", String(open));
    };
    const adminSearchLinks = () => [...adminSearchResults.querySelectorAll("a")];
    const adminHeaderLoadSearch = async (value) => {
        const generation = adminHeaderGeneration;
        const query = value.trim();
        if (!query) { adminSearchSetOpen(false); adminSearchStatus.textContent = ""; return; }
        try {
            const response = await FokusApi.request(`/backoffice/search?q=${encodeURIComponent(query)}`);
            if (generation !== adminHeaderGeneration) return;
            const groups = response.groups || [];
            const items = groups.flatMap((group) => group.items || []);
            adminSearchResults.innerHTML = items.length ? groups.filter((group) => group.items?.length).map((group) => `<section><strong>${adminHeaderEscape(group.label)}</strong>${group.items.map((item) => `<a href="${adminHeaderEscape(item.href || "#")}"><span>${adminHeaderEscape(item.title)}</span><small>${adminHeaderEscape(item.subtitle || "")}</small></a>`).join("")}</section>`).join("") : '<p class="admin-global-search-empty">Nenhum resultado encontrado.</p>';
            adminSearchSetOpen(true);
            adminSearchStatus.textContent = items.length === 0
                ? "Nenhum resultado encontrado."
                : `${items.length} ${items.length === 1 ? "resultado encontrado" : "resultados encontrados"}. Use a seta para baixo para percorrer.`;
        } catch { if (generation === adminHeaderGeneration) adminSearchSetOpen(false); }
    };
    adminHeaderSearch.addEventListener("input", (event) => { window.clearTimeout(adminHeaderSearchTimer); adminHeaderSearchTimer = window.setTimeout(() => adminHeaderLoadSearch(event.target.value), 220); });
    adminHeaderSearch.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            adminHeaderSearch.value = "";
            adminSearchSetOpen(false);
            adminSearchStatus.textContent = "";
            return;
        }
        if (event.key === "ArrowDown" && !adminSearchResults.hidden && adminSearchLinks().length) {
            event.preventDefault();
            adminSearchLinks()[0].focus();
        }
    });
    // Setas percorrem os resultados; Esc fecha a lista e devolve o foco ao campo.
    adminSearchResults.addEventListener("keydown", (event) => {
        const links = adminSearchLinks();
        const index = links.indexOf(document.activeElement);
        if (event.key === "Escape") {
            event.preventDefault();
            adminSearchSetOpen(false);
            adminHeaderSearch.focus();
        } else if (event.key === "ArrowDown" && index >= 0) {
            event.preventDefault();
            links[Math.min(index + 1, links.length - 1)].focus();
        } else if (event.key === "ArrowUp" && index >= 0) {
            event.preventDefault();
            (index === 0 ? adminHeaderSearch : links[index - 1]).focus();
        }
    });
    // Ctrl+K (ou Cmd+K) leva à busca de qualquer ponto do admin, como a paleta de comandos do Law.
    // Com modal ou gaveta aberta o atalho não faz nada: o foco fica onde o diálogo o prendeu.
    if (/Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform || "")) {
        adminSearchShortcut.textContent = "⌘ K";
    }
    document.addEventListener("keydown", (event) => {
        if (event.defaultPrevented || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
        if (event.key.toLowerCase() !== "k") return;
        const dialogOpen = document.querySelector(".fs-modal.is-open, .fs-offcanvas.is-open, dialog[open]")
            || document.activeElement?.closest("[aria-modal=\"true\"], [role=\"dialog\"]");
        if (dialogOpen || adminHeaderSearch.closest("[inert]")) return;
        event.preventDefault();
        adminHeaderSearch.focus();
        adminHeaderSearch.select();
    });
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
    document.addEventListener("click", (event) => { if (!event.target.closest(".admin-global-search") && !event.target.closest(".admin-global-search-results")) adminSearchSetOpen(false); if (!event.target.closest(".admin-header-user")) { adminHeaderUserMenu.hidden = true; adminHeaderUserDetails.setAttribute("aria-expanded", "false"); } });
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
        window.clearTimeout(adminHeaderSearchTimer);
        adminHeaderSearch.value = "";
        adminSearchResults.replaceChildren();
        adminSearchSetOpen(false);
        adminSearchStatus.textContent = "";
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
