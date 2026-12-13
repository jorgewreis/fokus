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

test('keeps the enforced frame-ancestors header and adds a report-only policy that allows only the known origins', async ({ request }) => {
  const headers = (await request.get('/signed-out')).headers();
  // A política obrigatória segue só com frame-ancestors; a nova não bloqueia nada.
  expect(headers['content-security-policy']).toMatch(/^frame-ancestors /);
  const policy = headers['content-security-policy-report-only'];
  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("connect-src 'self' http://127.0.0.1:3401");
  expect(policy).toContain('frame-src http://127.0.0.1:3499');
  expect(policy).toContain("object-src 'none'");
});
