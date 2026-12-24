import { compact } from "./backoffice-pagination.js";
import { createRecordsDrawer } from "./records-drawer.js";
const escapeHtml = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" })[character]);
const AUDIT_TIME_ZONE = "America/Bahia";
const dateTime = (value) => {
    if (!value) return "—";
    const parts = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: AUDIT_TIME_ZONE }).formatToParts(new Date(value));
    const part = (type) => parts.find((item) => item.type === type)?.value || "";
    return `${part("day")}/${part("month")}/${part("year")} - ${part("hour")}:${part("minute")}`;
};
const EVENT_LABELS = {
    "customer.login_succeeded": "Login do cliente realizado", "customer.login_failed": "Falha no login do cliente", "customer.logout": "Logout do cliente",
    "backoffice.login_succeeded": "Login do administrador realizado", "backoffice.login_failed": "Falha no login do administrador", "backoffice.logout": "Logout do administrador",
    "backoffice.mfa_failed": "Falha na validação MFA", "backoffice.mfa_requested": "MFA solicitado", "backoffice.login_origin_locked": "Origem bloqueada",
    "backoffice.subscriptions_viewed": "Página de assinaturas visualizada", "backoffice.dashboard_viewed": "Painel visualizado", "backoffice.company_viewed": "Empresa visualizada", "backoffice.law_unit_resent": "Dados da unidade reenviados ao Law",
    "backoffice.billing_queue_viewed": "Fila de cobrança visualizada", "backoffice.billing_queue_exported": "Fila de cobrança exportada",
    "backoffice.catalog_review_viewed": "Revisão do catálogo visualizada", "backoffice.catalog_published": "Catálogo publicado",
    "backoffice.admin_session_ended": "Sessão de administrador encerrada", "backoffice.admin_sessions_viewed": "Sessões da equipe visualizadas", "backoffice.admin_invitation_resent": "Convite de administrador reenviado",
    "backoffice.support_ticket_opened": "Chamado de suporte aberto", "backoffice.support_ticket_resolved": "Chamado de suporte resolvido", "backoffice.support_ticket_reopened": "Chamado de suporte reaberto",
    "backoffice.support_ticket_law_entry": "Entrada no Law aberta por um chamado", "backoffice.support_tickets_viewed": "Chamados de suporte visualizados", "backoffice.mfa_recoveries_viewed": "Pedidos de recuperação do segundo fator visualizados",
    "customer.mfa_recovery_requested": "Recuperação do segundo fator pedida", "customer.mfa_recovery_approved": "Recuperação do segundo fator aprovada", "customer.mfa_recovery_refused": "Recuperação do segundo fator recusada",
    "backoffice.companies viewed": "Empresas visualizadas", "backoffice.companies_viewed": "Empresas visualizadas",
};
const eventLabel = (value) => {
    if (!value) return "Evento de acesso";
    if (EVENT_LABELS[value]) return EVENT_LABELS[value];
    const [domain, ...parts] = value.split(".");
    const verb = parts.pop() || "";
    const subject = parts.join(" ").replaceAll("_", " ");
    const suffix = { viewed: "visualizada", created: "criado", updated: "atualizado", deleted: "excluído", published: "publicado", paused: "pausado", activated: "ativado", login_succeeded: "realizado" }[verb];
    if (verb === "viewed") return `${domain === "backoffice" ? "Página" : "Área"} de ${subject} visualizada`;
    if (suffix) return `${subject ? `${subject[0].toUpperCase()}${subject.slice(1)} ` : ""}${suffix}`.trim();
    return `${domain === "backoffice" ? "Backoffice" : domain} · ${[...parts, verb].filter(Boolean).join(" ").replaceAll("_", " ")}`;
};
// Status por tom da Página de lista: o texto diz o resultado; o data-tone só reforça.
const statusBadge = (value) => value === "success"
    ? '<span class="fs-badge fs-badge-soft-success backoffice-status" data-tone="success">Sucesso</span>'
    : '<span class="fs-badge fs-badge-soft-danger backoffice-status" data-tone="danger">Falha</span>';
