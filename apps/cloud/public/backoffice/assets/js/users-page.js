import { createRecordsDrawer } from "./records-drawer.js";
import { compact } from "./backoffice-pagination.js";

let mutationState = null;
const mutationListeners = new Set();
const notifyMutation = () => mutationListeners.forEach((listener) => listener());

export async function mount(root, context = {}) {
    const $ = (selector) => root.querySelector(selector) || document.querySelector(selector);
    const api = context.api || window.FokusApi;
    const state = { page: 1, query: new URLSearchParams(location.search).get("q")?.trim() || "" };
    const list = $("#users-list");
    const drawer = $("#user-drawer");
    const trigger = $("#user-drawer-trigger");
    const form = $("#user-form");
    const message = $("#users-message");
    const canManage = context.admin?.role === "superadministrador" && (window.__backofficePermissions || new Set()).has("platform.security.manage");
    const iconBase = "/backoffice/assets/icons/";
    const drawerController = createRecordsDrawer({ trigger, drawer });
    const modal = window.FokusStyles?.Modal?.getOrCreateInstance($("#user-action-trigger"));
    let active = true;
    let listVersion = 0;
    let detailVersion = 0;
    const current = (version, latest) => active && !context.signal?.aborted && version === latest;
    let selected = null;
    let pendingAction = null;
    const esc = (value) => String(value ?? "").replace(/[&<>\x27"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\x27": "&#039;", "\"": "&quot;" })[c]);
    const labels = { Administrador: "Administrador", Gestor: "Gerente", Usuário: "Usuário comum", ativo: "Ativo", ativa: "Ativo", active: "Ativo", bloqueado: "Bloqueado", bloqueada: "Bloqueado", bloqueio_temporario: "Bloqueado", blocked: "Bloqueado", suspenso: "Suspenso", suspensa: "Suspenso", suspended: "Suspenso", pendente: "Pendente", pending: "Pendente", desativado: "Encerrado", desativada: "Encerrado", encerrado: "Encerrado", encerrada: "Encerrado", closed: "Encerrado", cancelamento_agendado: "Cancelamento agendado", inadimplente: "Inadimplente", aguardando_pagamento: "Aguardando pagamento" };
    // Status por tom da Página de lista: o texto diz o estado; o data-tone só reforça. "secondary" é o neutro.
    const status = (value) => { const tone = ["ativo", "ativa", "active"].includes(value) ? "success" : ["pendente", "pending"].includes(value) ? "info" : ["bloqueado", "bloqueada", "bloqueio_temporario", "blocked", "suspenso", "suspensa", "suspended"].includes(value) ? "warning" : "secondary"; return `<span class="fs-badge fs-badge-soft-${tone} backoffice-status" data-tone="${tone}">${esc(labels[value] || value || "Sem status")}</span>`; };
    const showMessage = (text, tone = "danger") => { message.textContent = text || ""; message.dataset.tone = tone; message.hidden = !text; };
    // Botão de ícone de 32px: o nome acessível diz a ação e a conta; a dica (title) mostra só a ação.
    const detailsButton = (user) => `<button class="fs-btn fs-btn-icon fs-btn-icon-plain fs-table-action backoffice-row-action" type="button" data-user-action="details" data-user-id="${esc(user.id)}" aria-label="${esc(`Ver detalhes de ${user.name || user.email || "conta sem nome"}`)}" title="Ver detalhes"><img src="${iconBase}Single-Man-Actions-Text--Streamline-Ultimate.png" alt=""></button>`;
    const table = root.querySelector(".backoffice-data-table") || document.querySelector(".backoffice-users-page .backoffice-data-table");
    const listTitle = $("#users-list-title");
    const filterForm = $("#users-filter-form");
    const hasActiveFilters = () => Boolean(state.query);
    // "Limpar filtros" só aparece com a busca aplicada.
    const syncClearFilters = () => { $("#users-filter-clear").hidden = !hasActiveFilters(); };
    // Foco depois de redesenhar a lista (como em Empresas): volta ao "Ver detalhes" da mesma conta; se a
    // linha sumiu, ao título da lista. Só age quando o foco estava na lista ou ficou sem dono (o modal e o
    // drawer devolvem o foco a gatilhos ocultos): nunca tira o foco da busca, do drawer ou de outro diálogo.
    let pendingFocus = null;
    const focusIsFree = () => {
        const element = document.activeElement;
        // Também conta como livre o foco que ficou para trás num drawer ou modal já fechado (ainda na
        // transição de saída) ou num elemento que deixou de ser exibido.
        const closedOverlay = [drawer, $("#user-action-dialog")].some((overlay) => overlay?.contains(element) && !overlay.classList.contains("is-open"));
        return !element || element === document.body || list.contains(element) || element === trigger || element === $("#user-action-trigger") || closedOverlay || !element.getClientRects().length;
    };
    const focusedRow = () => {
        const element = document.activeElement;
        const button = element && list.contains(element) ? element.closest("tr")?.querySelector("[data-user-action]") : null;
        return button ? { id: button.dataset.userId } : null;
    };
    const flushFocus = () => {
        const target = pendingFocus;
        if (!target || !active || context.signal?.aborted) return;
        if (!focusIsFree()) { pendingFocus = null; return; }
        if (target.invite) {
            const invite = $("#user-invite");
            // Com a alteração ainda em andamento o botão está desabilitado: o foco espera o fim dela.
            if (invite.disabled && mutationState === "pending") return;
            pendingFocus = null;
            (invite.disabled || invite.hidden ? listTitle : invite).focus();
            return;
        }
        pendingFocus = null;
        (list.querySelector(`[data-user-id="${CSS.escape(String(target.id))}"]`) || listTitle).focus();
    };
    const render = (response) => {
        const rows = response.data || [];
        pendingFocus = focusedRow() || pendingFocus;
        // Coluna principal como cabeçalho da linha (th[scope=row]); o data-label de cada célula vira
        // rótulo quando a linha é cartão (painel abaixo de 720px).
        list.innerHTML = rows.map((user) => {
            const profile = user.profile ? user.profile.split(" / ").map((item) => labels[item] || item).join(" / ") : "Sem perfil atual";
            const companyNames = (user.company_names || []).map((name) => String(name).trim()).filter(Boolean);
            return `<tr>
                <th class="backoffice-col--primary fs-width-600" data-label="Usuário" scope="row"><strong>${esc(user.name || "-")}</strong><small>${esc(user.email || "-")}</small></th>
                <td class="fs-width-500" data-label="Perfil e empresas"><strong>${esc(profile)}</strong><small>${esc(companyNames.join(" · ") || "Sem empresa vinculada")}</small></td>
                <td class="backoffice-col--status fs-width-300" data-label="Status">${status(user.status)}</td>
                <td class="backoffice-col--action fs-width-400" data-label="Ações">${detailsButton(user)}</td>
            </tr>`;
        }).join("");
        const meta = response.meta || {};
        const page = Number(meta.current_page || 1), perPage = Number(meta.per_page || 15), total = Number(meta.total || 0), last = Math.max(1, Number(meta.last_page || 1));
        $("#users-table-summary").textContent = `${total.toLocaleString("pt-BR")} ${total === 1 ? "conta encontrada" : "contas encontradas"}`;
        $("#users-table-footer-summary").textContent = total ? `Mostrando ${(page - 1) * perPage + 1} a ${Math.min(page * perPage, total)} de ${total} contas` : "Nenhuma conta encontrada";
        $("#users-pagination").innerHTML = `${compact({ attribute: "data-users-page", current: page, last: last })}`;
        // O vazio explica o motivo: com busca, revisar ou limpar; sem busca, convidar a primeira pessoa.
        const filtered = hasActiveFilters();
        $("#users-empty-title").textContent = filtered ? "Nenhuma conta encontrada para a busca." : "Nenhuma conta cadastrada.";
        $("#users-empty-text").textContent = filtered ? "Revise o nome ou o e-mail, ou limpe os filtros para ver todas as contas." : (canManage ? "Use Novo usuário para convidar a primeira conta." : "As contas aparecem aqui depois do primeiro convite.");
        table?.setAttribute("aria-busy", "false");
        $("[data-fs-datatable-loading]").hidden = true;
        $("[data-fs-datatable-empty]").hidden = rows.length > 0;
        $("[data-fs-datatable-error]").hidden = true;
        window.refreshFokusDataTables?.();
        flushFocus();
    };
    // Erro ao carregar: a lista vira o estado de erro com "Tentar novamente" (role="alert").
    const renderError = (value) => {
        const target = focusedRow() || pendingFocus;
        pendingFocus = null;
        list.innerHTML = "";
        $("#users-table-footer-summary").textContent = "Use Tentar novamente para carregar a lista.";
        table?.setAttribute("aria-busy", "false");
        $("[data-fs-datatable-loading]").hidden = true;
        $("[data-fs-datatable-empty]").hidden = true;
        $("[data-fs-datatable-error-message]").textContent = value;
        $("[data-fs-datatable-error]").hidden = false;
        if (target && focusIsFree()) listTitle.focus();
    };
    const writeFiltersToUrl = () => {
        // Documento sem endereço próprio (about:blank, como no teste de corrida): não há URL para gravar.
        if (!/^https?:$/.test(location.protocol)) return;
        const params = new URLSearchParams(location.search);
        state.query ? params.set("q", state.query) : params.delete("q");
        const queryString = params.toString();
        history.replaceState(history.state, "", `${location.pathname}${queryString ? `?${queryString}` : ""}${location.hash}`);
    };
    const load = async ({ preserveMessage = false } = {}) => {
        if (!active || context.signal?.aborted) return;
        const version = ++listVersion;
        ++detailVersion;
        syncClearFilters();
        // Nova consulta (busca, página, nova tentativa): as linhas antigas saem e o esqueleto aparece.
        // Recarga depois de uma alteração (preserveMessage): as linhas ficam no lugar até a resposta.
        pendingFocus = focusedRow() || pendingFocus;
        if (!preserveMessage) list.innerHTML = "";
        table?.setAttribute("aria-busy", "true");
        $("[data-fs-datatable-loading]").hidden = list.children.length > 0;
        $("[data-fs-datatable-empty]").hidden = true;
        $("[data-fs-datatable-error]").hidden = true;
        $("#users-table-summary").textContent = "";
        $("#users-table-footer-summary").textContent = "";
        $("#users-pagination").innerHTML = "";
        if (!preserveMessage) showMessage("");
        try {
            const params = new URLSearchParams({ page: String(state.page), per_page: "15", type: "empresa" });
            if (state.query) params.set("q", state.query);
            const response = await api.request(`/backoffice/directory/users?${params}`, { signal: context.signal });
            if (!current(version, listVersion)) return;
            render(response);
            if (mutationState) syncMutation();
            return true;
        } catch (error) {
            if (!current(version, listVersion) || error?.name === "AbortError") return;
            renderError(error.message || "Não foi possível carregar os usuários.");
            showMessage(error.message || "Não foi possível carregar os usuários.");
            if (mutationState) syncMutation();
            return false;
        }
    };
    let companiesLoaded = false;
    let companiesFailed = false;
    const loadCompanies = async () => {
        const select = $("#user-company");
        select.innerHTML = '<option value="">Carregando empresas...</option>';
        try {
            const response = await api.request("/backoffice/directory/companies", { signal: context.signal });
            if (!active || context.signal?.aborted) return;
            const companies = response.data || [];
            select.innerHTML = '<option value="">Selecione a empresa e o sistema</option>' + companies.map((company) => `<option value="${esc(company.id)}">${esc(company.label)}</option>`).join("");
            select.disabled = companies.length === 0;
            $("#user-form-submit").disabled = Boolean(mutationState) || companies.length === 0;
            if (companies.length) companiesLoaded = true;
            if (mutationState) syncMutation();
            else if (!companies.length) showMessage("Não há empresas ativas com assinatura ativa do Fokus Law para receber um vínculo.");
            else if (companiesFailed) showMessage("");
            companiesFailed = companies.length === 0;
        } catch (error) {
            if (!active || context.signal?.aborted || error?.name === "AbortError") return;
            companiesFailed = true;
            select.innerHTML = '<option value="">Não foi possível carregar as empresas</option>';
            $("#user-form-submit").disabled = true;
            if (mutationState) syncMutation();
            else showMessage(error.message || "Não foi possível carregar as empresas ativas.");
        }
    };
    const openInvite = () => {
        form.reset(); form.hidden = false; $("#user-view-panel").hidden = true; $("#user-drawer-menu").hidden = true;
        selected = null; drawerController.setState({ mode: "invite", record: null });
        $("#user-form-submit").disabled = Boolean(mutationState) || !companiesLoaded;
        if (!companiesLoaded) loadCompanies();
        $("#user-drawer-kicker").textContent = "Novo usuário";
        $("#user-drawer-title").textContent = "Novo usuário";
        $("#user-drawer-description").textContent = "Vincule uma pessoa a uma empresa com assinatura ativa do Fokus Law.";
        drawerController.show();
        $("#user-name").focus();
    };
    $("#user-cpf").addEventListener("input", (event) => { event.target.value = window.FokusDocuments?.formatCpf(event.target.value) || event.target.value; });
    // Seções do drawer em cartões planos com pares rótulo/valor (fs-detail-list), como em Empresas.
    const card = (title, content) => `<section class="fs-card"><div class="fs-card-header"><h3 class="fs-card-title">${esc(title)}</h3></div><div class="fs-card-body">${content}</div></section>`;
    const field = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(value || "-")}</dd></div>`;
    const openDetails = (record) => {
        selected = record; form.hidden = true; $("#user-view-panel").hidden = false;
        drawerController.setState({ mode: "view", record });
        $("#user-drawer-kicker").textContent = "Consulta"; $("#user-drawer-title").textContent = record.name || "Detalhes do usuário";
        $("#user-drawer-description").textContent = "Conta de acesso às empresas";
        let content = card("Dados da conta", `<dl class="fs-detail-list">${field("Nome", record.name)}${field("E-mail", record.email)}${field("Status", labels[record.status] || record.status)}${record.last_login_at ? field("Último acesso", new Date(record.last_login_at).toLocaleString("pt-BR")) : ""}${record.pending_email ? field("E-mail aguardando confirmação", record.pending_email) : ""}${record.mfa ? field("Segundo fator", record.mfa.enabled ? `Ativo desde ${new Date(record.mfa.enabled_at).toLocaleDateString("pt-BR")}${record.mfa.pending_recovery ? " · recuperação pendente" : ""}` : "Não cadastrado") : ""}${record.cpf ? field("CPF", window.FokusDocuments?.formatCpf(record.cpf) || record.cpf) : ""}</dl>`);
        const menu = $("#user-drawer-menu"), menuList = $("#user-drawer-menu-list"), menuItem = $("#user-reset-mfa-item");
        menuList.hidden = true; $("#user-drawer-menu-trigger").setAttribute("aria-expanded", "false");
        menu.hidden = !canManage;
        menuItem.disabled = !record.mfa?.enabled; menuItem.title = record.mfa?.enabled ? "" : "Este usuário não tem segundo fator cadastrado.";
        const memberships = record.memberships || [];
        content += memberships.length ? memberships.map((membership) => {
            const plans = membership.subscriptions || [];
            const planHtml = plans.length ? `<h4>Assinaturas da empresa</h4><ul class="backoffice-users-plans">${plans.map((plan) => `<li><strong>${esc(plan.plan_name)}</strong> · ${esc(plan.product_name)} · ${esc(labels[plan.status] || plan.status)} · ${esc(plan.billing_cycle === "monthly" ? "Mensal" : plan.billing_cycle === "annual" ? "Anual" : plan.billing_cycle || "")}</li>`).join("")}</ul>` : '<p class="fs-u-m-0 fs-u-fs-sm fs-u-color-secondary">Nenhuma assinatura atual da empresa.</p>';
            return card(membership.company_name, `<dl class="fs-detail-list">${field("Papel", membership.role)}${field("Status do vínculo", labels[membership.status] || membership.status)}</dl>${planHtml}`);
        }).join("") : card("Vínculos atuais", '<p class="fs-u-m-0 fs-u-fs-sm fs-u-color-secondary">Este usuário não possui vínculos atuais com empresas.</p>');
        $("#user-view-panel").innerHTML = content;
        drawerController.show();
    };
    const openUser = async (id) => {
        if (!active || context.signal?.aborted) return;
        const version = ++detailVersion;
        try {
            const record = await api.request(`/backoffice/directory/users/empresa/${encodeURIComponent(id)}`, { signal: context.signal });
            if (!current(version, detailVersion)) return;
            openDetails(record);
        } catch (error) {
            if (!current(version, detailVersion) || error?.name === "AbortError") return;
            showMessage(error.message || "Não foi possível consultar esta conta.");
        }
    };
    const mfaEffects = ["O aplicativo autenticador e os códigos de recuperação atuais deixam de valer.", "As sessões abertas do usuário no Cloud são encerradas.", "No próximo acesso ele cadastra um novo fator e recebe um e-mail de aviso.", "O número do chamado é gerado automaticamente e fica na auditoria."];
    // De onde veio o pedido de confirmação: ao fechar o modal (Esc, Cancelar ou depois de confirmar),
    // o foco volta ao "Ver detalhes" da conta.
    let actionOrigin = null;
    const openMfaDialog = (user) => {
        pendingAction = user.id;
        actionOrigin = { id: user.id };
        $("#user-action-description").textContent = `${user.name} · ${user.email}`; $("#user-action-reason").value = "";
        $("#user-action-effects").innerHTML = mfaEffects.map((item) => `<li>${esc(item)}</li>`).join("");
        modal?.show?.(); $("#user-action-reason").focus();
    };
    const submitAction = async (event) => {
        event.preventDefault();
        if (mutationState || !pendingAction || !$("#user-action-form").reportValidity()) return;
        const reason = $("#user-action-reason").value.trim();
        mutationState = "pending"; notifyMutation();
        try {
            const result = await api.request(`/backoffice/directory/users/empresa/${encodeURIComponent(pendingAction)}/reset-mfa`, { method: "POST", body: { reason } });
            if (!active || context.signal?.aborted) { mutationState = "uncertain"; return; }
            modal?.hide?.(); pendingAction = null;
            mutationState = null;
            showMessage(`${result.message || "Segundo fator redefinido."} Chamado ${result.ticket || ""}.`.trim(), "success");
        } catch (error) {
            if (!error.status || error.status === 408 || error.status >= 500) mutationState = "uncertain";
            else { mutationState = null; if (active && !context.signal?.aborted) showMessage(error.message || "Não foi possível redefinir o segundo fator."); }
        } finally { notifyMutation(); }
    };
    const syncMutation = () => {
        if (!active || context.signal?.aborted) return;
        $("#user-invite").disabled = !canManage || Boolean(mutationState);
        const actionSubmit = $("#user-action-submit");
        actionSubmit.disabled = Boolean(mutationState);
        if (mutationState === "pending") actionSubmit.setAttribute("aria-busy", "true"); else actionSubmit.removeAttribute("aria-busy");
        const submit = $("#user-form-submit");
        submit.disabled = Boolean(mutationState) || !companiesLoaded;
        if (mutationState === "pending") submit.setAttribute("aria-busy", "true"); else submit.removeAttribute("aria-busy");
        const progress = $("#user-invite-progress");
        progress.textContent = mutationState === "pending" ? "Há uma alteração de usuário em andamento. Aguarde o resultado." : "";
        progress.hidden = mutationState !== "pending";
        if (mutationState === "uncertain") showMessage("Atualize a página e confira a situação da conta antes de tentar novamente.");
        // O foco que esperava o fim da alteração (botões desabilitados) segue agora para o botão da linha.
        if (mutationState !== "pending") flushFocus();
    };
    mutationListeners.add(syncMutation);
    const submitForm = async (event) => {
        event.preventDefault();
        if (mutationState || !form.reportValidity()) return;
        const values = Object.fromEntries(new FormData(form));
        const cpfInput = $("#user-cpf");
        const cpf = window.FokusDocuments?.normalize(cpfInput.value, "cpf") || cpfInput.value.replace(/\D/g, "");
        if (!window.FokusDocuments?.cpf(cpf)) { showMessage("Informe um CPF válido, com os dígitos verificadores corretos."); cpfInput.focus(); return; }
        mutationState = "pending"; notifyMutation();
        try {
            await api.request("/backoffice/directory/users", { method: "POST", body: { name: values.name, email: values.email, cpf, company_id: values.company_id, role: values.role } });
            if (!active || context.signal?.aborted) { mutationState = "uncertain"; return; }
            drawerController.close();
            const refreshed = await load({ preserveMessage: true });
            if (!active || context.signal?.aborted || !refreshed) { mutationState = "uncertain"; return; }
            mutationState = null;
            showMessage("Convite enviado ao usuário.", "success");
        } catch (error) {
            if (!error.status || error.status === 408 || error.status >= 500) mutationState = "uncertain";
            else { mutationState = null; if (active && !context.signal?.aborted) showMessage(error.message || "Não foi possível enviar o convite."); }
        } finally {
            notifyMutation();
        }
    };
    $("#users-query").value = state.query;
    if (!canManage) $("#user-invite").hidden = true;
    // Busca na URL (como em Empresas): a busca global já abre a página com ?q=; Buscar grava o termo.
    filterForm.addEventListener("submit", (event) => { event.preventDefault(); state.query = $("#users-query").value.trim(); state.page = 1; writeFiltersToUrl(); load(); });
    // Limpar filtros: esvazia a busca, devolve o foco a ela e recarrega a lista sem filtro.
    $("#users-filter-clear").addEventListener("click", () => { filterForm.reset(); $("#users-query").focus(); filterForm.requestSubmit(); });
    // Tentar novamente: recarrega a mesma página e, se deu certo, leva o foco ao título da lista.
    $("#users-list-retry").addEventListener("click", async () => { await load(); if ($("[data-fs-datatable-error]").hidden && active && !context.signal?.aborted) listTitle.focus(); });
    // Drawer aberto por uma linha devolve o foco ao botão dela; o de convite, ao "Novo usuário".
    // O Offcanvas devolveria o foco ao gatilho oculto do drawer, que não recebe foco.
    let drawerOrigin = null;
    const returnFocusFromDrawer = () => {
        const origin = drawerOrigin;
        drawerOrigin = null;
        if (!origin || !active || context.signal?.aborted || !focusIsFree()) return;
        pendingFocus = origin;
        flushFocus();
    };
    trigger?.addEventListener("fs:hidden", returnFocusFromDrawer);
    const returnFocusFromAction = () => {
        const origin = actionOrigin;
        actionOrigin = null;
        if (!origin || !active || context.signal?.aborted || !focusIsFree()) return;
        pendingFocus = origin;
        flushFocus();
    };
    $("#user-action-trigger")?.addEventListener("fs:hidden", returnFocusFromAction);
    $("#user-invite").addEventListener("click", () => { ++detailVersion; drawerOrigin = { invite: true }; openInvite(); });
    $("#user-invite").disabled = !canManage || Boolean(mutationState);
    const closeMenu = () => { $("#user-drawer-menu-list").hidden = true; $("#user-drawer-menu-trigger").setAttribute("aria-expanded", "false"); };
    $("#user-drawer-menu-trigger").addEventListener("click", () => { const list = $("#user-drawer-menu-list"); list.hidden = !list.hidden; $("#user-drawer-menu-trigger").setAttribute("aria-expanded", String(!list.hidden)); });
    $("#user-reset-mfa-item").addEventListener("click", () => {
        if (mutationState || !selected?.mfa?.enabled) return;
        const target = selected;
        closeMenu(); ++detailVersion; drawerController.close();
        // A janela de confirmação abre sobre a tabela, com a gaveta já fechada; ao fechar, o foco volta ao "Ver detalhes" da conta.
        window.setTimeout(() => { if (active && !context.signal?.aborted) openMfaDialog(target); }, 250);
    });
    const closeMenuOnOutsideClick = (event) => { if (!event.target.closest("#user-drawer-menu")) closeMenu(); };
    document.addEventListener("click", closeMenuOnOutsideClick);
    $("#user-drawer-menu").addEventListener("keydown", (event) => { if (event.key === "Escape" && !$("#user-drawer-menu-list").hidden) { event.stopPropagation(); closeMenu(); $("#user-drawer-menu-trigger").focus(); } });
    $("#user-drawer-close").addEventListener("click", () => { ++detailVersion; drawerController.close(); });
    $("#user-form-cancel").addEventListener("click", () => { ++detailVersion; drawerController.close(); });
    form.addEventListener("submit", submitForm);
    // Paginação: o redesenho troca os botões; o foco volta ao botão equivalente ou ao título da lista.
    $("#users-pagination").addEventListener("click", async (event) => { const button = event.target.closest("[data-users-page]"); if (!button || button.disabled) return; const label = button.getAttribute("aria-label"); state.page = Number(button.dataset.usersPage); await load(); if (!active || context.signal?.aborted || document.activeElement !== document.body) return; const same = [...$("#users-pagination").querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === label && !node.disabled); (same || listTitle).focus(); });
    list.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-user-action]"); if (!button) return;
        const { userId } = button.dataset;
        drawerOrigin = { id: userId };
        await openUser(userId);
    });
    $("#user-action-form").addEventListener("submit", submitAction);
    const invalidateDetail = () => { ++detailVersion; };
    const invalidateOnEscape = (event) => { if (event.key === "Escape") invalidateDetail(); };
    trigger?.addEventListener("fs:hide", invalidateDetail);
    document.addEventListener("keydown", invalidateOnEscape);
    if (mutationState) syncMutation();
    load();
    const dispose = () => { if (!active) return; mutationListeners.delete(syncMutation); trigger?.removeEventListener("fs:hide", invalidateDetail); trigger?.removeEventListener("fs:hidden", returnFocusFromDrawer); $("#user-action-trigger")?.removeEventListener("fs:hidden", returnFocusFromAction); document.removeEventListener("keydown", invalidateOnEscape); document.removeEventListener("click", closeMenuOnOutsideClick); active = false; ++listVersion; ++detailVersion; drawerController.dispose(); modal?.dispose?.(); window.disposeBackofficeRecordsPage?.(root); };
    context.signal?.addEventListener("abort", dispose, { once: true });
    return dispose;
}
