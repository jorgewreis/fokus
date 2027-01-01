import { createHmac, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { SectorMoveService } from './sector-moves.js';
import { readAlertLimits } from './alert-limits.js';
import { unitPrescriptions } from './charge-records.js';
import { countCustodySignals, custodySignals } from './custody-signals.js';
import { comparePrescriptions, countPrescriptions, prescriptionGroup } from './prescription.js';
import { waitingExpeditions } from './idle-expeditions.js';
import { countIdle, countPauses, idleOf, loadMovementTree, matchesIdle, type IdleContext, type IdleEntry } from './idle-processes.js';
import {
  isValidCnjNumber,
  isLawProcessRegistration,
  isLawProcessUpdate,
  LAW_AUTOMATIC_LEGAL_PRIORITY_CODES,
  LAW_LEGAL_PRIORITY_CODES,
  LAW_PROCESS_UNIT_SITUATIONS,
  type LawCustodySignal,
  type LawCustodySignalKind,
  type LawIdleListFilter,
  type LawProcessIdle,
  type LawProcessPrescription,
  type LawPrescriptionFilter,
  type LawJudicialActKind,
  type LawLegalPriorityCode,
  type LawProcess,
  type LawProcessDefendant,
  type LawProcessDefendantRegistration,
  type LawProcessList,
  type LawProcessListItem,
  type LawProcessSummary,
  type LawProcessSummaryCount,
  type LawProcessLegalPriority,
  type LawProcessRegistration,
  type LawProcessUpdate,
} from '@fokus/contracts';
import { isValidCpf, type LawSession } from '@fokus/auth';
import { canReadProcessInScope, processVisibilitySql, type LawRole } from './authorization.js';
import { custodyPriorities, reconcileCustodyPriorities } from './custodies.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { assertOfferedPriorities, competenceForClass, knownCompetence, ProcessCompetenceError, unitActiveCompetences } from './process-competence.js';
import { recordAudit } from './audit-log.js';
import { likeContains } from './sql-like.js';
import { recountProcessDeadlines, unitToday } from './unit-calendar.js';
import { unitTimeZones, zonedDay } from './unit-time-zone.js';

type ProcessRow = RowDataPacket & {
  processId: string;
  cnjDigits: string;
  defendantName: string | null;
  confidentialityLevel: number;
  className: string | null;
  classCode: number | null;
  competence?: string | null;
  runsInRecess?: number | boolean | null;
  createdAt: Date | string;
  createdByIssuer: string;
  createdBySubject: string;
  hasActiveInclusion: number;
};

function canonicalCnjDigits(value: string): string {
  if (!isValidCnjNumber(value)) throw new InvalidCnjError();
  return value.replace(/\D/g, '');
}

export function formatCnjNumber(digits: string): string {
  if (!/^\d{20}$/.test(digits)) throw new Error('A canonical CNJ value must contain 20 digits.');
  return `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16, 20)}`;
}

type ProcessDetails = { subjects: string[]; subjectCodes: Array<number | null>; legalPriorities: LawProcessLegalPriority[]; locked: LawLegalPriorityCode[] };
type SubjectRow = RowDataPacket & { subjectName: string; subjectCode: number | null };
type PriorityRow = RowDataPacket & { code: LawLegalPriorityCode; weight: number };

/**
 * Prioridades que o cadastro impõe e ninguém tira à mão: "criança/adolescente" enquanto houver vítima menor de 18 anos (REI-705),
 * "Réu preso" e "Preso em outro processo" conforme a situação dos réus (Jorge, 26/12/2026).
 */
export async function lockedPriorities(database: Pool | PoolConnection, session: LawSession, processId: string, lock = false): Promise<LawLegalPriorityCode[]> {
  const [rows] = await database.execute<RowDataPacket[]>(`
    SELECT 1 FROM law_process_people l
    JOIN law_people p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.role_code = 'victim'
      AND p.person_nature = 'natural' AND p.birth_date IS NOT NULL AND TIMESTAMPDIFF(YEAR, p.birth_date, ?) < 18 LIMIT 1
  `, [session.tenant.organizationId, session.tenant.unitId, processId, await unitToday(database, session.tenant)]);
  return [...(rows.length > 0 ? ['child_or_adolescent' as const] : []), ...await custodyPriorities(database, session.tenant, processId, lock)];
}

async function readDetails(database: Pool | PoolConnection, session: LawSession, processId: string): Promise<ProcessDetails> {
  const scope = [session.tenant.organizationId, session.tenant.unitId, processId];
  const [subjects] = await database.execute<SubjectRow[]>(`
    SELECT subject_name AS subjectName, subject_code AS subjectCode
    FROM law_process_subjects
    WHERE organization_id = ? AND unit_id = ? AND process_id = ?
    ORDER BY position
  `, scope);
  const [priorities] = await database.execute<PriorityRow[]>(`
    SELECT p.priority_code AS code, COALESCE(w.weight, 0) AS weight
    FROM law_process_legal_priorities p
    LEFT JOIN law_legal_priority_weights w
      ON w.organization_id = p.organization_id AND w.unit_id = p.unit_id AND w.priority_code = p.priority_code
    WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ?
  `, scope);
  return {
    subjects: subjects.map((row) => row.subjectName),
    subjectCodes: subjects.map((row) => row.subjectCode === null ? null : Number(row.subjectCode)),
    legalPriorities: LAW_LEGAL_PRIORITY_CODES.flatMap((code) => priorities
      .filter((row) => row.code === code)
      .map((row) => ({ code, weight: Number(row.weight) }))),
    locked: await lockedPriorities(database, session, processId),
  };
}

async function insertDetails(
  connection: PoolConnection,
  session: LawSession,
  processId: string,
  input: { subjects?: readonly string[]; subjectCodes?: readonly number[]; legalPriorities?: readonly LawLegalPriorityCode[] },
): Promise<void> {
  const { organizationId, unitId } = session.tenant;
  for (const [index, subject] of (input.subjects ?? []).entries()) {
    await connection.execute(`
      INSERT INTO law_process_subjects (organization_id, unit_id, process_id, position, subject_name, subject_code)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [organizationId, unitId, processId, index + 1, subject, input.subjectCodes?.[index] ?? null]);
  }
  for (const code of input.legalPriorities ?? []) {
    await connection.execute(`
      INSERT INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code)
      VALUES (?, ?, ?, ?)
    `, [organizationId, unitId, processId, code]);
  }
}

async function replaceSubjects(
  connection: PoolConnection,
  session: LawSession,
  processId: string,
  subjects: readonly string[],
  subjectCodes?: readonly number[],
): Promise<void> {
  const { organizationId, unitId } = session.tenant;
  await connection.execute(`
    DELETE FROM law_process_subjects WHERE organization_id = ? AND unit_id = ? AND process_id = ?
  `, [organizationId, unitId, processId]);
  await insertDetails(connection, session, processId, { subjects, subjectCodes });
}

async function replacePriorities(
  connection: PoolConnection,
  session: LawSession,
  processId: string,
  legalPriorities: readonly LawLegalPriorityCode[],
): Promise<void> {
  const { organizationId, unitId } = session.tenant;
  await connection.execute(`
    DELETE FROM law_process_legal_priorities WHERE organization_id = ? AND unit_id = ? AND process_id = ?
  `, [organizationId, unitId, processId]);
  await insertDetails(connection, session, processId, { legalPriorities });
}

function mapProcess(session: LawSession, row: ProcessRow, details: ProcessDetails): LawProcess {
  const createdAt = row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString();
  return {
    organizationId: session.tenant.organizationId,
    unitId: session.tenant.unitId,
    id: row.processId,
    cnj: formatCnjNumber(row.cnjDigits),
    defendantName: row.defendantName,
    confidentialityLevel: Number(row.confidentialityLevel) as LawProcess['confidentialityLevel'],
    className: row.className,
    subjects: details.subjects,
    classCode: row.classCode === null || row.classCode === undefined ? null : Number(row.classCode),
    subjectCodes: details.subjectCodes,
    legalPriorities: details.legalPriorities,
    ...(details.locked.length > 0 ? { lockedLegalPriorities: details.locked } : {}),
    competence: knownCompetence(row.competence),
    deadlinesRunInRecess: Boolean(Number(row.runsInRecess ?? 0)),
    createdAt,
  };
}

export class InvalidCnjError extends Error {}
export class ProcessNotFoundError extends Error {}
/** A correção tirou uma prioridade que o cadastro impõe (vítima menor de 18 anos). */
export class ProcessPriorityLockedError extends Error {}
/** Prioridade que só o sistema marca, pedida à mão sem réu que a justifique. */
export class ProcessPriorityAutomaticError extends Error {}
const automatic = (code: LawLegalPriorityCode) => LAW_AUTOMATIC_LEGAL_PRIORITY_CODES.includes(code);

/** Inclusão temporária do administrador que cadastra grau 2–5; a REI-533 exige prazo final. */
const ADMINISTRATOR_CREATOR_INCLUSION_MS = 24 * 60 * 60 * 1000;

export class ProcessService {
  constructor(private readonly pool: Pool) {}

  createOrReuse(session: LawSession, role: LawRole, input: LawProcessRegistration): Promise<{ process: LawProcess; reused: boolean }> {
    return this.transaction((connection) => this.createOrReuseIn(connection, session, role, input));
  }

  private async transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /** O mesmo cadastro, na transação de quem chama. */
  async createOrReuseIn(connection: PoolConnection, session: LawSession, role: LawRole, input: LawProcessRegistration): Promise<{ process: LawProcess; reused: boolean }> {
    const cnjDigits = canonicalCnjDigits(input.cnj);
    if (!isLawProcessRegistration(input)) {
      throw new TypeError('Process registration is invalid.');
    }
    if (input.legalPriorities?.some(automatic)) throw new ProcessPriorityAutomaticError();

    const processId = randomUUID();
    const active = await unitActiveCompetences(connection, session.tenant);
    if (input.competence && !active.includes(input.competence)) throw new ProcessCompetenceError();
    const competence = input.competence ?? await competenceForClass(connection, active, input.classCode);
    await connection.execute(`
      INSERT INTO law_processes
        (organization_id, unit_id, process_id, cnj_digits, defendant_name, confidentiality_level, class_name, class_code, competence_code,
         created_by_issuer, created_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE process_id = law_processes.process_id
    `, [
      session.tenant.organizationId, session.tenant.unitId, processId, cnjDigits, input.defendantName ?? null,
      input.confidentialityLevel, input.className ?? null, input.classCode ?? null, competence, session.issuer, session.subject,
    ]);
    const [rows] = await connection.execute<ProcessRow[]>(`
      SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
        confidentiality_level AS confidentialityLevel, class_name AS className, class_code AS classCode, competence_code AS competence, runs_in_recess AS runsInRecess, created_at AS createdAt,
        created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject,
        EXISTS (SELECT 1 FROM law_process_inclusions i WHERE i.organization_id = law_processes.organization_id
          AND i.unit_id = law_processes.unit_id AND i.process_id = law_processes.process_id
          AND i.included_issuer = ? AND i.included_subject = ? AND i.revoked_at IS NULL
          AND i.valid_from <= CURRENT_TIMESTAMP(3) AND (i.valid_until IS NULL OR i.valid_until > CURRENT_TIMESTAMP(3))) AS hasActiveInclusion
      FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?
      LIMIT 1
    `, [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, cnjDigits]);
    const row = rows[0];
    if (!row) throw new Error('Process insert did not return a tenant-scoped record.');
    const created = row.processId === processId;
    if (created && row.confidentialityLevel >= 2) {
      // Administrador só vê grau 2–5 com inclusão com prazo; demais perfis ficam com inclusão aberta de criador.
      const validUntil = role === 'administrator'
        ? new Date(Date.now() + ADMINISTRATOR_CREATOR_INCLUSION_MS).toISOString()
        : null;
      // O MySQL recusa o texto ISO com "Z" numa coluna TIMESTAMP; o Date vai convertido em UTC pelo driver (REI-693).
      await connection.execute(`INSERT INTO law_process_inclusions
        (inclusion_id, organization_id, unit_id, process_id, included_issuer, included_subject,
         granted_by_issuer, granted_by_subject, valid_until)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
        row.processId, session.issuer, session.subject, session.issuer, session.subject, validUntil && new Date(validUntil)]);
      row.hasActiveInclusion = 1;
      const inclusionAudit = await recordAudit(connection, session, { action: 'process.inclusion.autogranted', resourceType: 'process', resourceId: row.processId, data: {
          includedIssuer: session.issuer, includedSubject: session.subject, reason: 'creator',
          validUntil,
        } });
      if (inclusionAudit.affectedRows !== 1) throw new Error('Process inclusion audit event was not recorded.');
    }
    // No cadastro novo, devolve o processo mesmo se o perfil não listar o grau depois (ex.: admin no grau 1).
    // Na reutilização, esconde existência de processo fora do alcance do perfil.
    if (!created && !await canReadProcessInScope(connection, row, session, role)) throw new ProcessNotFoundError();
    if (!created && row.confidentialityLevel >= 2) await recordAudit(connection, session, { action: 'process.content.accessed', resourceType: 'process', resourceId: row.processId, data: { source: 'process.registry_reuse' } });
    if (created) assertOfferedPriorities(input.legalPriorities ?? [], competence, active);
    if (created) await insertDetails(connection, session, row.processId, input);
    const details = await readDetails(connection, session, row.processId);

    const audit = await recordAudit(connection, session, { action: created ? 'process.created' : 'process.reused', resourceType: 'process', resourceId: row.processId, data: { confidentialityLevel: row.confidentialityLevel } });
    if (audit.affectedRows !== 1) throw new Error('Process audit event was not recorded.');
    return { process: mapProcess(session, row, details), reused: !created };
  }

  async findByCnj(session: LawSession, role: LawRole, value: string): Promise<LawProcess | null> {
    const cnjDigits = canonicalCnjDigits(value);
    const [rows] = await this.pool.execute<ProcessRow[]>(`
      SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
        confidentiality_level AS confidentialityLevel, class_name AS className, class_code AS classCode, competence_code AS competence, runs_in_recess AS runsInRecess, created_at AS createdAt,
        created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject,
        EXISTS (SELECT 1 FROM law_process_inclusions i WHERE i.organization_id = law_processes.organization_id
          AND i.unit_id = law_processes.unit_id AND i.process_id = law_processes.process_id
          AND i.included_issuer = ? AND i.included_subject = ? AND i.revoked_at IS NULL
          AND i.valid_from <= CURRENT_TIMESTAMP(3) AND (i.valid_until IS NULL OR i.valid_until > CURRENT_TIMESTAMP(3))) AS hasActiveInclusion
      FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?
      LIMIT 1
    `, [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, cnjDigits]);
    const row = rows[0];
    if (!row || !await canReadProcessInScope(this.pool, row, session, role)) return null;
    if (row.confidentialityLevel >= 2) await recordAudit(this.pool, session, { action: 'process.content.accessed', resourceType: 'process', resourceId: row.processId, data: { source: 'process.lookup' } });
    return mapProcess(session, row, await readDetails(this.pool, session, row.processId));
  }

  /** Corrige sigilo, classe, assuntos e prioridades após o cadastro. Reuso do POST continua sem sobrescrever. */
  async update(session: LawSession, role: LawRole, value: string, input: LawProcessUpdate): Promise<LawProcess> {
    const process = await retryingDeadlock(() => this.updateOnce(session, role, value, input));
    // Prioridade, classe e decisão do juiz mudam se o prazo corre no recesso (CPP, art. 798-A): as tarefas abertas são recontadas.
    if (input.deadlinesRunInRecess !== undefined || input.legalPriorities !== undefined || input.classCode !== undefined || input.className !== undefined
      || input.competence !== undefined) {
      await recountProcessDeadlines(this.pool, session.tenant, [process.id]);
    }
    return process;
  }

  private updateOnce(session: LawSession, role: LawRole, value: string, input: LawProcessUpdate): Promise<LawProcess> {
    return this.transaction((connection) => this.updateIn(connection, session, role, value, input));
  }

  /** A mesma correção, na transação de quem chama, que reconta os prazos depois. */
  async updateIn(connection: PoolConnection, session: LawSession, role: LawRole, value: string, input: LawProcessUpdate): Promise<LawProcess> {
    if (!isLawProcessUpdate(input)) throw new TypeError('Process update is invalid.');
    const cnjDigits = canonicalCnjDigits(value);
    const [rows] = await connection.execute<ProcessRow[]>(`
      SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
        confidentiality_level AS confidentialityLevel, class_name AS className, class_code AS classCode, competence_code AS competence, runs_in_recess AS runsInRecess, created_at AS createdAt,
        created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject,
        EXISTS (SELECT 1 FROM law_process_inclusions i WHERE i.organization_id = law_processes.organization_id
          AND i.unit_id = law_processes.unit_id AND i.process_id = law_processes.process_id
          AND i.included_issuer = ? AND i.included_subject = ? AND i.revoked_at IS NULL
          AND i.valid_from <= CURRENT_TIMESTAMP(3) AND (i.valid_until IS NULL OR i.valid_until > CURRENT_TIMESTAMP(3))) AS hasActiveInclusion
      FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?
      LIMIT 1
      FOR UPDATE
    `, [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, cnjDigits]);
    const row = rows[0];
    if (!row || !await canReadProcessInScope(connection, row, session, role)) throw new ProcessNotFoundError();

    if (input.legalPriorities !== undefined) {
      const locked = await lockedPriorities(connection, session, row.processId, true);
      if (input.legalPriorities.some((code) => automatic(code) && !locked.includes(code))) throw new ProcessPriorityAutomaticError();
      if (locked.some((code) => !input.legalPriorities!.includes(code))) throw new ProcessPriorityLockedError();
    }
    const previousLevel = Number(row.confidentialityLevel);
    const previousClassName = row.className;
    const nextLevel = input.confidentialityLevel ?? previousLevel;
    const nextClass = input.className !== undefined ? input.className : row.className;
    // Nome digitado sem código apaga o código antigo, para que nome e código nunca divirjam.
    const currentClassCode = row.classCode === null || row.classCode === undefined ? null : Number(row.classCode);
    const nextClassCode = input.classCode !== undefined ? input.classCode
      : input.className !== undefined && input.className !== row.className ? null : currentClassCode;
    const active = await unitActiveCompetences(connection, session.tenant);
    const currentCompetence = knownCompetence(row.competence);
    if (input.competence && input.competence !== currentCompetence && !active.includes(input.competence)) throw new ProcessCompetenceError();
    // A competência já definida não muda com a classe: só a que falta é sugerida.
    const nextCompetence = input.competence ?? currentCompetence ?? await competenceForClass(connection, active, nextClassCode);
    if (input.legalPriorities !== undefined) {
      const stored = (await readDetails(connection, session, row.processId)).legalPriorities.map((priority) => priority.code);
      assertOfferedPriorities(input.legalPriorities.filter((code) => !stored.includes(code) && !automatic(code)), nextCompetence, active);
    }
    const changed: string[] = [];
    const currentRuns = Boolean(Number(row.runsInRecess ?? 0));
    const nextRuns = input.deadlinesRunInRecess ?? currentRuns;
    if (nextCompetence !== currentCompetence) changed.push('competence');
    if (nextRuns !== currentRuns) changed.push('deadlinesRunInRecess');
    if (input.confidentialityLevel !== undefined && input.confidentialityLevel !== previousLevel) {
      changed.push('confidentialityLevel');
    }
    if (input.className !== undefined && input.className !== row.className || nextClassCode !== currentClassCode) changed.push('className');
    if (input.subjects !== undefined) changed.push('subjects');
    if (input.legalPriorities !== undefined) changed.push('legalPriorities');
    if (changed.length === 0) {
      const details = await readDetails(connection, session, row.processId);
      return mapProcess(session, row, details);
    }

    if (input.confidentialityLevel !== undefined || input.className !== undefined || nextClassCode !== currentClassCode || nextCompetence !== currentCompetence || nextRuns !== currentRuns) {
      await connection.execute(`
        UPDATE law_processes SET confidentiality_level = ?, class_name = ?, class_code = ?, competence_code = ?, runs_in_recess = ?
        WHERE organization_id = ? AND unit_id = ? AND process_id = ?
      `, [nextLevel, nextClass, nextClassCode, nextCompetence, nextRuns, session.tenant.organizationId, session.tenant.unitId, row.processId]);
      row.confidentialityLevel = nextLevel;
      row.className = nextClass;
      row.classCode = nextClassCode;
      row.competence = nextCompetence;
      row.runsInRecess = nextRuns;
    }
    if (input.subjects !== undefined) await replaceSubjects(connection, session, row.processId, input.subjects, input.subjectCodes);
    if (input.legalPriorities !== undefined) {
      await replacePriorities(connection, session, row.processId, input.legalPriorities);
      await reconcileCustodyPriorities(connection, session, [row.processId]);
    }

    if (nextLevel >= 2) {
      const [activeInclusions] = await connection.execute<RowDataPacket[]>(`
        SELECT 1 FROM law_process_inclusions
        WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND included_issuer = ? AND included_subject = ?
          AND revoked_at IS NULL AND valid_from <= CURRENT_TIMESTAMP(3)
          AND (valid_until IS NULL OR valid_until > CURRENT_TIMESTAMP(3))
        LIMIT 1
      `, [session.tenant.organizationId, session.tenant.unitId, row.processId, session.issuer, session.subject]);
      if (activeInclusions.length === 0) {
        const validUntil = role === 'administrator'
          ? new Date(Date.now() + ADMINISTRATOR_CREATOR_INCLUSION_MS).toISOString()
          : null;
        await connection.execute(`INSERT INTO law_process_inclusions
          (inclusion_id, organization_id, unit_id, process_id, included_issuer, included_subject,
           granted_by_issuer, granted_by_subject, valid_until)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
          row.processId, session.issuer, session.subject, session.issuer, session.subject, validUntil && new Date(validUntil)]);
        row.hasActiveInclusion = 1;
        const inclusionAudit = await recordAudit(connection, session, { action: 'process.inclusion.autogranted', resourceType: 'process', resourceId: row.processId, data: {
            includedIssuer: session.issuer, includedSubject: session.subject, reason: 'update',
            validUntil,
          } });
        if (inclusionAudit.affectedRows !== 1) throw new Error('Process inclusion audit event was not recorded.');
      }
    }

    if (nextLevel !== previousLevel) {
      await connection.execute(`
        UPDATE law_work_items SET confidentiality_level = ?
        WHERE organization_id = ? AND unit_id = ? AND process_id = ?
      `, [nextLevel, session.tenant.organizationId, session.tenant.unitId, row.processId]);
    }

    const details = await readDetails(connection, session, row.processId);
    const eventData: Record<string, unknown> = { changed };
    if (changed.includes('confidentialityLevel')) {
      eventData.previousConfidentialityLevel = previousLevel;
      eventData.confidentialityLevel = nextLevel;
    }
    // before/after alimenta `changes` legível no histórico da ficha (REI-858): só sigilo e classe.
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (changed.includes('confidentialityLevel')) {
      before.confidentialityLevel = previousLevel;
      after.confidentialityLevel = nextLevel;
    }
    if (changed.includes('className')) {
      before.className = previousClassName;
      after.className = nextClass;
    }
    if (changed.includes('competence')) {
      before.competence = currentCompetence;
      after.competence = nextCompetence;
    }
    if (changed.includes('deadlinesRunInRecess')) {
      before.deadlinesRunInRecess = currentRuns;
      after.deadlinesRunInRecess = nextRuns;
    }
    const audit = await recordAudit(connection, session, {
      action: 'process.updated', resourceType: 'process', resourceId: row.processId,
      data: eventData, before: Object.keys(before).length ? before : undefined, after: Object.keys(after).length ? after : undefined,
    });
    if (audit.affectedRows !== 1) throw new Error('Process update audit event was not recorded.');
    return mapProcess(session, row, details);
  }
}


/** Último ato do juiz que a unidade registrou à mão, lido junto com o processo. */
type JudicialActColumns = { manualActOn?: string | null; manualActKind?: LawJudicialActKind | null };
const JUDICIAL_ACT_SQL = `DATE_FORMAT(ja.acted_on, '%Y-%m-%d') AS manualActOn, ja.act_kind AS manualActKind`;
const JUDICIAL_ACT_JOIN = `LEFT JOIN law_process_judicial_acts ja ON ja.organization_id = p.organization_id AND ja.unit_id = p.unit_id AND ja.process_id = p.process_id`;

type ListRow = RowDataPacket & {
  processId: string; cnjDigits: string; className: string | null; confidentialityLevel: number; createdAt: Date | string;
  lastConsultedAt: Date | string | null; lastConsultedSource: 'datajud' | 'djen' | null; hasNews: number;
  competence: string | null; manualSituation: string | null; datajudEntries: unknown; lastEntries?: unknown; consulted?: number | null; subjectNames: unknown;
} & JudicialActColumns;

function parseSubjects(raw: unknown): string[] {
  let value: unknown = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return []; } }
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : [];
}

const plain = (value: string): string => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type UnitSituation = (typeof LAW_PROCESS_UNIT_SITUATIONS)[number];

/**
 * Situação derivada do DataJud no vocabulário da unidade (REI-668).
 * Sem pista clara, ou andamento ativo (ex.: conclusão), "Em andamento".
 * O enum não tem "Concluso": conclusão ao juízo permanece em andamento.
 */
export function situationLabel(title: string): UnitSituation {
  const text = plain(title);
  // Desarquivar é voltar a andar, e a baixa de mandado ou de outra peça não encerra o processo.
  if (/desarquiv/.test(text)) return 'Em andamento';
  if (/arquiv.*provis|provisori.*arquiv/.test(text)) return 'Arquivado Provisoriamente';
  if (/arquiv|baixa(?! d(?:e|[oa]s?) (?:mandado|carta|oficio|alvara|precatoria))/.test(text)) return 'Arquivado Definitivamente';
  if (/recurso|apelac|embargos|agravo|remessa|remetid/.test(text)) return 'Em Grau de Recurso';
  if (/suspen|sobrest/.test(text)) return 'Suspenso';
  if (/inquerit/.test(text)) return 'Em fase de Inquérito';
  return 'Em andamento';
}

/** Confirma que o rótulo derivado cabe no enum aceito pelo PUT .../situation. */
export function isUnitSituation(value: string): value is UnitSituation {
  return (LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(value);
}

type MovementEntry = IdleEntry;

/** Último andamento (maior data) do resultado do DataJud, se houver. */
export function latestMovement(raw: unknown): MovementEntry | null {
  return movementEntries(raw).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))[0] ?? null;
}

/** Andamentos válidos do resultado guardado da consulta; vazio se não há resultado legível. */
export function movementEntries(raw: unknown): MovementEntry[] {
  let entries: unknown = raw;
  if (typeof raw === 'string') { try { entries = JSON.parse(raw); } catch { return []; } }
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry): entry is MovementEntry =>
    typeof entry === 'object' && entry !== null && typeof (entry as MovementEntry).title === 'string' && (entry as MovementEntry).title.trim() !== '');
}

/** Situação do processo: a cadastrada pela unidade e, sem ela, a derivada do último andamento do DataJud. */
export function processSituation(row: { manualSituation: string | null; datajudEntries: unknown }): string | null {
  if (row.manualSituation) return row.manualSituation;
  const movement = latestMovement(row.datajudEntries);
  return movement ? situationLabel(movement.title) : null;
}

/** Ativo é todo processo que não está arquivado, inclusive o que ainda não tem situação. */
export const isActiveSituation = (situation: string | null): boolean =>
  situation !== 'Arquivado Provisoriamente' && situation !== 'Arquivado Definitivamente';

/** Tempo sem ato do juiz, com os andamentos guardados e o ato registrado pela unidade. */
export const processIdle = (row: { manualSituation: string | null; datajudEntries: unknown } & JudicialActColumns, context: IdleContext) => idleOf({
  manualSituation: row.manualSituation, entries: movementEntries(row.datajudEntries),
  manualAct: row.manualActOn && row.manualActKind ? { on: row.manualActOn, kind: row.manualActKind } : null,
}, context);

/** O que o cálculo dos processos parados precisa da unidade: prazos, dia de hoje no fuso dela e a tabela de movimentos do CNJ. */
export async function idleContext(pool: Pool, tenant: { organizationId: string; unitId: string }, now = new Date()): Promise<IdleContext> {
  const [limits, tree, zone] = await Promise.all([readAlertLimits(pool, tenant), loadMovementTree(pool), unitTimeZones(pool).zoneOf(tenant)]);
  return { limits, tree, zone, today: zonedDay(now, zone) };
}

/**
 * O resultado guardado vale para a prisão em qualquer estado da consulta: com o DataJud fora do ar ou a reconsulta na fila, o réu continua preso.
 * As demais contas só usam a consulta concluída (`datajudEntries`).
 */
const LAST_ENTRIES_SQL = `(SELECT c.result_entries FROM law_court_consultations c WHERE c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud') AS lastEntries,
  (SELECT c.status = 'done' FROM law_court_consultations c WHERE c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud') AS consulted`;
type ConsultedRow = { lastEntries?: unknown; consulted?: number | null; datajudEntries: unknown };
const withConsulted = <T extends ConsultedRow>(rows: T[]): T[] => { for (const row of rows) if (row.lastEntries !== undefined) row.datajudEntries = Number(row.consulted) ? row.lastEntries : null; return rows; };

type SignalRow = { processId: string; manualSituation: string | null; entries: unknown };
const readSignalSources = (rows: readonly SignalRow[]) => rows.map((row) => ({
  processId: row.processId, entries: movementEntries(row.entries), active: isActiveSituation(processSituation({ manualSituation: row.manualSituation, datajudEntries: row.entries })),
}));
/** Prisão ou soltura do andamento que a ficha não registra. */
const signalsOf = (pool: Pool, tenant: { organizationId: string; unitId: string }, rows: readonly SignalRow[], { today, zone }: Pick<IdleContext, 'today' | 'zone'>) =>
  custodySignals(pool, tenant, readSignalSources(rows), today, zone, { read: readSignalSources });

/** O mesmo, lido do banco: de um processo, para conferir, ou dos que a rotina de avisos pode contar, sem os sigilosos (grau 2 em diante). */
export async function readCustodySignals(pool: Pool, tenant: { organizationId: string; unitId: string }, processId: string | null, now = new Date()): Promise<Map<string, LawCustodySignal>> {
  const [[rows], zone] = await Promise.all([pool.execute<Array<RowDataPacket & SignalRow>>(`SELECT p.process_id AS processId, p.manual_situation AS manualSituation, c.result_entries AS entries
    FROM law_processes AS p LEFT JOIN law_court_consultations AS c ON c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud'
    WHERE p.organization_id = ? AND p.unit_id = ? AND ${processId ? 'p.process_id = ?' : 'p.confidentiality_level < 2'}`, [tenant.organizationId, tenant.unitId, ...(processId ? [processId] : [])]), unitTimeZones(pool).zoneOf(tenant)]);
  return signalsOf(pool, tenant, rows, { today: zonedDay(now, zone), zone });
}

/** O tempo parado de cada processo dado, para o risco de prescrição na ficha e nos avisos. */
export async function idlesOf(pool: Pool, tenant: { organizationId: string; unitId: string }, processIds: readonly string[]): Promise<Map<string, LawProcessIdle>> {
  if (processIds.length === 0) return new Map();
  const [[rows], context] = await Promise.all([pool.execute<Array<RowDataPacket & { processId: string; manualSituation: string | null; datajudEntries: unknown } & JudicialActColumns>>(`
    SELECT p.process_id AS processId, p.manual_situation AS manualSituation, (SELECT c.result_entries FROM law_court_consultations c WHERE c.organization_id = p.organization_id
      AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud' AND c.status = 'done') AS datajudEntries, ${JUDICIAL_ACT_SQL}
    FROM law_processes p ${JUDICIAL_ACT_JOIN} WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id IN (${processIds.map(() => '?').join(', ')})`, [tenant.organizationId, tenant.unitId, ...processIds]), idleContext(pool, tenant)]);
  return new Map(rows.map((row) => [row.processId, processIdle(row, context)]));
}

/** O tempo parado de todos os processos da unidade, para os avisos. Não filtra sigilo: quem lê é a rotina, e o aviso de processo só chega a quem o lê. */
export async function unitIdles(pool: Pool, tenant: { organizationId: string; unitId: string }, now = new Date()): Promise<{ context: IdleContext; items: Array<{ processId: string; cnj: string; idle: LawProcessIdle }> }> {
  const [[rows], context] = await Promise.all([pool.execute<Array<RowDataPacket & { processId: string; cnjDigits: string; manualSituation: string | null; datajudEntries: unknown } & JudicialActColumns>>(`
    SELECT p.process_id AS processId, p.cnj_digits AS cnjDigits, p.manual_situation AS manualSituation, (SELECT c.result_entries FROM law_court_consultations c WHERE c.organization_id = p.organization_id
      AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud' AND c.status = 'done') AS datajudEntries, ${JUDICIAL_ACT_SQL}
    FROM law_processes p ${JUDICIAL_ACT_JOIN} WHERE p.organization_id = ? AND p.unit_id = ?`, [tenant.organizationId, tenant.unitId]), idleContext(pool, tenant, now)]);
  return { context, items: rows.map((row) => ({ processId: row.processId, cnj: formatCnjNumber(row.cnjDigits), idle: processIdle(row, context) })) };
}

/** Linha mínima do painel: o que basta para contar, sem os dados de cada processo. */
export type SummaryRow = {
  processId?: string;
  className: string | null;
  confidentialityLevel: number | string;
  createdAt: Date | string;
  manualSituation: string | null;
  datajudEntries: unknown;
  lastEntries?: unknown;
  consulted?: number | null;
  hasNews: number | boolean;
} & JudicialActColumns;

const RECENT_DAYS = 30;
const SUMMARY_TOP = 50;

function ranked(counts: Map<string | null, number>): LawProcessSummaryCount[] {
  return [...counts]
    .map(([label, value]) => ({ label, value }))
    // Em empate, o rótulo nulo ("sem situação", "classe não informada") vai depois dos nomeados.
    .sort((a, b) => b.value - a.value || Number(a.label === null) - Number(b.label === null) || (a.label ?? '').localeCompare(b.label ?? '', 'pt-BR'))
    .slice(0, SUMMARY_TOP);
}

/**
 * Painel de Gestão de Processos (REI-700). A situação segue a mesma regra da lista:
 * a cadastrada pela unidade e, sem ela, a derivada do último andamento do DataJud.
 */
export type ProcessSummaryFilter = { situation?: string; class?: string };

export function summarizeProcesses(rows: readonly SummaryRow[], now: Date, filter: ProcessSummaryFilter = {}, idle?: IdleContext,
  prescriptions?: ReadonlyMap<string, LawProcessPrescription>, waiting?: { has(processId: string): boolean }, signals?: ReadonlyMap<string, LawCustodySignal>): LawProcessSummary {
  const situations = new Map<string | null, number>();
  const classes = new Map<string | null, number>();
  const idles: ReturnType<typeof processIdle>[] = [];
  const tracked: Array<LawProcessPrescription | null> = [];
  const toCheck: LawCustodySignal[] = [];
  let waitingIdle = 0;
  let total = 0;
  let withNews = 0;
  let restricted = 0;
  let recent = 0;
  const recentSince = now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  for (const row of rows) {
    const situation = processSituation(row);
    const className = row.className?.trim() || null;
    // Com filtro, só entram na contagem (inclusive nas listas de situação e classe) os processos que o atendem.
    if (filter.situation !== undefined && situation !== filter.situation) continue;
    if (filter.class !== undefined && className !== filter.class) continue;
    total += 1;
    if (idle) {
      const item = processIdle(row, idle);
      idles.push(item);
      if (item.level !== null && row.processId && waiting?.has(row.processId)) waitingIdle += 1;
    }
    if (prescriptions && row.processId) tracked.push(prescriptions.get(row.processId) ?? null);
    const signal = row.processId ? signals?.get(row.processId) : undefined;
    if (signal) toCheck.push(signal);
    situations.set(situation, (situations.get(situation) ?? 0) + 1);
    classes.set(className, (classes.get(className) ?? 0) + 1);
    if (Boolean(Number(row.hasNews))) withNews += 1;
    if (Number(row.confidentialityLevel) >= 2) restricted += 1;
    if (new Date(row.createdAt).getTime() >= recentSince) recent += 1;
  }
  return {
    total,
    withNews,
    noSituation: situations.get(null) ?? 0,
    restricted,
    recent,
    situations: ranked(situations),
    classes: ranked(classes),
    ...(idle ? { idle: countIdle(idles), idlePauses: countPauses(idles), ...(waiting ? { idleExpeditions: waitingIdle } : {}) } : {}),
    ...(prescriptions ? { prescription: countPrescriptions(tracked) } : {}),
    ...(signals ? { custodySignals: countCustodySignals(toCheck) } : {}),
    generatedAt: now.toISOString(),
  };
}

type DefendantRow = RowDataPacket & {
  defendantId: string; fullName: string; cpfLast4: string | null; alternativeId: string | null; createdAt: Date | string;
};

const isoDate = (value: Date | string): string => (value instanceof Date ? value : new Date(value)).toISOString();

export class InvalidCpfError extends Error {}
/** Sem CPF válido e sem identificação alternativa explícita (REI-666). */
export class InvalidDefendantIdentityError extends Error {}
export class DuplicateDefendantError extends Error {}

/** HMAC do CPF do réu: domínio próprio, para não coincidir com o identificador de usuário. */
export function defendantCpfHash(cpfDigits: string, secret: string): string {
  return createHmac('sha256', secret).update(`fokus-law:defendant-cpf:v1:${cpfDigits}`, 'utf8').digest('hex');
}

const mapDefendant = (row: DefendantRow): LawProcessDefendant => ({
  id: row.defendantId,
  fullName: row.fullName,
  cpfLast4: row.cpfLast4,
  alternativeId: row.alternativeId,
  createdAt: isoDate(row.createdAt),
});

export class ProcessListService {
  constructor(private readonly pool: Pool) {}

  /** Contagens de todos os processos que o perfil pode ver, sem o limite da lista (REI-700). */
  async summary(session: LawSession, role: LawRole, now = new Date(), filter: ProcessSummaryFilter = {}, readsExpeditions = false): Promise<LawProcessSummary> {
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & SummaryRow>>(`
      SELECT p.process_id AS processId, p.class_name AS className, p.confidentiality_level AS confidentialityLevel, p.created_at AS createdAt,
        p.manual_situation AS manualSituation,
        ${LAST_ENTRIES_SQL},
        EXISTS (SELECT 1 FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.has_news = TRUE) AS hasNews,
        ${JUDICIAL_ACT_SQL}
      FROM law_processes p
      ${JUDICIAL_ACT_JOIN}
      WHERE p.organization_id = ? AND p.unit_id = ? AND ${visibility.sql}
    `, [session.tenant.organizationId, session.tenant.unitId, ...visibility.values]);
    withConsulted(rows);
    const context = await idleContext(this.pool, session.tenant, now);
    const idles = new Map(rows.map((row) => [row.processId!, processIdle(row, context)]));
    const [prescriptions, waiting, signals] = await Promise.all([unitPrescriptions(this.pool, session.tenant, context, idles), readsExpeditions ? waitingExpeditions(this.pool, session.tenant, context.zone, now) : undefined,
      signalsOf(this.pool, session.tenant, rows.map((row) => ({ processId: row.processId!, manualSituation: row.manualSituation, entries: row.lastEntries })), context)]);
    return summarizeProcesses(rows, now, filter, context, prescriptions, waiting, signals);
  }

  async list(session: LawSession, role: LawRole, options: {
    query?: string; limit: number;
    /** Página pedida, a partir de 1 (REI-924). Além da última, vale a última. */
    page?: number; sector?: string; className?: string; priority?: LawLegalPriorityCode;
    /** Drill-down dos KPIs do painel (REI-849): mesmos critérios do summary. */
    hasNews?: boolean; restricted?: boolean; situation?: string;
    /** Origem da movimentação de setor atual (REI-860): manual, modelo, DataJud ou sem movimento. */
    sectorOrigin?: 'manual' | 'model' | 'datajud' | 'none';
    /** Processos parados: o mesmo critério das contagens do painel. */
    idle?: LawIdleListFilter;
    /** O perfil lê expedições: cada processo parado diz se tem uma em espera. */
    readsExpeditions?: boolean;
    /** Prescrição da imputação em pior situação, também como no painel. */
    prescription?: LawPrescriptionFilter;
    /** Prisão ou soltura do andamento que a ficha não registra. */
    custody?: LawCustodySignalKind;
  }): Promise<LawProcessList> {
    const moves = new SectorMoveService(this.pool);
    const resolved = await moves.resolve(session.tenant);
    // Quem nunca foi movido está no setor inicial: o filtro por ele inclui os processos sem registro.
    const bySector = options.sector && resolved
      ? options.sector === resolved.entry.id
        ? { sql: ' AND (NOT EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id) OR EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id AND ps.sector_id = ?))', values: [options.sector] }
        : { sql: ' AND EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id AND ps.sector_id = ?)', values: [options.sector] }
      : { sql: '', values: [] as string[] };
    // Origem do setor atual (REI-860): `none` = nunca movido; demais = `law_process_sectors.origin`.
    const bySectorOrigin = options.sectorOrigin === 'none'
      ? { sql: ' AND NOT EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id)', values: [] as string[] }
      : options.sectorOrigin
        ? { sql: ' AND EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id AND ps.origin = ?)', values: [options.sectorOrigin] }
        : { sql: '', values: [] as string[] };
    const visibility = processVisibilitySql('p', session, role);
    // Busca do Acervo (REI-856): CNJ por dígitos e/ou nome de parte vinculada (law_process_people).
    const raw = (options.query ?? '').trim();
    const digits = raw.replace(/\D/g, '');
    const nameNeedle = raw.replace(/\d+/g, ' ').replace(/[.\-/]+/g, ' ').replace(/\s+/g, ' ').trim();
    const searchParts: string[] = [];
    const searchValues: string[] = [];
    if (digits.length > 0) {
      searchParts.push('p.cnj_digits LIKE ?');
      searchValues.push(`${digits}%`);
    }
    if (nameNeedle.length > 0) {
      searchParts.push(`EXISTS (
        SELECT 1 FROM law_process_people l
        JOIN law_people pe ON pe.organization_id = l.organization_id AND pe.unit_id = l.unit_id AND pe.person_id = l.person_id
        WHERE l.organization_id = p.organization_id AND l.unit_id = p.unit_id AND l.process_id = p.process_id
          AND (pe.full_name LIKE ? OR pe.trade_name LIKE ?)
      )`);
      const pattern = likeContains(nameNeedle);
      searchValues.push(pattern, pattern);
    }
    const search = searchParts.length > 0 ? ` AND (${searchParts.join(' OR ')})` : '';
    // Filtros do Acervo (REI-736): classe exata e prioridade legal declarada no processo.
    const byClass = options.className ? { sql: ' AND p.class_name = ?', values: [options.className] } : { sql: '', values: [] as string[] };
    const byPriority = options.priority
      ? { sql: ' AND EXISTS (SELECT 1 FROM law_process_legal_priorities lp WHERE lp.organization_id = p.organization_id AND lp.unit_id = p.unit_id AND lp.process_id = p.process_id AND lp.priority_code = ?)', values: [options.priority] }
      : { sql: '', values: [] as string[] };
    // KPIs do painel (REI-849): novidade, restritos (sigilo ≥ 2) e situação — `none` = sem situação manual nem andamento DataJud utilizável.
    const byNews = options.hasNews
      ? { sql: ` AND EXISTS (SELECT 1 FROM law_court_consultations c WHERE c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.has_news = TRUE)`, values: [] as string[] }
      : { sql: '', values: [] as string[] };
    const byRestricted = options.restricted
      ? { sql: ' AND p.confidentiality_level >= 2', values: [] as string[] }
      : { sql: '', values: [] as string[] };
    const datajudDone = `(SELECT c.result_entries FROM law_court_consultations c WHERE c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud' AND c.status = 'done')`;
    const hasUsableDatajud = `(${datajudDone} IS NOT NULL AND JSON_VALID(${datajudDone}) AND JSON_TYPE(${datajudDone}) = 'ARRAY' AND JSON_LENGTH(${datajudDone}) > 0)`;
    // `none` (REI-849/850): pré-filtro SQL. Situações nomeadas (REI-850) usam a mesma regra do summary em memória.
    const bySituation = options.situation === 'none'
      ? { sql: ` AND p.manual_situation IS NULL AND NOT ${hasUsableDatajud}`, values: [] as string[] }
      : { sql: '', values: [] as string[] };
    // Situação nomeada e tempo parado só existem depois do map, que lê os andamentos: com esses filtros, sem LIMIT no SQL.
    const namedSituation = options.situation !== undefined && options.situation !== 'none';
    const inMemory = namedSituation || options.idle !== undefined || options.prescription !== undefined || options.custody !== undefined;
    const pageSize = Math.trunc(options.limit);
    // A lista pode encolher entre uma página e outra: além da última, responde a última, e não uma página vazia.
    const pageWithin = (total: number) => Math.min(Math.max(Math.trunc(options.page ?? 1), 1), Math.max(Math.ceil(total / pageSize), 1));
    const where = `p.organization_id = ? AND p.unit_id = ? AND ${visibility.sql}${search}${bySector.sql}${bySectorOrigin.sql}${byClass.sql}${byPriority.sql}${byNews.sql}${byRestricted.sql}${bySituation.sql}`;
    const values = [session.tenant.organizationId, session.tenant.unitId, ...visibility.values, ...searchValues, ...bySector.values, ...bySectorOrigin.values, ...byClass.values, ...byPriority.values, ...byNews.values, ...byRestricted.values, ...bySituation.values];
    let total = 0;
    let page = 1;
    if (!inMemory) {
      const [counted] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(`SELECT COUNT(*) AS total FROM law_processes p WHERE ${where}`, values);
      total = Number(counted[0]?.total ?? 0);
      page = pageWithin(total);
    }
    // LIMIT e OFFSET são inteiros validados; o MySQL não os aceita como parâmetros preparados.
    const limitSql = inMemory ? '' : `LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
    const [rows] = await this.pool.execute<ListRow[]>(`
      SELECT p.process_id AS processId, p.cnj_digits AS cnjDigits, p.class_name AS className,
        p.confidentiality_level AS confidentialityLevel, p.competence_code AS competence, p.created_at AS createdAt, p.manual_situation AS manualSituation,
        (SELECT JSON_ARRAYAGG(s.subject_name) FROM law_process_subjects s WHERE s.organization_id = p.organization_id
          AND s.unit_id = p.unit_id AND s.process_id = p.process_id) AS subjectNames,
        ${LAST_ENTRIES_SQL},
        (SELECT c.consulted_at FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.consulted_at IS NOT NULL
          ORDER BY c.consulted_at DESC LIMIT 1) AS lastConsultedAt,
        (SELECT c.source FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.consulted_at IS NOT NULL
          ORDER BY c.consulted_at DESC LIMIT 1) AS lastConsultedSource,
        EXISTS (SELECT 1 FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.has_news = TRUE) AS hasNews,
        ${JUDICIAL_ACT_SQL}
      FROM law_processes p
      ${JUDICIAL_ACT_JOIN}
      WHERE ${where}
      ORDER BY p.created_at DESC, p.process_id
      ${limitSql}
    `, values);
    withConsulted(rows);
    const context = await idleContext(this.pool, session.tenant);
    const idles = new Map(rows.map((row) => [row.processId, processIdle(row, context)]));
    if (options.readsExpeditions && [...idles.values()].some((idle) => idle.level !== null)) {
      const waiting = await waitingExpeditions(this.pool, session.tenant, context.zone, new Date());
      for (const [processId, idle] of idles) if (idle.level !== null) idle.expedition = waiting.get(processId) ?? null;
    }
    const prescriptions = await unitPrescriptions(this.pool, session.tenant, context, idles);
    const signals = await signalsOf(this.pool, session.tenant, rows.map((row) => ({ processId: row.processId, manualSituation: row.manualSituation, entries: row.lastEntries })), context);
    let picked: ListRow[] = rows;
    // Com o filtro de parados, a lista vira fila: o que espera há mais tempo vem primeiro. Com o de prescrição, o prazo mais próximo.
    if (options.idle !== undefined) picked = picked.filter((row) => matchesIdle(idles.get(row.processId)!, options.idle!)).sort((a, b) => (idles.get(b.processId)!.days ?? -1) - (idles.get(a.processId)!.days ?? -1));
    if (options.prescription !== undefined) {
      const of = (row: ListRow) => prescriptions.get(row.processId) ?? null;
      picked = picked.filter((row) => { const item = of(row); return item !== null && prescriptionGroup(item) === options.prescription; }).sort((a, b) => comparePrescriptions(of(a), of(b)));
    }
    // O andamento mais antigo à espera vem primeiro.
    if (options.custody !== undefined) picked = picked.filter((row) => signals.get(row.processId)?.kind === options.custody).sort((a, b) => signals.get(a.processId)!.on.localeCompare(signals.get(b.processId)!.on));
    const sectors = await moves.currentFor(session.tenant, picked.map((row) => row.processId));
    const items = picked.map((row) => {
      const movement = latestMovement(row.datajudEntries);
      // Situação da unidade tem prioridade; sem ela, usa o último andamento do DataJud.
      const situation: LawProcessListItem['situation'] = row.manualSituation
        ? { text: row.manualSituation, movement: null, date: null, origin: 'manual' }
        : movement
          ? { text: situationLabel(movement.title), movement: movement.title.slice(0, 255), date: movement.date && /^\d{4}-\d{2}-\d{2}/.test(movement.date) ? movement.date.slice(0, 10) : null, origin: 'datajud' }
          : null;
      return {
      situation,
      situationEditable: true,
      sector: sectors.get(row.processId) ?? null,
      idle: idles.get(row.processId)!,
      prescription: prescriptions.get(row.processId) ?? null,
      custodySignal: signals.get(row.processId) ?? null,
      competence: knownCompetence(row.competence),
      subjects: parseSubjects(row.subjectNames),
      id: row.processId,
      cnj: formatCnjNumber(row.cnjDigits),
      className: row.className,
      confidentialityLevel: Number(row.confidentialityLevel) as LawProcessListItem['confidentialityLevel'],
      lastConsultedAt: row.lastConsultedAt ? isoDate(row.lastConsultedAt) : null,
      lastConsultedSource: row.lastConsultedSource,
      hasNews: Boolean(row.hasNews),
      createdAt: isoDate(row.createdAt),
      };
    });
    if (inMemory) {
      const matching = namedSituation ? items.filter((item) => item.situation?.text === options.situation) : items;
      page = pageWithin(matching.length);
      return { processes: matching.slice((page - 1) * pageSize, page * pageSize), total: matching.length, page, pageSize };
    }
    return { processes: items, total, page, pageSize };
  }

  /**
   * Cadastro da situação da unidade. Texto vazio limpa. Permanece editável mesmo após consulta ao DataJud.
   * `origin` (REI-851): `datajud` quando a unidade aceita a sugestão da última consulta; `manual` quando escolhe sozinha.
   */
  async setManualSituation(
    session: LawSession,
    processId: string,
    text: string,
    origin: 'datajud' | 'manual' = 'manual',
  ): Promise<'ok' | 'not_found'> {
    const next = text.trim() || null;
    const [current] = await this.pool.execute<Array<RowDataPacket & { manualSituation: string | null }>>(`
      SELECT manual_situation AS manualSituation FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND process_id = ?
    `, [session.tenant.organizationId, session.tenant.unitId, processId]);
    if (!current[0]) return 'not_found';
    const previous = current[0].manualSituation;
    const [result] = await this.pool.execute<ResultSetHeader>(`
      UPDATE law_processes SET manual_situation = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ?
    `, [next, session.tenant.organizationId, session.tenant.unitId, processId]);
    if (result.affectedRows === 0) return 'not_found';
    await recordAudit(this.pool, session, {
      action: 'process.situation.changed',
      resourceType: 'process',
      resourceId: processId,
      before: { situation: previous, origin: previous ? 'manual' : null },
      after: { situation: next, origin: next ? origin : null },
      data: { origin: next ? origin : null },
    });
    return 'ok';
  }
}

export class DefendantService {
  constructor(private readonly pool: Pool, private readonly cpfSecret: string) {}

  async list(session: LawSession, processId: string): Promise<LawProcessDefendant[]> {
    const [rows] = await this.pool.execute<DefendantRow[]>(`
      SELECT defendant_id AS defendantId, full_name AS fullName, cpf_last4 AS cpfLast4,
        alternative_id AS alternativeId, created_at AS createdAt
      FROM law_process_defendants WHERE organization_id = ? AND unit_id = ? AND process_id = ? ORDER BY created_at, defendant_id
    `, [session.tenant.organizationId, session.tenant.unitId, processId]);
    return rows.map(mapDefendant);
  }

  /**
   * Cadastro com CPF válido (HMAC + last4) ou, sem CPF, com identificação alternativa explícita (REI-666).
   * O CPF nunca é gravado em claro.
   */
  async add(session: LawSession, processId: string, input: LawProcessDefendantRegistration): Promise<LawProcessDefendant> {
    const fullName = input.fullName.trim();
    const cpf = (input.cpf ?? '').replace(/\D/g, '');
    const alternativeId = (input.alternativeId ?? '').trim();
    if (!fullName) throw new InvalidDefendantIdentityError();
    const withCpf = cpf.length > 0;
    if (withCpf && !isValidCpf(cpf)) throw new InvalidCpfError();
    if (!withCpf && !alternativeId) throw new InvalidDefendantIdentityError();
    const defendantId = randomUUID();
    const cpfHmac = withCpf ? defendantCpfHash(cpf, this.cpfSecret) : null;
    const cpfLast4 = withCpf ? cpf.slice(-4) : null;
    const storedAlternative = withCpf ? null : alternativeId;
    try {
      await this.pool.execute(`
        INSERT INTO law_process_defendants (organization_id, unit_id, process_id, defendant_id, full_name, cpf_hmac, cpf_last4,
          alternative_id, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [session.tenant.organizationId, session.tenant.unitId, processId, defendantId, fullName,
        cpfHmac, cpfLast4, storedAlternative, session.issuer, session.subject]);
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new DuplicateDefendantError();
      throw error;
    }
    await recordAudit(this.pool, session, { action: 'process.defendant.added', resourceType: 'process', resourceId: processId, data: { defendantId: defendantId, hasCpf: withCpf ? 1 : 0 } });
    const [rows] = await this.pool.execute<DefendantRow[]>(`
      SELECT defendant_id AS defendantId, full_name AS fullName, cpf_last4 AS cpfLast4,
        alternative_id AS alternativeId, created_at AS createdAt
      FROM law_process_defendants WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND defendant_id = ?
    `, [session.tenant.organizationId, session.tenant.unitId, processId, defendantId]);
    if (rows[0]) return mapDefendant(rows[0]);
    return { id: defendantId, fullName, cpfLast4, alternativeId: storedAlternative, createdAt: new Date().toISOString() };
  }
}