const plural = (total, one, many) => `${total.toLocaleString("pt-BR")} ${total === 1 ? one : many}`;
const DETAIL_ICON = "/backoffice/assets/icons/Single-Man-Actions-Information--Streamline-Ultimate.png";
const EVENT_DETAIL_ICON = "/backoffice/assets/icons/Folder-File--Streamline-Ultimate.png";
// Eventos do sistema (REI-792): rótulos das ações que rotinas internas e o gateway registram.
const SYSTEM_EVENT_LABELS = {
    "billing.checkout_compensation_confirmed": "Cancelamento de cobrança órfã confirmado", "billing.payment_status_updated": "Situação do pagamento atualizada",
    "billing.reconciliation_alert_opened": "Alerta de conciliação aberto", "billing.subscription_status_updated": "Situação da assinatura atualizada",
    "billing.subscription_suspended_for_delinquency": "Assinatura suspensa por inadimplência", "billing.subscription_trial_expired": "Período de teste da assinatura encerrado",
    "billing.voucher_redemption_released": "Reserva de voucher liberada", "backoffice.support_access_ended": "Acesso de suporte encerrado",
    subscription_change_applied: "Alteração agendada da assinatura aplicada", usage_credential_created: "Credencial de uso criada",
    usage_credential_revoked: "Credencial de uso revogada", usage_credential_rotated: "Credencial de uso renovada", usage_ingestion_denied: "Envio de uso recusado",
};
// Ação sem rótulo conhecido: o código legível, com a primeira letra maiúscula.
const systemEventLabel = (value) => {
    if (!value) return "Evento do sistema";
    if (SYSTEM_EVENT_LABELS[value] || EVENT_LABELS[value]) return SYSTEM_EVENT_LABELS[value] || EVENT_LABELS[value];
    const text = value.replace(/[._]+/g, " ").trim();
    return text ? `${text[0].toUpperCase()}${text.slice(1)}` : "Evento do sistema";
};
// Origem por tom: o texto diz a origem; Sistema fica neutro e Gateway em informação.
const SYSTEM_ORIGINS = { system: { label: "Sistema", tone: "neutral" }, gateway: { label: "Gateway", tone: "info" } };
const originBadge = (value) => {
    const origin = SYSTEM_ORIGINS[value] || { label: "Não identificada", tone: "neutral" };
    return `<span class="fs-badge backoffice-status" data-tone="${origin.tone}">${origin.label}</span>`;
};
const CHANNEL_LABELS = { scheduler: "Rotina agendada", webhook: "Aviso do gateway", cli: "Comando interno", http: "Requisição ao servidor" };
const channelLabel = (value) => CHANNEL_LABELS[value] || "Canal não identificado";

// Estados da tabela (Página de lista): esqueleto, vazio e erro com "Tentar novamente".
// A página pagina no servidor; o esqueleto só aparece quando a lista está sem linhas.
const listStates = (table) => {
    const part = (selector) => table?.querySelector(selector);
    const set = (selector, hidden) => { const element = part(selector); if (element) element.hidden = hidden; };
    return {
        loading() {
            table?.setAttribute("aria-busy", "true");
            set("[data-fs-datatable-loading]", false);
            set("[data-fs-datatable-empty]", true);
            set("[data-fs-datatable-error]", true);
        },
        ready(empty) {
            table?.setAttribute("aria-busy", "false");
            set("[data-fs-datatable-loading]", true);
            set("[data-fs-datatable-empty]", !empty);
            set("[data-fs-datatable-error]", true);
        },
        error(text) {
            table?.setAttribute("aria-busy", "false");
            const message = part("[data-fs-datatable-error-message]");
            if (message) message.textContent = text;
            set("[data-fs-datatable-loading]", true);
            set("[data-fs-datatable-empty]", true);
            set("[data-fs-datatable-error]", false);
        },
    };
};

