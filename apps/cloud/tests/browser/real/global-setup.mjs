import { chromium } from '@playwright/test';
import { CONTEXT_OPTIONS, STUB_URL, credentials, storageStatePath } from './support/harness.mjs';
import { assertRfc6238Vector, millisecondsUntilNextWindow, totp } from './support/totp.mjs';

// Entra uma única vez com cada administrador sintético pela tela real
// (/?acesso=administrativo: e-mail, senha e código TOTP) e salva o estado da
// sessão. O servidor recusa reutilizar um código na mesma janela de 30 s, por
// isso os specs reaproveitam estes estados em vez de repetir o login.
async function submitCode(page, secret) {
    await page.locator('#platform-access-code').fill(totp(secret));
    const verified = page.waitForResponse((response) => response.url().endsWith('/api/backoffice/auth/verify-mfa'));
    await page.getByRole('button', { name: 'Validar acesso' }).click();
    return (await verified).status();
}

async function login(browser, role, admin) {
    const context = await browser.newContext(CONTEXT_OPTIONS);
    try {
        const page = await context.newPage();
        await page.goto('/?acesso=administrativo');
        await page.locator('#platform-access-email').fill(admin.email);
        await page.locator('#platform-access-password').fill(admin.password);
        await page.getByRole('button', { name: 'Continuar' }).click();
        await page.locator('#platform-access-code').waitFor({ state: 'visible' });
        let status = await submitCode(page, admin.totp_secret);
        if (status === 422) {
            // Código da janela atual já consumido (execução anterior há menos de 30 s):
            // espera a próxima janela e tenta uma única vez, sem repetir o mesmo código.
            await page.waitForTimeout(millisecondsUntilNextWindow() + 500);
            status = await submitCode(page, admin.totp_secret);
        }
        if (status !== 200) throw new Error(`Login de ${role} recusado (HTTP ${status}).`);
        await page.waitForURL(/\/backoffice\/?$/);
        await page.locator('#page-content[data-backoffice-page]').waitFor();
        await context.storageState({ path: storageStatePath(role) });
    } finally {
        await context.close();
    }
}

export default async function globalSetup() {
    assertRfc6238Vector();
    const health = await fetch(`${STUB_URL}/__health`);
    if (!health.ok) throw new Error('Stub do Mercado Pago indisponível.');
    const { admins } = credentials();
    const browser = await chromium.launch();
    try {
        for (const [role, admin] of Object.entries(admins)) {
            await login(browser, role, admin);
        }
    } finally {
        await browser.close();
    }
}
