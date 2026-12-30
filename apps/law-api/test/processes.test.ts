import { describe, expect, it } from 'vitest';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import {
  isLawProcess, isLawProcessRegistration, isLawProcessUpdate, isValidCnjNumber, LAW_AUTOMATIC_LEGAL_PRIORITY_CODES, LAW_LEGAL_PRIORITY_CODES,
} from '@fokus/contracts';
import { ProcessCompetenceError, ProcessPriorityCompetenceError } from '../src/process-competence.js';
import { formatCnjNumber, ProcessNotFoundError, ProcessService } from '../src/processes.js';
import type { LawSession } from '@fokus/auth';

/** As que se marcam à mão: a que o sistema marca sozinho é recusada no cadastro. */
const manualCodes = LAW_LEGAL_PRIORITY_CODES.filter((code) => !LAW_AUTOMATIC_LEGAL_PRIORITY_CODES.includes(code));
const cnj = '0000832-36.1997.8.19.0001';
const sessionFor = (unitId: string, subject = 'synthetic-server'): LawSession => ({
  issuer: 'https://cloud.synthetic.test',
  subject,
  cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(),
  authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId },
});

function createFakePool(active: string[] = ['criminal'], chain: number[] = []) {
  const records = new Map<string, {
    processId: string;
    cnjDigits: string;
    defendantName: string;
    confidentialityLevel: number;
    createdAt: Date;
    className: string | null;
    classCode: number | null;
    competence: string | null;
  }>();
  const subjects = new Map<string, string[]>();
  const subjectCodes = new Map<string, Array<number | null>>();
  const priorities = new Map<string, string[]>();
  const weights = new Map<string, number>();
  const inclusions = new Set<string>();
  const inclusionDeadlines = new Map<string, Date | null>();
  const audit: Array<{ action: string; resourceId: string; eventData: string }> = [];

  const execute = async (sql: string, values: readonly unknown[] = []) => {
    if (sql.includes('FROM law_unit_competences')) return [active.map((code) => ({ code, status: 'active', since: new Date('2026-12-29T00:00:00.000Z') })), []];
    if (sql.includes('law_cnj_table_items')) return [chain.map((code) => ({ code })), []];
    if (/^\s*SELECT 1 FROM law_process_inclusions/.test(sql)) {
      const [organizationId, unitId, processId, issuer, subject, role] = values;
      const key = `${organizationId}/${unitId}/${processId}/${issuer}/${subject}`;
      if (!inclusions.has(key)) return [[], []];
      if (role === 'administrator' && inclusionDeadlines.get(key) == null) return [[], []];
      return [[{}], []];
    }
    if (sql.includes('INSERT INTO law_process_inclusions')) {
      const [, organizationId, unitId, processId, includedIssuer, includedSubject, , , validUntil] = values;
      const key = `${organizationId}/${unitId}/${processId}/${includedIssuer}/${includedSubject}`;
      inclusions.add(key);
      inclusionDeadlines.set(key, validUntil == null || validUntil === '' ? null : new Date(String(validUntil)));
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('INSERT INTO law_processes')) {
      const [organizationId, unitId, processId, cnjDigits, defendantName, confidentialityLevel, className, classCode, competence, createdByIssuer, createdBySubject] = values;
      const key = `${organizationId}/${unitId}/${cnjDigits}`;
      if (records.has(key)) return [{ affectedRows: 0 } as ResultSetHeader, []];
      records.set(key, {
        processId: String(processId), cnjDigits: String(cnjDigits), defendantName: String(defendantName),
        confidentialityLevel: Number(confidentialityLevel), createdAt: new Date('2026-12-03T12:00:00.000Z'),
        className: className === null ? null : String(className), classCode: classCode === null ? null : Number(classCode), competence: competence as string | null,
        createdByIssuer: String(createdByIssuer), createdBySubject: String(createdBySubject),
      });
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('UPDATE law_processes SET')) {
      const [confidentialityLevel, className, classCode, competence, organizationId, unitId, processId] = values;
      const row = [...records.values()].find((item) => item.processId === String(processId)
        && records.get(`${organizationId}/${unitId}/${item.cnjDigits}`) === item);
      if (!row) return [{ affectedRows: 0 } as ResultSetHeader, []];
      row.confidentialityLevel = Number(confidentialityLevel);
      row.className = className === null ? null : String(className);
      row.classCode = classCode === null ? null : Number(classCode);
      row.competence = competence as string | null;
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('UPDATE law_work_items SET confidentiality_level')) {
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('DELETE FROM law_process_subjects')) {
      subjects.delete(String(values[2]));
      subjectCodes.delete(String(values[2]));
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    // Só apaga marca posta pela situação prisional: aqui não há prisões.
    if (sql.includes('from_custody = TRUE')) return [{ affectedRows: 0 } as ResultSetHeader, []];
    if (sql.includes('DELETE FROM law_process_legal_priorities')) {
      priorities.delete(String(values[2]));
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('INSERT INTO law_process_subjects')) {
      const [, , processId, , name, code] = values;
      subjectCodes.set(String(processId), [...(subjectCodes.get(String(processId)) ?? []), code === null ? null : Number(code)]);
      subjects.set(String(processId), [...(subjects.get(String(processId)) ?? []), String(name)]);
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('INSERT INTO law_process_legal_priorities')) {
      const [, , processId, code] = values;
      priorities.set(String(processId), [...(priorities.get(String(processId)) ?? []), String(code)]);
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('FROM law_process_subjects')) {
      return [(subjects.get(String(values[2])) ?? []).map((subjectName, index) => ({ subjectName, subjectCode: subjectCodes.get(String(values[2]))?.[index] ?? null })), []];
    }
    if (sql.includes('FROM law_process_legal_priorities')) {
      const [organizationId, unitId, processId] = values;
      return [(priorities.get(String(processId)) ?? [])
        .map((code) => ({ code, weight: weights.get(`${organizationId}/${unitId}/${code}`) ?? 0 })), []];
    }
    if (sql.includes('FROM law_process_people')) return [[], []];
    if (sql.includes('FROM law_processes')) {
      const [, , organizationId, unitId, cnjDigits] = values;
      const row = records.get(`${organizationId}/${unitId}/${cnjDigits}`);
      return [[...(row ? [row] : [])] as Array<RowDataPacket & typeof row>, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) {
      // recordAudit (REI-839): [id, org, unit, issuer, subject, action, resourceType, resourceId, data, requestId, ip, userAgent].
      const action = values[5];
      const resourceId = values[7];
      const eventData = values[8];
      audit.push({ action: String(action), resourceId: String(resourceId), eventData: String(eventData) });
      return [{ affectedRows: 1 } as ResultSetHeader, []];
    }
    if (sql.includes('SELECT time_zone AS timeZone FROM law_units')) return [[{ timeZone: 'America/Bahia' }] as unknown as RowDataPacket[], []];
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
  return { pool, audit, weights };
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

  it('persists non-public secrecy for administrator with a time-limited creator inclusion', async () => {
    const { pool, audit } = createFakePool();
    const processes = new ProcessService(pool);
    const created = await processes.createOrReuse(sessionFor('unit-a', 'support'), 'administrator', {
      cnj, defendantName: 'Réu sintético', confidentialityLevel: 3,
    });
    expect(created).toMatchObject({
      reused: false,
      process: { confidentialityLevel: 3, defendantName: 'Réu sintético' },
    });
    expect(await processes.findByCnj(sessionFor('unit-a', 'support'), 'administrator', cnj)).toEqual(created.process);
    expect(audit.some((event) => event.action === 'process.inclusion.autogranted'
      && event.eventData.includes('"validUntil"')
      && !event.eventData.includes('"validUntil":null'))).toBe(true);
  });

  it.each([1, 2, 3, 4, 5] as const)('persists confidentiality level %s on create', async (level) => {
    const { pool } = createFakePool();
    const processes = new ProcessService(pool);
    const created = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, confidentialityLevel: level,
    });
    expect(created.reused).toBe(false);
    expect(created.process.confidentialityLevel).toBe(level);
    expect(await processes.findByCnj(sessionFor('unit-a'), 'server', cnj)).toMatchObject({ confidentialityLevel: level });
  });

  it('lets administrator register secrecy level 1 and keeps the value even without list visibility', async () => {
    const { pool } = createFakePool();
    const processes = new ProcessService(pool);
    const created = await processes.createOrReuse(sessionFor('unit-a', 'support'), 'administrator', {
      cnj, confidentialityLevel: 1,
    });
    expect(created.process.confidentialityLevel).toBe(1);
    expect(await processes.findByCnj(sessionFor('unit-a', 'support'), 'administrator', cnj)).toBeNull();
    expect(await processes.findByCnj(sessionFor('unit-a'), 'server', cnj)).toMatchObject({ confidentialityLevel: 1 });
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
    expect(audit.map((event) => event.action).sort()).toEqual([
      'process.content.accessed', 'process.content.accessed', 'process.created', 'process.created', 'process.created',
      'process.inclusion.autogranted', 'process.reused',
    ].sort());
    expect(audit[0]!.eventData).not.toContain(cnj);
    expect(audit[0]!.eventData).not.toContain('Réu sintético');
  });

  it.each(manualCodes.map((code, index) => [code, (index + 1) * 10] as const))(
    'stores the %s legal priority and reads it with its own unit weight',
    async (code, weight) => {
      const { pool, weights } = createFakePool();
      weights.set(`synthetic-org/unit-a/${code}`, weight);
      const processes = new ProcessService(pool);
      await processes.createOrReuse(sessionFor('unit-a'), 'server', {
        cnj, defendantName: 'Réu sintético', confidentialityLevel: 0, legalPriorities: [code],
      });
      const found = await processes.findByCnj(sessionFor('unit-a'), 'server', cnj);
      expect(found?.legalPriorities).toEqual([{ code, weight }]);
      expect(isLawProcess(found)).toBe(true);
    },
  );

  it('exposes class, subjects, defendant and all five priorities in catalog order without overwriting on reuse', async () => {
    const { pool, weights } = createFakePool();
    manualCodes.forEach((code, index) => weights.set(`synthetic-org/unit-a/${code}`, index + 1));
    const processes = new ProcessService(pool);
    const created = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, defendantName: 'Réu sintético', confidentialityLevel: 0, className: 'Classe sintética',
      subjects: ['Assunto B', 'Assunto A'], legalPriorities: [...manualCodes].reverse(),
    });
    const reused = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, defendantName: 'Outro nome', confidentialityLevel: 0, className: 'Outra classe', subjects: ['Outro'], legalPriorities: [],
    });

    expect(created.process).toMatchObject({
      defendantName: 'Réu sintético', className: 'Classe sintética', subjects: ['Assunto B', 'Assunto A'],
      legalPriorities: manualCodes.map((code, index) => ({ code, weight: index + 1 })),
    });
    expect(reused.process).toEqual(created.process);
  });

  it('returns explicit empty values when class, subjects, priorities and weights are absent', async () => {
    const { pool } = createFakePool();
    const processes = new ProcessService(pool);
    const created = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, defendantName: 'Réu sintético', confidentialityLevel: 0,
    });
    expect(created.process).toMatchObject({ className: null, subjects: [], legalPriorities: [] });
    expect(isLawProcess(created.process)).toBe(true);

    const unweighted = await processes.createOrReuse(sessionFor('unit-b'), 'server', {
      cnj, defendantName: 'Réu sintético', confidentialityLevel: 0, legalPriorities: ['elderly'],
    });
    expect(unweighted.process.legalPriorities).toEqual([{ code: 'elderly', weight: 0 }]);
  });

  it('rejects unknown or repeated priorities and invalid class or subjects', () => {
    const base = { cnj, defendantName: 'Réu sintético', confidentialityLevel: 0 };
    expect(isLawProcessRegistration({ ...base, className: null, subjects: [], legalPriorities: [] })).toBe(true);
    expect(isLawProcessRegistration({ ...base, legalPriorities: ['unknown'] })).toBe(false);
    expect(isLawProcessRegistration({ ...base, legalPriorities: ['elderly', 'elderly'] })).toBe(false);
    expect(isLawProcessRegistration({ ...base, className: ' ' })).toBe(false);
    expect(isLawProcessRegistration({ ...base, subjects: [''] })).toBe(false);
    expect(isLawProcessRegistration({ ...base, subjects: ['A', 'A'] })).toBe(false);
  });

  it('validates partial process updates without requiring CNJ', () => {
    expect(isLawProcessUpdate({ confidentialityLevel: 2 })).toBe(true);
    expect(isLawProcessUpdate({ className: null, subjects: [], legalPriorities: ['elderly'] })).toBe(true);
    expect(isLawProcessUpdate({})).toBe(false);
    expect(isLawProcessUpdate({ cnj, confidentialityLevel: 0 })).toBe(false);
    expect(isLawProcessUpdate({ legalPriorities: ['unknown'] })).toBe(false);
  });

  it('updates secrecy, class, subjects and priorities after registration without touching CNJ', async () => {
    const { pool, audit, weights } = createFakePool();
    weights.set('synthetic-org/unit-a/elderly', 10);
    const processes = new ProcessService(pool);
    await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, confidentialityLevel: 0, className: 'Classe inicial', subjects: ['Assunto A'], legalPriorities: [],
    });
    const updated = await processes.update(sessionFor('unit-a'), 'server', cnj, {
      confidentialityLevel: 3,
      className: 'Classe corrigida',
      subjects: ['Assunto B'],
      legalPriorities: ['elderly'],
    });
    expect(updated).toMatchObject({
      cnj, confidentialityLevel: 3, className: 'Classe corrigida', subjects: ['Assunto B'],
      legalPriorities: [{ code: 'elderly', weight: 10 }],
    });
    expect(await processes.findByCnj(sessionFor('unit-a'), 'server', cnj)).toEqual(updated);
    const event = audit.find((entry) => entry.action === 'process.updated');
    expect(event?.eventData).toContain('"previousConfidentialityLevel":0');
    expect(event?.eventData).toContain('"confidentialityLevel":3');
    // REI-858: before/after vira changes legível no histórico da ficha.
    expect(event?.eventData).toContain('"changes"');
    expect(event?.eventData).toContain('"confidentialityLevel":{"from":0,"to":3}');
    expect(event?.eventData).toContain('"className":{"from":"Classe inicial","to":"Classe corrigida"}');
    expect(event?.eventData).not.toContain(cnj);
    expect(audit.some((entry) => entry.action === 'process.inclusion.autogranted'
      && entry.eventData.includes('"reason":"update"'))).toBe(true);
  });

  it('guarda os códigos CNJ ao lado dos nomes e apaga o código quando o nome é digitado (REI-667)', async () => {
    const { pool } = createFakePool();
    const processes = new ProcessService(pool);
    const created = await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, confidentialityLevel: 0, className: 'Ação Penal', classCode: 283, subjects: ['Roubo', 'Furto'], subjectCodes: [3370, 3438],
    });
    expect(created.process).toMatchObject({ classCode: 283, subjectCodes: [3370, 3438] });
    const typed = await processes.update(sessionFor('unit-a'), 'server', cnj, { className: 'Outra classe', subjects: ['Assunto livre'] });
    expect(typed).toMatchObject({ className: 'Outra classe', classCode: null, subjects: ['Assunto livre'], subjectCodes: [null] });
    const coded = await processes.update(sessionFor('unit-a'), 'server', cnj, { className: 'Ação Penal', classCode: 283 });
    expect(coded.classCode).toBe(283);
    expect((await processes.update(sessionFor('unit-a'), 'server', cnj, { confidentialityLevel: 1 })).classCode).toBe(283);
  });

  it('partial priority update leaves class and subjects intact', async () => {
    const { pool } = createFakePool();
    const processes = new ProcessService(pool);
    await processes.createOrReuse(sessionFor('unit-a'), 'server', {
      cnj, confidentialityLevel: 0, className: 'Classe', subjects: ['Assunto'], legalPriorities: [],
    });
    const updated = await processes.update(sessionFor('unit-a'), 'server', cnj, {
      legalPriorities: ['detained_defendant'],
    });
    expect(updated).toMatchObject({
      className: 'Classe', subjects: ['Assunto'],
      legalPriorities: [{ code: 'detained_defendant', weight: 0 }],
    });
  });

  it('hides updates of processes outside the role ACL', async () => {
    const { pool } = createFakePool();
    const processes = new ProcessService(pool);
    await processes.createOrReuse(sessionFor('unit-a', 'synthetic-lead'), 'lead', {
      cnj, confidentialityLevel: 1,
    });
    await expect(processes.update(sessionFor('unit-a', 'synthetic-admin'), 'administrator', cnj, {
      confidentialityLevel: 0,
    })).rejects.toBeInstanceOf(ProcessNotFoundError);
  });

  // Competência do processo (29/12/2026).
  it('com uma competência, o processo a recebe; com duas, a classe sugere e a unidade corrige', async () => {
    const create = async (active: string[], chain: number[], more: object = {}) => {
      const fake = createFakePool(active, chain);
      const service = new ProcessService(fake.pool);
      const { process } = await service.createOrReuse(sessionFor('unit-a'), 'server', { cnj, confidentialityLevel: 0, classCode: 278, className: 'Classe fictícia', ...more });
      return { service, process, audit: fake.audit };
    };
    expect((await create(['criminal'], [])).process.competence).toBe('criminal');
    expect((await create([], [])).process.competence).toBeNull();
    expect((await create(['criminal', 'juizado_criminal'], [278, 277, 268])).process.competence).toBe('juizado_criminal');
    expect((await create(['criminal', 'civel'], [278, 277, 268])).process.competence).toBe('criminal');
    expect((await create(['criminal', 'civel'], [436, 1107, 2])).process.competence).toBeNull();
    const { service, process, audit } = await create(['criminal', 'civel'], [999]);
    expect(process.competence).toBeNull();
    const update = (input: object) => service.update(sessionFor('unit-a'), 'server', cnj, input);
    expect((await update({ competence: 'civel' })).competence).toBe('civel');
    expect(audit.at(-1)!.eventData).toContain('"competence":{"from":null,"to":"civel"}');
    // Já definida, a classe nova não a troca; e competência fora de uso não entra.
    expect((await update({ className: 'Outra classe', classCode: 278 })).competence).toBe('civel');
    await expect(update({ competence: 'familia' })).rejects.toBeInstanceOf(ProcessCompetenceError);
    await expect(create(['criminal'], [], { competence: 'civel' })).rejects.toBeInstanceOf(ProcessCompetenceError);
  });

  it('prioridade própria de outra competência não entra, e a que o processo já tem continua', async () => {
    const service = new ProcessService(createFakePool(['criminal', 'civel']).pool);
    const input = { cnj, confidentialityLevel: 0 as const, legalPriorities: ['domestic_violence' as const] };
    await expect(service.createOrReuse(sessionFor('unit-a'), 'server', { ...input, competence: 'civel' })).rejects.toBeInstanceOf(ProcessPriorityCompetenceError);
    const second = new ProcessService(createFakePool(['criminal', 'civel']).pool);
    await second.createOrReuse(sessionFor('unit-a'), 'server', { ...input, competence: 'criminal' });
    const update = (body: object) => second.update(sessionFor('unit-a'), 'server', cnj, body);
    await update({ competence: 'civel' });
    expect((await update({ legalPriorities: ['domestic_violence', 'elderly'] })).legalPriorities.map((item) => item.code).sort()).toEqual(['domestic_violence', 'elderly']);
    await update({ legalPriorities: ['elderly'] });
    await expect(update({ legalPriorities: ['elderly', 'domestic_violence'] })).rejects.toBeInstanceOf(ProcessPriorityCompetenceError);
  });
});
