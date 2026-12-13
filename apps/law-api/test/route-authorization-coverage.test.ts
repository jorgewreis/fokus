import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guarda de cobertura (REI-500): cada rota registrada em src/ precisa, no seu bloco de código,
 * de uma verificação de sessão ou de permissão. Rotas públicas ou de sessão ficam em lista
 * explícita, para que uma nova rota sem verificação falhe o teste em vez de passar despercebida.
 */
const sourceDir = join(__dirname, '..', 'src');
const routePattern = /app\.(get|post|put|patch|delete)(?:<[^>]*>)?\('([^']+)'/g;
// `permission: ` é a forma nova (config.permission resolvido pelo gate em permission-gate.ts); lawContext/lawSessionOf leem o
// resultado. As demais são auxiliares locais que verificam permissão antes de agir e ainda não migraram.
const guardPattern = /\b(authorize|handle|guard|run|correct|write)\(|authorizationService\.resolve|hasLawPermission\(|requireSession|lawSession|\bsession\(request\)|\bpermission: |lawContext\(|lawSessionOf\(/;

// Rotas que não exigem permissão de módulo: autenticação, sessão, saúde e projeção interna por segredo.
const intentionallyUnguarded = new Set([
  'POST /auth/exchange',
  'POST /auth/support-exchange',
  'GET /auth/session',
  'GET /auth/csrf',
  'POST /auth/logout',
  'GET /health',
  'GET /health/live',
  'GET /health/ready',
  'POST /internal/unit-projections',
  // Assinatura HMAC do Fokus Cloud, como a projeção de lotação (REI-719).
  'POST /internal/unit-summaries',
]);

function routeBlocks(source: string): Array<{ key: string; block: string }> {
  const lines = source.split('\n');
  const blocks: Array<{ key: string; block: string }> = [];
  lines.forEach((line, index) => {
    for (const match of line.matchAll(routePattern)) {
      const following = lines.slice(index, index + 40);
      const nextRoute = following.findIndex((candidate, offset) => offset > 0 && /app\.(get|post|put|patch|delete)/.test(candidate));
      const block = following.slice(0, nextRoute === -1 ? following.length : nextRoute).join('\n');
      blocks.push({ key: `${match[1].toUpperCase()} ${match[2]}`, block });
    }
  });
  return blocks;
}

describe('cobertura de autorização das rotas', () => {
  const files = readdirSync(sourceDir).filter((file) => file.endsWith('.ts'));
  const routes = files.flatMap((file) => routeBlocks(readFileSync(join(sourceDir, file), 'utf8'))
    .map((route) => ({ file, ...route })));

  it('encontra rotas registradas', () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it('toda rota tem verificação de sessão ou permissão, ou está na lista explícita', () => {
    const unguarded = routes
      .filter((route) => !intentionallyUnguarded.has(route.key))
      .filter((route) => !guardPattern.test(route.block))
      .map((route) => `${route.file}: ${route.key}`);
    expect(unguarded).toEqual([]);
  });

  it('a lista explícita não contém rotas que deixaram de existir', () => {
    const existing = new Set(routes.map((route) => route.key));
    const stale = [...intentionallyUnguarded].filter((key) => !existing.has(key));
    expect(stale).toEqual([]);
  });
});
