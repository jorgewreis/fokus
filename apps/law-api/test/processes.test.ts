import { describe, expect, it } from 'vitest';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { isLawProcessRegistration, isValidCnjNumber } from '@fokus/contracts';
import { formatCnjNumber, ProcessService } from '../src/processes.js';
import type { LawSession } from '@fokus/auth';

const cnj = '0000832-36.1997.8.19.0001';
const sessionFor = (unitId: string, subject = 'synthetic-server'): LawSession => ({
  issuer: 'https://cloud.synthetic.test',
  subject,
  issuedAt: Date.now(),
  authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId },
});

function createFakePool() {
  const records = new Map<string, {
    processId: string;
    cnjDigits: string;
    defendantName: string;
    confidentialityLevel: number;
    createdAt: Date;
  }>();
  const audit: Array<{ action: string; resourceId: string; eventData: string }> = [];

  const execute = async (sql: string, values: readonly unknown[] = []) => {
    if (sql.includes('INSERT INTO law_processes')) {
      const [organizationId, unitId, processId, cnjDigits, defendantName, confidentialityLevel, createdByIssuer, createdBySubject] = values;
      const key = `${organizationId}/${unitId}/${cnjDigits}`;
      if (records.has(key)) return [{ affectedRows: 0 } as ResultSetHeader, []];
      records.set(key, {
        processId: String(processId), cnjDigits: String(cnjDigits), defendantName: String(defendantName),
        confidentialityLevel: Number(confidentialityLevel), createdAt: new Date('2026-12-03T12:00:00.000Z'),
        createdByIssuer: String(createdByIssuer), createdBySubject: String(createdBySubject),
      });
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('FROM law_processes')) {
      const [organizationId, unitId, cnjDigits] = values;
      const row = records.get(`${organizationId}/${unitId}/${cnjDigits}`);
      return [[...(row ? [row] : [])] as Array<RowDataPacket & typeof row>, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) {
      const [, , , , , action, resourceId, eventData] = values;
      audit.push({ action: String(action), resourceId: String(resourceId), eventData: String(eventData) });
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    throw new Error(`Unexpected SQL in process test: ${sql}`);
  };

  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute,
  } as unknown as PoolConnection;
  const pool = {
    getConnection: async () => connection,
    execute,
  } as unknown as Pool;
  return { pool, audit };
}

describe('Law process registry', () => {
  it('validates CNJ format and modulo-97 check digit', () => {
    expect(isValidCnjNumber(cnj)).toBe(true);
    expect(isValidCnjNumber(cnj.replaceAll(/\D/g, ''))).toBe(true);
    expect(isValidCnjNumber('0000832-37.1997.8.19.0001')).toBe(false);
    expect(isValidCnjNumber('0000832 36.1997.8.19.0001')).toBe(false);
    expect(formatCnjNumber('00008323619978190001')).toBe(cnj);
    expect(isLawProcessRegistration({ cnj, defendantName: 'Réu sintético', confidentialityLevel: 3 })).toBe(true);
    expect(isLawProcessRegistration({ cnj, defendantName: ' Réu sintético', confidentialityLevel: 3 })).toBe(false);
    expect(isLawProcessRegistration({ cnj, defendantName: 'Réu sintético', confidentialityLevel: 3, unitId: 'spoof' })).toBe(false);
  });

  it('creates once per unit, reuses the record without overwriting it, and keeps audit data minimal', async () => {
    const { pool, audit } = createFakePool();
    const processes = new ProcessService(pool);
    const first = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, defendantName: 'Réu sintético', confidentialityLevel: 2,
    });
    const reused = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj: cnj.replaceAll(/\D/g, ''), defendantName: 'Nome alternativo ignorado', confidentialityLevel: 0,
    });
    const otherUnit = await processes.createOrReuse(sessionFor('unit-b'), 'server', {
      cnj, defendantName: 'Réu da outra unidade', confidentialityLevel: 0,
    });

    expect(first.reused).toBe(false);
    expect(reused).toMatchObject({ reused: true, process: first.process });
    expect(otherUnit.reused).toBe(false);
    expect(await processes.findByCnj(sessionFor('unit-a'), 'server', cnj)).toEqual(first.process);
    expect(await processes.findByCnj(sessionFor('unit-b'), 'server', cnj)).toEqual(otherUnit.process);
    expect(await processes.findByCnj(sessionFor('unit-c'), 'server', cnj)).toBeNull();
    expect(await processes.findByCnj(sessionFor('unit-a', 'another-server'), 'server', cnj)).toBeNull();

    const levelOneCnj = '0000001-34.2020.8.26.0050';
    await processes.createOrReuse(sessionFor('unit-a', 'synthetic-lead'), 'lead', {
      cnj: levelOneCnj, defendantName: 'Réu com sigilo 1', confidentialityLevel: 1,
    });
    expect(await processes.findByCnj(sessionFor('unit-a', 'another-server'), 'server', levelOneCnj)).not.toBeNull();
    expect(await processes.findByCnj(sessionFor('unit-a', 'synthetic-admin'), 'administrator', levelOneCnj)).toBeNull();
    expect(audit.map((event) => event.action)).toEqual([
      'process.created', 'process.reused', 'process.created', 'process.created',
    ]);
    expect(audit[0]!.eventData).not.toContain(cnj);
    expect(audit[0]!.eventData).not.toContain('Réu sintético');
  });
});
