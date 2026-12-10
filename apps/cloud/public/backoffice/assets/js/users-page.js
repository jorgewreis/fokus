import { createRecordsDrawer } from "./records-drawer.js";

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
    const isSuperadmin = context.admin?.role === "superadministrador";
    const iconBase = "/backoffice/assets/icons/";
    const actionIcons = {
        details: "Single-Man-Actions-Text--Streamline-Ultimate.png",
        edit: "Single-Man-Actions-Edit-1--Streamline-Ultimate.png",
        block: "Single-Man-Actions-Subtract--Streamline-Ultimate.png",
        deactivate: "Single-Neutral-Actions-Remove--Streamline-Ultimate.png",
        unblock: "Single-Man-Actions-Key--Streamline-Ultimate.png",
    };
    const drawerController = createRecordsDrawer({ trigger, drawer });
    const modal = window.FokusStyles?.Modal?.getOrCreateInstance($("#user-action-trigger"));
    let active = true;
    let listVersion = 0;
    let detailVersion = 0;
    const current = (version, latest) => active && !context.signal?.aborted && version === latest;
    let selected = null;
    let pendingAction = null;
    const esc = (value) => String(value ?? "").replace(/[&<>\x27"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\x27": "&#039;", "\"": "&quot;" })[c]);
    const labels = { plataforma: "Usuário interno - FokusCloud", empresa: "Usuário Externo - Assinatura", administrador_comercial: "Administrador comercial", superadministrador: "Superadministrador", Administrador: "Administrador", Gestor: "Gerente", Usuário: "Usuário comum", ativo: "Ativo", ativa: "Ativo", active: "Ativo", bloqueado: "Bloqueado", bloqueada: "Bloqueado", bloqueio_temporario: "Bloqueado", blocked: "Bloqueado", suspenso: "Suspenso", suspensa: "Suspenso", suspended: "Suspenso", pendente: "Pendente", pending: "Pendente", desativado: "Encerrado", desativada: "Encerrado", encerrado: "Encerrado", encerrada: "Encerrado", closed: "Encerrado", cancelamento_agendado: "Cancelamento agendado", inadimplente: "Inadimplente", aguardando_pagamento: "Aguardando pagamento" };
    const status = (value) => { const tone = ["ativo", "ativa", "active"].includes(value) ? "success" : ["pendente", "pending"].includes(value) ? "info" : ["bloqueado", "bloqueada", "bloqueio_temporario", "blocked", "suspenso", "suspensa", "suspended"].includes(value) ? "warning" : "secondary"; return `<span class="fs-badge fs-badge-soft-${tone}">${esc(labels[value] || value || "Sem status")}</span>`; };
    const showMessage = (text, tone = "danger") => { message.textContent = text || ""; message.dataset.tone = tone; message.hidden = !text; };
    const actionButton = (action, id, label) => `<button class="fs-btn fs-btn-icon fs-btn-icon-plain fs-table-action${action === "deactivate" ? " fs-btn-danger" : ""}" type="button" data-user-action="${action}" data-user-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}"><img src="${iconBase}${actionIcons[action]}?v=20260923-user-management-law-context-v1" alt=""></button>`;
    const render = (response) => {
        const rows = response.data || [];
        list.innerHTML = rows.length ? rows.map((user) => {
            const actions = [actionButton("details", user.id, "Ver detalhes")];
            if (user.type === "plataforma" && canManage) {
                actions.push(actionButton("edit", user.id, "Editar"));
                if (user.status === "bloqueado" || user.status === "bloqueio_temporario") actions.push(actionButton("unblock", user.id, "Desbloquear"));
                else if (user.status === "ativo") actions.push(actionButton("block", user.id, "Bloquear"));
                if (user.status !== "desativado") actions.push(actionButton("deactivate", user.id, "Desativar"));
            }
            const rawProfile = user.profile || user.role || "";
            const profile = rawProfile ? rawProfile.split(" / ").map((item) => labels[item] || item).join(" / ") : (user.type === "plataforma" ? "Sem perfil" : "Sem perfil atual");
            const companyNames = (user.company_names || []).map((name) => String(name).trim()).filter(Boolean);
            const profileSubline = user.type === "empresa" ? (companyNames.length ? companyNames.join(" · ") : "Sem empresa vinculada") : "";
            return `<tr data-account-type="${esc(user.type)}"><td class="fs-width-600" data-label="Usuário"><strong>${esc(user.name || "-")}</strong><small class="fs-u-d-block fs-u-fs-sm">${esc(user.email || "-")}</small></td><td class="fs-width-400" data-label="Tipo">${esc(labels[user.type] || user.type)}</td><td class="fs-width-500" data-label="Perfil ou vínculos"><strong>${esc(profile)}</strong>${profileSubline ? `<small class="fs-u-d-block fs-u-fs-sm">${esc(profileSubline)}</small>` : ""}</td><td class="fs-width-300" data-label="Status">${status(user.status)}</td><td class="fs-width-400" data-label="Ações"><div class="fs-u-d-flex fs-u-flex-wrap fs-u-gap-2">${actions.join("")}</div></td></tr>`;
        }).join("") : '<tr><td colspan="5">Nenhuma conta encontrada.</td></tr>';
        const meta = response.meta || {};
        const page = Number(meta.current_page || 1), perPage = Number(meta.per_page || 15), total = Number(meta.total || 0), last = Math.max(1, Number(meta.last_page || 1));
        $("#users-table-summary").textContent = `${total.toLocaleString("pt-BR")} conta(s)`;
        $("#users-table-footer-summary").textContent = total ? `Mostrando ${(page - 1) * perPage + 1} a ${Math.min(page * perPage, total)} de ${total} contas` : "Nenhuma conta encontrada";
        $("#users-pagination").innerHTML = `<ul class="fs-pagination fs-pagination-compact"><li class="fs-page-item"><button class="fs-page-link" type="button" data-users-page="${page - 1}" aria-label="Página anterior" ${page === 1 ? "disabled" : ""}>‹</button></li><li class="fs-page-item is-active" aria-current="page"><button class="fs-page-link" type="button" data-users-page="${page}" aria-label="Página ${page}" aria-current="page">${page}</button></li><li class="fs-page-item"><button class="fs-page-link" type="button" data-users-page="${page + 1}" aria-label="Próxima página" ${page === last ? "disabled" : ""}>›</button></li></ul>`;
        window.refreshFokusDataTables?.();
    };
    const load = async ({ preserveMessage = false } = {}) => {
        if (!active || context.signal?.aborted) return;
        const version = ++listVersion;
        ++detailVersion;
        list.innerHTML = '<tr><td colspan="5">Carregando usuários...</td></tr>';
        $("#users-table-summary").textContent = "";
        $("#users-table-footer-summary").textContent = "";
        $("#users-pagination").innerHTML = "";
        if (!preserveMessage) showMessage("");
        try {
            const params = new URLSearchParams({ page: String(state.page), per_page: "15" });
            if (state.query) params.set("q", state.query);
            const response = await api.request(`/backoffice/directory/users?${params}`, { signal: context.signal });
            if (!current(version, listVersion)) return;
            render(response);
            if (mutationState) syncMutation();
            return true;
        } catch (error) {
            if (!current(version, listVersion) || error?.name === "AbortError") return;
            list.innerHTML = '<tr><td colspan="5"><button class="fs-btn fs-btn-outline-primary fs-btn-sm" type="button" data-users-retry>Tentar novamente</button></td></tr>';
            list.querySelector("[data-users-retry]").addEventListener("click", load, { once: true });
            showMessage(error.message || "Não foi possível carregar os usuários.");
            if (mutationState) syncMutation();
            return false;
        }
    };
    let companiesLoaded = false;
    const setAccountType = (type) => {
        const isExternal = type === "empresa";
        $("#user-external-fields").hidden = !isExternal;
        $("#user-internal-role-field").hidden = isExternal;
        $("#user-role").disabled = isExternal;
        [$("#user-cpf"), $("#user-company"), $("#user-external-role")].forEach((field) => { field.disabled = !isExternal; field.required = isExternal; });
        $("#user-form-submit").disabled = Boolean(mutationState) || (isExternal && !companiesLoaded);
        $("#user-form-data-title").textContent = isExternal ? "Vínculo com empresa" : "Dados da conta interna";
        $("#user-form-submit").textContent = isExternal ? "Enviar convite externo" : "Enviar convite interno";
        if (isExternal && !companiesLoaded) loadCompanies();
    };
    const loadCompanies = async () => {
        const select = $("#user-company");
        select.innerHTML = '<option value="">Carregando empresas...</option>';
        try {
            const response = await api.request("/backoffice/directory/companies", { signal: context.signal });
            if (!active || context.signal?.aborted) return;
            const companies = response.data || [];
            select.innerHTML = '<option value="">Selecione a empresa e o sistema</option>' + companies.map((company) => `<option value="${esc(company.id)}">${esc(company.label)}</option>`).join("");
            select.disabled = companies.length === 0;
            $("#user-form-submit").disabled = Boolean(mutationState) || (companies.length === 0 && $("#user-account-type").value === "empresa");
            if (companies.length) companiesLoaded = true;
            if (mutationState) syncMutation();
            else if (!companies.length) showMessage("Não há empresas ativas com assinatura ativa do Fokus Law para receber um vínculo.");
            else showMessage("");
        } catch (error) {
            if (!active || context.signal?.aborted || error?.name === "AbortError") return;
            select.innerHTML = '<option value="">Não foi possível carregar as empresas</option>';
            $("#user-form-submit").disabled = Boolean(mutationState) || $("#user-account-type").value === "empresa";
            if (mutationState) syncMutation();
            else showMessage(error.message || "Não foi possível carregar as empresas ativas.");
        }
    };
    const resetForm = () => {
        form.reset(); form.hidden = false; $("#user-view-panel").hidden = true; $("#user-drawer-menu").hidden = true;
        $("#user-account-type-field").hidden = false; $("#user-account-type").value = "plataforma"; setAccountType("plataforma");
        $("#user-email").readOnly = false; $("#user-email-change-help").hidden = true;
        $("#user-form-submit").hidden = false; $("#user-form-cancel").textContent = "Cancelar";
    };
    const openForm = (mode, record = null) => {
        resetForm(); selected = record; drawerController.setState({ mode, record });
        $("#user-drawer-kicker").textContent = mode === "invite" ? "NOVO USUÁRIO" : "EDIÇÃO INTERNA";
        $("#user-drawer-title").textContent = mode === "invite" ? "Novo usuário" : "Editar conta interna";
        $("#user-drawer-description").textContent = mode === "invite" ? "Convide uma conta interna ou vincule um usuário a uma empresa." : "O nome será atualizado imediatamente. A troca de e-mail exige confirmação.";
        $("#user-form-help").textContent = mode === "invite" ? "Escolha o tipo de conta e informe os dados necessários." : "A alteração de e-mail será enviada para confirmação.";
        if (mode === "edit") {
            $("#user-account-type-field").hidden = true;
            $("#user-name").value = record.name || ""; $("#user-email").value = record.email || "";
            $("#user-email-change-help").hidden = false; $("#user-internal-role-field").hidden = true;
        }
        drawerController.show();
        $("#user-name").focus();
    };
    $("#user-account-type").addEventListener("change", (event) => setAccountType(event.target.value));
    $("#user-cpf").addEventListener("input", (event) => { event.target.value = window.FokusDocuments?.formatCpf(event.target.value) || event.target.value; });
    const card = (title, content) => `<section class="fs-card fs-card-panel"><div class="fs-card-header"><div class="fs-card-header-title"><h3 class="fs-card-title">${esc(title)}</h3></div></div><div class="fs-card-body">${content}</div></section>`;
    const field = (label, value) => `<div><dt class="fs-u-fs-sm fs-u-color-secondary">${esc(label)}</dt><dd class="fs-u-m-0">${esc(value || "-")}</dd></div>`;
    const openDetails = (record) => {
        resetForm(); selected = record; form.hidden = true; $("#user-view-panel").hidden = false;
        drawerController.setState({ mode: "view", record });
        $("#user-drawer-kicker").textContent = "CONSULTA"; $("#user-drawer-title").textContent = record.name || "Detalhes do usuário";
        $("#user-drawer-description").textContent = labels[record.type] || "Dados da conta";
        let content = card("Dados da conta", `<dl class="fs-u-d-grid fs-u-gap-3">${field("Nome", record.name)}${field("E-mail", record.email)}${field("Tipo", labels[record.type] || record.type)}${field("Status", labels[record.status] || record.status)}${record.type === "plataforma" ? field("Perfil interno", labels[record.role] || record.role) : ""}${record.last_login_at ? field("Último acesso", new Date(record.last_login_at).toLocaleString("pt-BR")) : ""}${record.pending_email ? field("E-mail aguardando confirmação", record.pending_email) : ""}${record.type === "empresa" && record.mfa ? field("Segundo fator", record.mfa.enabled ? `Ativo desde ${new Date(record.mfa.enabled_at).toLocaleDateString("pt-BR")}${record.mfa.pending_recovery ? " · recuperação pendente" : ""}` : "Não cadastrado") : ""}${record.cpf ? field("CPF", window.FokusDocuments?.formatCpf(record.cpf) || record.cpf) : ""}</dl>`);
        const menu = $("#user-drawer-menu"), menuList = $("#user-drawer-menu-list"), menuItem = $("#user-reset-mfa-item");
        menuList.hidden = true; $("#user-drawer-menu-trigger").setAttribute("aria-expanded", "false");
        menu.hidden = !(record.type === "empresa" && canManage);
        menuItem.disabled = !record.mfa?.enabled; menuItem.title = record.mfa?.enabled ? "" : "Este usuário não tem segundo fator cadastrado.";
        if (record.type === "empresa") {
            const memberships = record.memberships || [];
            content += memberships.length ? memberships.map((membership) => {
                const plans = membership.subscriptions || [];
                const planHtml = plans.length ? `<h4>Assinaturas da empresa</h4><ul>${plans.map((plan) => `<li><strong>${esc(plan.plan_name)}</strong> · ${esc(plan.product_name)} · ${esc(labels[plan.status] || plan.status)} · ${esc(plan.billing_cycle === "monthly" ? "Mensal" : plan.billing_cycle === "annual" ? "Anual" : plan.billing_cycle || "")}</li>`).join("")}</ul>` : '<p class="fs-u-fs-sm">Nenhuma assinatura atual da empresa.</p>';
                return card(membership.company_name, `<dl class="fs-u-d-grid fs-u-gap-3">${field("Papel", membership.role)}${field("Status do vínculo", labels[membership.status] || membership.status)}</dl>${planHtml}`);
            }).join("") : card("Vínculos atuais", "Este usuário não possui vínculos atuais com empresas.");
        }
        if (record.type === "plataforma" && record.law_support && canManage) content += `<div data-law-support></div>`;
        $("#user-view-panel").innerHTML = content;
        const supportHost = $("#user-view-panel").querySelector("[data-law-support]");
        if (supportHost) mountLawSupport(supportHost, record);
        drawerController.show();
    };
    // ADR-0003: conta OIDC com segundo fator que o administrador usa para abrir sessões de suporte no Fokus Law.
    const mountLawSupport = (host, record) => {
        const base = `/backoffice/directory/platform-admins/${encodeURIComponent(record.id)}/law-support`;
        let support = record.law_support;
        let picking = false, confirmingUnlink = false, candidates = [], chosen = "", busy = false, feedback = "", searchTimer = 0;
        const date = (value) => value ? new Date(value).toLocaleDateString("pt-BR") : "-";
        const row = (label, value) => `<div class="fs-u-d-flex fs-u-justify-content-between fs-u-gap-3"><dt class="fs-u-fs-sm fs-u-color-secondary">${esc(label)}</dt><dd class="fs-u-m-0">${value}</dd></div>`;
        const badge = (tone, text) => `<span class="fs-badge fs-badge-soft-${tone}">${esc(text)}</span>`;
        const render = () => {
            const alert = feedback ? `<div class="fs-alert fs-u-mb-3" role="status" data-tone="${feedback.startsWith("!") ? "danger" : "success"}">${esc(feedback.replace(/^!/, ""))}</div>` : "";
            let body;
            if (support.linked) {
                body = `<dl class="fs-u-d-grid fs-u-gap-2">${row("Situação", badge("success", "Vinculada"))}${row("Conta de acesso", `<strong>${esc(support.account?.email)}</strong>`)}${row("Segundo fator", badge("success", `Ativo desde ${date(support.account?.totp_enabled_at)}`))}</dl>
                    <div class="fs-u-d-flex fs-u-gap-2 fs-u-mt-3"><button class="fs-btn fs-btn-outline-primary" type="button" data-support-unlink ${busy ? "disabled" : ""}>${confirmingUnlink ? "Confirmar desvínculo" : "Desvincular"}</button>${confirmingUnlink ? '<button class="fs-btn fs-btn-outline-primary" type="button" data-support-cancel>Cancelar</button>' : ""}</div>`;
            } else if (!picking) {
                body = `<dl class="fs-u-d-grid fs-u-gap-2">${row("Situação", badge("secondary", "Sem conta vinculada"))}</dl>
                    <p class="fs-u-fs-sm fs-u-color-secondary">Sem vínculo, esta pessoa não consegue abrir sessão de suporte nas unidades do Law. A conta precisa ter e-mail verificado e segundo fator ativo.</p>
                    <button class="fs-btn fs-btn-primary" type="button" data-support-start>Vincular conta de acesso</button>`;
            } else {
                body = `<label class="fs-form-label" for="support-search"><span>Buscar conta por nome ou e-mail</span><input class="fs-form-control" id="support-search" type="search" autocomplete="off" maxlength="120"></label>
                    <div class="fs-u-d-flex fs-u-flex-column fs-u-gap-2 fs-u-mt-3" role="radiogroup" aria-label="Contas elegíveis">${candidates.length ? candidates.map((user) => `<label class="fs-u-d-flex fs-u-justify-content-between fs-u-gap-3"><span><input type="radio" name="support-account" value="${esc(user.id)}" ${chosen === user.id ? "checked" : ""}> <strong>${esc(user.name)}</strong><br><small class="fs-u-color-secondary">${esc(user.email)} · segundo fator ativo</small></span>${badge("success", "Elegível")}</label>`).join("") : '<p class="fs-u-fs-sm fs-u-color-secondary">Nenhuma conta elegível encontrada.</p>'}</div>
                    <div class="fs-u-d-flex fs-u-gap-2 fs-u-mt-3"><button class="fs-btn fs-btn-primary" type="button" data-support-confirm ${chosen && !busy ? "" : "disabled"}>Vincular</button><button class="fs-btn fs-btn-outline-primary" type="button" data-support-cancel>Cancelar</button></div>
                    <p class="fs-u-fs-sm fs-u-color-secondary fs-u-mt-3">Só aparecem contas ativas, com e-mail verificado e sem vínculo. O vínculo é registrado na auditoria.</p>`;
            }
            host.innerHTML = `${alert}${card("Suporte ao Fokus Law", body)}`;
        };
        let searchVersion = 0;
        const loadCandidates = async (term = "") => {
            const version = ++searchVersion;
            try {
                const response = await api.request(`${base}/candidates?${new URLSearchParams({ q: term })}`, { signal: context.signal });
                if (version !== searchVersion) return;
                candidates = response.data || [];
                if (!candidates.some((user) => user.id === chosen)) chosen = "";
            } catch (error) {
                if (error?.name === "AbortError" || version !== searchVersion) return;
                candidates = []; chosen = ""; feedback = `!${error.message || "Não foi possível buscar as contas."}`;
            }
            const keep = host.querySelector("#support-search")?.value ?? term;
            render();
            const search = host.querySelector("#support-search");
            if (search) { search.value = keep; search.focus(); search.setSelectionRange(keep.length, keep.length); }
        };
        const call = async (method, body) => {
            busy = true; render();
            try {
                const response = await api.request(base, { method, body });
                feedback = response.message || "";
                const fresh = await api.request(`/backoffice/directory/users/plataforma/${encodeURIComponent(record.id)}`, { signal: context.signal });
                support = fresh.law_support; picking = false; confirmingUnlink = false; chosen = "";
            } catch (error) {
                feedback = `!${error.message || "Não foi possível concluir a ação."}`;
            }
            busy = false; render();
        };
        host.addEventListener("click", (event) => {
            const target = event.target.closest("button");
            if (!target || busy) return;
            if (target.hasAttribute("data-support-start")) { picking = true; feedback = ""; chosen = ""; render(); loadCandidates(); }
            else if (target.hasAttribute("data-support-cancel")) { picking = false; confirmingUnlink = false; chosen = ""; feedback = ""; render(); }
            else if (target.hasAttribute("data-support-confirm") && chosen && candidates.some((user) => user.id === chosen)) call("PUT", { user_id: chosen });
            else if (target.hasAttribute("data-support-unlink")) { if (!confirmingUnlink) { confirmingUnlink = true; render(); } else call("DELETE"); }
        });
        host.addEventListener("change", (event) => { if (event.target.name === "support-account") { chosen = event.target.value; host.querySelector("[data-support-confirm]").disabled = false; } });
        host.addEventListener("input", (event) => {
            if (event.target.id !== "support-search") return;
            window.clearTimeout(searchTimer);
            searchTimer = window.setTimeout(() => loadCandidates(event.target.value.trim()), 250);
        });
        render();
    };
    const openUser = async (id, type, mode) => {
        if (!active || context.signal?.aborted) return;
        const version = ++detailVersion;
        try {
            const record = await api.request(`/backoffice/directory/users/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, { signal: context.signal });
            if (!current(version, detailVersion)) return;
            if (mode === "edit") openForm(mode, record); else openDetails(record);
        } catch (error) {
            if (!current(version, detailVersion) || error?.name === "AbortError") return;
            showMessage(error.message || "Não foi possível consultar esta conta.");
        }
    };
    const actionLabels = { block: ["Bloquear conta", "A conta perderá acesso ao Backoffice."], unblock: ["Desbloquear conta", "A conta poderá voltar a acessar o Backoffice."], deactivate: ["Desativar conta", "A conta interna será desativada."] };
    const mfaEffects = ["O aplicativo autenticador e os códigos de recuperação atuais deixam de valer.", "As sessões abertas do usuário no Cloud são encerradas.", "No próximo acesso ele cadastra um novo fator e recebe um e-mail de aviso.", "O número do chamado é gerado automaticamente e fica na auditoria."];
    const openActionDialog = (action, id, title, description) => {
        pendingAction = { action, id };
        const mfa = action === "reset-mfa";
        $("#user-action-title").textContent = title; $("#user-action-description").textContent = description; $("#user-action-reason").value = "";
        $("#user-action-reason").required = !mfa; $("#user-action-reason-label").textContent = mfa ? "Motivo (opcional)" : "Motivo obrigatório";
        const effects = $("#user-action-effects"); effects.hidden = !mfa; effects.innerHTML = mfa ? mfaEffects.map((item) => `<li>${esc(item)}</li>`).join("") : "";
        $("#user-action-submit").textContent = mfa ? "Redefinir segundo fator" : "Confirmar";
        modal?.show?.(); $("#user-action-reason").focus();
    };
    const submitAction = async (event) => {
        event.preventDefault();
        if (mutationState || !pendingAction || !$("#user-action-form").reportValidity()) return;
        const { action, id } = pendingAction;
        const reason = $("#user-action-reason").value.trim();
        if (action === "reset-mfa") {
            mutationState = "pending"; notifyMutation();
            try {
                const result = await api.request(`/backoffice/directory/users/empresa/${encodeURIComponent(id)}/reset-mfa`, { method: "POST", body: { reason } });
                if (!active || context.signal?.aborted) { mutationState = "uncertain"; return; }
                modal?.hide?.(); pendingAction = null;
                mutationState = null;
                showMessage(`${result.message || "Segundo fator redefinido."} Chamado ${result.ticket || ""}.`.trim(), "success");
            } catch (error) {
                if (!error.status || error.status === 408 || error.status >= 500) mutationState = "uncertain";
                else { mutationState = null; if (active && !context.signal?.aborted) showMessage(error.message || "Não foi possível redefinir o segundo fator."); }
            } finally { notifyMutation(); }
            return;
        }
        mutationState = "pending";
        notifyMutation();
        try {
            await api.request(`/backoffice/admins/${encodeURIComponent(id)}/${action}`, { method: "POST", body: { reason } });
            if (!active || context.signal?.aborted) { mutationState = "uncertain"; return; }
            modal?.hide?.(); pendingAction = null;
            const refreshed = await load({ preserveMessage: true });
            if (!active || context.signal?.aborted || !refreshed) { mutationState = "uncertain"; return; }
            mutationState = null;
            showMessage("Ação de segurança concluída.", "success");
        } catch (error) {
            if (!error.status || error.status === 408 || error.status >= 500) mutationState = "uncertain";
            else { mutationState = null; if (active && !context.signal?.aborted) showMessage(error.message || "Não foi possível concluir a ação."); }
        } finally { notifyMutation(); }
    };
    const syncMutation = () => {
        if (!active || context.signal?.aborted) return;
        $("#user-invite").disabled = !canManage || Boolean(mutationState);
        list.querySelectorAll('[data-user-action]:not([data-user-action="details"])').forEach((button) => { button.disabled = Boolean(mutationState); });
        const actionSubmit = $("#user-action-submit");
        actionSubmit.disabled = Boolean(mutationState);
        if (mutationState === "pending") actionSubmit.setAttribute("aria-busy", "true"); else actionSubmit.removeAttribute("aria-busy");
        const submit = $("#user-form-submit");
        submit.disabled = Boolean(mutationState) || ($("#user-account-type").value === "empresa" && !companiesLoaded);
        if (mutationState === "pending") submit.setAttribute("aria-busy", "true"); else submit.removeAttribute("aria-busy");
        const progress = $("#user-invite-progress");
        progress.textContent = mutationState === "pending" ? "Há uma alteração de usuário em andamento. Aguarde o resultado." : "";
        progress.hidden = mutationState !== "pending";
        if (mutationState === "uncertain") showMessage("Atualize a página e confira a situação da conta antes de tentar novamente.");
    };
    mutationListeners.add(syncMutation);
    const submitForm = async (event) => {
        event.preventDefault();
        const mode = drawerController.getState().mode;
        if (mutationState || !form.reportValidity()) return;
        const values = Object.fromEntries(new FormData(form));
        if (mode === "invite" && values.account_type === "empresa") {
            const cpfInput = $("#user-cpf");
            const cpf = window.FokusDocuments?.normalize(cpfInput.value, "cpf") || cpfInput.value.replace(/\D/g, "");
            if (!window.FokusDocuments?.cpf(cpf)) { showMessage("Informe um CPF válido, com os dígitos verificadores corretos."); cpfInput.focus(); return; }
            values.cpf = cpf;
        }
        mutationState = "pending"; notifyMutation();
        try {
            if (mode === "invite") {
                if (values.account_type === "empresa") {
                    await api.request("/backoffice/directory/users", { method: "POST", body: { name: values.name, email: values.email, cpf: values.cpf, company_id: values.company_id, role: values.role } });
                } else {
                    await api.request("/backoffice/admins/invitations", { method: "POST", body: { name: values.name, email: values.email, role: values.role } });
                }
                if (!active || context.signal?.aborted) { mutationState = "uncertain"; return; }
                drawerController.close();
                const refreshed = await load({ preserveMessage: true });
                if (!active || context.signal?.aborted || !refreshed) { mutationState = "uncertain"; return; }
                mutationState = null;
                showMessage(values.account_type === "empresa" ? "Convite enviado ao usuário externo." : "Convite enviado à conta interna.", "success");
            } else {
                const result = await api.request(`/backoffice/admins/${encodeURIComponent(selected.id)}/profile`, { method: "PATCH", body: { name: values.name, email: values.email } });
                if (!active || context.signal?.aborted) { mutationState = "uncertain"; return; }
                drawerController.close();
                const refreshed = await load({ preserveMessage: true });
                if (!active || context.signal?.aborted || !refreshed) { mutationState = "uncertain"; return; }
                mutationState = null;
                showMessage(result.message || "Dados atualizados.", "success");
            }
        } catch (error) {
            if (!error.status || error.status === 408 || error.status >= 500) mutationState = "uncertain";
            else { mutationState = null; if (active && !context.signal?.aborted) showMessage(error.message || "Não foi possível salvar os dados."); }
        } finally {
            notifyMutation();
        }
    };
    $("#users-query").value = state.query;
    if (!canManage) $("#user-invite").hidden = true;
    $("#users-filter-form").addEventListener("submit", (event) => { event.preventDefault(); state.query = $("#users-query").value.trim(); state.page = 1; load(); });
    $("#user-invite").addEventListener("click", () => { ++detailVersion; openForm("invite"); });
    $("#user-invite").disabled = !canManage || Boolean(mutationState);
    const closeMenu = () => { $("#user-drawer-menu-list").hidden = true; $("#user-drawer-menu-trigger").setAttribute("aria-expanded", "false"); };
    $("#user-drawer-menu-trigger").addEventListener("click", () => { const list = $("#user-drawer-menu-list"); list.hidden = !list.hidden; $("#user-drawer-menu-trigger").setAttribute("aria-expanded", String(!list.hidden)); });
    $("#user-reset-mfa-item").addEventListener("click", () => {
        if (mutationState || !selected || selected.type !== "empresa" || !selected.mfa?.enabled) return;
        const target = selected;
        closeMenu(); ++detailVersion; drawerController.close();
        // A janela de confirmação abre sobre a tabela, com a gaveta já fechada.
        window.setTimeout(() => { if (active && !context.signal?.aborted) openActionDialog("reset-mfa", target.id, "Redefinir segundo fator?", `${target.name} · ${target.email}`); }, 250);
    });
    const closeMenuOnOutsideClick = (event) => { if (!event.target.closest("#user-drawer-menu")) closeMenu(); };
    document.addEventListener("click", closeMenuOnOutsideClick);
    $("#user-drawer-menu").addEventListener("keydown", (event) => { if (event.key === "Escape" && !$("#user-drawer-menu-list").hidden) { event.stopPropagation(); closeMenu(); $("#user-drawer-menu-trigger").focus(); } });
    $("#user-drawer-close").addEventListener("click", () => { ++detailVersion; drawerController.close(); });
    $("#user-form-cancel").addEventListener("click", () => { ++detailVersion; drawerController.close(); });
    form.addEventListener("submit", submitForm);
    $("#users-pagination").addEventListener("click", (event) => { const button = event.target.closest("[data-users-page]"); if (!button || button.disabled) return; state.page = Number(button.dataset.usersPage); load(); });
    list.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-user-action]"); if (!button) return;
        const { userAction, userId } = button.dataset;
        if (mutationState && userAction !== "details") return;
        if (userAction === "details" || userAction === "edit") { await openUser(userId, button.closest("tr").dataset.accountType, userAction === "edit" ? "edit" : "view"); return; }
        if (!actionLabels[userAction]) return;
        ++detailVersion;
        openActionDialog(userAction, userId, actionLabels[userAction][0], actionLabels[userAction][1]);
    });
    $("#user-action-form").addEventListener("submit", submitAction);
    const invalidateDetail = () => { ++detailVersion; };
    const invalidateOnEscape = (event) => { if (event.key === "Escape") invalidateDetail(); };
    trigger?.addEventListener("fs:hide", invalidateDetail);
    document.addEventListener("keydown", invalidateOnEscape);
    if (mutationState) syncMutation();
    load();
    const dispose = () => { if (!active) return; mutationListeners.delete(syncMutation); trigger?.removeEventListener("fs:hide", invalidateDetail); document.removeEventListener("keydown", invalidateOnEscape); document.removeEventListener("click", closeMenuOnOutsideClick); active = false; ++listVersion; ++detailVersion; drawerController.dispose(); modal?.dispose?.(); window.disposeBackofficeRecordsPage?.(root); };
    context.signal?.addEventListener("abort", dispose, { once: true });
    return dispose;
}
