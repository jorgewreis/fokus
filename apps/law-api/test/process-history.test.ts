import { describe, expect, it } from 'vitest';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { isProcessHistoryEvent, ProcessHistoryService } from '../src/process-history.js';

const session = {
  issuer: 'https://issuer.example',
  subject: 'ana',
  tenant: { organizationId: 'org', unitId: 'unit' },
} as const;

describe('histórico do processo (REI-858)', () => {
  it('filtra updates só com sigilo ou classe; situação e inclusões entram inteiras', () => {
    expect(isProcessHistoryEvent('process.updated', { changed: ['subjects'] })).toBe(false);
    expect(isProcessHistoryEvent('process.updated', { changed: ['confidentialityLevel'] })).toBe(true);
    expect(isProcessHistoryEvent('process.updated', { changes: { className: { from: 'A', to: 'B' } } })).toBe(true);
    expect(isProcessHistoryEvent('process.situation.changed', {})).toBe(true);
    expect(isProcessHistoryEvent('process.inclusion.granted', {})).toBe(true);
    expect(isProcessHistoryEvent('process.content.accessed', {})).toBe(false);
  });

  it('lista eventos do processo com frase, autor e antes/depois', async () => {
    const rows = [
      {
        id: 'e1', occurredAt: '2026-12-16T21:00:00.000Z', action: 'process.updated', resourceType: 'process',
        resourceId: 'p1', actorSubject: 'ana',
        eventData: JSON.stringify({
          changed: ['confidentialityLevel'],
          previousConfidentialityLevel: 0,
          confidentialityLevel: 3,
          changes: { confidentialityLevel: { from: 0, to: 3 } },
        }),
      },
      {
        id: 'e2', occurredAt: '2026-12-16T20:00:00.000Z', action: 'process.updated', resourceType: 'process',
        resourceId: 'p1', actorSubject: 'ana',
        eventData: JSON.stringify({ changed: ['subjects'] }),
      },
      {
        id: 'e3', occurredAt: '2026-12-16T19:00:00.000Z', action: 'process.situation.changed', resourceType: 'process',
        resourceId: 'p1', actorSubject: 'ana',
        eventData: JSON.stringify({
          origin: 'manual',
          changes: { situation: { from: null, to: 'Suspenso' }, origin: { from: null, to: 'manual' } },
        }),
      },
      {
        id: 'e4', occurredAt: '2026-12-16T18:00:00.000Z', action: 'process.inclusion.granted', resourceType: 'process',
        resourceId: 'p1', actorSubject: 'ana',
        eventData: JSON.stringify({ includedSubject: 'bruno' }),
      },
    ];
    const pool = {
      execute: async (sql: string, values: unknown[] = []) => {
        if (sql.includes('FROM law_audit_events')) {
          const allowed = new Set(values.slice(3).map(String));
          return [rows.filter((row) => allowed.has(row.action)) as RowDataPacket[], []];
        }
        if (sql.includes('FROM law_user_unit_assignments')) {
          return [[{ subject: 'ana', name: 'Ana' }, { subject: 'bruno', name: 'Bruno' }] as RowDataPacket[], []];
        }
        throw new Error(sql);
      },
    } as unknown as Pool;

    const withInclusions = await new ProcessHistoryService(pool).list(session as never, 'p1', { includeInclusions: true });
    expect(withInclusions.events.map((event) => event.id)).toEqual(['e1', 'e3', 'e4']);
    expect(withInclusions.events[0]).toMatchObject({
      text: 'Ana alterou o cadastro do processo.',
      actor: { subject: 'ana', name: 'Ana' },
      changes: [{ label: 'Grau de sigilo', before: 'Público', after: 'Sigilo médio' }],
    });
    expect(withInclusions.events[1]).toMatchObject({
      text: 'Ana alterou a situação do processo.',
      changes: [
        { label: 'Situação', before: '—', after: 'Suspenso' },
        { label: 'Origem', before: '—', after: 'Manual' },
      ],
    });
    expect(withInclusions.events[2]).toMatchObject({
      text: 'Ana concedeu inclusão a Bruno.',
      changes: [],
    });

    // Sem process.inclusions.manage (juiz/lead): roster de inclusões não sai (achado de segurança).
    const metadataOnly = await new ProcessHistoryService(pool).list(session as never, 'p1', { includeInclusions: false });
    expect(metadataOnly.events.map((event) => event.id)).toEqual(['e1', 'e3']);
  });
});
