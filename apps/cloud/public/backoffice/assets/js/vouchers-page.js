import { createRecordsDrawer } from "./records-drawer.js";
import { compact } from "./backoffice-pagination.js";

const PAGE_SIZE = 15;
const ICONS_PATH = "/backoffice/assets/icons/";
const ICONS = {
    view: "Folder-File--Streamline-Ultimate.png",
    edit: "Common-File-Edit--Streamline-Ultimate.png",
    pause: "Common-File-Subtract--Streamline-Ultimate.png",
    reactivate: "Common-File-Quill--Streamline-Ultimate.png",
    archive: "Tags-Minus--Streamline-Ultimate.png",
    delete: "Tags-Remove--Streamline-Ultimate.png",
};

const BENEFITS = {
    trial_free: "Assinatura gratuita",
    percentage: "Desconto percentual",
    fixed: "Desconto em valor fixo",
    commercial_credit: "Crédito na primeira cobrança",
};

const STATUS = {
    ativa: ["Ativa", "success"],
    suspensa: ["Suspensa", "warning"],
    expirada: ["Expirada", "secondary"],
    encerrada: ["Encerrada", "danger"],
};

const RESERVATION_STATUS = {
    pending: "Pendente",
    confirmed: "Confirmada",
    released: "Liberada",
    expired: "Expirada",
};

const DURATION = { d7: "7 dias", m1: "1 mês", m3: "3 meses", m6: "6 meses", a1: "1 ano" };

// Lote de códigos individuais (REI-798).
const BATCH_STATUS = {
    aguardando_confirmacao: ["Aguardando confirmação", "warning"],
    ativo: ["Ativo", "success"],
    revogado: ["Revogado", "danger"],
    descartado: ["Descartado", "secondary"],
};
const CODE_SITUATION = {
    "disponível": ["Disponível", "success"],
    reservado: ["Reservado", "warning"],
    resgatado: ["Resgatado", "info"],
    revogado: ["Revogado", "danger"],
};
// Frase única sobre pagamentos em andamento: pausar, arquivar e revogar usam o mesmo texto.
const PAYMENTS_IN_PROGRESS = "Pagamentos já iniciados com este voucher podem ser concluídos em até 30 minutos.";
const LEAVE_BATCH_MESSAGE = "Os códigos ainda não foram confirmados como salvos. Sair mesmo assim? O lote ficará inativo até ser descartado.";
const CODE_NOT_FOUND = "Código não encontrado neste voucher.";
const MAX_BATCH_QUANTITY = 1000;

const batchTotals = (batches) => (batches || []).reduce((totals, batch) => {
    const counts = batch.counts || {};
    if (batch.status !== "descartado") totals.codes += Number(batch.quantity || 0);
    totals.redeemed += Number(counts.resgatado || 0);
    if (batch.status === "ativo") {
        totals.available += Number(counts.disponivel || 0);
        totals.inPayment += Number(counts.reservado || 0);
        totals.active += 1;
    }
    if (batch.status === "aguardando_confirmacao") totals.pending += 1;
    return totals;
}, { codes: 0, redeemed: 0, available: 0, inPayment: 0, active: 0, pending: 0 });

const pauseImpact = (totals) => `Novos resgates ficarão bloqueados. Os ${totals.available} códigos ainda não usados deixarão de ser aceitos em novos checkouts. ${PAYMENTS_IN_PROGRESS} Os ${totals.redeemed} resgates confirmados não são afetados.`;

// O FokusApi devolve só JSON; o arquivo do lote e o relatório precisam dos bytes e dos cabeçalhos.
let fileCsrfToken = null;
const fileCsrf = async (refresh) => {
    if (fileCsrfToken && !refresh) return fileCsrfToken;
    const response = await fetch("/api/csrf-token", { credentials: "same-origin", cache: "no-store" });
    fileCsrfToken = (await response.json()).token;
    return fileCsrfToken;
};
const requestFile = async (path, { method = "GET", body, signal } = {}) => {
    const send = async (refresh) => {
        const headers = { Accept: "text/csv, application/json" };
        if (method !== "GET") {
            headers["X-CSRF-TOKEN"] = await fileCsrf(refresh);
            headers["Content-Type"] = "application/json";
        }
        return fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin", cache: "no-store", signal });
    };
    let response = await send(false);
    // 419: o token da sessão mudou e o servidor recusou antes de agir; uma nova tentativa é segura.
    if (response.status === 419 && method !== "GET") response = await send(true);
    if (!response.ok) {
        let payload = null;
        try { payload = await response.json(); } catch { payload = null; }
        const validation = payload?.errors ? Object.values(payload.errors).flat().find(Boolean) : null;
        const error = new Error(validation || payload?.message || `Não foi possível concluir a solicitação (HTTP ${response.status}).`);
        error.status = response.status;
        error.errors = payload?.errors || {};
        error.payload = payload;
        throw error;
    }
    return { bytes: new Uint8Array(await response.arrayBuffer()), headers: response.headers };
};
const fileName = (headers, fallback) => /filename="([^"]+)"/.exec(headers.get("Content-Disposition") || "")?.[1] || fallback;
// O link nasce dentro do drawer: um clique fora dele fecharia o painel.
const clickDownload = (url, name, container) => {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.hidden = true;
    (container || document.body).append(link);
    link.click();
    link.remove();
};

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
}[character]));

// Situação com tom da Página de lista (backoffice-status + data-tone); o texto continua sendo o rótulo.
const toneBadge = (label, tone) => `<span class="fs-badge fs-badge-soft-${tone} backoffice-status" data-tone="${tone}">${escapeHtml(label)}</span>`;

const money = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const date = (value, withTime = false) => {
    if (!value) return "—";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "—";
    return parsed.toLocaleString("pt-BR", withTime ? { dateStyle: "short", timeStyle: "short" } : { dateStyle: "short" });
};

const parseMoney = (value) => window.FokusCurrency?.parse(value) ?? null;
const formatMoneyInput = (value) => window.FokusCurrency?.format(value) ?? "";

const snapshotObject = (value) => {
    if (!value) return {};
    if (typeof value === "object") return value;
    try { return JSON.parse(value); } catch { return {}; }
};

let voucherMutation = null;
const voucherMutationListeners = new Set();
const notifyVoucherMutation = () => voucherMutationListeners.forEach((listener) => listener());
const uncertainVoucherResult = (error) => !error.status || error.status === 408 || error.status >= 500;

