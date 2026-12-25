(() => {
    /*
     * Paleta de comandos (Ctrl+K) do backoffice.
     *
     * O campo do cabeçalho executa ações e abre páginas, além de buscar registros.
     * Os comandos saem do registro de páginas (backoffice-router.js), já filtrados
     * pelo perfil; os registros vêm de /backoffice/search. Uma ação abre a página dela
     * e aciona o mesmo botão que a pessoa usaria ali: confirmação, validação e
     * auditoria continuam sendo as da página, e quem autoriza é o servidor.
     *
     * Padrão combobox com listbox da WAI-ARIA: o foco não sai do campo e o item
     * escolhido pelas setas é anunciado por aria-activedescendant.
     */
    const SEARCH_DELAY = 220;
    // Tempo para o botão da ação ficar disponível depois que a página abre e carrega os dados.
    const TRIGGER_TIMEOUT = 4000;
    const SECTION_LABELS = { action: "Ações", page: "Ir para" };

    const navigation = window.BackofficeNavigation;
    const field = document.querySelector(".admin-global-search input");
    const results = document.querySelector("#admin-global-search-results");
    const status = document.querySelector("#admin-global-search-status");
    const shortcut = document.querySelector(".admin-global-search-shortcut");
    const escape = (value) => String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", "\"": "&quot;" })[char]);

    let commands = [];
    let searchTimer;
    // Cada texto digitado e cada fechamento invalidam a busca anterior.
    let generation = 0;

    const permissions = () => window.__backofficePermissions || new Set();
    const isOpen = () => !results.hidden;
    const items = () => [...results.querySelectorAll('[role="option"]')];
    const activeItem = () => results.querySelector('[role="option"][aria-selected="true"]');
    const setActive = (item) => {
        activeItem()?.setAttribute("aria-selected", "false");
        if (!item) { field.removeAttribute("aria-activedescendant"); return; }
        item.setAttribute("aria-selected", "true");
        field.setAttribute("aria-activedescendant", item.id);
        item.scrollIntoView({ block: "nearest" });
    };
    // Só há lista aberta para o leitor de tela quando existe item nela.
    const syncExpanded = () => field.setAttribute("aria-expanded", String(isOpen() && items().length > 0));
    const setOpen = (open) => {
        results.hidden = !open;
        if (!open) setActive(null);
        syncExpanded();
    };
    const close = ({ clear = false } = {}) => {
        generation += 1;
        window.clearTimeout(searchTimer);
        setOpen(false);
        status.textContent = "";
        if (clear) field.value = "";
    };

    // Continuam sendo links, para Ctrl+clique e botão do meio abrirem em outra aba; fora da ordem do Tab.
    let itemSequence = 0;
    const itemMarkup = ({ href, label, hint, command = "" }) => `<a role="option" id="admin-command-${itemSequence += 1}" aria-selected="false" href="${escape(href || "#")}" tabindex="-1"${command ? ` data-command="${escape(command)}"` : ""}><span>${escape(label)}</span> <small>${escape(hint)}</small></a>`;
    const sectionMarkup = (label, entries) => `<div class="admin-command-group" role="group" aria-label="${escape(label)}"><strong aria-hidden="true">${escape(label)}</strong>${entries.map(itemMarkup).join("")}</div>`;
    const listMarkup = (sections) => `<div role="listbox" id="admin-command-list" aria-label="Comandos e resultados">${sections}</div>`;
    const emptyMarkup = (text) => `<p class="admin-global-search-empty">${escape(text)}</p>`;

    const announceTotal = (query) => {
        const total = items().length;
        if (!total) status.textContent = "Nenhum resultado encontrado.";
        else if (!query) status.textContent = `${total} comandos. Digite para filtrar ou use as setas para percorrer.`;
        else status.textContent = `${total} ${total === 1 ? "resultado" : "resultados"}. Use as setas para percorrer e Enter para abrir.`;
    };

    const renderCommands = (query, { pending }) => {
        const matches = navigation.matchCommands(commands, query);
        // O grupo do melhor resultado vem primeiro: Enter executa o primeiro item da lista.
        const kinds = [...new Set(matches.map((command) => command.kind))];
        const sections = kinds.map((kind) => sectionMarkup(SECTION_LABELS[kind], matches.filter((command) => command.kind === kind).map((command) => ({ href: command.href, label: command.label, hint: command.hint, command: command.id }))));
        setActive(null);
        results.innerHTML = sections.length ? listMarkup(sections.join("")) : emptyMarkup(pending ? "Buscando registros..." : "Nenhum resultado encontrado.");
        results.scrollTop = 0;
        setOpen(true);
        // Sem texto nada vem escolhido: Enter logo depois de Ctrl+K não executa ação nenhuma.
        if (query) setActive(items()[0]);
        // Com a busca de registros em curso, o total só é anunciado quando ela termina.
        if (!pending) announceTotal(query);
    };

    // Os registros entram depois dos comandos, sem redesenhá-los: o item escolhido não se perde.
    const appendRecords = (query, groups) => {
        const markup = groups.filter((group) => group.items?.length)
            .map((group) => sectionMarkup(group.label, group.items.map((item) => ({ href: item.href, label: item.title, hint: item.subtitle || "" })))).join("");
        const list = results.querySelector('[role="listbox"]');
        if (list) list.insertAdjacentHTML("beforeend", markup);
        else results.innerHTML = markup ? listMarkup(markup) : emptyMarkup("Nenhum resultado encontrado.");
        if (!activeItem()) setActive(items()[0]);
        syncExpanded();
        announceTotal(query);
    };

    const loadRecords = async (query, current) => {
        let groups = [];
        let failed = false;
        try {
            groups = (await window.FokusApi.request(`/backoffice/search?q=${encodeURIComponent(query)}`)).groups || [];
        } catch {
            failed = true;
        }
        if (current !== generation) return;
        appendRecords(query, groups);
        if (failed) window.FokusToast?.show("Não foi possível buscar os registros. Os comandos continuam disponíveis.", "danger");
    };

    const update = () => {
        generation += 1;
        window.clearTimeout(searchTimer);
        status.textContent = "";
        const query = field.value.trim();
        commands = navigation.commands(window.__backofficeAdmin, permissions());
        // A busca de registros exige a mesma permissão no servidor.
        const pending = Boolean(query) && permissions().has("platform.dashboard.view");
        renderCommands(query, { pending });
        if (!pending) return;
        const current = generation;
        searchTimer = window.setTimeout(() => loadRecords(query, current), SEARCH_DELAY);
    };

    /** Espera o controle da página ficar disponível; devolve null se a página mudar ou o tempo acabar. */
    const availableTrigger = async (command) => {
        const router = window.__backofficeRouter;
        const limit = performance.now() + TRIGGER_TIMEOUT;
        while (router.currentPage === command.pageId) {
            const trigger = document.querySelector(`#page-content ${command.trigger}`);
            if (trigger && !trigger.disabled && trigger.getClientRects().length) return trigger;
            if (performance.now() > limit) break;
            await new Promise((resolve) => { window.setTimeout(resolve, 100); });
        }
        return null;
    };

    const runCommand = async (command) => {
        const router = window.__backofficeRouter;
        if (!router) return;
        if (command.kind === "page" || router.currentPage !== command.pageId) await router.navigate(command.pageId);
        // A guarda de saída pode ter mantido a pessoa na página anterior.
        if (command.kind === "page" || router.currentPage !== command.pageId) return;
        const trigger = await availableTrigger(command);
        if (trigger) {
            trigger.focus();
            trigger.click();
        } else if (router.currentPage === command.pageId) {
            window.FokusToast?.show(`${command.label} não está disponível agora nesta página.`, "warning");
        }
    };

    const openRecord = (link) => {
        const url = new URL(link.href, location.origin);
        const pageId = url.origin === location.origin && url.pathname.startsWith("/backoffice/") ? navigation.pageForRoute(url.pathname.slice("/backoffice/".length)) : null;
        if (!pageId || !window.__backofficeRouter) { location.assign(link.href); return; }
        window.__backofficeRouter.navigate(pageId, { search: url.search });
    };

    const activate = (link) => {
        const command = commands.find((entry) => entry.id === link.dataset.command);
        close({ clear: true });
        if (command) runCommand(command);
        else openRecord(link);
    };

    const open = () => {
        if (!isOpen()) update();
    };

    field.addEventListener("input", update);
    field.addEventListener("click", open);
    field.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            event.preventDefault();
            close({ clear: true });
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            open();
            const options = items();
            if (!options.length) return;
            const index = options.indexOf(activeItem());
            const next = event.key === "ArrowDown" ? index + 1 : (index < 0 ? options.length : index) - 1;
            setActive(options[(next + options.length) % options.length]);
        } else if (event.key === "Enter" && !event.isComposing && isOpen()) {
            event.preventDefault();
            const chosen = activeItem();
            if (chosen) activate(chosen);
        }
    });
    // Clicar na lista não tira o foco do campo, senão ela fecharia antes do clique.
    results.addEventListener("mousedown", (event) => event.preventDefault());
    // Só o clique comum executa; Ctrl, Shift e botão do meio seguem o link, como no menu.
    results.addEventListener("click", (event) => {
        const link = event.target.closest("a");
        if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        activate(link);
    });
    field.addEventListener("focusout", (event) => {
        if (!results.contains(event.relatedTarget)) close();
    });

    // Ctrl+K (ou Cmd+K) abre a paleta de qualquer ponto do admin, como no Law.
    // Com modal ou gaveta aberta o atalho não faz nada: o foco fica onde o diálogo o prendeu.
    if (/Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform || "")) shortcut.textContent = "⌘ K";
    document.addEventListener("keydown", (event) => {
        if (event.defaultPrevented || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
        if (event.key.toLowerCase() !== "k") return;
        const dialogOpen = document.querySelector(".fs-modal.is-open, .fs-offcanvas.is-open, dialog[open]")
            || document.activeElement?.closest("[aria-modal=\"true\"], [role=\"dialog\"]");
        // Em telas estreitas o campo não aparece: não há onde abrir a lista.
        if (dialogOpen || field.closest("[inert]") || !field.getClientRects().length) return;
        event.preventDefault();
        field.focus();
        field.select();
        open();
    });
    /** Uma página pode oferecer a ação de outra, como "Nova assinatura" na fila, pelo mesmo caminho da paleta. */
    window.BackofficeCommands = Object.freeze({
        find: (id) => navigation.commands(window.__backofficeAdmin, permissions()).find((command) => command.id === id) || null,
        run: runCommand,
    });
    window.addEventListener("fokus:backoffice-suspend", () => {
        close({ clear: true });
        commands = [];
        results.replaceChildren();
    });
})();
