import { describe, expect, it } from 'vitest';
import type { Pool, ResultSetHeader } from 'mysql2/promise';
import { isLawProcess, isLawProcessRegistration, lawProcessDefendantRegistrationSchema } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { defendantCpfHash, DefendantService, DuplicateDefendantError, InvalidCpfError } from '../src/processes.js';

const secret = 'synthetic-secret-with-at-least-32-bytes!!';
const validCpf = '529.982.247-25';
const session: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-server', cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};

function fakePool(duplicate = false) {
  const inserted: unknown[][] = [];
  const execute = async (sql: string, values: readonly unknown[] = []) => {
    if (sql.includes('INSERT INTO law_process_defendants')) {
      if (duplicate) throw Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' });
      inserted.push([...values]);
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) return [{ affectedRows: 1 } as ResultSetHeader, []];
    return [[{ createdAt: new Date('2026-12-07T12:00:00.000Z') }], []];
  };
  return { pool: { execute } as unknown as Pool, inserted };
}

describe('réus do processo (REI-658)', () => {
  it('cadastra o réu guardando só o HMAC e os quatro últimos dígitos do CPF', async () => {
    const { pool, inserted } = fakePool();
    const result = await new DefendantService(pool, secret).add(session, 'process-1', { fullName: ' Réu sintético ', cpf: validCpf });
    expect(result).toMatchObject({ fullName: 'Réu sintético', cpfLast4: '4725' });
    const values = inserted[0]!;
    expect(values).toContain(defendantCpfHash('52998224725', secret));
    expect(values).not.toContain('52998224725');
    expect(values).not.toContain(validCpf);
    expect(JSON.stringify(result)).not.toContain('52998224725');
  });

  it('não cadastra o réu sem CPF válido', async () => {
    const { pool, inserted } = fakePool();
    const service = new DefendantService(pool, secret);
    await expect(service.add(session, 'process-1', { fullName: 'Réu sintético', cpf: '' })).rejects.toBeInstanceOf(InvalidCpfError);
    await expect(service.add(session, 'process-1', { fullName: 'Réu sintético', cpf: '111.111.111-11' })).rejects.toBeInstanceOf(InvalidCpfError);
    await expect(service.add(session, 'process-1', { fullName: 'Réu sintético', cpf: '529.982.247-26' })).rejects.toBeInstanceOf(InvalidCpfError);
    await expect(service.add(session, 'process-1', { fullName: '   ', cpf: validCpf })).rejects.toBeInstanceOf(InvalidCpfError);
    expect(inserted).toHaveLength(0);
  });

  it('recusa o mesmo CPF duas vezes no mesmo processo', async () => {
    const { pool } = fakePool(true);
    await expect(new DefendantService(pool, secret).add(session, 'process-1', { fullName: 'Réu sintético', cpf: validCpf }))
      .rejects.toBeInstanceOf(DuplicateDefendantError);
  });

  it('o hash do CPF do réu não coincide com o identificador de usuário', () => {
    expect(defendantCpfHash('52998224725', secret)).toMatch(/^[0-9a-f]{64}$/);
    expect(defendantCpfHash('52998224725', secret)).not.toBe(defendantCpfHash('52998224725', `${secret}x`));
  });

  it('o contrato exige nome e CPF para o réu, e o nome do réu deixa de ser obrigatório no processo', () => {
    expect(lawProcessDefendantRegistrationSchema.required).toEqual(['fullName', 'cpf']);
    expect(isLawProcessRegistration({ cnj: '0000832-36.1997.8.19.0001', confidentialityLevel: 0 })).toBe(true);
    expect(isLawProcessRegistration({ cnj: '0000832-36.1997.8.19.0001', defendantName: null, confidentialityLevel: 0 })).toBe(true);
    expect(isLawProcess({
      organizationId: 'o', unitId: 'u', id: 'p', cnj: '0000832-36.1997.8.19.0001', defendantName: null, confidentialityLevel: 0,
      className: null, subjects: [], legalPriorities: [], createdAt: '2026-12-07T12:00:00.000Z',
    })).toBe(true);
  });
});
