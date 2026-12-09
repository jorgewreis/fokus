import { describe, expect, it } from 'vitest';
import type { Pool, ResultSetHeader } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { latestMovement, ProcessListService, situationLabel } from '../src/processes.js';

const session = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-server', cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
} as LawSession;

describe('situação do processo (REI-658)', () => {
  it('toma o andamento de maior data e ignora entradas sem título', () => {
    expect(latestMovement([{ date: '2026-11-30', title: 'A' }, { date: '2026-12-02', title: 'B' }, { date: '2026-12-09', title: ' ' }]))
      .toEqual({ date: '2026-12-02', title: 'B' });
    expect(latestMovement(JSON.stringify([{ date: '2026-01-01', title: 'C' }]))).toEqual({ date: '2026-01-01', title: 'C' });
    expect(latestMovement([])).toBeNull();
    expect(latestMovement(null)).toBeNull();
    expect(latestMovement('não é json')).toBeNull();
  });

  it('deriva o estado do nome do último andamento', () => {
    expect(situationLabel('Conclusão')).toBe('Concluso');
    expect(situationLabel('Conclusos os autos para despacho')).toBe('Concluso');
    expect(situationLabel('Remetidos os autos para o Tribunal')).toBe('Em grau de recurso');
    expect(situationLabel('Recebido o recurso de apelação')).toBe('Em grau de recurso');
    expect(situationLabel('Arquivamento definitivo')).toBe('Arquivado');
    expect(situationLabel('Suspensão ou Sobrestamento')).toBe('Suspenso');
    expect(situationLabel('Juntada de petição')).toBe('Em andamento');
  });

  it('grava a situação manual mesmo quando o DataJud já trouxe movimentação', async () => {
    const written: unknown[][] = [];
    const pool = { execute: async (_sql: string, values: unknown[]) => {
      written.push(values);
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    } } as unknown as Pool;
    expect(await new ProcessListService(pool).setManualSituation(session, 'p1', 'Em andamento')).toBe('ok');
    expect(written[0]).toEqual(['Em andamento', 'synthetic-org', 'synthetic-unit', 'p1']);
  });

  it('grava a situação manual e limpa com texto vazio', async () => {
    const written: unknown[][] = [];
    const pool = { execute: async (_sql: string, values: unknown[]) => {
      written.push(values);
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    } } as unknown as Pool;
    const service = new ProcessListService(pool);
    expect(await service.setManualSituation(session, 'p1', '  Em instrução  ')).toBe('ok');
    expect(await service.setManualSituation(session, 'p1', '  ')).toBe('ok');
    expect(written[0]![0]).toBe('Em instrução');
    expect(written[1]![0]).toBeNull();
  });

  it('na lista, a situação da unidade prevalece sobre o andamento do DataJud e permanece editável', async () => {
    const rows = [
      {
        processId: 'p1', cnjDigits: '00000015920268050001', className: 'Ação Penal', confidentialityLevel: 0,
        createdAt: '2026-12-01T12:00:00.000Z', manualSituation: 'Em andamento',
        subjectNames: null, datajudEntries: [{ date: '2026-12-02', title: 'Conclusão sintética' }],
        lastConsultedAt: '2026-12-06T15:00:00.000Z', lastConsultedSource: 'datajud', hasNews: 0,
      },
      {
        processId: 'p2', cnjDigits: '00000024420268050001', className: null, confidentialityLevel: 0,
        createdAt: '2026-12-02T12:00:00.000Z', manualSituation: null,
        subjectNames: null, datajudEntries: [{ date: '2026-12-02', title: 'Conclusão sintética' }],
        lastConsultedAt: null, lastConsultedSource: null, hasNews: 0,
      },
    ];
    const pool = { execute: async () => [rows, []] } as unknown as Pool;
    const [withManual, fromDatajud] = await new ProcessListService(pool).list(session, 'administrator', { limit: 50 });
    expect(withManual).toMatchObject({
      situation: { text: 'Em andamento', origin: 'manual' },
      situationEditable: true,
    });
    expect(fromDatajud).toMatchObject({
      situation: { text: 'Concluso', movement: 'Conclusão sintética', origin: 'datajud' },
      situationEditable: true,
    });
  });
});