export async function mount(root, context = {}) {
    const $ = (selector) => root.querySelector(selector) || document.querySelector(selector);
    const api = context.api || window.FokusApi;
    const permissions = context.permissions || new Set();
    const canPublish = permissions.has?.("platform.catalog.publish") ?? false;
    // Pausar, reativar, arquivar e excluir voucher cabem só ao superadministrador (REI-794).
    const canChangeVoucherStatus = (context.admin || window.__backofficeAdmin)?.role === "superadministrador";
    const form = $("#voucher-form");
    const list = $("#voucher-list");
    const pagination = $("#voucher-pagination");
    const table = $(".fs-datatable");
    const createTrigger = $("#voucher-create");
    const drawerElement = $("#voucher-drawer");
    const drawer = createRecordsDrawer({ trigger: createTrigger, drawer: drawerElement });
    const actionTrigger = $("#voucher-action-trigger");
    // O diálogo de ação também abre de dentro do drawer, que vive no body: fica no body para ficar acima dele.
    const actionDialog = $("#voucher-action-dialog");
    if (actionDialog && actionDialog.parentElement !== document.body) document.body.append(actionDialog);
    const actionModal = window.FokusStyles?.Modal?.getOrCreateInstance(actionTrigger);
    const pageSignal = context.signal;
    let disposed = false;
    const live = () => !disposed && !pageSignal?.aborted && root.isConnected;
    const state = {
        vouchers: [],
        meta: { total: 0, last_page: 1 },
        requestId: 0,
        products: [],
        page: 1,
        mode: null,
        currentVoucher: null,
        detailController: null,
        lastTrigger: null,
        pendingAction: null,
        actionTrigger: null,
        codeCustom: false,
        batches: [],
        batchController: null,
        // Arquivo do lote recém-gerado: só em memória, enquanto o painel estiver aberto.
        generated: null,
    };
    const listen = (target, event, handler) => target?.addEventListener(event, handler, pageSignal ? { signal: pageSignal } : undefined);
    const permissionLabel = (voucher) => Number(voucher.redemptions_count || 0) === 0;

    const message = $("#voucher-message");
    const showMessage = (text, tone = "danger") => {
        message.textContent = text || "";
        message.dataset.tone = tone;
        message.hidden = !text;
    };

    // Filtros ficam em memória, como antes da migração: a página não os lê nem grava na URL.
    const FILTER_FIELDS = ["#voucher-search", "#voucher-product-filter", "#voucher-type-filter", "#voucher-status-filter"];
    const hasActiveFilters = () => FILTER_FIELDS.some((selector) => $(selector).value.trim() !== "");
    // "Limpar filtros" só aparece com algum filtro preenchido.
    const syncClearFilters = () => { $("#voucher-filter-clear").hidden = !hasActiveFilters(); };

    const currentStatus = (voucher) => voucher.computed_status || voucher.status || "";
    const statusBadge = (value) => {
        const [label, tone] = STATUS[value] || [String(value || "Não informado"), "secondary"];
        return toneBadge(label, tone);
    };

    const benefitLabel = (voucher) => {
        const type = voucher.discount_type;
        if (type === "trial_free") return `${BENEFITS[type]} · 100%`;
        if (type === "percentage") return `${BENEFITS[type]} · ${Number(voucher.discount_value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
        if (type === "commercial_credit") return `${BENEFITS[type]} · ${money(voucher.discount_value)}`;
        if (type === "fixed") return `${BENEFITS[type]} · ${money(voucher.discount_value)}`;
        return "—";
    };

    // Botão de ícone de 32px da Página de lista: o nome acessível diz a ação e o voucher; a dica mostra só a ação.
    const voucherName = (voucher) => voucher.name || voucher.code || "sem nome";
    const actionButton = (type, voucher, label) => `<button class="fs-btn fs-btn-icon fs-btn-icon-plain fs-table-action backoffice-row-action" type="button" data-voucher-action="${type}" data-voucher-id="${escapeHtml(voucher.id)}" aria-label="${escapeHtml(`${label} ${voucherName(voucher)}`)}" title="${escapeHtml(label)}"><img src="${ICONS_PATH}${ICONS[type]}" alt="" /></button>`;

    const actionsFor = (voucher) => {
        const status = currentStatus(voucher);
        const redemptions = Number(voucher.redemptions_count || 0);
        const actions = [actionButton("view", voucher, "Ver detalhes do voucher")];
        if (permissionLabel(voucher) && voucher.status !== "encerrada") actions.push(actionButton("edit", voucher, "Editar voucher"));
        if (canChangeVoucherStatus && status === "ativa") actions.push(actionButton("pause", voucher, "Pausar voucher"));
        if (canChangeVoucherStatus && status === "suspensa") actions.push(actionButton("reactivate", voucher, "Reativar voucher"));
        if (canChangeVoucherStatus && canPublish && voucher.status !== "encerrada") {
            actions.push(actionButton("archive", voucher, "Arquivar voucher"));
            if (redemptions === 0) actions.push(actionButton("delete", voucher, "Excluir voucher"));
        }
        return actions.join("");
    };

    const isBatch = (voucher) => voucher?.code_mode === "batch";
    // Na linha, o tamanho do lote é texto de apoio; só o lote pendente é situação, com tom.
    const batchBadges = (voucher) => {
        const pending = Number(voucher.pending_batch_count || 0) > 0
            ? `<span class="backoffice-vouchers-row-flag">${toneBadge("Aguardando confirmação", "warning")}</span>`
            : "";
        return `<small>Lote · ${Number(voucher.batch_code_count || 0)} códigos</small>${pending}`;
    };

    const renderPagination = (currentPage, totalPages) => {
        pagination.innerHTML = `${compact({ attribute: "data-voucher-page", current: currentPage, last: totalPages })}`;
    };

    const render = () => {
        const totalPages = state.meta.last_page;
        const rows = state.vouchers;
        list.innerHTML = rows.length ? rows.map((voucher) => {
            const product = voucher.product_name || "Produto não informado";
            const plan = voucher.plan_name || "Todos os planos";
            const usage = isBatch(voucher)
                ? `${Number(voucher.redemptions_count || 0)} / ${Number(voucher.batch_code_count || 0)}`
                : voucher.redemption_limit
                    ? `${Number(voucher.redemptions_count || 0)} / ${Number(voucher.redemption_limit)}`
                    : `${Number(voucher.redemptions_count || 0)} / Sem limite`;
            const codeLine = isBatch(voucher)
                ? batchBadges(voucher)
                : `<small>${escapeHtml(voucher.code || "—")}</small>`;
            // Coluna principal como cabeçalho da linha (th[scope=row]); cada célula leva o
            // data-label que vira rótulo quando a linha é cartão (painel abaixo de 720px).
            return `<tr>
                <th class="backoffice-col--primary" scope="row" data-label="Voucher"><strong>${escapeHtml(voucher.name || "Voucher")}</strong>${codeLine}</th>
                <td data-label="Produto e plano"><strong>${escapeHtml(product)}</strong><small>${escapeHtml(plan)}</small></td>
                <td data-label="Benefício">${escapeHtml(benefitLabel(voucher))}${voucher.benefit_duration ? `<small>${escapeHtml(DURATION[voucher.benefit_duration] || voucher.benefit_duration)}</small>` : ""}</td>
                <td class="backoffice-col--number" data-label="Utilização">${escapeHtml(usage)}</td>
                <td class="backoffice-col--number" data-label="Validade">${escapeHtml(date(voucher.starts_at))}<small>até ${escapeHtml(date(voucher.ends_at))}</small></td>
                <td class="backoffice-col--status" data-label="Status">${statusBadge(currentStatus(voucher))}</td>
                <td class="backoffice-col--actions" data-label="Ações"><div class="backoffice-row-actions">${actionsFor(voucher)}</div></td>
            </tr>`;
        }).join("") : "";
        const total = Number(state.meta.total) || 0;
        $("#voucher-table-summary").textContent = `${total.toLocaleString("pt-BR")} ${total === 1 ? "voucher encontrado" : "vouchers encontrados"}`;
        $("#voucher-table-footer-summary").textContent = `Mostrando página ${state.page} de ${totalPages} com ${rows.length} registros.`;
        renderPagination(state.page, totalPages);
        // O vazio explica o motivo: com filtro, revisar ou limpar; sem filtro, cadastrar o primeiro voucher.
        const filtered = hasActiveFilters();
        $("#voucher-empty-title").textContent = filtered ? "Nenhum voucher encontrado com os filtros informados." : "Nenhum voucher cadastrado.";
        $("#voucher-empty-text").textContent = filtered
            ? "Revise a busca, o produto, o benefício ou o status, ou limpe os filtros para ver todos os vouchers."
            : "Use Novo voucher para cadastrar a primeira campanha.";
        table.setAttribute("aria-busy", "false");
        $("[data-fs-datatable-loading]").hidden = true;
        $("[data-fs-datatable-empty]").hidden = rows.length > 0;
        $("[data-fs-datatable-error]").hidden = true;
        window.refreshFokusDataTables?.(root);
    };

    const displayStatus = (voucher) => {
        const [label] = STATUS[currentStatus(voucher)] || [currentStatus(voucher) || "Não informado"];
        return label;
    };

    const setDl = (selector, pairs) => {
        $(selector).innerHTML = pairs.map(([label, value]) => `<div><dt class="fs-form-label">${escapeHtml(label)}</dt><dd>${value}</dd></div>`).join("");
    };

    const textValue = (value) => escapeHtml(value || "—");

    const reservationBadge = (reservation) => {
        const status = reservation.status || "";
        const tone = { pending: "warning", confirmed: "success", released: "secondary", expired: "secondary" }[status] || "secondary";
        return toneBadge(RESERVATION_STATUS[status] || status || "Não informado", tone);
    };

    const redemptionCard = (redemption) => {
        const snapshot = snapshotObject(redemption.snapshot);
        const company = snapshot.company_id || redemption.company_id;
        const plan = snapshot.plan_name || snapshot.plan_code || "—";
        const benefitStart = redemption.benefit_starts_at || snapshot.benefit_starts_at;
        const benefitEnd = redemption.benefit_ends_at || snapshot.benefit_ends_at;
        return `<article class="fs-card fs-card-sm"><div class="fs-card-body fs-u-d-flex fs-u-flex-column fs-u-gap-2"><dl class="fs-detail-list">
            <div><dt class="fs-form-label">Empresa</dt><dd>${textValue(company)}</dd></div>
            <div><dt class="fs-form-label">Plano contratado</dt><dd>${textValue(plan)}</dd></div>
            <div><dt class="fs-form-label">Assinatura</dt><dd>${textValue(redemption.subscription_id)}</dd></div>
            <div><dt class="fs-form-label">Desconto confirmado</dt><dd>${escapeHtml(money(redemption.discount_amount ?? snapshot.discount_amount))}</dd></div>
            <div><dt class="fs-form-label">Período do benefício</dt><dd>${escapeHtml(date(benefitStart))} até ${escapeHtml(date(benefitEnd))}</dd></div>
            <div><dt class="fs-form-label">Confirmado em</dt><dd>${escapeHtml(date(redemption.created_at || benefitStart, true))}</dd></div>
        </dl></div></article>`;
    };

    const reservationCard = (reservation) => {
        const snapshot = snapshotObject(reservation.snapshot);
        return `<article class="fs-card fs-card-sm"><div class="fs-card-body fs-u-d-flex fs-u-flex-column fs-u-gap-2"><dl class="fs-detail-list">
            <div><dt class="fs-form-label">Estado</dt><dd>${reservationBadge(reservation)}</dd></div>
            <div><dt class="fs-form-label">Empresa</dt><dd>${textValue(reservation.company_id || snapshot.company_id)}</dd></div>
            <div><dt class="fs-form-label">Assinatura</dt><dd>${textValue(reservation.subscription_id || snapshot.subscription_id)}</dd></div>
            <div><dt class="fs-form-label">Criada em</dt><dd>${escapeHtml(date(reservation.reserved_at || reservation.created_at, true))}</dd></div>
            <div><dt class="fs-form-label">Expira em</dt><dd>${escapeHtml(date(reservation.expires_at, true))}</dd></div>
            <div><dt class="fs-form-label">Atualizada em</dt><dd>${escapeHtml(date(reservation.confirmed_at || reservation.released_at || reservation.updated_at, true))}</dd></div>
        </dl></div></article>`;
    };

    const renderDetails = (response) => {
        const voucher = response.voucher || response;
        const redemptions = response.redemptions || [];
        const reservations = response.reservations || [];
        state.currentVoucher = voucher;
        $("#voucher-drawer-title").textContent = "Detalhes do voucher";
        $("#voucher-detail-loading").hidden = true;
        $("#voucher-detail-error").hidden = true;
        $("#voucher-detail-sections").hidden = false;
        $("#voucher-view-footer").hidden = false;
        const productLabel = voucher.product_name || state.products.find((product) => product.id === voucher.product_id)?.name || "—";
        const planLabel = voucher.plan_name || "Todos os planos";
        const activeReservations = reservations.filter((reservation) => reservation.status === "pending").length;
        const usageLimit = isBatch(voucher)
            ? `${redemptions.length}, um por código do lote`
            : voucher.redemption_limit ? `${redemptions.length} de ${voucher.redemption_limit}` : `${redemptions.length} de ilimitados`;
        setDl("#voucher-detail-commercial", [
            ["Código", isBatch(voucher) ? "Lote de códigos individuais" : `<span class="fs-u-text-uppercase">${textValue(voucher.code)}</span>`],
            ["Campanha", textValue(voucher.name)],
            ["Produto", textValue(productLabel)],
            ["Plano aplicável", textValue(planLabel)],
            ["Tipo de benefício", textValue(BENEFITS[voucher.discount_type] || voucher.discount_type)],
            ["Valor do benefício", textValue(benefitLabel(voucher))],
            ["Valor-base registrado", escapeHtml(voucher.base_amount === null ? "Todos os planos" : money(voucher.base_amount))],
            ["Duração", textValue(DURATION[voucher.benefit_duration] || voucher.benefit_duration)],
            ["Validade", `${escapeHtml(date(voucher.starts_at))} até ${escapeHtml(date(voucher.ends_at))}`],
            ["Status", statusBadge(voucher.computed_status || currentStatus(voucher))],
            ["Origem", textValue(voucher.origin)],
            ["Observações internas", textValue(voucher.notes)],
        ]);
        setDl("#voucher-detail-usage", [
            ["Resgates confirmados", escapeHtml(usageLimit)],
            ["Limite por empresa", textValue(voucher.redemption_limit_per_company || "Sem limite")],
            ["Reservas de checkout", escapeHtml(String(activeReservations))],
            ["Criado em", escapeHtml(date(voucher.created_at, true))],
            ["Atualizado em", escapeHtml(date(voucher.updated_at, true))],
        ]);
        $("#voucher-detail-redemptions").innerHTML = redemptions.length ? redemptions.map(redemptionCard).join("") : '<p class="fs-u-m-0 fs-u-color-secondary">Nenhum resgate confirmado.</p>';
        $("#voucher-detail-reservations").innerHTML = reservations.length ? reservations.map(reservationCard).join("") : '<p class="fs-u-m-0 fs-u-color-secondary">Nenhuma reserva de checkout registrada.</p>';
        const editable = canPublish || permissions.has?.("platform.vouchers.manage");
        // Com o arquivo do lote aberto, a edição esconderia o painel e os códigos em memória.
        const editBlocked = !editable || Number(redemptions.length) > 0 || voucher.status === "encerrada" || Boolean(state.generated);
        $("#voucher-view-edit").hidden = editBlocked;
        $("#voucher-view-edit").disabled = Boolean(voucherMutation) || editBlocked;
        $("#voucher-drawer-content")?.setAttribute("aria-busy", "false");
    };

    const batchCard = (batch, voucher) => {
        const id = String(batch.id);
        const counts = batch.counts || {};
        const [label, tone] = BATCH_STATUS[batch.status] || [String(batch.status || "Não informado"), "secondary"];
        const inPanel = state.generated?.batchId === id;
        const pending = batch.status === "aguardando_confirmacao";
        const open = voucher.status !== "encerrada";
        const origin = `Gerado por ${batch.generated_by_name || "administrador não identificado"} em ${date(batch.created_at, true)} · arquivo emitido uma única vez · impressão do arquivo ${String(batch.file_sha256 || "").slice(0, 8)}`;
        const button = (action, text, tone = "outline-primary") => `<button class="fs-btn fs-btn-${tone}" type="button" data-batch-action="${action}" data-batch-id="${escapeHtml(id)}">${text}</button>`;
        const actions = [];
        if (pending) {
            if (canChangeVoucherStatus && !inPanel) actions.push(button("discard", "Descartar lote", "outline-danger"));
        } else {
            actions.push(button("report", "Relatório de situação"));
            if (canChangeVoucherStatus && open && batch.status === "ativo") actions.push(button("revoke", "Revogar códigos disponíveis", "outline-danger"));
        }
        const stateText = pending
            ? (inPanel
                ? "Baixe o arquivo e confirme que ele foi salvo para ativar o lote."
                : "O arquivo deste lote não foi confirmado como salvo. Nenhum código dele vale: descarte o lote e gere outro.")
            : `${Number(counts.resgatado || 0)} resgatados · ${Number(counts.disponivel || 0)} disponíveis · ${Number(counts.reservado || 0)} em pagamento · ${Number(counts.revogado || 0)} revogados`;
        const revokeCode = canChangeVoucherStatus && open && batch.status === "ativo"
            ? `<form class="fs-form backoffice-vouchers-inline-form" data-batch-revoke-code="${escapeHtml(id)}" novalidate><label class="fs-form-label" for="voucher-revoke-serial-${escapeHtml(id)}"><span>Nº do código</span><input class="fs-form-control" id="voucher-revoke-serial-${escapeHtml(id)}" name="serial" type="number" min="1" max="${Number(batch.quantity || MAX_BATCH_QUANTITY)}" step="1" inputmode="numeric" required /></label><button class="fs-btn fs-btn-outline-danger" type="submit">Revogar código</button></form>`
            : "";
        return `<article class="fs-card fs-card-sm" data-batch-card="${escapeHtml(id)}" aria-label="Lote de ${Number(batch.quantity || 0)} códigos"><div class="fs-card-body fs-u-d-flex fs-u-flex-column fs-u-gap-2">
            <div class="fs-u-d-flex fs-u-flex-wrap fs-u-align-items-center fs-u-gap-2"><strong>${Number(batch.quantity || 0)} códigos</strong>${toneBadge(label, tone)}</div>
            <p class="fs-u-m-0 fs-u-fs-sm fs-u-color-secondary" data-batch-origin>${escapeHtml(origin)}</p>
            <p class="fs-u-m-0 fs-u-fs-sm" data-batch-state>${escapeHtml(stateText)}</p>
            ${actions.length ? `<div class="fs-u-d-flex fs-u-flex-wrap fs-u-gap-2">${actions.join("")}</div>` : ""}
            ${revokeCode}
        </div></article>`;
    };

    const renderBatches = (voucher) => {
        const totals = batchTotals(state.batches);
        $("#voucher-batch-summary").textContent = `Lote · ${totals.codes} códigos · ${totals.redeemed} resgatados · ${totals.available} disponíveis`;
        const visible = state.batches.filter((batch) => batch.status !== "descartado");
        $("#voucher-batch-list").innerHTML = visible.length
            ? visible.map((batch) => batchCard(batch, voucher)).join("")
            : '<p class="fs-u-m-0 fs-u-color-secondary">Nenhum lote vale neste voucher. Gere um lote para distribuir os códigos.</p>';
        $("#voucher-batch-new-form").hidden = !canChangeVoucherStatus || voucher.status === "encerrada"
            || totals.pending > 0 || totals.active > 0 || Boolean(state.generated);
        syncVoucherMutation();
    };

    const loadBatches = async (voucher, signal) => {
        const section = $("#voucher-batch-section");
        state.batches = [];
        section.hidden = !isBatch(voucher);
        $("#voucher-batch-error").hidden = true;
        $("#voucher-lookup-result").hidden = true;
        $("#voucher-lookup-error").hidden = true;
        if (section.hidden) return;
        $("#voucher-batch-list").innerHTML = "";
        $("#voucher-batch-summary").textContent = "";
        $("#voucher-batch-new-form").hidden = true;
        $("#voucher-batch-loading").hidden = false;
        try {
            const response = await api.request(`/backoffice/vouchers/${encodeURIComponent(voucher.id)}/code-batches`, { signal });
            if (signal?.aborted || !live()) return;
            state.batches = response.data || [];
            renderBatches(voucher);
        } catch (error) {
            if (error.name === "AbortError" || signal?.aborted) return;
            $("#voucher-batch-error").textContent = error.message || "Não foi possível carregar o lote de códigos.";
            $("#voucher-batch-error").hidden = false;
        } finally {
            if (!signal?.aborted) $("#voucher-batch-loading").hidden = true;
        }
    };

    // Contagens reais do lote para os avisos de pausar e arquivar.
    const fetchBatchTotals = async (voucher) => {
        const response = await api.request(`/backoffice/vouchers/${encodeURIComponent(voucher.id)}/code-batches`, { signal: pageSignal });
        return batchTotals(response.data || []);
    };

    const renderGenerated = () => {
        const generated = state.generated;
        const saved = $("#voucher-batch-saved");
        $("#voucher-batch-generated").hidden = !generated;
        if (!generated) {
            saved.checked = false;
            saved.disabled = true;
            $("#voucher-batch-activate").disabled = true;
            $("#voucher-batch-download").textContent = "Baixar códigos (CSV)";
            $("#voucher-batch-generated-error").hidden = true;
            $("#voucher-batch-fingerprint").textContent = "";
            return;
        }
        $("#voucher-batch-generated-message").textContent = `${generated.quantity} códigos gerados. Este arquivo só pode ser baixado agora; o Fokus não guarda os códigos.`;
        $("#voucher-batch-fingerprint").textContent = `Impressão do arquivo ${generated.sha.slice(0, 8)}`;
        $("#voucher-batch-download").textContent = generated.downloaded ? "Baixar novamente" : "Baixar códigos (CSV)";
        saved.disabled = !generated.downloaded;
        if (!generated.downloaded) saved.checked = false;
        $("#voucher-batch-activate").disabled = !saved.checked || Boolean(voucherMutation);
        $("#voucher-batch-generated-discard").disabled = Boolean(voucherMutation);
    };

    const guardUnload = (event) => {
        if (!state.generated) return;
        event.preventDefault();
        event.returnValue = "";
    };

    // Fechar o painel apaga os bytes e revoga o endereço do arquivo: o código não sobra na página.
    const releaseGenerated = () => {
        const generated = state.generated;
        if (!generated) return;
        if (generated.url) URL.revokeObjectURL(generated.url);
        generated.bytes?.fill(0);
        generated.bytes = null;
        generated.blob = null;
        generated.url = null;
        state.generated = null;
        window.removeEventListener("beforeunload", guardUnload);
        if (live()) renderGenerated();
    };

    let leavePrompt = null;
    const confirmLeave = () => {
        if (!state.generated) return Promise.resolve(true);
        if (leavePrompt) return leavePrompt;
        const prompt = window.BackofficeDialog?.confirm({
            title: "Lote ainda não confirmado",
            message: LEAVE_BATCH_MESSAGE,
            confirmText: "Sair mesmo assim",
            cancelText: "Continuar no lote",
            variant: "danger",
        }) ?? Promise.resolve(false);
        leavePrompt = Promise.resolve(prompt).then((confirmed) => {
            leavePrompt = null;
            if (confirmed) releaseGenerated();
            return Boolean(confirmed);
        });
        return leavePrompt;
    };

    const generateBatch = async (voucherId, quantity, reason) => {
        const { bytes, headers } = await requestFile(`/backoffice/vouchers/${encodeURIComponent(voucherId)}/code-batches`, {
            method: "POST", body: { quantity, reason },
        });
        const batchId = headers.get("X-Fokus-Batch-Id") || "";
        state.generated = {
            voucherId: String(voucherId),
            batchId,
            quantity,
            sha: headers.get("X-Fokus-File-Sha256") || "",
            bytes,
            blob: new Blob([bytes], { type: "text/csv;charset=utf-8" }),
            url: null,
            name: fileName(headers, `voucher-${voucherId}-lote-${batchId}.csv`),
            downloaded: false,
        };
        window.addEventListener("beforeunload", guardUnload);
        if (!live()) releaseGenerated();
    };

    const setStatus = async (isLoading, errorText = "") => {
        const node = $("#voucher-form-error");
        node.textContent = errorText;
        node.hidden = !errorText;
        if (window.FokusForm) await window.FokusForm.setLoading(form, isLoading);
        $("#voucher-form-submit").disabled = isLoading;
    };

    const resetForm = () => {
        form.reset();
        form.dataset.mode = "create";
        delete form.dataset.recordId;
        state.currentVoucher = null;
        state.mode = "create";
        state.codeCustom = false;
        state.codeSuffix = "";
        drawer.setState({ mode: "create" });
        $("#voucher-drawer-kicker").textContent = "Comercial";
        $("#voucher-drawer-title").textContent = "Novo voucher";
        $("#voucher-drawer-description").textContent = "Configure a campanha e o benefício comercial.";
        $("#voucher-form-submit").textContent = "Cadastrar voucher";
        $("#voucher-view-panel").hidden = true;
        form.hidden = false;
        $("#voucher-view-footer").hidden = true;
        $("#voucher-form-error").hidden = true;
        $("#voucher-product").value = "";
        updatePlans();
        $("#voucher-duration").value = "m1";
        $("#voucher-discount-type").value = "";
        $("#voucher-start-date").value = new Date().toISOString().slice(0, 10);
        $("#voucher-end-date").min = $("#voucher-start-date").value;
        $("#voucher-company-limit").value = "1";
        syncCodeMode();
        syncBenefitFields();
    };

    // Código único ou lote: o lote dispensa o código compartilhado e o limite total (a quantidade limita).
    const syncCodeMode = () => {
        const editing = state.mode === "edit";
        const batch = editing ? isBatch(state.currentVoucher) : canChangeVoucherStatus && $("#voucher-code-mode-batch").checked;
        $("#voucher-code-mode").hidden = editing || !canChangeVoucherStatus;
        $("#voucher-quantity-field").hidden = editing || !batch;
        $("#voucher-quantity").required = !editing && batch;
        $("#voucher-code-field").hidden = batch;
        $("#voucher-code").required = !batch;
        $("#voucher-total-field").hidden = batch;
        $("#voucher-total").required = !batch;
    };

    const updatePlans = () => {
        const product = state.products.find((item) => String(item.id) === $("#voucher-product").value);
        const select = $("#voucher-plan");
        select.innerHTML = '<option value="">Selecione um plano</option>';
        $("#voucher-base-value").value = "";
        if (!product) {
            select.disabled = true;
            select.innerHTML = '<option value="">Selecione um produto</option>';
            syncBenefitFields();
            return;
        }
        const allPlans = document.createElement("option");
        allPlans.value = "__all__";
        allPlans.textContent = "Todos os planos do produto";
        select.appendChild(allPlans);
        (product.plans || []).forEach((plan) => {
            const option = document.createElement("option");
            option.value = plan.id;
            option.textContent = plan.full_name || `${product.name} — ${plan.name}`;
            option.dataset.monthly = String(plan.monthly_amount ?? 0);
            option.dataset.annual = String(plan.annual_amount ?? 0);
            select.appendChild(option);
        });
        select.disabled = !(product.plans || []).length;
        syncBenefitFields();
    };

    const calculateBaseAmount = () => {
        const planSelect = $("#voucher-plan");
        const option = planSelect.options[planSelect.selectedIndex];
        const monthly = Number(option?.dataset.monthly || 0);
        const annual = Number(option?.dataset.annual || 0);
        const duration = $("#voucher-duration").value;
        const amount = {
            d7: monthly / 30 * 7,
            m1: monthly,
            m3: monthly * 3,
            m6: monthly * 6,
            a1: annual,
        }[duration];
        $("#voucher-base-value").value = amount ? formatMoneyInput(Number(amount.toFixed(2))) : "";
    };

    const updateBenefitPreview = () => {
        const type = $("#voucher-discount-type").value;
        const base = parseMoney($("#voucher-base-value").value) || 0;
        const percent = Number($("#voucher-discount-percent").value || 0);
        const amount = parseMoney($("#voucher-discount-amount").value) || 0;
        const help = $("#voucher-benefit-help");
        if (type === "trial_free") help.textContent = base ? `O voucher cobre 100% do valor-base de ${money(base)}. A duração começa na ativação.` : "A assinatura terá 100% de desconto durante a duração selecionada.";
        else if (type === "percentage" && percent > 0 && base > 0) help.textContent = `Desconto estimado de ${money(Math.min(base, base * percent / 100))}. O valor final é recalculado no servidor.`;
        else if (["fixed", "commercial_credit"].includes(type) && amount > 0) help.textContent = type === "commercial_credit" ? `Crédito aplicado somente à primeira cobrança, limitado ao valor cobrado (${money(amount)} informado).` : `Desconto informado: ${money(amount)}. O valor aplicado será limitado ao preço da contratação.`;
        else if ($( "#voucher-plan").value === "__all__") help.textContent = "Todos os planos aceita apenas desconto percentual. Para assinatura gratuita, desconto fixo ou crédito, selecione um plano específico.";
        else help.textContent = "Selecione o produto, o plano e a duração para consultar o valor-base.";
    };

    const syncBenefitFields = () => {
        const typeSelect = $("#voucher-discount-type");
        const planSelect = $("#voucher-plan");
        const allPlans = planSelect.value === "__all__";
        ["trial_free", "fixed", "commercial_credit"].forEach((type) => {
            const option = typeSelect.querySelector(`option[value="${type}"]`);
            if (option) option.disabled = allPlans;
        });
        if (allPlans && typeSelect.value && typeSelect.value !== "percentage") typeSelect.value = "";
        const type = typeSelect.value;
        const canUseBase = Boolean(planSelect.value && !allPlans);
        $("#voucher-base-field").hidden = !canUseBase;
        $("#voucher-base-value").required = false;
        $("#voucher-percent-field").hidden = !["percentage", "trial_free"].includes(type);
        $("#voucher-amount-field").hidden = !["fixed", "trial_free", "commercial_credit"].includes(type);
        $("#voucher-discount-percent").required = type === "percentage";
        $("#voucher-discount-percent").disabled = type !== "percentage";
        $("#voucher-discount-amount").required = ["fixed", "commercial_credit"].includes(type);
        $("#voucher-discount-amount").disabled = !["fixed", "commercial_credit"].includes(type);
        $("#voucher-amount-label").textContent = type === "commercial_credit" ? "Crédito na primeira cobrança" : type === "trial_free" ? "Valor gratuito de referência" : "Desconto em valor fixo";
        if (type === "trial_free") {
            $("#voucher-discount-percent").value = "100";
            $("#voucher-discount-percent").disabled = true;
            $("#voucher-discount-amount").value = $("#voucher-base-value").value;
        } else if (type !== "percentage" && type !== "fixed" && type !== "commercial_credit") {
            $("#voucher-discount-percent").value = "";
            $("#voucher-discount-amount").value = "";
        }
        if (canUseBase && $("#voucher-duration").value) calculateBaseAmount();
        updateBenefitPreview();
    };

    const loadCatalog = async () => {
        try {
            const response = await api.request("/backoffice/catalog", { signal: pageSignal });
            if (pageSignal?.aborted) return;
            state.products = response.products || [];
            const productFilter = $("#voucher-product-filter");
            const productInput = $("#voucher-product");
            const options = state.products.map((product) => `<option value="${escapeHtml(product.id)}">${escapeHtml(product.name)}</option>`).join("");
            productFilter.insertAdjacentHTML("beforeend", options);
            productInput.innerHTML = `<option value="">Selecione um produto</option>${options}`;
            updatePlans();
        } catch (error) {
            if (error.name !== "AbortError" && !pageSignal?.aborted) {
                $("#voucher-product").innerHTML = '<option value="">Catálogo indisponível</option>';
                showMessage(error.message || "Não foi possível carregar os produtos e planos.");
            }
        }
    };

    let searchTimer;
    let requestedSearch = "";
    const loadVouchers = async () => {
        clearTimeout(searchTimer);
        searchTimer = undefined;
        requestedSearch = $("#voucher-search").value.trim();
        syncClearFilters();
        table.setAttribute("aria-busy", "true");
        // O esqueleto só aparece quando não há linhas: recarregar depois de uma ação mantém as
        // linhas (e o foco) no lugar até a resposta chegar.
        $("[data-fs-datatable-loading]").hidden = list.children.length > 0;
        $("[data-fs-datatable-empty]").hidden = true;
        $("[data-fs-datatable-error]").hidden = true;
        const requestId = ++state.requestId;
        try {
            const params = new URLSearchParams({ paginate: "1", page: state.page, per_page: PAGE_SIZE });
            [["search", "#voucher-search"], ["product_id", "#voucher-product-filter"], ["discount_type", "#voucher-type-filter"], ["status", "#voucher-status-filter"]].forEach(([key, selector]) => {
                const value = $(selector).value.trim();
                if (value) params.set(key, value);
            });
            const response = await api.request(`/backoffice/vouchers?${params}`, { signal: pageSignal });
            if (pageSignal?.aborted || requestId !== state.requestId) return;
            const lastPage = Math.max(1, Number(response.meta?.last_page) || 1);
            if (state.page > lastPage) {
                state.page = lastPage;
                return await loadVouchers();
            }
            state.vouchers = response.data || [];
            state.meta = response.meta || { total: 0, last_page: 1 };
            render();
            if (voucherMutation) syncVoucherMutation(); else showMessage("");
            return true;
        } catch (error) {
            if (error.name === "AbortError" || pageSignal?.aborted || requestId !== state.requestId) return;
            list.innerHTML = "";
            pagination.innerHTML = "";
            $("#voucher-table-summary").textContent = "Lista indisponível";
            $("#voucher-table-footer-summary").textContent = "Use Tentar novamente para carregar a lista.";
            $("[data-fs-datatable-loading]").hidden = true;
            $("[data-fs-datatable-error-message]").textContent = error.message || "Não foi possível carregar os vouchers.";
            $("[data-fs-datatable-error]").hidden = false;
            table.setAttribute("aria-busy", "false");
            if (voucherMutation) syncVoucherMutation(); else showMessage(error.message || "Não foi possível carregar os vouchers.");
            return false;
        }
    };

    const resetDrawerPanels = () => {
        $("#voucher-detail-loading").hidden = true;
        $("#voucher-detail-error").hidden = true;
        $("#voucher-detail-sections").hidden = true;
        $("#voucher-view-footer").hidden = true;
        $("#voucher-view-panel").hidden = true;
        form.hidden = false;
        $("#voucher-form-error").hidden = true;
    };

    const openCreate = () => {
        state.detailController?.abort();
        state.mode = "create";
        state.currentVoucher = null;
        resetForm();
        resetDrawerPanels();
        drawer.setState({ mode: "create" });
        drawer.show();
        requestAnimationFrame(() => $("#voucher-name").focus());
    };

    const openEdit = (voucher, trigger = null) => {
        state.detailController?.abort();
        if (trigger) state.lastTrigger = trigger;
        state.mode = "edit";
        state.currentVoucher = voucher;
        state.codeCustom = true;
        resetDrawerPanels();
        form.reset();
        form.dataset.mode = "edit";
        form.dataset.recordId = String(voucher.id);
        drawer.setState({ mode: "edit", record: voucher });
        $("#voucher-drawer-kicker").textContent = "Editar voucher";
        $("#voucher-drawer-title").textContent = "Editar voucher";
        $("#voucher-drawer-description").textContent = "Altere as regras comerciais disponíveis para este voucher.";
        $("#voucher-form-submit").textContent = "Salvar alterações";
        $("#voucher-name").value = voucher.name || "";
        $("#voucher-code").value = voucher.code || "";
        $("#voucher-product").value = String(voucher.product_id || "");
        updatePlans();
        $("#voucher-plan").value = voucher.plan_id ? String(voucher.plan_id) : "__all__";
        $("#voucher-duration").value = voucher.benefit_duration || "m1";
        $("#voucher-discount-type").value = voucher.discount_type || "percentage";
        $("#voucher-start-date").value = voucher.starts_at ? String(voucher.starts_at).slice(0, 10) : "";
        $("#voucher-end-date").value = voucher.ends_at ? String(voucher.ends_at).slice(0, 10) : "";
        $("#voucher-end-date").min = $("#voucher-start-date").value;
        $("#voucher-total").value = voucher.redemption_limit || "";
        $("#voucher-company-limit").value = voucher.redemption_limit_per_company || "";
        $("#voucher-origin").value = voucher.origin || "";
        $("#voucher-notes").value = voucher.notes || "";
        syncCodeMode();
        syncBenefitFields();
        if (["fixed", "commercial_credit"].includes(voucher.discount_type)) $("#voucher-discount-amount").value = formatMoneyInput(voucher.discount_value);
        if (voucher.discount_type === "percentage") $("#voucher-discount-percent").value = String(voucher.discount_value || "");
        drawer.setState({ mode: "edit", record: voucher });
        drawer.show();
        requestAnimationFrame(() => $("#voucher-name").focus());
    };

    const openView = async (voucher, trigger = null) => {
        state.detailController?.abort();
        state.detailController = new AbortController();
        $("#voucher-lookup-form").reset();
        $("#voucher-batch-section").hidden = true;
        renderGenerated();
        state.mode = "view";
        state.currentVoucher = voucher;
        state.lastTrigger = trigger || state.lastTrigger;
        form.hidden = true;
        $("#voucher-view-panel").hidden = false;
        $("#voucher-detail-loading").hidden = false;
        $("#voucher-detail-error").hidden = true;
        $("#voucher-detail-sections").hidden = true;
        $("#voucher-view-footer").hidden = true;
        $("#voucher-drawer-kicker").textContent = "Consulta comercial";
        $("#voucher-drawer-title").textContent = "Carregando voucher...";
        $("#voucher-drawer-description").textContent = "Consultando regras comerciais, resgates e reservas.";
        drawer.setState({ mode: "view", record: voucher });
        drawer.show();
        const { signal } = state.detailController;
        try {
            const response = await api.request(`/backoffice/vouchers/${encodeURIComponent(voucher.id)}`, { signal });
            if (signal.aborted || pageSignal?.aborted) return;
            renderDetails(response);
            $("#voucher-drawer-description").textContent = "Consulte as regras, o uso e o histórico operacional do voucher.";
            await loadBatches(response.voucher || response, signal);
        } catch (error) {
            if (error.name === "AbortError" || signal.aborted) return;
            $("#voucher-detail-loading").hidden = true;
            $("#voucher-detail-error").textContent = error.message || "Não foi possível carregar os detalhes do voucher.";
            $("#voucher-detail-error").hidden = false;
            $("#voucher-drawer-title").textContent = "Detalhes do voucher";
            $("#voucher-view-footer").hidden = false;
            showMessage(error.message || "Não foi possível carregar os detalhes do voucher.");
        }
    };

    const closeDrawer = () => {
        // Com o arquivo do lote aberto, quem decide é a confirmação de saída do drawer.
        if (state.generated) { drawer.close(); return; }
        state.detailController?.abort();
        drawer.close();
        state.mode = null;
        state.currentVoucher = null;
    };

    const actionCopy = (action, { totals, serial } = {}) => {
        if (action === "delete") return ["Excluir voucher?", "A exclusão remove o cadastro. O servidor impede essa ação quando há resgates ou reservas pendentes.", "Confirmar exclusão"];
        if (action === "archive") return ["Arquivar voucher?", totals
            ? `${pauseImpact(totals)} Um voucher arquivado não pode ser reativado.`
            : "O voucher será encerrado e não poderá receber novos resgates. O histórico será preservado.", "Confirmar arquivamento"];
        if (action === "discard") return ["Descartar lote?", "Nenhum código deste lote valerá, nem os que já tenham sido copiados do arquivo. Depois do descarte, gere outro lote.", "Descartar lote"];
        if (action === "revoke-batch") {
            const inPayment = totals.inPayment ? ` ${totals.inPayment} códigos estão em pagamento agora e ficam de fora da revogação. ${PAYMENTS_IN_PROGRESS}` : "";
            return ["Revogar os códigos disponíveis?", `Os ${totals.available} códigos ainda não usados deste lote deixarão de valer, inclusive os que já foram enviados a clientes. Use quando o arquivo foi perdido ou exposto.${inPayment} Os ${totals.redeemed} resgates confirmados não são afetados.`, "Revogar códigos"];
        }
        return [`Revogar o código nº ${serial}?`, "O código deixa de valer, inclusive se já foi enviado a um cliente. Um código resgatado não muda.", "Revogar código"];
    };

    const openActionDialog = (action, voucher, trigger, extra = {}) => {
        state.pendingAction = { action, voucher, ...extra };
        state.actionTrigger = trigger;
        const [title, description, submit] = actionCopy(action, extra);
        $("#voucher-action-title").textContent = title;
        $("#voucher-action-description").textContent = description;
        $("#voucher-action-submit").textContent = submit;
        $("#voucher-action-error").hidden = true;
        $("#voucher-action-reason").value = "";
        actionModal?.show();
        requestAnimationFrame(() => $("#voucher-action-reason").focus());
    };

    const resetActionDialog = () => {
        state.pendingAction = null;
        $("#voucher-action-form").reset();
        $("#voucher-action-error").hidden = true;
        state.actionTrigger?.focus();
        state.actionTrigger = null;
    };

    const syncVoucherMutation = () => {
        if (!live()) return;
        createTrigger.disabled = Boolean(voucherMutation);
        $("#voucher-form-submit").disabled = Boolean(voucherMutation);
        $("#voucher-action-submit").disabled = Boolean(voucherMutation);
        $("#voucher-view-edit").disabled = Boolean(voucherMutation) || $("#voucher-view-edit").hidden;
        list.querySelectorAll('[data-voucher-action]:not([data-voucher-action="view"])').forEach((button) => { button.disabled = Boolean(voucherMutation); });
        document.querySelectorAll("#voucher-batch-list button, #voucher-batch-new-submit").forEach((button) => { button.disabled = Boolean(voucherMutation); });
        renderGenerated();
        const progress = $("#voucher-mutation-progress");
        progress.textContent = voucherMutation === "pending" ? "Há uma alteração de voucher em andamento. Aguarde o resultado." : "";
        progress.hidden = voucherMutation !== "pending";
        if (voucherMutation === "uncertain") showMessage("Atualize a página e confira a situação do voucher antes de tentar novamente.");
    };
    voucherMutationListeners.add(syncVoucherMutation);
    const beginVoucherMutation = () => {
        if (voucherMutation) return false;
        voucherMutation = "pending";
        notifyVoucherMutation();
        return true;
    };
    const finishVoucherMutation = async () => {
        if (!live()) { voucherMutation = "uncertain"; return false; }
        const refreshed = await loadVouchers();
        if (!live() || !refreshed) { voucherMutation = "uncertain"; return false; }
        voucherMutation = null;
        return true;
    };
    const failVoucherMutation = (error) => {
        voucherMutation = uncertainVoucherResult(error) ? "uncertain" : null;
    };
    const submitAction = async (event) => {
        event.preventDefault();
        if (voucherMutation || !state.pendingAction) return;
        const actionForm = $("#voucher-action-form");
        if (!window.FokusForm?.validate(actionForm) && window.FokusForm) return;
        if (!actionForm.reportValidity()) return;
        const { action, voucher, batchId, serial } = state.pendingAction;
        const reason = new FormData(actionForm).get("reason");
        if (!beginVoucherMutation()) return;
        $("#voucher-action-error").hidden = true;
        const base = `/backoffice/vouchers/${encodeURIComponent(voucher.id)}`;
        const batchBase = `${base}/code-batches/${encodeURIComponent(batchId || "")}`;
        const requests = {
            delete: () => api.request(base, { method: "DELETE", body: { reason } }),
            archive: () => api.request(`${base}/archive`, { method: "POST", body: { reason } }),
            discard: () => api.request(`${batchBase}/discard`, { method: "POST", body: { reason } }),
            "revoke-batch": () => api.request(`${batchBase}/revoke`, { method: "POST", body: { reason } }),
            "revoke-code": () => api.request(`${batchBase}/codes/${encodeURIComponent(serial)}/revoke`, { method: "POST", body: { reason } }),
        };
        const done = {
            delete: "Voucher excluído.",
            archive: "Voucher arquivado.",
            discard: "Lote descartado. Nenhum código dele vale.",
            "revoke-code": "Código revogado.",
        };
        try {
            const response = await requests[action]();
            if (action === "discard" && state.generated?.batchId === String(batchId)) releaseGenerated();
            if (live()) actionModal?.hide();
            const revoked = response?.data || {};
            const inPayment = Number(revoked.em_pagamento || 0);
            const text = action === "revoke-batch"
                ? `Lote revogado: ${Number(revoked.revogados || 0)} códigos revogados.${inPayment ? ` ${inPayment} códigos em pagamento ficaram de fora. ${PAYMENTS_IN_PROGRESS}` : ""}`
                : ["delete", "archive"].includes(action) ? response?.message || done[action] : done[action];
            if (await finishVoucherMutation()) showMessage(text, "success");
            if (["discard", "revoke-batch", "revoke-code"].includes(action) && live() && state.currentVoucher) openView(state.currentVoucher);
        } catch (error) {
            failVoucherMutation(error);
            if (live() && !voucherMutation) { $("#voucher-action-error").textContent = error.message || "Não foi possível concluir a ação."; $("#voucher-action-error").hidden = false; }
        } finally { notifyVoucherMutation(); }
    };

    const submitVoucher = async (event) => {
        event.preventDefault();
        const drawerState = drawer.getState();
        if (voucherMutation || drawerState.mode === "view") return;
        const editId = drawerState.mode === "edit" ? String(state.currentVoucher?.id || drawerState.record?.id || form.dataset.recordId || "") : "";
        if (drawerState.mode === "edit" && !editId) {
            await setStatus(false, "Não foi possível identificar o voucher que será atualizado.");
            return;
        }
        if (window.FokusForm && !window.FokusForm.validate(form)) return;
        if (!form.reportValidity()) return;
        const productId = $("#voucher-product").value;
        const planId = $("#voucher-plan").value;
        const type = $("#voucher-discount-type").value;
        const percentage = Number($("#voucher-discount-percent").value || 0);
        const amount = parseMoney($("#voucher-discount-amount").value);
        const payload = {
            name: $("#voucher-name").value.trim(),
            code: $("#voucher-code").value.trim().toUpperCase(),
            product_id: productId,
            plan_id: planId === "__all__" ? null : planId,
            base_amount: planId === "__all__" ? null : parseMoney($("#voucher-base-value").value),
            discount_type: type,
            discount_value: type === "trial_free" ? 100 : type === "percentage" ? percentage : amount,
            benefit_duration: $("#voucher-duration").value,
            starts_at: $("#voucher-start-date").value,
            ends_at: $("#voucher-end-date").value,
            redemption_limit: Number($("#voucher-total").value),
            redemption_limit_per_company: Number($("#voucher-company-limit").value),
            origin: $("#voucher-origin").value.trim() || null,
            notes: $("#voucher-notes").value.trim() || null,
        };
        const createBatch = !editId && canChangeVoucherStatus && $("#voucher-code-mode-batch").checked;
        const quantity = Number($("#voucher-quantity").value);
        if (createBatch || (editId && isBatch(state.currentVoucher))) {
            delete payload.code;
            delete payload.redemption_limit;
        }
        if (createBatch) {
            payload.code_mode = "batch";
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BATCH_QUANTITY) {
                await setStatus(false, `Informe de 1 a ${MAX_BATCH_QUANTITY} códigos.`);
                $("#voucher-quantity").focus();
                return;
            }
        }
        if (type !== "trial_free" && type !== "percentage" && (amount === null || amount <= 0)) {
            await setStatus(false, "Informe um valor de benefício maior que zero.");
            $("#voucher-discount-amount").focus();
            return;
        }
        if (!beginVoucherMutation()) return;
        try {
            const editing = Boolean(editId);
            const created = await api.request(editing ? `/backoffice/vouchers/${encodeURIComponent(editId)}` : "/backoffice/vouchers", {
                method: editing ? "PATCH" : "POST", body: payload,
            });
            if (createBatch) {
                await createdBatchVoucher(String(created?.id || ""), quantity);
                return;
            }
            if (live()) closeDrawer();
            if (await finishVoucherMutation()) showMessage(editing ? "Voucher atualizado." : "Voucher cadastrado.", "success");
        } catch (error) {
            failVoucherMutation(error);
            if (live() && !voucherMutation) { window.FokusForm?.mapServerErrors(form, error.errors); await setStatus(false, error.message || "Não foi possível salvar o voucher."); }
        } finally { notifyVoucherMutation(); }
    };

    // Voucher de lote recém-criado: gera o lote e abre o painel do arquivo no lugar de fechar o drawer.
    async function createdBatchVoucher(voucherId, quantity) {
        let failure = null;
        try {
            await generateBatch(voucherId, quantity, "Lote gerado no cadastro do voucher.");
        } catch (error) {
            failure = error;
        }
        // A criação do voucher é certa; a lista só é recarregada. A ativação não pode ficar travada.
        await finishVoucherMutation();
        voucherMutation = null;
        notifyVoucherMutation();
        if (!live()) { releaseGenerated(); return; }
        showMessage(failure
            ? `Voucher cadastrado, mas o lote não foi gerado: ${failure.message} Abra o voucher para gerar o lote ou descartar o que ficou pendente.`
            : "Voucher cadastrado. Baixe o arquivo e confirme que ele foi salvo para ativar o lote.", failure ? "danger" : "success");
        const voucher = state.vouchers.find((item) => String(item.id) === voucherId) || { id: voucherId, code_mode: "batch" };
        await openView(voucher);
        requestAnimationFrame(() => (state.generated ? $("#voucher-batch-download") : $("#voucher-drawer-title"))?.focus?.());
    }

    async function generateFromDetail(event) {
        event.preventDefault();
        const voucher = state.currentVoucher;
        const quantity = Number($("#voucher-batch-new-quantity").value);
        if (!voucher || !canChangeVoucherStatus || state.generated) return;
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BATCH_QUANTITY) {
            $("#voucher-batch-error").textContent = `Informe de 1 a ${MAX_BATCH_QUANTITY} códigos.`;
            $("#voucher-batch-error").hidden = false;
            $("#voucher-batch-new-quantity").focus();
            return;
        }
        if (!beginVoucherMutation()) return;
        let failure = null;
        try {
            await generateBatch(voucher.id, quantity, "Novo lote gerado no detalhe do voucher.");
        } catch (error) {
            failure = error;
        }
        await finishVoucherMutation();
        voucherMutation = null;
        notifyVoucherMutation();
        if (!live()) { releaseGenerated(); return; }
        await openView(voucher);
        if (failure) {
            $("#voucher-batch-error").textContent = failure.message || "Não foi possível gerar o lote.";
            $("#voucher-batch-error").hidden = false;
        } else requestAnimationFrame(() => $("#voucher-batch-download")?.focus());
    }

    async function activateGenerated() {
        const generated = state.generated;
        if (!generated || !$("#voucher-batch-saved").checked || !beginVoucherMutation()) return;
        $("#voucher-batch-generated-error").hidden = true;
        try {
            const response = await api.request(`/backoffice/vouchers/${encodeURIComponent(generated.voucherId)}/code-batches/${encodeURIComponent(generated.batchId)}/activate`, {
                method: "POST", body: { confirm_saved: true },
            });
            releaseGenerated();
            if (await finishVoucherMutation()) showMessage(response?.message || "Lote ativado. Os códigos já podem ser usados.", "success");
            if (live() && state.currentVoucher) await openView(state.currentVoucher);
        } catch (error) {
            // O arquivo continua em memória: uma nova tentativa não depende de baixar de novo.
            voucherMutation = null;
            if (live()) {
                $("#voucher-batch-generated-error").textContent = error.message || "Não foi possível ativar o lote. O arquivo continua disponível nesta tela; tente novamente.";
                $("#voucher-batch-generated-error").hidden = false;
            }
        } finally { notifyVoucherMutation(); }
    }

    async function downloadReport(batchId) {
        const voucher = state.currentVoucher;
        if (!voucher) return;
        const confirmed = await (window.BackofficeDialog?.confirm({
            title: "Baixar o relatório de situação?",
            message: "O relatório traz o nº, o final e a situação de cada código do lote, sem os códigos completos. O download fica registrado na auditoria.",
            confirmText: "Baixar relatório",
            cancelText: "Voltar",
            variant: "primary",
        }) ?? Promise.resolve(false));
        if (!confirmed || !live()) return;
        $("#voucher-batch-error").hidden = true;
        try {
            const { bytes, headers } = await requestFile(`/backoffice/vouchers/${encodeURIComponent(voucher.id)}/code-batches/${encodeURIComponent(batchId)}/report`, { signal: pageSignal });
            const url = URL.createObjectURL(new Blob([bytes], { type: "text/csv;charset=utf-8" }));
            clickDownload(url, fileName(headers, `voucher-${voucher.id}-lote-${batchId}-situacao.csv`), drawerElement);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            if (error.name === "AbortError" || !live()) return;
            $("#voucher-batch-error").textContent = error.message || "Não foi possível baixar o relatório.";
            $("#voucher-batch-error").hidden = false;
        }
    }

    async function lookupCode(event) {
        event.preventDefault();
        const voucher = state.currentVoucher;
        const code = $("#voucher-lookup-code").value.trim();
        const result = $("#voucher-lookup-result");
        const failure = $("#voucher-lookup-error");
        result.hidden = true;
        failure.hidden = true;
        if (!voucher) return;
        if (!code) {
            failure.textContent = "Informe o código completo.";
            failure.hidden = false;
            $("#voucher-lookup-code").focus();
            return;
        }
        $("#voucher-lookup-submit").disabled = true;
        try {
            const response = await api.request("/backoffice/vouchers/code-lookup", { method: "POST", body: { code, voucher_id: voucher.id }, signal: pageSignal });
            if (!live() || state.currentVoucher !== voucher) return;
            const found = response?.data || {};
            const [label, tone] = CODE_SITUATION[found.situacao] || [String(found.situacao || "Não informado"), "secondary"];
            setDl("#voucher-lookup-result", [
                ["Nº do código", escapeHtml(String(found.serial ?? "—"))],
                ["Final", escapeHtml(found.final || "—")],
                ["Situação", toneBadge(label, tone)],
                ["Resgatado em", escapeHtml(date(found.redeemed_at, true))],
                ...(found.company_name ? [["Empresa", escapeHtml(found.company_name)]] : []),
            ]);
            result.hidden = false;
        } catch (error) {
            if (error.name === "AbortError" || !live()) return;
            failure.textContent = error.status === 404 ? CODE_NOT_FOUND : error.message || "Não foi possível consultar o código.";
            failure.hidden = false;
        } finally {
            if (live()) $("#voucher-lookup-submit").disabled = false;
        }
    }

    listen(createTrigger, "click", openCreate);
    listen($("#voucher-drawer-close"), "click", closeDrawer);
    listen($("#voucher-form-cancel"), "click", closeDrawer);
    listen($("#voucher-form"), "submit", submitVoucher);
    listen($("#voucher-name"), "input", () => {
        if (state.codeCustom) return;
        const name = $("#voucher-name").value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        const prefix = name.split(/[^A-Z0-9]+/).filter(Boolean).map((part) => part.slice(0, 3)).join("").slice(0, 6);
        const base = (prefix + name.replace(/[^A-Z0-9]/g, "")).slice(0, 6).padEnd(6, "X");
        if (!name) { $("#voucher-code").value = ""; return; }
        if (!state.codeSuffix) {
            const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            const bytes = new Uint8Array(2);
            if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
            else { bytes[0] = Math.floor(Math.random() * 256); bytes[1] = Math.floor(Math.random() * 256); }
            state.codeSuffix = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
        }
        $("#voucher-code").value = `${base}${state.codeSuffix}`;
    });
    listen($("#voucher-code"), "input", () => {
        state.codeCustom = true;
        $("#voucher-code").value = $("#voucher-code").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    });
    listen($("#voucher-product"), "change", () => {
        updatePlans();
        syncBenefitFields();
    });
    listen($("#voucher-plan"), "change", () => {
        syncBenefitFields();
    });
    listen($("#voucher-duration"), "change", syncBenefitFields);
    listen($("#voucher-discount-type"), "change", syncBenefitFields);
    listen($("#voucher-discount-percent"), "input", updateBenefitPreview);
    listen($("#voucher-discount-amount"), "input", updateBenefitPreview);
    listen($("#voucher-start-date"), "change", () => {
        $("#voucher-end-date").min = $("#voucher-start-date").value;
        if ($( "#voucher-end-date").value && $( "#voucher-end-date").value < $( "#voucher-start-date").value) $("#voucher-end-date").value = "";
    });
    listen($("#voucher-filter-form"), "submit", (event) => {
        event.preventDefault();
        state.page = 1;
        loadVouchers();
    });
    listen($("#voucher-filter-clear"), "click", () => {
        $("#voucher-filter-form").reset();
        $("#voucher-search").focus();
        $("#voucher-filter-form").requestSubmit();
    });
    // Tentar novamente: recarrega a mesma página e, se deu certo, leva o foco ao título da lista.
    listen($("#voucher-list-retry"), "click", async () => {
        await loadVouchers();
        if ($("[data-fs-datatable-error]").hidden && live()) $("#voucher-list-title").focus();
    });
    pageSignal?.addEventListener("abort", () => clearTimeout(searchTimer), { once: true });
    listen($("#voucher-search"), "input", () => {
        syncClearFilters();
        const hadPendingSearch = searchTimer !== undefined;
        clearTimeout(searchTimer);
        searchTimer = undefined;
        if ($("#voucher-search").value.trim() === requestedSearch && !hadPendingSearch) return;
        // Invalidate in-flight responses before waiting for the debounce.
        state.requestId++;
        searchTimer = setTimeout(() => { state.page = 1; loadVouchers(); }, 250);
    });
    ["#voucher-product-filter", "#voucher-type-filter", "#voucher-status-filter"].forEach((selector) => listen($(selector), "change", () => { state.page = 1; loadVouchers(); }));
    listen(pagination, "click", (event) => {
        const button = event.target.closest("[data-voucher-page]");
        if (!button || button.disabled) return;
        if (searchTimer !== undefined) {
            state.page = 1;
        } else {
            state.page = Number(button.dataset.voucherPage);
        }
        loadVouchers();
    });
    listen(list, "click", (event) => {
        const button = event.target.closest("[data-voucher-action]");
        if (!button || (voucherMutation && button.dataset.voucherAction !== "view")) return;
        const voucher = state.vouchers.find((item) => String(item.id) === button.dataset.voucherId);
        if (!voucher) return;
        const action = button.dataset.voucherAction;
        if (action === "view") openView(voucher, button);
        else if (action === "edit") openEdit(voucher, button);
        else if (action === "archive" && isBatch(voucher)) archiveBatchVoucher(voucher, button);
        else if (action === "archive" || action === "delete") openActionDialog(action, voucher, button);
        else if (action === "pause" || action === "reactivate") updateVoucherStatus(voucher, action, button);
    });
    listen($("#voucher-batch-list"), "click", (event) => {
        const button = event.target.closest("[data-batch-action]");
        const voucher = state.currentVoucher;
        if (!button || !voucher || button.disabled || voucherMutation) return;
        const batchId = button.dataset.batchId;
        const action = button.dataset.batchAction;
        if (action === "report") downloadReport(batchId);
        else if (action === "discard") openActionDialog("discard", voucher, button, { batchId });
        else if (action === "revoke") {
            const batch = state.batches.find((item) => String(item.id) === batchId);
            openActionDialog("revoke-batch", voucher, button, { batchId, totals: batchTotals(batch ? [batch] : []) });
        }
    });
    listen($("#voucher-batch-list"), "submit", (event) => {
        const revokeForm = event.target.closest("[data-batch-revoke-code]");
        if (!revokeForm) return;
        event.preventDefault();
        const voucher = state.currentVoucher;
        const input = revokeForm.querySelector('input[name="serial"]');
        const serial = Number(input.value);
        if (!voucher || voucherMutation) return;
        if (!Number.isInteger(serial) || serial < 1 || !input.checkValidity()) {
            input.reportValidity();
            return;
        }
        openActionDialog("revoke-code", voucher, revokeForm.querySelector("button"), { batchId: revokeForm.dataset.batchRevokeCode, serial });
    });
    listen($("#voucher-batch-new-form"), "submit", generateFromDetail);
    listen($("#voucher-lookup-form"), "submit", lookupCode);
    listen($("#voucher-batch-download"), "click", () => {
        const generated = state.generated;
        if (!generated?.blob) return;
        generated.url ||= URL.createObjectURL(generated.blob);
        clickDownload(generated.url, generated.name, drawerElement);
        generated.downloaded = true;
        renderGenerated();
    });
    listen($("#voucher-batch-saved"), "change", renderGenerated);
    listen($("#voucher-batch-activate"), "click", activateGenerated);
    listen($("#voucher-batch-generated-discard"), "click", () => {
        const generated = state.generated;
        if (!generated || voucherMutation || !state.currentVoucher) return;
        openActionDialog("discard", state.currentVoucher, $("#voucher-batch-generated-discard"), { batchId: generated.batchId });
    });
    ["#voucher-code-mode-single", "#voucher-code-mode-batch"].forEach((selector) => listen($(selector), "change", syncCodeMode));
    listen($("#voucher-view-edit"), "click", () => {
        if (voucherMutation || !state.currentVoucher) return;
        openEdit(state.currentVoucher, $("#voucher-view-edit"));
    });
    listen($("#voucher-action-form"), "submit", submitAction);
    listen(actionTrigger, "fs:hidden", resetActionDialog);
    listen(createTrigger, "fs:hidden", () => {
        releaseGenerated();
        if (state.lastTrigger?.isConnected) state.lastTrigger.focus();
        state.lastTrigger = null;
    });

    async function archiveBatchVoucher(voucher, trigger) {
        try {
            const totals = await fetchBatchTotals(voucher);
            if (live() && !voucherMutation) openActionDialog("archive", voucher, trigger, { totals });
        } catch (error) {
            if (error.name !== "AbortError" && live()) showMessage(error.message || "Não foi possível consultar o lote do voucher.");
        }
    }

    async function updateVoucherStatus(voucher, action, trigger) {
        if (voucherMutation) return;
        // Voucher de lote: a pausa mostra o efeito com as contagens reais antes de valer.
        if (action === "pause" && isBatch(voucher)) {
            let totals;
            try {
                totals = await fetchBatchTotals(voucher);
            } catch (error) {
                if (error.name !== "AbortError" && live()) showMessage(error.message || "Não foi possível consultar o lote do voucher.");
                return;
            }
            const confirmed = await (window.BackofficeDialog?.confirm({
                title: "Pausar voucher?",
                message: pauseImpact(totals),
                confirmText: "Pausar voucher",
                cancelText: "Voltar",
                variant: "warning",
            }) ?? Promise.resolve(false));
            if (!confirmed || !live()) return;
        }
        if (!beginVoucherMutation()) return;
        const status = action === "pause" ? "suspensa" : "ativa";
        let restoreFocus = null;
        try {
            await api.request(`/backoffice/vouchers/${encodeURIComponent(voucher.id)}`, { method: "PATCH", body: { status } });
            if (await finishVoucherMutation()) {
                showMessage(action === "pause" ? "Voucher pausado." : "Voucher reativado.", "success");
                // A lista foi redesenhada: o foco vai para a ação oposta da mesma linha (ou para "Ver detalhes").
                // Só depois de liberar a mutação, que reabilita os botões da linha.
                restoreFocus = () => {
                    const id = CSS.escape(String(voucher.id));
                    const next = trigger.isConnected ? trigger
                        : list.querySelector(`[data-voucher-id="${id}"][data-voucher-action="${action === "pause" ? "reactivate" : "pause"}"]`)
                            || list.querySelector(`[data-voucher-id="${id}"][data-voucher-action="view"]`);
                    if (live()) next?.focus();
                };
            }
        } catch (error) {
            failVoucherMutation(error);
            if (live() && !voucherMutation) showMessage(error.message || "Não foi possível atualizar o voucher.");
        } finally {
            notifyVoucherMutation();
            restoreFocus?.();
        }
    }

    listen($("#voucher-action-form"), "reset", () => { $("#voucher-action-error").hidden = true; });
    listen($("#voucher-drawer"), "fs:hidden", () => {
        releaseGenerated();
        state.detailController?.abort();
        state.mode = null;
        state.currentVoucher = null;
        resetDrawerPanels();
    });

    // Guarda de saída do painel do arquivo: fechar o drawer (botão, Esc, clique fora) e trocar de página pedem confirmação.
    const offcanvas = window.FokusStyles?.Offcanvas?.getInstance?.(createTrigger);
    if (offcanvas) {
        const hide = offcanvas.hide.bind(offcanvas);
        offcanvas.hide = () => {
            if (!state.generated) return hide();
            // Outro diálogo aberto por cima (a própria confirmação, inclusive) responde primeiro.
            if (leavePrompt || window.BackofficeDialog?.isOpen() || document.querySelector(".fs-modal.is-open")) return undefined;
            confirmLeave().then((confirmed) => { if (confirmed) hide(); });
            return undefined;
        };
    }
    const releaseRouterGuard = context.router?.setLeaveGuard?.(confirmLeave);

    window.FokusCurrency?.bind(root);
    await Promise.all([loadCatalog(), loadVouchers()]);
    if (voucherMutation) syncVoucherMutation();
    return () => {
        disposed = true;
        releaseRouterGuard?.();
        releaseGenerated();
        window.removeEventListener("beforeunload", guardUnload);
        if (offcanvas) delete offcanvas.hide;
        voucherMutationListeners.delete(syncVoucherMutation);
        clearTimeout(searchTimer);
        state.detailController?.abort();
        drawer.dispose();
        actionModal?.dispose?.();
        actionDialog?.remove();
        window.disposeBackofficeRecordsPage?.(root);
    };
}
