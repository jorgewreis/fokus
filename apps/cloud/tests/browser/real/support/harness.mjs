import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { navigateByMenu, showAreaTabs } from '../../support/backoffice-navigation.mjs';
import { applyFilters } from '../../support/list-filters.mjs';

// Utilitários compartilhados pela suíte do backoffice com servidor real.
export const BASE_URL = 'https://localhost:8443';
export const STUB_URL = `http://127.0.0.1:${process.env.MERCADO_PAGO_STUB_PORT || 8765}`;
export const CONTEXT_OPTIONS = { baseURL: BASE_URL, ignoreHTTPSErrors: true, locale: 'pt-BR', timezoneId: 'America/Bahia', colorScheme: 'light' };

export function credentialsPath() {
    const value = process.env.BACKOFFICE_REAL_CREDENTIALS;
    if (!value) throw new Error('Defina BACKOFFICE_REAL_CREDENTIALS com o arquivo gerado por tests/browser/real/fixture.php.');
    return value;
}

export function credentials() {
    return JSON.parse(readFileSync(credentialsPath(), 'utf8'));
}

/** Estado de sessão salvo pelo global setup, ao lado das credenciais (fora do repositório). */
export function storageStatePath(role) {
    return path.join(path.dirname(credentialsPath()), `sessao-${role}.json`);
}

export async function openAs(browser, role) {
    const context = await browser.newContext({ ...CONTEXT_OPTIONS, storageState: storageStatePath(role) });
    const page = await context.newPage();
    return { context, page };
}

/** Chamada à API a partir da página, com a sessão e o token CSRF reais do navegador. */
export async function api(page, method, apiPath, body) {
    return page.evaluate(async ({ method, apiPath, body }) => {
        const headers = { Accept: 'application/json' };
        if (method !== 'GET') {
            const csrf = await fetch('/api/csrf-token', { credentials: 'same-origin', cache: 'no-store' });
            headers['X-CSRF-TOKEN'] = (await csrf.json()).token;
            headers['Content-Type'] = 'application/json';
        }
        const response = await fetch(`/api${apiPath}`, {
            method, headers, credentials: 'same-origin', cache: 'no-store',
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            json = null;
        }
        return { status: response.status, body: json };
    }, { method, apiPath, body });
}

/** Chamadas que o stub do Mercado Pago recebeu para um pagamento. */
export async function stubCalls(providerPaymentId) {
    const response = await fetch(`${STUB_URL}/__requests`);
    const calls = await response.json();
    return calls.filter((call) => call.payment_id === providerPaymentId);
}

export const isRefundList = (response) => response.request().method() === 'GET' && /\/api\/backoffice\/refunds\?/.test(response.url());

/**
 * Entra pela raiz do backoffice e abre a página pelo menu (áreas e páginas,
 * REI-792 etapa 4a), como uma pessoa faria. O item é o id da página no registro.
 * Sob `php artisan serve`, o servidor embutido do PHP trata /backoffice/<página> como
 * PATH_INFO de public/backoffice/index.html e responde 404 antes de chegar à rota do
 * Laravel; por isso a suíte não usa links diretos nem recarrega uma rota profunda.
 */
export async function gotoBackofficePage(page, sidebarItem, pageId) {
    await page.goto('/backoffice');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', /.+/);
    await navigateByMenu(page, sidebarItem);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', pageId);
    // A troca de página é interna (pushState): o endereço muda sem recarregar o shell.
    const route = await page.evaluate((id) => window.BackofficePageRegistry[id].route, pageId);
    await expect(page).toHaveURL(new RegExp(`/backoffice/${route}$`));
}

export async function gotoPayments(page) {
    await gotoBackofficePage(page, 'pagamentos', 'pagamentos');
    await expect(page.locator('#billing-payments-list tr').first()).toBeVisible();
}

export async function openRefundsTab(page) {
    await showAreaTabs(page);
    const listed = page.waitForResponse(isRefundList);
    await page.locator('.backoffice-list-tabs').getByRole('link', { name: 'Reembolsos' }).click();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'refunds');
    await expect(page.locator('#billing-refunds-panel')).toBeVisible();
    return (await listed).json();
}

export async function filterRefunds(page, query) {
    const panel = page.locator('#billing-refunds-panel');
    await panel.getByLabel('Busca').fill(query);
    const listed = page.waitForResponse((response) => isRefundList(response) && new URL(response.url()).searchParams.get('q') === query);
    await applyFilters(panel);
    await listed;
    await expect(page.locator('#billing-refunds-list tr')).toHaveCount(1);
}

export async function openRefundDetail(page, query) {
    await filterRefunds(page, query);
    await page.locator('#billing-refunds-list').getByRole('button', { name: 'Ver detalhes do reembolso' }).click();
    await expect(page.locator('#billing-drawer')).toBeVisible();
    await expect(page.locator('#billing-detail-sections')).toBeVisible();
}

/** Abre o modal da ação financeira, informa o motivo e confirma; devolve a resposta do PATCH. */
export async function confirmRefundAction(page, { opener, reason, submit = 'Confirmar' }) {
    await page.locator('#billing-detail-sections').getByRole('button', { name: opener, exact: true }).click();
    await expect(page.locator('#billing-action-modal')).toHaveClass(/is-open/);
    await expect(page.locator('#billing-action-reason')).toBeFocused();
    await page.locator('#billing-action-reason').fill(reason);
    const patched = page.waitForResponse((response) => response.request().method() === 'PATCH' && /\/api\/backoffice\/refunds\/RFD/.test(response.url()));
    await page.locator('#billing-action-modal').getByRole('button', { name: submit, exact: true }).click();
    return patched;
}

export async function requestRefund(page, payment, amount, reason) {
    const created = await api(page, 'POST', '/backoffice/refunds', { payment_id: payment.id, amount, allowed_case: 'erro_tecnico', reason });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    return created.body;
}

export async function decideRefund(page, refundId, action, reason) {
    return api(page, 'PATCH', `/backoffice/refunds/${encodeURIComponent(refundId)}`, { action, reason });
}

/** Pressiona Tab (ou Shift+Tab) até o foco chegar ao elemento; só teclado. */
export async function tabTo(page, locator, { reverse = false, limit = 250 } = {}) {
    for (let presses = 0; presses < limit; presses += 1) {
        if (await locator.evaluate((element) => element === document.activeElement).catch(() => false)) return presses;
        await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
    }
    throw new Error(`O foco não chegou ao elemento em ${limit} tabulações.`);
}
