import { test, expect } from '@playwright/test';

const uncertain = 'Atualize a página e confira a situação da conta';
const invitations = '**/api/backoffice/directory/users';
const resets = '**/api/backoffice/directory/users/empresa/USR_VISUAL/reset-mfa';

const fillInvite = async (page) => {
    await page.locator('#user-invite').click();
    await expect(page.locator('#user-company option[value="CMP_VISUAL"]')).toHaveCount(1);
    await page.locator('#user-name').fill('Conta Sintética');
    await page.locator('#user-email').fill('conta@example.test');
    await page.locator('#user-cpf').fill('52998224725');
    await page.locator('#user-company').selectOption('CMP_VISUAL');
    await page.locator('#user-external-role').selectOption('gestor');
};
const openReset = async (page) => {
    await page.route('**/api/backoffice/directory/users/empresa/USR_VISUAL', (route) => route.fulfill({ json: { id: 'USR_VISUAL', name: 'Ana Empresa', email: 'ana@example.test', type: 'empresa', status: 'ativa', memberships: [], mfa: { enabled: true, enabled_at: '2026-12-01T00:00:00Z' } } }));
    await page.locator('#users-list [data-user-action="details"]').click();
    await page.locator('#user-drawer-menu-trigger').click();
    await page.locator('#user-reset-mfa-item').click();
    await expect(page.locator('#user-action-dialog')).toBeVisible();
};
const operations = {
    convite: { url: invitations, prepare: fillInvite, form: '#user-form', submit: '#user-form-submit' },
    'segundo fator': { url: resets, prepare: openReset, form: '#user-action-form', submit: '#user-action-submit' },
};

for (const [name, { url, prepare, form, submit }] of Object.entries(operations)) {
    /** Conta os envios e responde como o teste pedir; as leituras seguem para o servidor de teste. */
    const intercept = async (page, reply) => {
        const sent = { count: 0 };
        await page.route(url, (route) => {
            if (route.request().method() !== 'POST') return route.fallback();
            sent.count += 1;
            return reply(route);
        });
        return sent;
    };
    const submitTwice = (page) => page.locator(form).evaluate((element) => {
        element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    for (const result of ['success', 'network-error']) {
        test(`${name}: envio simultâneo faz uma só requisição e não se repete ao voltar à página (${result})`, async ({ page }) => {
            let release;
            const gate = new Promise((resolve) => { release = resolve; });
            const errors = [];
            page.on('pageerror', (error) => errors.push(error.message));
            const sent = await intercept(page, async (route) => {
                await gate;
                return result === 'success' ? route.fulfill({ status: 201, json: { message: 'Concluído.' } }) : route.abort('failed');
            });
            await page.goto('/backoffice/usuarios');
            await prepare(page);
            await submitTwice(page);
            await expect.poll(() => sent.count).toBe(1);
            await page.evaluate(() => window.__backofficeRouter.navigate('companies'));
            await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
            await page.evaluate(() => window.__backofficeRouter.navigate('users'));
            await expect(page.locator('#user-invite')).toBeDisabled();
            await submitTwice(page);
            release();
            await expect(page.locator('#users-message')).toContainText(uncertain);
            await expect(page.locator('#user-invite')).toBeDisabled();
            expect(sent.count).toBe(1);
            expect(errors).toEqual([]);
        });
    }

    for (const status of [408, 422, 503]) {
        test(`${name}: trata HTTP ${status} conforme o resultado`, async ({ page }) => {
            const sent = await intercept(page, (route) => route.fulfill({ status, json: { message: 'Requisição recusada.' } }));
            await page.goto('/backoffice/usuarios');
            await prepare(page);
            await page.locator(submit).click();
            if (status === 422) {
                await expect(page.locator('#users-message')).toContainText('Requisição recusada.');
                await expect(page.locator(submit)).toBeEnabled();
                await page.locator(submit).click();
                await expect.poll(() => sent.count).toBe(2);
            } else {
                await expect(page.locator('#users-message')).toContainText(uncertain);
                await expect(page.locator(submit)).toBeDisabled();
                expect(sent.count).toBe(1);
            }
        });
    }
}

test('convite mantém reserva quando listagem falha após confirmação do envio', async ({ page }) => {
    let loads = 0;
    await page.route('**/api/backoffice/directory/users?**', async (route) => {
        loads += 1;
        if (loads > 1) return route.fulfill({ status: 503, json: { message: 'Listagem indisponível.' } });
        await route.continue();
    });
    await page.goto('/backoffice/usuarios');
    await expect(page.locator('#users-list tr')).toHaveCount(1);
    await fillInvite(page);
    await page.locator('#user-form-submit').click();
    await expect(page.locator('#users-message')).toContainText(uncertain);
    await expect(page.locator('#user-invite')).toBeDisabled();
});
