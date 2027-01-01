import { expect, test } from '@playwright/test';

// REI-773: cabeçalhos de segurança em todas as respostas do front. O build do e2e usa as origens do CI
// (API em 127.0.0.1:3401, site da Vara em 127.0.0.1:3499).
for (const path of ['/signed-out', '/robots.txt', '/rota-que-nao-existe']) {
  test(`sends the security headers on ${path}`, async ({ request }) => {
    const headers = (await request.get(path)).headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toContain('camera=()');
    expect(headers['x-robots-tag']).toContain('noindex');
  });
}

const scriptsOf = (policy: string) => policy.split('; ').find((part) => part.startsWith('script-src '));

test('a página só roda script com o número dela, que muda a cada resposta', async ({ request }) => {
  const first = (await request.get('/signed-out')).headers();
  const second = (await request.get('/signed-out')).headers();
  const policy = first['content-security-policy']!;
  expect(scriptsOf(policy)).toMatch(/^script-src 'self' 'nonce-[A-Za-z0-9+/=]{24}' 'strict-dynamic'$/);
  expect(scriptsOf(second['content-security-policy']!)).not.toBe(scriptsOf(policy));
  expect(first['content-security-policy-report-only']).toBeUndefined();
  for (const part of ["default-src 'self'", "connect-src 'self' http://127.0.0.1:3401", 'frame-src http://127.0.0.1:3499', "object-src 'none'", 'frame-ancestors ']) expect(policy).toContain(part);
});

test('endereço com cara de arquivo não escapa da política', async ({ request }) => {
  for (const path of ['/processos/qualquer.js', '/legado/qualquer', '/legado/%E0%A4%A', '/nada.png']) {
    expect(scriptsOf((await request.get(path)).headers()['content-security-policy'] ?? ''), path).toContain("'strict-dynamic'");
  }
});

test('código injetado na página não roda', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (message) => { if (/Content Security Policy/i.test(message.text())) blocked.push(message.text()); });
  await page.goto('/signed-out');
  // O tema saiu do script do próprio Law, que tem o número.
  await expect(page.locator('html')).toHaveAttribute('data-law-theme', /light|dark/);
  expect(blocked).toEqual([]);
  await page.evaluate(() => {
    const holder = document.createElement('div');
    holder.innerHTML = '<img src="/nao-existe.png" onerror="window.__injetado = true">';
    document.body.append(holder);
  });
  await expect.poll(() => blocked.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as { __injetado?: boolean }).__injetado)).toBeUndefined();
});
