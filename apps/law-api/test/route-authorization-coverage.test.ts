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
// Desde a etapa 3 (plano de 12/12/2026) a única forma aceita é `config.permission`, resolvido pelo gate em
// permission-gate.ts. O bloco da rota mostra `permission:` direto ou `config: nome`, em que `nome` é uma constante do
// mesmo arquivo declarada com `permission:` (as correções de expedição dividem uma). Rotas sem isso precisam estar em
// `intentionallyUnguarded`.
const guardPattern = /\bpermission: /;
const sharedConfigPattern = /\bconfig: ([A-Za-z_$][\w$]*)\b/;

function declaresPermission(source: string, name: string): boolean {
  return new RegExp(`const ${name} = \\{[^\n]*\\bpermission: `).test(source);
}

function guarded(source: string, block: string): boolean {
  if (guardPattern.test(block)) return true;
  const shared = sharedConfigPattern.exec(block);
  return shared !== null && declaresPermission(source, shared[1]);
}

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
  // Revogação das sessões de suporte pelo Fokus Cloud, mesma assinatura (REI-791, I4).
  'POST /internal/support-revocations',
  // Entradas de suporte por chamado, consultadas pelo Fokus Cloud com a mesma assinatura (ADR-0003).
  'POST /internal/support-ticket-accesses',
  // Números da fila de consultas aos tribunais por unidade, para o quadro de saúde do Fokus Cloud, com a mesma assinatura.
  'POST /internal/unit-consultation-status',
  // Unidades ativas do Law, pelo nome, para o Fokus Cloud ligar uma unidade da empresa, com a mesma assinatura.
  'POST /internal/unit-directory',
  'POST /internal/platform-notices',
  // Créditos dos canais pagos, concedidos pelo Fokus Cloud, com a mesma assinatura.
  'POST /internal/message-credits',
  // Entrada da Meta (WhatsApp): conferência do endereço com o código combinado e eventos com a assinatura dela sobre os bytes recebidos.
  'GET /webhooks/whatsapp',
  'POST /webhooks/whatsapp',
]);

function routeBlocks(source: string): Array<{ key: string; block: string; source: string }> {
  const lines = source.split('\n');
  const blocks: Array<{ key: string; block: string; source: string }> = [];
  lines.forEach((line, index) => {
    for (const match of line.matchAll(routePattern)) {
      const following = lines.slice(index, index + 40);
      const nextRoute = following.findIndex((candidate, offset) => offset > 0 && /app\.(get|post|put|patch|delete)/.test(candidate));
      const block = following.slice(0, nextRoute === -1 ? following.length : nextRoute).join('\n');
      blocks.push({ key: `${match[1].toUpperCase()} ${match[2]}`, block, source });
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
      .filter((route) => !guarded(route.source, route.block))
      .map((route) => `${route.file}: ${route.key}`);
    expect(unguarded).toEqual([]);
  });

  it('a lista explícita não contém rotas que deixaram de existir', () => {
    const existing = new Set(routes.map((route) => route.key));
    const stale = [...intentionallyUnguarded].filter((key) => !existing.has(key));
    expect(stale).toEqual([]);
  });
});
