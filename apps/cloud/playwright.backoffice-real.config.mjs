import { defineConfig } from '@playwright/test';

// Backoffice real (REI-793): interface de verdade, Laravel servido por
// `php artisan serve`, MySQL descartável, login interno com TOTP e um stub
// local do Mercado Pago. Pré-requisitos e ordem de execução em
// docs/09-operations/testing-and-quality.md.
const stubPort = process.env.MERCADO_PAGO_STUB_PORT || '8765';
// Segredo só de teste do webhook do Mercado Pago: o spec do lote de vouchers (REI-798)
// assina o webhook do checkout com ele. Fica no processo para o spec e para o servidor.
process.env.MERCADO_PAGO_WEBHOOK_SECRET ||= 'test-only-backoffice-real-webhook';

export default defineConfig({
    testDir: './tests/browser/real',
    testMatch: '*.spec.mjs',
    globalSetup: './tests/browser/real/global-setup.mjs',
    timeout: 60_000,
    workers: 1,
    fullyParallel: false,
    // Cada cenário consome um pagamento e estados irreversíveis; repetir mascararia falhas.
    retries: 0,
    expect: { timeout: 10_000 },
    reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
    outputDir: 'test-results/backoffice-real',
    use: {
        baseURL: 'https://localhost:8443',
        ignoreHTTPSErrors: true,
        colorScheme: 'light',
        locale: 'pt-BR',
        timezoneId: 'America/Bahia',
        trace: 'off',
        video: 'off',
        screenshot: 'off',
    },
    webServer: [
        {
            command: 'node tools/mercado-pago-stub.mjs',
            url: `http://127.0.0.1:${stubPort}/__health`,
            reuseExistingServer: false,
            timeout: 15_000,
        },
        {
            // --no-reload repassa o ambiente do processo (DB_*, MERCADO_PAGO_*) e
            // permite vários workers; sem ele o servidor relê só o arquivo .env.
            command: 'php artisan serve --host=127.0.0.1 --port=8000 --no-reload',
            url: 'http://127.0.0.1:8000/up',
            env: { PHP_CLI_SERVER_WORKERS: '4', MERCADO_PAGO_WEBHOOK_SECRET: process.env.MERCADO_PAGO_WEBHOOK_SECRET },
            reuseExistingServer: false,
            timeout: 60_000,
            // Com workers, o `php -S` abre um grupo de processos próprio e sobreviveria ao
            // SIGKILL padrão do Playwright, prendendo a porta 8000. O SIGTERM chega ao
            // `artisan serve`, que encerra o servidor e os workers antes de sair.
            gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
        },
        {
            command: 'node tools/security-homologation-proxy.mjs',
            // Porta HTTP de saúde do proxy; o Node não confia no certificado autoassinado da porta HTTPS.
            url: 'http://127.0.0.1:8444/up',
            reuseExistingServer: false,
            timeout: 30_000,
        },
    ],
});
