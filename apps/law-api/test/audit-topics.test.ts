import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { LAW_PERMISSION_IDS } from '@fokus/contracts';
import { AUDIT_TOPICS, changesOf, describeAudit, topicsOf } from '../src/audit-text.js';
import { AuditArchiver, retainUntil, retentionOf } from '../src/audit-retention.js';

const sourceDir = fileURLToPath(new URL('../src/', import.meta.url));
const text = readdirSync(sourceDir).filter((name) => name.endsWith('.ts')).map((name) => readFileSync(join(sourceDir, name), 'utf8')).join('\n');

/** Literais com cara de código de evento que não são eventos: origens de leitura de sigilo. */
const NOT_EVENTS = new Set(['process.lookup', 'process.registry_reuse', 'message.preview']);
const EVENT_LITERAL = /['`]((?:authorization|process|person|work|agenda|unit|message|analytics)\.[a-z_]+(?:\.[a-z_]+|\.\$\{\w+\})*)['`]/g;

function eventCodes(): string[] {
  const codes = new Set<string>();
  for (const match of text.matchAll(EVENT_LITERAL)) {
    const code = match[1]!.replace(/\$\{\w+\}/g, 'x');
    if (code.endsWith('.ts')) continue;
    if (!(LAW_PERMISSION_IDS as readonly string[]).includes(code) && !NOT_EVENTS.has(code)) codes.add(code);
  }
  return [...codes].sort();
}

describe('assuntos da auditoria (REI-839)', () => {
  it('todo código de evento gravado cai em exatamente um assunto da tela', () => {
    const codes = eventCodes();
    expect(codes.length).toBeGreaterThan(90);
    const wrong = codes.map((code) => [code, topicsOf(code)] as const).filter(([, topics]) => topics.length !== 1);
    expect(wrong).toEqual([]);
  });

  it('todo evento tem frase, mesmo sem texto próprio, e o antes e depois legível', () => {
    for (const code of eventCodes()) {
      const described = describeAudit(code, 'r1', {}, { actor: 'Ana', affected: null }, 'work_item');
      expect(described, code).not.toBeNull();
      expect(AUDIT_TOPICS).toContain(described!.topic);
    }
    const generic = describeAudit('work.task.updated', 't1', { changes: { dueAt: { from: '2026-12-01T15:00:00.000Z', to: '2026-12-02T15:00:00.000Z' }, cpf: { from: '[protegido]', to: '[protegido]' } } },
      { actor: 'Ana', affected: null }, 'work_item')!;
    expect(generic).toEqual({ topic: 'work', text: 'Ana alterou uma tarefa.', changes: [
      { label: 'Prazo', before: '01/12/2026 15:00 UTC', after: '02/12/2026 15:00 UTC' }, { label: 'Cpf', before: '[protegido]', after: '[protegido]' },
    ] });
    expect(describeAudit('process.content.accessed', 'p1', { source: 'process.lookup' }, { actor: 'Ana', affected: null }, 'process')!.text)
      .toBe('Ana consultou o conteúdo de um processo sigiloso.');
    expect(describeAudit('process.situation.changed', 'p1', { changes: { situation: { from: null, to: 'Suspenso' } } },
      { actor: 'Ana', affected: null }, 'process')!.text).toBe('Ana alterou a situação do processo.');
    expect(describeAudit('process.inclusion.granted', 'p1', { includedSubject: 'bruno' },
      { actor: 'Ana', affected: 'Bruno' }, 'process')!.text).toBe('Ana concedeu inclusão a Bruno.');
    expect(changesOf({ changes: { confidentialityLevel: { from: 0, to: 3 } } })).toEqual([
      { label: 'Grau de sigilo', before: 'Público', after: 'Sigilo médio' },
    ]);
    expect(changesOf({})).toEqual([]);
  });

  it('retenção por categoria, com o sigilo guardado por mais tempo', () => {
    expect(retentionOf('process.content.accessed')).toEqual({ category: 'confidential_access', years: 20 });
    expect(retentionOf('process.inclusion.granted')).toEqual({ category: 'confidential_access', years: 20 });
    expect(retentionOf('process.updated')).toEqual({ category: 'process', years: 10 });
    expect(retentionOf('authorization.member.suspended')).toEqual({ category: 'authorization', years: 10 });
    expect(retentionOf('message.sent')).toEqual({ category: 'messages', years: 2 });
    expect(retentionOf('work.task.updated')).toEqual({ category: 'work', years: 5 });
    expect(retentionOf('desconhecido.x')).toEqual({ category: 'other', years: 5 });
    expect(retainUntil(new Date('2026-02-28T23:00:00Z'), 10)).toBe('2036-02-28');
  });

  it('o arquivamento copia os eventos fora da janela, com a categoria, e registra a execução', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const execute = vi.fn(async (sql: string, values: unknown[] = []) => {
      calls.push([sql, values]);
      if (sql.startsWith('SELECT')) {
        return calls.filter(([query]) => query.startsWith('SELECT')).length === 1
          ? [[{ eventId: 'e1', action: 'process.content.accessed', occurredAt: '2024-01-10T12:00:00Z' }, { eventId: 'e2', action: 'work.task.updated', occurredAt: '2024-01-11T12:00:00Z' }], []]
          : [[], []];
      }
      return [{ affectedRows: 1 }, []];
    });
    const archived = await new AuditArchiver({ execute } as never, 2).run(new Date('2026-12-16T00:00:00Z'));
    expect(archived).toBe(2);
    const copies = calls.filter(([sql]) => sql.includes('INSERT IGNORE INTO law_audit_events_archive'));
    expect(copies.map(([, values]) => values)).toEqual([['confidential_access', '2044-01-10', 'e1'], ['work', '2029-01-11', 'e2']]);
    expect(calls.some(([sql]) => /UPDATE|DELETE/.test(sql))).toBe(false);
    expect(calls.at(-1)![0]).toContain('INSERT INTO law_audit_archive_runs');
  });
});