export async function mount(root, context = {}) {
    // O drawer vai para o <body> (records-page.js): o que não estiver na página é buscado no documento.
    const $ = (selector) => root.querySelector(selector) || document.querySelector(selector);
    const api = context.api || window.FokusApi;
    const mode = root.querySelector("[data-audit-mode]")?.dataset.auditMode;
    const disposers = [];
    let active = true;
    let requestVersion = 0;
    const isActive = () => active && !context.signal?.aborted;
    const isCurrent = (version) => isActive() && version === requestVersion;
    disposers.push(() => { active = false; requestVersion++; });
    // Atalhos entre as páginas da Auditoria. Os cartões da Visão geral são links de verdade:
    // só o clique comum vira navegação interna; Ctrl, Shift, botão do meio e "abrir em nova
    // aba" seguem o endereço, como no menu (backoffice-shell.js).
    root.querySelectorAll("[data-audit-nav]").forEach((control) => {
        const handler = (event) => {
            if (control.tagName === "A" && (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
            event.preventDefault();
            context.router?.navigate(control.dataset.auditNav);
        };
        control.addEventListener("click", handler);
        disposers.push(() => control.removeEventListener("click", handler));
    });
    const listen = (element, type, handler) => {
        if (!element) return;
        element.addEventListener(type, handler);
        disposers.push(() => element.removeEventListener(type, handler));
    };
    if (mode === "access") {
        const body = root.querySelector("#access-body");
        const summary = root.querySelector("#access-summary");
        const pageSummary = root.querySelector("#access-page-summary");
        const pagination = root.querySelector("#access-pagination");
        const filters = root.querySelector("#access-filters");
        const message = root.querySelector("#access-message");
        const clearButton = root.querySelector("#access-clear");
        const listTitle = root.querySelector("#access-list-title");
        const table = body.closest(".backoffice-data-table");
        const states = listStates(table);
        const drawer = $("#access-detail");
        const trigger = $("#access-detail-trigger");
        const drawerController = trigger && drawer ? createRecordsDrawer({ trigger, drawer }) : null;
        const state = { page: 1, filters: {} };
        let items = [];
        pageSummary.tabIndex = -1;
        pageSummary.setAttribute("aria-live", "polite");
        const showMessage = (text, tone = "danger") => { message.textContent = text || ""; message.dataset.tone = tone; message.hidden = !text; };
        const hasActiveFilters = () => Object.keys(state.filters).length > 0;
        // "Limpar filtros" só aparece com algum filtro aplicado.
        const syncClearFilters = () => { if (clearButton) clearButton.hidden = !hasActiveFilters(); };
        const renderPagination = (meta = {}) => {
            const current = Math.max(1, Number(meta.current_page || 1));
            const last = Math.max(1, Number(meta.last_page || 1));
            pagination.innerHTML = `${compact({ attribute: "data-access-page", current: current, last: last })}`;
        };
        // Foco depois de redesenhar a lista (como em Empresas): volta ao "Ver detalhes" do mesmo
        // acesso; se a linha saiu da lista, ao título da lista. Só age quando o foco estava na lista.
        const focusedRow = () => {
            const element = document.activeElement;
            if (!element || !body.contains(element)) return null;
            const button = element.closest("tr")?.querySelector("[data-access-detail]");
            return button ? { id: button.dataset.accessId } : { id: null };
        };
        const focusRow = (target) => {
            if (!target || !isActive()) return;
            const next = target.id === null ? null : body.querySelector(`[data-access-id="${CSS.escape(String(target.id))}"]`);
            (next || listTitle)?.focus();
        };
        const rowKey = (item, index) => String(item.id ?? `linha-${index}`);
        const row = (item, index) => {
            const type = item.user_type === "interno" ? "Interno" : "Cliente";
            const who = item.user || "Usuário não identificado";
            // Coluna principal como cabeçalho da linha; o data-label vira rótulo quando a linha é cartão.
            return `<tr>
                <th class="backoffice-col--primary" scope="row" data-label="Usuário"><strong>${escapeHtml(item.user)}</strong><small>${escapeHtml(item.email || "")} · ${escapeHtml(type)}</small></th>
                <td data-label="Empresa">${escapeHtml(item.company || "—")}</td>
                <td data-label="Produto">${escapeHtml(item.product || "—")}</td>
                <td class="backoffice-col--number" data-label="Data e hora">${escapeHtml(dateTime(item.created_at))}</td>
                <td class="backoffice-col--status" data-label="Status">${statusBadge(item.status)}</td>
                <td data-label="Origem">${escapeHtml(item.user_type === "interno" ? "Administrador interno" : "Usuário cliente")}</td>
                <td class="backoffice-col--action" data-label="Ações"><button class="fs-btn fs-btn-icon fs-btn-icon-plain fs-table-action backoffice-row-action" type="button" data-access-detail="${index}" data-access-id="${escapeHtml(rowKey(item, index))}" aria-label="${escapeHtml(`Ver detalhes do acesso de ${who}`)}" title="Ver detalhes do acesso"><img src="${DETAIL_ICON}" alt="" /></button></td>
            </tr>`;
        };
        // Detalhe no drawer da Página de lista: seções em cartões planos com pares rótulo/valor.
        let detailOrigin = null;
        const pair = (label, value, mono = false) => `<div><dt>${label}</dt><dd${mono ? ' class="backoffice-mono"' : ""}>${escapeHtml(value)}</dd></div>`;
        const showDetail = (item, origin) => {
            if (!item) return;
            detailOrigin = origin;
            $("#access-detail-description").textContent = `${item.user || "Usuário não identificado"} · ${dateTime(item.created_at)}`;
            $("#access-detail-body").innerHTML = `<section class="fs-card"><div class="fs-card-header"><h3 class="fs-card-title">Conta e acesso</h3></div><div class="fs-card-body"><dl class="fs-detail-list">${pair("Usuário", item.user)}${pair("E-mail", item.email || "Não informado")}<div><dt>Status</dt><dd>${statusBadge(item.status)}</dd></div>${pair("Empresa", item.company || "Não identificada")}${pair("Produto", item.product || "Não identificado")}${pair("Evento", eventLabel(item.event))}${pair("Data e hora", dateTime(item.created_at), true)}</dl></div></section><section class="fs-card"><div class="fs-card-header"><h3 class="fs-card-title">Origem</h3></div><div class="fs-card-body"><dl class="fs-detail-list">${pair("IP", item.ip_address || "Não informado", true)}${pair("Navegador/dispositivo", item.user_agent || "Não informado")}</dl></div></section>`;
            drawerController?.setState({ mode: "view", record: item });
            drawerController?.show();
        };
        // Ao fechar o drawer o Offcanvas devolveria o foco ao gatilho oculto: o foco volta ao
        // "Ver detalhes" da linha que o abriu (ou ao título da lista, se a linha saiu).
        const returnFocusFromDetail = () => {
            const origin = detailOrigin;
            detailOrigin = null;
            if (!origin || !isActive()) return;
            const element = document.activeElement;
            if (element && element !== document.body && element !== trigger && !drawer?.contains(element)) return;
            focusRow(origin);
        };
        listen(trigger, "fs:hidden", returnFocusFromDetail);
        listen($("#access-detail-close"), "click", () => drawerController?.close());
        const load = async (preserveFocus = false) => {
            if (!isActive()) return;
            const version = ++requestVersion;
            const focused = focusedRow();
            syncClearFilters();
            if (preserveFocus) { pageSummary.textContent = "Carregando acessos..."; pageSummary.focus(); }
            // Filtro ou página novos: as linhas antigas saem logo e o esqueleto ocupa o lugar.
            body.innerHTML = "";
            items = [];
            states.loading();
            summary.textContent = "";
            if (!preserveFocus) pageSummary.textContent = "";
            pagination.innerHTML = "";
            showMessage("");
            try {
                const params = new URLSearchParams({ page: String(state.page), per_page: "20", ...state.filters });
                const response = await api.request(`/backoffice/audit/access-control?${params}`, { signal: context.signal });
                if (!isCurrent(version)) return;
                items = response.data || [];
                const meta = response.meta || {};
                summary.textContent = plural(Number(meta.total || 0), "registro disponível", "registros disponíveis");
                pageSummary.textContent = items.length ? `Mostrando ${((meta.current_page - 1) * meta.per_page) + 1}–${((meta.current_page - 1) * meta.per_page) + items.length} de ${meta.total}` : "Nenhum registro encontrado.";
                body.innerHTML = items.map(row).join("");
                // O vazio explica o motivo: com filtro, revisar ou limpar; sem filtro, quando aparecem.
                const filtered = hasActiveFilters();
                const emptyTitle = $("#access-empty-title");
                const emptyText = $("#access-empty-text");
                if (emptyTitle) emptyTitle.textContent = filtered ? "Nenhum acesso encontrado nos filtros informados." : "Nenhum acesso registrado.";
                if (emptyText) emptyText.textContent = filtered ? "Revise o usuário, o status ou o período, ou limpe os filtros para ver todos os acessos." : "Logins, saídas e falhas de clientes e administradores aparecem aqui assim que acontecem.";
                states.ready(items.length === 0);
                renderPagination(meta);
                showMessage("");
                window.refreshFokusDataTables?.(root);
                // As linhas antigas saíram no início da recarga e o foco ficou sem dono; se nesse
                // meio-tempo ele foi para outro lugar (busca, drawer), fica onde está.
                const element = document.activeElement;
                if (!element || element === document.body || body.contains(element)) focusRow(focused);
            } catch (error) {
                if (!isCurrent(version) || error?.name === "AbortError") return;
                const text = error.message || "Não foi possível carregar o controle de acessos.";
                states.error(text);
                if (preserveFocus) pageSummary.textContent = "Não foi possível carregar os acessos.";
                else if (focused && (document.activeElement === document.body || !document.activeElement)) listTitle?.focus();
                showMessage(text);
            }
        };
        const onAccessPageClick = (event) => {
            const button = event.target.closest("[data-access-page]");
            if (!button || button.disabled) return;
            state.page = Number(button.dataset.accessPage);
            load(pagination.contains(document.activeElement));
        };
        const onDetailClick = (event) => {
            const button = event.target.closest("[data-access-detail]");
            if (!button) return;
            showDetail(items[Number(button.dataset.accessDetail)], { id: button.dataset.accessId });
        };
        const submit = (event) => { event.preventDefault(); state.page = 1; state.filters = Object.fromEntries([...new FormData(filters)].filter(([, value]) => value)); load(); };
        // Limpar filtros: esvazia os campos, devolve o foco à busca e recarrega a lista sem filtro.
        const clear = () => { filters.reset(); $("#access-user")?.focus(); state.page = 1; state.filters = {}; load(); };
        // Tentar novamente: recarrega a mesma página e, se deu certo, leva o foco ao título da lista.
        const retry = async () => { await load(); if (isActive() && table?.querySelector("[data-fs-datatable-error]")?.hidden) listTitle?.focus(); };
        listen(filters, "submit", submit);
        listen(pagination, "click", onAccessPageClick);
        listen(body, "click", onDetailClick);
        listen(clearButton, "click", clear);
        listen($("#access-retry"), "click", retry);
        disposers.push(() => drawerController?.dispose());
        await load();
    }
    if (mode === "activity") {
        const body = root.querySelector("#audit-events-body");
        const summary = root.querySelector("#audit-activity-summary");
        const pageSummary = root.querySelector("#audit-activity-page-summary");
        const pagination = root.querySelector("#audit-activity-pagination");
        const listTitle = root.querySelector("#audit-activity-list-title");
        const table = body.closest(".backoffice-data-table");
        const states = listStates(table);
        const state = { page: 1 };
        pageSummary.tabIndex = -1;
        pageSummary.setAttribute("aria-live", "polite");
        const renderPagination = (meta) => {
            const current = Number(meta.current_page || 1);
            const last = Math.max(1, Number(meta.last_page || 1));
            pagination.innerHTML = `${compact({ attribute: "data-audit-page", current: current, last: last })}`;
        };
        const onPageClick = (event) => {
            const button = event.target.closest("[data-audit-page]");
            if (!button || button.disabled) return;
            state.page = Number(button.dataset.auditPage);
            load(pagination.contains(document.activeElement));
        };
        const actor = (event) => event.actor_name || (event.actor_type === "system" ? "Sistema" : event.actor_type === "anonymous" ? "Não autenticado" : "Usuário não identificado");
        const load = async (preserveFocus = false) => {
            if (!isActive()) return;
            const version = ++requestVersion;
            if (preserveFocus) { pageSummary.textContent = "Carregando eventos..."; pageSummary.focus(); }
            body.innerHTML = "";
            states.loading();
            summary.textContent = "";
            if (!preserveFocus) pageSummary.textContent = "";
            pagination.innerHTML = "";
            try {
                const response = await api.request(`/backoffice/audit?page=${state.page}&per_page=20`, { signal: context.signal });
                if (!isCurrent(version)) return;
                const events = response.data || [];
                const meta = response.meta || {};
                const total = Number(meta.total || 0);
                const current = Number(meta.current_page || 1);
                const perPage = Number(meta.per_page || 20);
                summary.textContent = plural(total, "evento registrado", "eventos registrados");
                pageSummary.textContent = events.length ? `Mostrando ${((current - 1) * perPage) + 1}–${((current - 1) * perPage) + events.length} de ${total}` : "Nenhum evento recente encontrado.";
                // Coluna principal como cabeçalho da linha; o data-label vira rótulo quando a linha é cartão.
                body.innerHTML = events.map((event) => `<tr><th class="backoffice-col--primary" scope="row" data-label="Evento">${escapeHtml(eventLabel(event.action))}</th><td data-label="Responsável">${escapeHtml(actor(event))}</td><td class="backoffice-col--number" data-label="Data e hora">${escapeHtml(dateTime(event.created_at))}</td><td data-label="Origem">${escapeHtml(event.origin_context || event.origin_channel || "—")}</td></tr>`).join("");
                states.ready(events.length === 0);
                renderPagination(meta);
            } catch (error) {
                if (!isCurrent(version) || error?.name === "AbortError") return;
                if (preserveFocus) pageSummary.textContent = "Não foi possível carregar os eventos.";
                states.error(error.message || "Não foi possível carregar os eventos.");
            }
        };
        // Tentar novamente: recarrega a mesma página e, se deu certo, leva o foco ao título da lista.
        const retry = async () => { await load(); if (isActive() && table?.querySelector("[data-fs-datatable-error]")?.hidden) listTitle?.focus(); };
        listen(pagination, "click", onPageClick);
        listen(root.querySelector("#audit-activity-retry"), "click", retry);
        await load();
    }
    if (mode === "events") {
        const body = root.querySelector("#system-events-body");
        const summary = root.querySelector("#system-events-summary");
        const pageSummary = root.querySelector("#system-events-page-summary");
        const pagination = root.querySelector("#system-events-pagination");
        const filters = root.querySelector("#system-events-filters");
        const message = root.querySelector("#system-events-message");
        const clearButton = root.querySelector("#system-events-clear");
        const listTitle = root.querySelector("#system-events-list-title");
        const table = body.closest(".backoffice-data-table");
        const states = listStates(table);
        const drawer = $("#system-event-detail");
        const trigger = $("#system-event-detail-trigger");
        const drawerController = trigger && drawer ? createRecordsDrawer({ trigger, drawer }) : null;
        // Filtros na memória da página, como no Controle de acessos: só valem ao clicar em Filtrar.
        const state = { page: 1, filters: {} };
        let items = [];
        pageSummary.tabIndex = -1;
        pageSummary.setAttribute("aria-live", "polite");
        const showMessage = (text, tone = "danger") => { message.textContent = text || ""; message.dataset.tone = tone; message.hidden = !text; };
        const hasActiveFilters = () => Object.keys(state.filters).length > 0;
        const syncClearFilters = () => { if (clearButton) clearButton.hidden = !hasActiveFilters(); };
        const renderPagination = (meta = {}) => {
            const current = Math.max(1, Number(meta.current_page || 1));
            const last = Math.max(1, Number(meta.last_page || 1));
            pagination.innerHTML = `${compact({ attribute: "data-system-events-page", current: current, last: last })}`;
        };
        // Foco depois de redesenhar a lista: volta ao "Ver detalhes" do mesmo evento; se ele saiu
        // da lista, ao título da lista. Só age quando o foco estava na lista.
        const focusedRow = () => {
            const element = document.activeElement;
            if (!element || !body.contains(element)) return null;
            const button = element.closest("tr")?.querySelector("[data-system-event-detail]");
            return button ? { id: button.dataset.systemEventId } : { id: null };
        };
        const focusRow = (target) => {
            if (!target || !isActive()) return;
            const next = target.id === null ? null : body.querySelector(`[data-system-event-id="${CSS.escape(String(target.id))}"]`);
            (next || listTitle)?.focus();
        };
        const row = (item, index) => {
            const label = systemEventLabel(item.action);
            const origin = SYSTEM_ORIGINS[item.actor_type]?.label || "origem não identificada";
            // Coluna principal como cabeçalho da linha; o data-label vira rótulo quando a linha é cartão.
            return `<tr>
                <th class="backoffice-col--primary" scope="row" data-label="Evento"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(item.company_name || item.entity_type || "Sem registro associado")}</small></th>
                <td class="backoffice-col--status" data-label="Origem">${originBadge(item.actor_type)}</td>
                <td data-label="Contexto">${escapeHtml(channelLabel(item.origin_channel))}</td>
                <td class="backoffice-col--number" data-label="Data e hora">${escapeHtml(dateTime(item.created_at))}</td>
                <td class="backoffice-col--action" data-label="Ações"><button class="fs-btn fs-btn-icon fs-btn-icon-plain fs-table-action backoffice-row-action" type="button" data-system-event-detail="${index}" data-system-event-id="${escapeHtml(String(item.id ?? `linha-${index}`))}" aria-label="${escapeHtml(`Ver detalhes do evento ${label} (${origin}, ${dateTime(item.created_at)})`)}" title="Ver detalhes do evento"><img src="${EVENT_DETAIL_ICON}" alt="" /></button></td>
            </tr>`;
        };
        let detailOrigin = null;
        const pair = (label, value, mono = false) => `<div><dt>${label}</dt><dd${mono ? ' class="backoffice-mono"' : ""}>${escapeHtml(value)}</dd></div>`;
        const showDetail = (item, origin) => {
            if (!item) return;
            detailOrigin = origin;
            $("#system-event-detail-description").textContent = `${systemEventLabel(item.action)} · ${dateTime(item.created_at)}`;
            const entity = [item.entity_type, item.entity_id].filter(Boolean).join(" · ");
            $("#system-event-detail-body").innerHTML = `<section class="fs-card"><div class="fs-card-header"><h3 class="fs-card-title">Evento</h3></div><div class="fs-card-body"><dl class="fs-detail-list">${pair("Evento", systemEventLabel(item.action))}${pair("Código da ação", item.action || "Não informado", true)}<div><dt>Origem</dt><dd>${originBadge(item.actor_type)}</dd></div>${pair("Data e hora", dateTime(item.created_at), true)}${pair("Motivo", item.reason || "Não informado")}</dl></div></section><section class="fs-card"><div class="fs-card-header"><h3 class="fs-card-title">Registro e contexto</h3></div><div class="fs-card-body"><dl class="fs-detail-list">${pair("Empresa", item.company_name || "Não se aplica")}${pair("Registro", entity || "Não se aplica", Boolean(entity))}${pair("Canal", channelLabel(item.origin_channel))}${pair("Contexto", item.origin_context || "Não informado", Boolean(item.origin_context))}${pair("Correlação", item.correlation_id || "Não informada", Boolean(item.correlation_id))}</dl></div></section>`;
            drawerController?.setState({ mode: "view", record: item });
            drawerController?.show();
        };
        // Ao fechar o drawer o Offcanvas devolveria o foco ao gatilho oculto: o foco volta ao
        // "Ver detalhes" da linha que o abriu (ou ao título da lista, se a linha saiu).
        const returnFocusFromDetail = () => {
            const origin = detailOrigin;
            detailOrigin = null;
            if (!origin || !isActive()) return;
            const element = document.activeElement;
            if (element && element !== document.body && element !== trigger && !drawer?.contains(element)) return;
            focusRow(origin);
        };
        listen(trigger, "fs:hidden", returnFocusFromDetail);
        listen($("#system-event-detail-close"), "click", () => drawerController?.close());
        const load = async (preserveFocus = false) => {
            if (!isActive()) return;
            const version = ++requestVersion;
            const focused = focusedRow();
            syncClearFilters();
            if (preserveFocus) { pageSummary.textContent = "Carregando eventos do sistema..."; pageSummary.focus(); }
            // Filtro ou página novos: as linhas antigas saem logo e o esqueleto ocupa o lugar.
            body.innerHTML = "";
            items = [];
            states.loading();
            summary.textContent = "";
            if (!preserveFocus) pageSummary.textContent = "";
            pagination.innerHTML = "";
            showMessage("");
            try {
                const params = new URLSearchParams({ page: String(state.page), per_page: "20", ...state.filters });
                const response = await api.request(`/backoffice/audit/system-events?${params}`, { signal: context.signal });
                if (!isCurrent(version)) return;
                items = response.data || [];
                const meta = response.meta || {};
                const total = Number(meta.total || 0);
                const current = Number(meta.current_page || 1);
                const perPage = Number(meta.per_page || 20);
                summary.textContent = plural(total, "evento registrado", "eventos registrados");
                pageSummary.textContent = items.length ? `Mostrando ${((current - 1) * perPage) + 1}–${((current - 1) * perPage) + items.length} de ${total}` : "Nenhum evento encontrado.";
                body.innerHTML = items.map(row).join("");
                // O vazio explica o motivo: com filtro, revisar ou limpar; sem filtro, quando aparecem.
                const filtered = hasActiveFilters();
                const emptyTitle = $("#system-events-empty-title");
                const emptyText = $("#system-events-empty-text");
                if (emptyTitle) emptyTitle.textContent = filtered ? "Nenhum evento encontrado nos filtros informados." : "Nenhum evento do sistema registrado.";
                if (emptyText) emptyText.textContent = filtered ? "Revise a origem, a ação ou o período, ou limpe os filtros para ver todos os eventos." : "Os eventos das rotinas internas e do gateway aparecem aqui assim que acontecem.";
                states.ready(items.length === 0);
                renderPagination(meta);
                // As linhas antigas saíram no início da recarga; se nesse meio-tempo o foco foi
                // para outro lugar (filtros, drawer), fica onde está.
                const element = document.activeElement;
                if (!element || element === document.body || body.contains(element)) focusRow(focused);
            } catch (error) {
                if (!isCurrent(version) || error?.name === "AbortError") return;
                const text = error.message || "Não foi possível carregar os eventos do sistema.";
                states.error(text);
                if (preserveFocus) pageSummary.textContent = "Não foi possível carregar os eventos do sistema.";
                else if (focused && (document.activeElement === document.body || !document.activeElement)) listTitle?.focus();
                showMessage(text);
            }
        };
        const onPageClick = (event) => {
            const button = event.target.closest("[data-system-events-page]");
            if (!button || button.disabled) return;
            state.page = Number(button.dataset.systemEventsPage);
            load(pagination.contains(document.activeElement));
        };
        const onDetailClick = (event) => {
            const button = event.target.closest("[data-system-event-detail]");
            if (!button) return;
            showDetail(items[Number(button.dataset.systemEventDetail)], { id: button.dataset.systemEventId });
        };
        const submit = (event) => {
            event.preventDefault();
            state.page = 1;
            state.filters = Object.fromEntries([...new FormData(filters)].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value));
            load();
        };
        // Limpar filtros: esvazia os campos, devolve o foco ao primeiro filtro e recarrega sem filtro.
        const clear = () => { filters.reset(); $("#system-events-actor")?.focus(); state.page = 1; state.filters = {}; load(); };
        // Tentar novamente: recarrega a mesma página e, se deu certo, leva o foco ao título da lista.
        const retry = async () => { await load(); if (isActive() && table?.querySelector("[data-fs-datatable-error]")?.hidden) listTitle?.focus(); };
        listen(filters, "submit", submit);
        listen(pagination, "click", onPageClick);
        listen(body, "click", onDetailClick);
        listen(clearButton, "click", clear);
        listen($("#system-events-retry"), "click", retry);
        disposers.push(() => drawerController?.dispose());
        await load();
    }
    if (mode === "overview") {
        const section = root.querySelector("#audit-shortcuts");
        const errorBox = root.querySelector("#audit-summary-error");
        const retryButton = root.querySelector("#audit-summary-retry");
        const title = root.querySelector("#audit-overview-central-title");
        const metrics = [...root.querySelectorAll("[data-audit-metric]")];
        // Cartão de página que o perfil não pode abrir não aparece, com a mesma regra do menu.
        const registry = window.BackofficePageRegistry || {};
        root.querySelectorAll("[data-audit-card]").forEach((card) => {
            const page = registry[card.dataset.auditCard];
            if (page && typeof context.router?.canAccess === "function") card.hidden = !context.router.canAccess(page);
        });
        // Número em JetBrains Mono, no formato pt-BR; null (o perfil não pode ver) não mostra
        // número nem zero; erro mostra um traço com "indisponível" para o leitor de tela.
        const renderMetric = (element, status, value) => {
            element.dataset.state = status;
            if (status === "loading") {
                element.hidden = false;
                element.innerHTML = '<span class="backoffice-skeleton backoffice-audit-card__skeleton" aria-hidden="true"></span>';
                return;
            }
            if (status === "error") {
                element.hidden = false;
                element.innerHTML = '<span class="backoffice-audit-card__value" aria-hidden="true">—</span><span class="fs-u-visually-hidden">indisponível</span>';
                return;
            }
            if (value === null || value === undefined || !Number.isFinite(Number(value))) {
                element.hidden = true;
                element.innerHTML = "";
                return;
            }
            const total = Number(value);
            element.hidden = false;
            element.innerHTML = `<span class="backoffice-audit-card__value">${escapeHtml(total.toLocaleString("pt-BR"))}</span> <span class="backoffice-audit-card__unit">${escapeHtml(total === 1 ? element.dataset.one : element.dataset.many)}</span>`;
        };
        const loadSummary = async () => {
            if (!isActive()) return false;
            const version = ++requestVersion;
            section?.setAttribute("aria-busy", "true");
            if (errorBox) errorBox.hidden = true;
            metrics.forEach((element) => renderMetric(element, "loading"));
            try {
                const response = await api.request("/backoffice/audit/summary", { signal: context.signal });
                if (!isCurrent(version)) return false;
                const data = response?.data || {};
                metrics.forEach((element) => renderMetric(element, "ready", data[element.dataset.auditMetric]));
                section?.setAttribute("aria-busy", "false");
                return true;
            } catch (error) {
                if (!isCurrent(version) || error?.name === "AbortError") return false;
                // Os cartões continuam funcionando como links; só os números ficam indisponíveis.
                metrics.forEach((element) => renderMetric(element, "error"));
                section?.setAttribute("aria-busy", "false");
                if (errorBox) errorBox.hidden = false;
                return false;
            }
        };
        // Tentar novamente: recarrega os números e, se deu certo, leva o foco ao título da central.
        listen(retryButton, "click", async () => { if (await loadSummary() && isActive()) title?.focus(); });
        // Sem await: os cartões são links e funcionam enquanto os números carregam.
        loadSummary();
    }
    return () => disposers.forEach((dispose) => dispose());
}
