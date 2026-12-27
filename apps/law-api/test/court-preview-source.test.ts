import { describe, expect, it } from 'vitest';
import { CourtConsultationService, type CourtSource } from '../src/court-consultations.js';
import type { Pool } from 'mysql2/promise';

const pool = {} as Pool;

describe('fonte da prévia no describe (REI-863)', () => {
  it('devolve a primeira fonte que soube descrever, com o código dela', async () => {
    const silent: CourtSource = {
      code: 'djen',
      consult: async () => [],
      describe: async () => null,
    };
    const datajud: CourtSource = {
      code: 'datajud',
      consult: async () => [],
      describe: async () => ({
        class: { code: 283, name: 'Ação Penal' },
        subjects: [{ code: 3370, name: 'Roubo' }],
      }),
    };
    const service = new CourtConsultationService(pool, [silent, datajud], { timeoutMs: 100, maxAttempts: 1, retryBaseMs: 1, staleClaimMs: 1 });
    expect(await service.describe('05001234520238050001')).toEqual({
      source: 'datajud',
      description: {
        class: { code: 283, name: 'Ação Penal' },
        subjects: [{ code: 3370, name: 'Roubo' }],
      },
    });
  });

  it('leva à fonte o tribunal informado na unidade', async () => {
    const asked: unknown[] = [];
    const database = { execute: async () => [[{ court: 'Tribunal de Justiça da Bahia' }]] } as unknown as Pool;
    const service = new CourtConsultationService(database, [{
      code: 'datajud', consult: async () => [], describe: async (_cnj, _signal, court) => { asked.push(court); return null; },
    }], { timeoutMs: 100, maxAttempts: 1, retryBaseMs: 1, staleClaimMs: 1 });
    await service.describe('05001234520238050001', { organizationId: 'org', unitId: 'unidade' });
    expect(asked).toEqual(['Tribunal de Justiça da Bahia']);
  });

  it('devolve nulo quando nenhuma fonte responde', async () => {
    const service = new CourtConsultationService(pool, [{
      code: 'datajud',
      consult: async () => [],
      describe: async () => null,
    }], { timeoutMs: 100, maxAttempts: 1, retryBaseMs: 1, staleClaimMs: 1 });
    expect(await service.describe('05001234520238050001')).toBeNull();
  });
});
