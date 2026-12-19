import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import {
  auditDiff, auditRequestContext, partialIp, recordAudit, REDACTED, registerAuditContext, runWithAuditContext, summarizeUserAgent,
} from '../src/audit-log.js';
import { syntheticSession } from './helpers/route-app.js';

const sourceDir = fileURLToPath(new URL('../src/', import.meta.url));
const sources = readdirSync(sourceDir).filter((name) => name.endsWith('.ts')).map((name) => ({ name, text: readFileSync(join(sourceDir, name), 'utf8') }));

describe('auditoria central (REI-839)', () => {
  it('só audit-log.ts grava em law_audit_events e só audit-retention.ts no arquivo frio', () => {
    const writers = sources.filter((source) => /INSERT\s+(IGNORE\s+)?INTO\s+law_audit_events\b(?!_)/i.test(source.text)).map((source) => source.name);
    expect(writers).toEqual(['audit-log.ts']);
    const archivers = sources.filter((source) => /INTO\s+law_audit_events_archive\b/i.test(source.text)).map((source) => source.name);
    expect(archivers).toEqual(['audit-retention.ts']);
  });

  it('guarda só a parte de rede do IP e só navegador e sistema do user agent', () => {
    expect(partialIp('203.0.113.45')).toBe('203.0.113.x');
    expect(partialIp('::ffff:198.51.100.7')).toBe('198.51.100.x');
    expect(partialIp('2001:db8:85a3:8d3:1319:8a2e:370:7348')).toBe('2001:db8:85a3::x');
    expect(partialIp(undefined)).toBeNull();
    expect(summarizeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131 · Windows');
    expect(summarizeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari 18 · iOS');
    expect(summarizeUserAgent('curl/8.0')).toBe('Outro cliente');
  });

  it('calcula o antes e o depois só dos campos que mudaram, com os sensíveis redigidos', () => {
    expect(auditDiff({ title: 'A', cpf: '111', status: 'open', email: null }, { title: 'B', cpf: '222', status: 'open', email: 'x@y' })).toEqual({
      cpf: { from: REDACTED, to: REDACTED }, email: { from: null, to: REDACTED }, title: { from: 'A', to: 'B' },
    });
  });

  it('grava o contexto da requisição, o diff e o motivo junto com os dados do evento', async () => {
    const execute = vi.fn(async () => [{ affectedRows: 2 }, []]);
    const result = await runWithAuditContext({ requestId: 'req-1', clientIp: '203.0.113.x', userAgent: 'Chrome 131 · Windows' },
      () => recordAudit({ execute } as never, syntheticSession, [
        { action: 'work.task.updated', resourceType: 'work_item', resourceId: 't1', data: { source: 'tela' }, before: { title: 'A' }, after: { title: 'B' }, reason: 'ajuste' },
        { action: 'process.content.accessed', resourceType: 'process', resourceId: 'p1', data: { source: 'process.lookup' } },
      ]));
    expect(result.affectedRows).toBe(2);
    const [sql, values] = execute.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/^INSERT INTO law_audit_events/);
    expect(values).toHaveLength(24);
    expect(values.slice(1, 9)).toEqual(['synthetic-org', 'synthetic-unit', syntheticSession.issuer, syntheticSession.subject,
      'work.task.updated', 'work_item', 't1', JSON.stringify({ source: 'tela', changes: { title: { from: 'A', to: 'B' } }, reason: 'ajuste' })]);
    expect(values.slice(9, 12)).toEqual(['req-1', '203.0.113.x', 'Chrome 131 · Windows']);
    expect(values.slice(13, 20)).toEqual(['synthetic-org', 'synthetic-unit', syntheticSession.issuer, syntheticSession.subject,
      'process.content.accessed', 'process', 'p1']);
  });

  it('fora de requisição o contexto fica nulo, e nenhum evento não grava nada', async () => {
    expect(auditRequestContext()).toEqual({ requestId: null, clientIp: null, userAgent: null });
    const execute = vi.fn();
    await recordAudit({ execute } as never, syntheticSession, []);
    expect(execute).not.toHaveBeenCalled();
  });

  it('o request id do evento é o reqId da requisição, que vai no log da API', async () => {
    const app = Fastify({ genReqId: () => 'req-from-log' });
    registerAuditContext(app);
    app.get('/probe', async () => { await new Promise((resolve) => setTimeout(resolve, 1)); return auditRequestContext(); });
    const response = await app.inject({ url: '/probe', headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0' } });
    expect(response.json()).toEqual({ requestId: 'req-from-log', clientIp: '127.0.0.x', userAgent: 'Firefox 133 · Linux' });
    await app.close();
  });
});
