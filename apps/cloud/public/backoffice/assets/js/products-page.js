import { createRecordsDrawer } from "./records-drawer.js";
import { compact } from "./backoffice-pagination.js";

const mutationStates = new Map();

/**
 * Produtos: lista, filtros e estados create/edit/view do drawer compartilhado.
 */
export async function mount(root, context = {}) {
    const $ = (selector) => root.querySelector(selector) || document.querySelector(selector);
    const api = context.api || window.FokusApi;
    const form = $("#product-form");
    const list = $("#product-list");
    const pagination = $("#product-pagination");
    const drawerElement = $("#product-drawer");
    const createTrigger = $("#product-new");
    const drawer = createRecordsDrawer({ trigger: createTrigger, drawer: drawerElement });
    const actionModal = window.FokusStyles?.Modal?.getOrCreateInstance($("#product-action-trigger"));
    const state = { products: [], page: 1, mode: "create", productId: null, pendingAction: null };
    let disposed = false;
    let drawerGeneration = 0;
    let catalogLoaded = false;
    const adminKey = context.admin?.id ? String(context.admin.id) : "__unknown_admin__";
    if (!mutationStates.has(adminKey)) mutationStates.set(adminKey, { inFlight: false, uncertain: false, epoch: 0, listeners: new Set() });
    const mutation = mutationStates.get(adminKey);
    const alive = () => !disposed && !context.signal?.aborted;
    const notify = () => mutation.listeners.forEach((listener) => listener());
    const syncMutation = () => {
        if (!alive()) return;
        $("#product-form-submit").disabled = mutation.inFlight || mutation.uncertain;
        form.inert = mutation.inFlight;
        form.setAttribute("aria-busy", mutation.inFlight ? "true" : "false");
        let status = root.querySelector('[data-product-mutation-status]');
        if (mutation.inFlight || mutation.uncertain) {
            if (!status) {
                status = document.createElement("div");
                status.dataset.productMutationStatus = "true";
                status.className = "fs-alert";
                status.setAttribute("role", "status");
                $("#products-message").after(status);
            }
            status.replaceChildren(document.createTextNode(mutation.inFlight ? "Salvando produto. Aguarde. " : "O resultado do salvamento ainda é desconhecido e a operação pode continuar em andamento, mesmo após atualizar o catálogo. Confira o catálogo e considere o risco de duplicidade antes de tentar novamente. "));
            if (mutation.uncertain && !mutation.inFlight) {
                const reload = document.createElement("button");
                reload.type = "button"; reload.className = "fs-btn fs-btn-outline-primary"; reload.textContent = "Recarregar catálogo";
                reload.addEventListener("click", () => load()); status.append(reload);
                const confirm = document.createElement("button");
                confirm.type = "button"; confirm.className = "fs-btn fs-btn-outline-primary"; confirm.textContent = "Entendo o risco e quero liberar novo envio";
                confirm.disabled = !catalogLoaded;
                confirm.addEventListener("click", () => { mutation.uncertain = false; notify(); }); status.append(confirm);
            }
        } else status?.remove();
    };
    mutation.listeners.add(syncMutation);
    const pageSize = 15;
    const iconsPath = "/backoffice/assets/icons/";
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" }[character]));
    const showMessage = (text, tone = "danger") => { const node = $("#products-message"); node.textContent = text || ""; node.dataset.tone = tone; node.hidden = !text; };
    // Botão de ícone de 32px da Página de lista: o nome acessível diz a ação e o produto; a dica mostra só a ação.
    const action = (type, product, label, icon) => `<button class="fs-btn fs-btn-icon fs-btn-icon-plain fs-table-action backoffice-row-action" type="button" data-product-action="${type}" data-product-id="${escapeHtml(product.id)}" aria-label="${escapeHtml(`${label} ${product.name || product.code || "sem nome"}`)}" title="${label}"><img src="${iconsPath}${icon}" alt="" /></button>`;
    const filteredProducts = () => {
        const query = $("#product-search").value.trim().toLowerCase();
        const status = $("#product-status-filter").value;
        return state.products.filter((product) => (!query || `${product.name} ${product.code}`.toLowerCase().includes(query)) && (!status || product.status === status));
    };
    const catalogPublicationLabel = (product) => product.publication_pending ? (Number(product.published_catalog_version) > 0 ? "Republicação pendente" : "Pendente") : Number(product.published_catalog_version) > 0 ? "Publicado" : "Não publicado";
    // Status por tom da Página de lista: o texto diz o estado; o data-tone só reforça. "secondary" é o neutro.
    const catalogPublicationBadge = (product) => { const label = catalogPublicationLabel(product); const tone = label === "Publicado" ? "success" : label.includes("pendente") || label === "Pendente" ? "warning" : "secondary"; return `<span class="fs-badge fs-badge-soft-${tone} backoffice-status" data-tone="${tone}">${escapeHtml(label)}</span>`; };
    const statusBadge = (status) => {
        const tone = { ativo: "success", pausado: "warning" }[status] || "secondary";
        const label = { ativo: "Ativo", pausado: "Pausado" }[status] || status || "Sem status";
        return `<span class="fs-badge fs-badge-soft-${tone} backoffice-status" data-tone="${tone}">${escapeHtml(label)}</span>`;
    };
    const productActions = (product) => {
        const needsCatalogPublication = product.publication_pending || Number(product.published_catalog_version) === 0;
        const lifecycle = product.status === "ativo"
            ? action("pause", product, "Pausar produto", "Common-File-Subtract--Streamline-Ultimate.png") + (needsCatalogPublication ? action("publish", product, product.publication_pending ? "Publicar nova versão do catálogo" : "Publicar catálogo", "File-Code-2--Streamline-Ultimate.png") : "")
            : action("activate", product, "Ativar produto", "Common-File-Check--Streamline-Ultimate.png") + action("delete", product, "Excluir produto", "Common-File-Remove--Streamline-Ultimate.png");
        const edit = ["pausado", "inativo"].includes(product.status) ? action("edit", product, "Editar produto", "Common-File-Edit--Streamline-Ultimate.png") : "";
        return `${action("view", product, "Ver detalhes do produto", "Folder-File--Streamline-Ultimate.png")}${edit}${lifecycle}`;
    };
    const renderPagination = (currentPage, totalPages) => {
        pagination.innerHTML = `${compact({ attribute: "data-product-page", current: currentPage, last: totalPages })}`;
    };
    const table = root.querySelector(".backoffice-data-table");
    const listTitle = $("#product-list-title");
    const hasActiveFilters = () => Boolean($("#product-search").value.trim() || $("#product-status-filter").value);
    // "Limpar filtros" só aparece com algum filtro aplicado.
    const syncClearFilters = () => { $("#product-filter-clear").hidden = !hasActiveFilters(); };
    // Foco depois de redesenhar a lista: volta à mesma ação do mesmo produto; se ela sumiu,
    // à ação equivalente (pausar e ativar se alternam) ou a "Ver detalhes"; se a linha
    // sumiu, ao título da lista. Só age quando o foco estava na lista: nunca rouba o foco.
    const EQUIVALENT_ACTION = { pause: "activate", activate: "pause" };
    const focusedRowAction = () => {
        const active = document.activeElement;
        if (!active || !list.contains(active)) return null;
        const button = active.closest("[data-product-action]") || active.closest("tr")?.querySelector("[data-product-action]");
        return { id: button?.dataset.productId ?? "", action: active.closest("[data-product-action]")?.dataset.productAction || "view" };
    };
    const focusRowAction = (target) => {
        if (!target || !alive()) return;
        const buttons = [...list.querySelectorAll("[data-product-action]")].filter((button) => button.dataset.productId === String(target.id) && !button.disabled);
        const next = [target.action, EQUIVALENT_ACTION[target.action], "view"].filter(Boolean)
            .map((name) => buttons.find((button) => button.dataset.productAction === name))
            .find(Boolean);
        (next || listTitle).focus();
    };
    const setListState = ({ loading = false, error = "" } = {}) => {
        table.setAttribute("aria-busy", loading ? "true" : "false");
        // O esqueleto só aparece sem linhas: recarregar depois de uma ação mantém as linhas no lugar.
        $("[data-fs-datatable-loading]").hidden = !loading || list.children.length > 0;
        $("[data-fs-datatable-error]").hidden = !error;
        $("[data-fs-datatable-error-message]").textContent = error;
        if (loading || error) $("[data-fs-datatable-empty]").hidden = true;
    };
    const render = () => {
        const focused = focusedRowAction();
        const products = filteredProducts();
        const totalPages = Math.max(1, Math.ceil(products.length / pageSize));
        state.page = Math.min(state.page, totalPages);
        const offset = (state.page - 1) * pageSize;
        const rows = products.slice(offset, offset + pageSize);
        const currentPage = state.page;
        // Coluna principal como cabeçalho da linha (th[scope=row]); o data-label de cada célula
        // vira rótulo quando a linha é cartão (painel abaixo de 720px). Lista vazia: nenhuma
        // linha, e o DataTable mostra o estado vazio.
        list.innerHTML = rows.map((product) => `<tr><th class="backoffice-col--primary" scope="row" data-label="Produto"><strong>${escapeHtml(product.name)}</strong><small class="backoffice-mono">${escapeHtml(product.code)}</small></th><td class="backoffice-col--status" data-label="Status">${statusBadge(product.status)}</td><td class="backoffice-col--status" data-label="Publicação">${catalogPublicationBadge(product)}</td><td class="backoffice-col--number" data-label="Versão do catálogo">${Number(product.published_catalog_version) > 0 ? escapeHtml(product.release_version || `v${Number(product.published_catalog_version)}.0`) : "—"}</td><td class="backoffice-col--number" data-label="Planos cadastrados">${(product.plans || []).length}</td><td class="backoffice-col--actions" data-label="Ações"><div class="backoffice-row-actions">${productActions(product)}</div></td></tr>`).join("");
        $("#product-table-summary").textContent = `${products.length} ${products.length === 1 ? "registro encontrado" : "registros encontrados"}`;
        $("#product-table-footer-summary").textContent = `Mostrando página ${state.page} de ${totalPages} com ${rows.length} registros, de um total de ${totalPages} páginas.`;
        renderPagination(currentPage, totalPages);
        // O vazio explica o motivo: com filtro, revisar ou limpar; sem filtro, cadastrar o primeiro produto.
        const filtered = hasActiveFilters();
        $("#product-empty-title").textContent = filtered ? "Nenhum produto encontrado com os filtros informados." : "Nenhum produto cadastrado.";
        $("#product-empty-text").textContent = filtered ? "Revise a busca ou o status, ou limpe os filtros para ver todos os produtos." : "Use Novo produto para cadastrar o primeiro.";
        syncClearFilters();
        setListState();
        $("[data-fs-datatable-empty]").hidden = rows.length > 0;
        window.refreshFokusDataTables?.(root);
        focusRowAction(focused);
    };
    // Erro ao carregar: a lista vira o estado de erro com "Tentar novamente".
    const renderError = (text) => {
        const focused = focusedRowAction();
        list.innerHTML = "";
        pagination.innerHTML = "";
        $("#product-table-summary").textContent = "Lista indisponível";
        $("#product-table-footer-summary").textContent = "Use Tentar novamente para carregar a lista.";
        setListState({ error: text });
        if (focused) listTitle.focus();
    };
    const setDescription = (selector, value, emptyText) => { $(selector).textContent = String(value || "").trim() || emptyText; };
    const resetDrawerState = () => {
        drawerGeneration++;
        state.mode = "create";
        state.productId = null;
        drawer.setState({ mode: "create" });
        form.reset();
        form.elements.namedItem("code").disabled = false;
        form.elements.namedItem("display_order").disabled = true;
        $("#product-display-order-field").hidden = true;
        form.hidden = false;
        $("#product-view-panel").hidden = true;
        $("#product-drawer-kicker").textContent = "Catálogo";
        $("#product-drawer-title").textContent = "Novo produto";
        $("#product-drawer-description").textContent = "Cadastre os dados de identificação e disponibilidade do produto.";
        $("#product-form-submit").textContent = "Cadastrar produto";
        ["#product-view-name", "#product-view-code", "#product-view-status"].forEach((selector) => { $(selector).textContent = "-"; });
        $("#product-view-plans").textContent = "0";
        $("#product-view-version").textContent = "—";
        $("#product-view-publication").textContent = "—";
        setDescription("#product-view-technical-description", "", "Nenhuma descrição técnica informada.");
        setDescription("#product-view-commercial-content", "", "Nenhuma descrição comercial informada.");
    };
    const openCreate = () => { resetDrawerState(); drawer.setState({ mode: "create" }); drawer.show(); $("#product-code").focus(); };
    const openEdit = (product) => {
        resetDrawerState();
        state.mode = "edit";
        state.productId = product.id;
        drawer.setState({ mode: "edit", record: product });
        const order = form.elements.namedItem("display_order");
        const currentPosition = state.products.findIndex((item) => item.id === product.id) + 1;
        order.innerHTML = Array.from({ length: state.products.length }, (_, index) => `<option value="${index + 1}">${index + 1}</option>`).join("");
        order.value = String(Math.max(1, currentPosition));
        order.disabled = false;
        $("#product-display-order-field").hidden = false;
        $("#product-drawer-kicker").textContent = "Editar produto";
        $("#product-drawer-title").textContent = "Editar dados do produto";
        $("#product-drawer-description").textContent = "Altere a identificação, a ordem e as descrições permitidas.";
        $("#product-form-submit").textContent = "Salvar alterações";
        ["code", "name", "technical_description", "commercial_content"].forEach((key) => { form.elements.namedItem(key).value = product[key] ?? ""; });
        form.elements.namedItem("code").disabled = true;
        drawer.show();
        $("#product-name").focus();
    };
    const openView = (product) => {
        resetDrawerState();
        state.mode = "view";
        state.productId = product.id;
        drawer.setState({ mode: "view", record: product });
        form.hidden = true;
        $("#product-view-panel").hidden = false;
        $("#product-drawer-kicker").textContent = "Consulta";
        $("#product-drawer-title").textContent = "Detalhes do produto";
        $("#product-drawer-description").textContent = "Consulte os dados, as descrições e os vínculos do produto.";
        $("#product-view-name").textContent = product.name || "-";
        $("#product-view-code").textContent = product.code || "-";
        $("#product-view-status").innerHTML = statusBadge(product.status);
        $("#product-view-plans").textContent = String((product.plans || []).length);
        $("#product-view-version").textContent = Number(product.published_catalog_version) > 0 ? (product.release_version || `v${Number(product.published_catalog_version)}.0`) : "—";
        $("#product-view-publication").textContent = product.publication_pending ? "Republicação pendente" : Number(product.published_catalog_version) > 0 ? "Atualizada" : "Não publicado";
        setDescription("#product-view-technical-description", product.technical_description, "Nenhuma descrição técnica informada.");
        setDescription("#product-view-commercial-content", product.commercial_content, "Nenhuma descrição comercial informada.");
        drawer.show();
    };
    const closeDrawer = () => { drawer.close(); resetDrawerState(); };
    const load = async () => {
        const reconciliationEpoch = mutation.uncertain && !mutation.inFlight ? mutation.epoch : null;
        setListState({ loading: true });
        try {
            const response = await api.request("/backoffice/catalog/products");
            if (context.signal?.aborted) return;
            state.products = response.products || [];
            render();
            if (reconciliationEpoch !== null && reconciliationEpoch === mutation.epoch && mutation.uncertain && !mutation.inFlight) catalogLoaded = true;
            syncMutation();
            showMessage("");
            return true;
        } catch (error) {
            catalogLoaded = false;
            if (alive()) { renderError(error.message || "Não foi possível carregar os produtos."); syncMutation(); showMessage(error.message || "Não foi possível carregar os produtos."); }
            return false;
        }
    };
    const runAction = async (product, type, releaseType = "minor", origin = null) => {
        const endpoint = type === "publish" ? `/backoffice/catalog/${product.id}/publish` : type === "pause" ? `/backoffice/catalog/products/${product.id}/pause` : type === "activate" ? `/backoffice/catalog/products/${product.id}/activate` : `/backoffice/catalog/products/${product.id}`;
        try {
            const response = await api.request(endpoint, { method: type === "delete" ? "DELETE" : "POST", body: type === "publish" ? { release_type: releaseType } : undefined });
            await load();
            // Depois da confirmação o foco estava no diálogo: volta à linha de origem (ou à ação equivalente).
            if (origin && (document.activeElement === document.body || !document.activeElement)) focusRowAction(origin);
            showMessage(type === "publish" ? `Catálogo publicado na versão ${response.release_version || `v${Number(response.version)}.0`}.` : type === "pause" ? "Produto pausado." : type === "activate" ? "Produto ativado. Publique a nova versão do catálogo." : "Produto excluído.", "success");
        } catch (error) {
            showMessage(error.message || "Não foi possível concluir a ação.");
        }
    };
    // Pausar não tem campos: usa o diálogo único do backoffice (alertdialog, foco em "Voltar").
    // Só "Pausar produto" chama a API; Esc ou Voltar não alteram nada e devolvem o foco à linha.
    const confirmPause = async (product, origin) => {
        const confirmed = await (window.BackofficeDialog?.confirm({
            title: "Pausar produto?",
            message: `O catálogo de ${product.name || product.code} ficará indisponível até a nova publicação.`,
            confirmText: "Pausar produto",
            cancelText: "Voltar",
            variant: "warning",
            returnFocus: () => list.querySelector(`[data-product-action="pause"][data-product-id="${String(product.id).replace(/["\\]/g, "")}"]`) || listTitle,
        }) ?? Promise.resolve(false));
        if (confirmed && alive()) await runAction(product, "pause", "minor", origin);
    };
    // Excluir não tem campos e não se desfaz: usa o diálogo único em tom de perigo, com o foco
    // inicial em "Voltar". Só "Excluir produto" chama a API; Esc ou Voltar não alteram nada.
    const confirmDelete = async (product, origin) => {
        const confirmed = await (window.BackofficeDialog?.confirm({
            title: "Excluir produto?",
            message: `${product.name || product.code} sai do catálogo. Esta ação não pode ser desfeita.`,
            confirmText: "Excluir produto",
            cancelText: "Voltar",
            variant: "danger",
            returnFocus: () => list.querySelector(`[data-product-action="delete"][data-product-id="${String(product.id).replace(/["\\]/g, "")}"]`) || listTitle,
        }) ?? Promise.resolve(false));
        if (confirmed && alive()) await runAction(product, "delete", "minor", origin);
    };
    const submit = async (event) => {
        event.preventDefault();
        if (!alive() || mutation.inFlight || mutation.uncertain) return;
        if (window.FokusForm && !window.FokusForm.validate(form)) return;
        const drawerState = drawer.getState();
        if (drawerState.mode === "view") return;
        const editId = drawerState.mode === "edit" ? String(state.productId || drawerState.record?.id || "") : "";
        if (drawerState.mode === "edit" && !editId) { showMessage("Não foi possível identificar o produto que será atualizado."); return; }
        const editing = Boolean(editId);
        const payload = Object.fromEntries(new FormData(form));
        if (editing) payload.display_order = Number(payload.display_order);
        else delete payload.display_order;
        const generation = drawerGeneration;
        mutation.epoch++;
        mutation.inFlight = true;
        notify();
        try {
            await api.request(editing ? `/backoffice/catalog/products/${editId}` : "/backoffice/catalog/products", { method: editing ? "PATCH" : "POST", body: payload });
            if (!alive() || generation !== drawerGeneration) {
                catalogLoaded = false; mutation.uncertain = true; notify(); return;
            }
            closeDrawer();
            if (!await load()) { catalogLoaded = false; mutation.uncertain = true; notify(); return; }
            if (alive()) showMessage("Produto salvo. Ative e publique a nova versão do catálogo.", "success");
        } catch (error) {
            if ([409, 422].includes(error.status)) {
                if (alive() && generation === drawerGeneration) {
                    window.FokusForm?.mapServerErrors(form, error.errors);
                    showMessage(error.message || "Não foi possível salvar o produto.");
                }
            } else {
                catalogLoaded = false; mutation.uncertain = true; notify();
            }
        } finally {
            mutation.inFlight = false; notify();
        }
    };

    createTrigger.addEventListener("click", () => { drawerOrigin = null; openCreate(); });
    $("#product-drawer-close").addEventListener("click", closeDrawer);
    $("#product-form-cancel").addEventListener("click", closeDrawer);
    form.addEventListener("submit", submit);
    $("#product-filter-form").addEventListener("submit", (event) => { event.preventDefault(); state.page = 1; render(); });
    $("#product-search").addEventListener("input", () => { state.page = 1; render(); });
    $("#product-status-filter").addEventListener("change", () => { state.page = 1; render(); });
    pagination.addEventListener("click", (event) => { const button = event.target.closest("[data-product-page]"); if (!button || button.disabled) return; state.page = Number(button.dataset.productPage); render(); });
    list.addEventListener("click", (event) => {
        const button = event.target.closest("[data-product-action]");
        if (!button) return;
        const product = state.products.find((item) => String(item.id) === button.dataset.productId);
        if (!product) return;
        const type = button.dataset.productAction;
        const origin = { id: String(product.id), action: type };
        if (type === "view") { drawerOrigin = origin; openView(product); }
        else if (type === "edit" && ["pausado", "inativo"].includes(product.status)) { drawerOrigin = origin; openEdit(product); }
        else if (type === "pause") confirmPause(product, origin);
        else if (type === "delete") confirmDelete(product, origin);
        else if (type === "publish") {
            state.pendingAction = { product, type, origin };
            $("#product-action-title").textContent = type === "publish" ? (Number(product.published_catalog_version) > 0 ? "Publicar nova versão" : "Publicação inicial do catálogo") : "Pausar produto";
            $("#product-action-description").textContent = type === "publish" ? "A publicação gera uma versão do catálogo com os módulos e planos publicados e libera o produto para novas contratações." : "O catálogo do produto ficará indisponível até a nova publicação.";
            $("#product-release-choice").hidden = type !== "publish";
            $("#product-action-form").querySelector('[name="release_type"][value="minor"]').checked = true;
            $("#product-action-submit").textContent = type === "publish" ? "Publicar catálogo" : "Confirmar pausa";
            actionModal?.show();
        }
        else runAction(product, type, "minor", origin);
    });
    $("#product-action-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!state.pendingAction) return;
        const { product, type, origin } = state.pendingAction;
        state.pendingAction = null;
        actionModal?.hide();
        const releaseType = new FormData(event.currentTarget).get("release_type") || "minor";
        await runAction(product, type, releaseType, origin);
    });
    // Cancelar a publicação (Esc, Fechar ou Cancelar): o foco volta ao botão da linha que abriu o diálogo.
    const onActionDialogHidden = () => {
        const origin = state.pendingAction?.origin;
        state.pendingAction = null;
        if (origin && (document.activeElement === document.body || document.activeElement === $("#product-action-trigger") || $("#product-action-dialog").contains(document.activeElement))) focusRowAction(origin);
    };
    $("#product-action-trigger").addEventListener("fs:hidden", onActionDialogHidden);
    $("#product-filter-clear").addEventListener("click", () => { $("#product-filter-form").reset(); $("#product-search").focus(); state.page = 1; render(); });
    // Tentar novamente: recarrega o catálogo e, se deu certo, leva o foco ao título da lista.
    $("#product-list-retry").addEventListener("click", async () => { if (await load() && alive()) listTitle.focus(); });
    // Drawer aberto por uma linha: ao fechar, o foco volta ao botão daquela linha (o Offcanvas
    // devolveria ao "Novo produto", que é o gatilho registrado). O de criação continua no "Novo produto".
    let drawerOrigin = null;
    const returnFocusToRow = () => {
        const origin = drawerOrigin;
        drawerOrigin = null;
        if (!origin || !alive()) return;
        if (document.activeElement !== createTrigger && document.activeElement !== document.body) return;
        focusRowAction(origin);
    };
    createTrigger.addEventListener("fs:hidden", returnFocusToRow);

    syncMutation();
    await load();
    return () => {
        disposed = true;
        mutation.listeners.delete(syncMutation);
        createTrigger.removeEventListener("fs:hidden", returnFocusToRow);
        $("#product-action-trigger").removeEventListener("fs:hidden", onActionDialogHidden);
        drawer.dispose();
        actionModal?.dispose?.();
        window.disposeBackofficeRecordsPage?.(root);
    };
}
