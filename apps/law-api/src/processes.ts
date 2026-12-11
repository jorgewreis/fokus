import { createHmac, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { SectorMoveService, registerSectorMoveRoutes } from './sector-moves.js';
import { registerProcessPeopleRoutes } from './process-people.js';
import {
  isValidCnjNumber,
  isLawProcessRegistration,
  isLawProcessUpdate,
  LAW_LEGAL_PRIORITY_CODES,
  lawProcessDefendantRegistrationSchema,
  lawProcessDefendantSchema,
  lawProcessListSchema,
  lawProcessSummarySchema,
  LAW_PROCESS_UNIT_SITUATIONS,
  lawProcessSituationInputSchema,
  lawProcessRegistrationSchema,
  lawProcessUpdateSchema,
  lawProcessSchema,
  type LawLegalPriorityCode,
  type LawProcess,
  type LawProcessDefendant,
  type LawProcessDefendantRegistration,
  type LawProcessListItem,
  type LawProcessSummary,
  type LawProcessSummaryCount,
  type LawProcessLegalPriority,
  type LawProcessRegistration,
  type LawProcessUpdate,
} from '@fokus/contracts';
import { isValidCpf, type LawSession } from '@fokus/auth';
import type { CnjTableService } from './cnj-tables.js';
import type { CourtConsultationService } from './court-consultations.js';
import { canReadProcessInScope, hasLawPermission, processVisibilitySql, type LawRole } from './authorization.js';

type ProcessRow = RowDataPacket & {
  processId: string;
  cnjDigits: string;
  defendantName: string | null;
  confidentialityLevel: number;
  className: string | null;
  classCode: number | null;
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

/** Vítima menor de 18 anos vinculada ao processo marca "criança/adolescente" e a prioridade não sai enquanto ela estiver lá (REI-705). */
export async function lockedPriorities(database: Pool | PoolConnection, session: LawSession, processId: string): Promise<LawLegalPriorityCode[]> {
  const [rows] = await database.execute<RowDataPacket[]>(`
    SELECT 1 FROM law_process_people l
    JOIN law_people p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.role_code = 'victim'
      AND p.person_nature = 'natural' AND p.birth_date IS NOT NULL AND TIMESTAMPDIFF(YEAR, p.birth_date, CURDATE()) < 18 LIMIT 1
  `, [session.tenant.organizationId, session.tenant.unitId, processId]);
  return rows.length > 0 ? ['child_or_adolescent'] : [];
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
    createdAt,
  };
}

export class InvalidCnjError extends Error {}
export class ProcessNotFoundError extends Error {}
/** A correção tirou uma prioridade que o cadastro impõe (vítima menor de 18 anos). */
export class ProcessPriorityLockedError extends Error {}

/** Inclusão temporária do administrador que cadastra grau 2–5; a REI-533 exige prazo final. */
const ADMINISTRATOR_CREATOR_INCLUSION_MS = 24 * 60 * 60 * 1000;

export class ProcessService {
  constructor(private readonly pool: Pool) {}

  async createOrReuse(session: LawSession, role: LawRole, input: LawProcessRegistration): Promise<{ process: LawProcess; reused: boolean }> {
    const cnjDigits = canonicalCnjDigits(input.cnj);
    if (!isLawProcessRegistration(input)) {
      throw new TypeError('Process registration is invalid.');
    }

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const processId = randomUUID();
      await connection.execute(`
        INSERT INTO law_processes
          (organization_id, unit_id, process_id, cnj_digits, defendant_name, confidentiality_level, class_name, class_code,
           created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE process_id = law_processes.process_id
      `, [
        session.tenant.organizationId, session.tenant.unitId, processId, cnjDigits, input.defendantName ?? null,
        input.confidentialityLevel, input.className ?? null, input.classCode ?? null, session.issuer, session.subject,
      ]);
      const [rows] = await connection.execute<ProcessRow[]>(`
        SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
          confidentiality_level AS confidentialityLevel, class_name AS className, class_code AS classCode, created_at AS createdAt,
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
        await connection.execute(`INSERT INTO law_process_inclusions
          (inclusion_id, organization_id, unit_id, process_id, included_issuer, included_subject,
           granted_by_issuer, granted_by_subject, valid_until)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
          row.processId, session.issuer, session.subject, session.issuer, session.subject, validUntil]);
        row.hasActiveInclusion = 1;
        const [inclusionAudit] = await connection.execute<ResultSetHeader>(`
          INSERT INTO law_audit_events
            (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
          VALUES (?, ?, ?, ?, ?, 'process.inclusion.autogranted', 'process', ?, ?)
        `, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
          row.processId, JSON.stringify({
            includedIssuer: session.issuer, includedSubject: session.subject, reason: 'creator',
            validUntil,
          })]);
        if (inclusionAudit.affectedRows !== 1) throw new Error('Process inclusion audit event was not recorded.');
      }
      // No cadastro novo, devolve o processo mesmo se o perfil não listar o grau depois (ex.: admin no grau 1).
      // Na reutilização, esconde existência de processo fora do alcance do perfil.
      if (!created && !await canReadProcessInScope(connection, row, session, role)) throw new ProcessNotFoundError();
      if (!created && row.confidentialityLevel >= 2) await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'process.registry_reuse'))`,
      [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, row.processId]);
      if (created) await insertDetails(connection, session, row.processId, input);
      const details = await readDetails(connection, session, row.processId);

      const [audit] = await connection.execute<ResultSetHeader>(`
        INSERT INTO law_audit_events
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'process', ?, ?)
      `, [
        randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        created ? 'process.created' : 'process.reused', row.processId,
        JSON.stringify({ confidentialityLevel: row.confidentialityLevel }),
      ]);
      if (audit.affectedRows !== 1) throw new Error('Process audit event was not recorded.');
      await connection.commit();
      return { process: mapProcess(session, row, details), reused: !created };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async findByCnj(session: LawSession, role: LawRole, value: string): Promise<LawProcess | null> {
    const cnjDigits = canonicalCnjDigits(value);
    const [rows] = await this.pool.execute<ProcessRow[]>(`
      SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
        confidentiality_level AS confidentialityLevel, class_name AS className, class_code AS classCode, created_at AS createdAt,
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
    if (row.confidentialityLevel >= 2) await this.pool.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'process.lookup'))`,
    [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, row.processId]);
    return mapProcess(session, row, await readDetails(this.pool, session, row.processId));
  }

  /** Corrige sigilo, classe, assuntos e prioridades após o cadastro. Reuso do POST continua sem sobrescrever. */
  async update(session: LawSession, role: LawRole, value: string, input: LawProcessUpdate): Promise<LawProcess> {
    if (!isLawProcessUpdate(input)) throw new TypeError('Process update is invalid.');
    const cnjDigits = canonicalCnjDigits(value);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<ProcessRow[]>(`
        SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
          confidentiality_level AS confidentialityLevel, class_name AS className, class_code AS classCode, created_at AS createdAt,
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
        const locked = await lockedPriorities(connection, session, row.processId);
        if (locked.some((code) => !input.legalPriorities!.includes(code))) throw new ProcessPriorityLockedError();
      }
      const previousLevel = Number(row.confidentialityLevel);
      const nextLevel = input.confidentialityLevel ?? previousLevel;
      const nextClass = input.className !== undefined ? input.className : row.className;
      // Nome digitado sem código apaga o código antigo, para que nome e código nunca divirjam.
      const currentClassCode = row.classCode === null || row.classCode === undefined ? null : Number(row.classCode);
      const nextClassCode = input.classCode !== undefined ? input.classCode
        : input.className !== undefined && input.className !== row.className ? null : currentClassCode;
      const changed: string[] = [];
      if (input.confidentialityLevel !== undefined && input.confidentialityLevel !== previousLevel) {
        changed.push('confidentialityLevel');
      }
      if (input.className !== undefined && input.className !== row.className || nextClassCode !== currentClassCode) changed.push('className');
      if (input.subjects !== undefined) changed.push('subjects');
      if (input.legalPriorities !== undefined) changed.push('legalPriorities');
      if (changed.length === 0) {
        const details = await readDetails(connection, session, row.processId);
        await connection.commit();
        return mapProcess(session, row, details);
      }

      if (input.confidentialityLevel !== undefined || input.className !== undefined || nextClassCode !== currentClassCode) {
        await connection.execute(`
          UPDATE law_processes SET confidentiality_level = ?, class_name = ?, class_code = ?
          WHERE organization_id = ? AND unit_id = ? AND process_id = ?
        `, [nextLevel, nextClass, nextClassCode, session.tenant.organizationId, session.tenant.unitId, row.processId]);
        row.confidentialityLevel = nextLevel;
        row.className = nextClass;
        row.classCode = nextClassCode;
      }
      if (input.subjects !== undefined) await replaceSubjects(connection, session, row.processId, input.subjects, input.subjectCodes);
      if (input.legalPriorities !== undefined) {
        await replacePriorities(connection, session, row.processId, input.legalPriorities);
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
            row.processId, session.issuer, session.subject, session.issuer, session.subject, validUntil]);
          row.hasActiveInclusion = 1;
          const [inclusionAudit] = await connection.execute<ResultSetHeader>(`
            INSERT INTO law_audit_events
              (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
            VALUES (?, ?, ?, ?, ?, 'process.inclusion.autogranted', 'process', ?, ?)
          `, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
            row.processId, JSON.stringify({
              includedIssuer: session.issuer, includedSubject: session.subject, reason: 'update',
              validUntil,
            })]);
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
      const [audit] = await connection.execute<ResultSetHeader>(`
        INSERT INTO law_audit_events
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'process', ?, ?)
      `, [
        randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        'process.updated', row.processId, JSON.stringify(eventData),
      ]);
      if (audit.affectedRows !== 1) throw new Error('Process update audit event was not recorded.');
      await connection.commit();
      return mapProcess(session, row, details);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}


type ListRow = RowDataPacket & {
  processId: string; cnjDigits: string; className: string | null; confidentialityLevel: number; createdAt: Date | string;
  lastConsultedAt: Date | string | null; lastConsultedSource: 'datajud' | 'djen' | null; hasNews: number;
  manualSituation: string | null; datajudEntries: unknown; subjectNames: unknown;
};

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
  if (/arquiv.*provis|provisori.*arquiv/.test(text)) return 'Arquivado Provisoriamente';
  if (/arquiv|baixa/.test(text)) return 'Arquivado Definitivamente';
  if (/recurso|apelac|embargos|agravo|remessa|remetid/.test(text)) return 'Em Grau de Recurso';
  if (/suspen|sobrest/.test(text)) return 'Suspenso';
  if (/inquerit/.test(text)) return 'Em fase de Inquérito';
  return 'Em andamento';
}

/** Confirma que o rótulo derivado cabe no enum aceito pelo PUT .../situation. */
export function isUnitSituation(value: string): value is UnitSituation {
  return (LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(value);
}

type MovementEntry = { date: string | null; title: string };

/** Último andamento (maior data) do resultado do DataJud, se houver. */
export function latestMovement(raw: unknown): MovementEntry | null {
  let entries: unknown = raw;
  if (typeof raw === 'string') { try { entries = JSON.parse(raw); } catch { return null; } }
  if (!Array.isArray(entries)) return null;
  const valid = entries.filter((entry): entry is MovementEntry =>
    typeof entry === 'object' && entry !== null && typeof (entry as MovementEntry).title === 'string' && (entry as MovementEntry).title.trim() !== '');
  if (valid.length === 0) return null;
  return [...valid].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))[0] ?? null;
}
/** Linha mínima do painel: o que basta para contar, sem os dados de cada processo. */
export type SummaryRow = {
  className: string | null;
  confidentialityLevel: number | string;
  createdAt: Date | string;
  manualSituation: string | null;
  datajudEntries: unknown;
  hasNews: number | boolean;
};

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

export function summarizeProcesses(rows: readonly SummaryRow[], now: Date, filter: ProcessSummaryFilter = {}): LawProcessSummary {
  const situations = new Map<string | null, number>();
  const classes = new Map<string | null, number>();
  let total = 0;
  let withNews = 0;
  let restricted = 0;
  let recent = 0;
  const recentSince = now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  for (const row of rows) {
    const movement = row.manualSituation ? null : latestMovement(row.datajudEntries);
    const situation = row.manualSituation ?? (movement ? situationLabel(movement.title) : null);
    const className = row.className?.trim() || null;
    // Com filtro, só entram na contagem (inclusive nas listas de situação e classe) os processos que o atendem.
    if (filter.situation !== undefined && situation !== filter.situation) continue;
    if (filter.class !== undefined && className !== filter.class) continue;
    total += 1;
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
  async summary(session: LawSession, role: LawRole, now = new Date(), filter: ProcessSummaryFilter = {}): Promise<LawProcessSummary> {
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & SummaryRow>>(`
      SELECT p.class_name AS className, p.confidentiality_level AS confidentialityLevel, p.created_at AS createdAt,
        p.manual_situation AS manualSituation,
        CASE WHEN p.manual_situation IS NULL THEN (SELECT c.result_entries FROM law_court_consultations c
          WHERE c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id
          AND c.source = 'datajud' AND c.status = 'done') END AS datajudEntries,
        EXISTS (SELECT 1 FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.has_news = TRUE) AS hasNews
      FROM law_processes p
      WHERE p.organization_id = ? AND p.unit_id = ? AND ${visibility.sql}
    `, [session.tenant.organizationId, session.tenant.unitId, ...visibility.values]);
    return summarizeProcesses(rows, now, filter);
  }

  async list(session: LawSession, role: LawRole, options: { query?: string; limit: number; sector?: string; className?: string; priority?: LawLegalPriorityCode }): Promise<LawProcessListItem[]> {
    const moves = new SectorMoveService(this.pool);
    const resolved = await moves.resolve(session.tenant);
    // Quem nunca foi movido está no Cartório: o filtro por Cartório inclui os processos sem registro.
    const bySector = options.sector && resolved
      ? options.sector === resolved.cartorio.id
        ? { sql: ' AND (NOT EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id) OR EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id AND ps.sector_id = ?))', values: [options.sector] }
        : { sql: ' AND EXISTS (SELECT 1 FROM law_process_sectors ps WHERE ps.organization_id = p.organization_id AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id AND ps.sector_id = ?)', values: [options.sector] }
      : { sql: '', values: [] as string[] };
    const visibility = processVisibilitySql('p', session, role);
    const digits = (options.query ?? '').replace(/\D/g, '');
    const search = digits.length > 0 ? ' AND p.cnj_digits LIKE ?' : '';
    // Filtros do Acervo (REI-736): classe exata e prioridade legal declarada no processo.
    const byClass = options.className ? { sql: ' AND p.class_name = ?', values: [options.className] } : { sql: '', values: [] as string[] };
    const byPriority = options.priority
      ? { sql: ' AND EXISTS (SELECT 1 FROM law_process_legal_priorities lp WHERE lp.organization_id = p.organization_id AND lp.unit_id = p.unit_id AND lp.process_id = p.process_id AND lp.priority_code = ?)', values: [options.priority] }
      : { sql: '', values: [] as string[] };
    const [rows] = await this.pool.execute<ListRow[]>(`
      SELECT p.process_id AS processId, p.cnj_digits AS cnjDigits, p.class_name AS className,
        p.confidentiality_level AS confidentialityLevel, p.created_at AS createdAt, p.manual_situation AS manualSituation,
        (SELECT JSON_ARRAYAGG(s.subject_name) FROM law_process_subjects s WHERE s.organization_id = p.organization_id
          AND s.unit_id = p.unit_id AND s.process_id = p.process_id) AS subjectNames,
        (SELECT c.result_entries FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud' AND c.status = 'done') AS datajudEntries,
        (SELECT c.consulted_at FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.consulted_at IS NOT NULL
          ORDER BY c.consulted_at DESC LIMIT 1) AS lastConsultedAt,
        (SELECT c.source FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.consulted_at IS NOT NULL
          ORDER BY c.consulted_at DESC LIMIT 1) AS lastConsultedSource,
        EXISTS (SELECT 1 FROM law_court_consultations c WHERE c.organization_id = p.organization_id
          AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.has_news = TRUE) AS hasNews
      FROM law_processes p
      WHERE p.organization_id = ? AND p.unit_id = ? AND ${visibility.sql}${search}${bySector.sql}${byClass.sql}${byPriority.sql}
      ORDER BY p.created_at DESC, p.process_id
      LIMIT ${Math.trunc(options.limit)}
    `, [session.tenant.organizationId, session.tenant.unitId, ...visibility.values, ...(digits ? [`${digits}%`] : []), ...bySector.values, ...byClass.values, ...byPriority.values]);
    const sectors = await moves.currentFor(session.tenant, rows.map((row) => row.processId));
    return rows.map((row) => {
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
  }

  /** Cadastro manual da situação da unidade. Texto vazio limpa. Permanece editável mesmo após consulta ao DataJud. */
  async setManualSituation(session: LawSession, processId: string, text: string): Promise<'ok' | 'not_found'> {
    const [result] = await this.pool.execute<ResultSetHeader>(`
      UPDATE law_processes SET manual_situation = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ?
    `, [text.trim() || null, session.tenant.organizationId, session.tenant.unitId, processId]);
    return result.affectedRows > 0 ? 'ok' : 'not_found';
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
    await this.pool.execute(`
      INSERT INTO law_audit_events (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'process.defendant.added', 'process', ?, JSON_OBJECT('defendantId', ?, 'hasCpf', ?))
    `, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, processId, defendantId,
      withCpf ? 1 : 0]);
    const [rows] = await this.pool.execute<DefendantRow[]>(`
      SELECT defendant_id AS defendantId, full_name AS fullName, cpf_last4 AS cpfLast4,
        alternative_id AS alternativeId, created_at AS createdAt
      FROM law_process_defendants WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND defendant_id = ?
    `, [session.tenant.organizationId, session.tenant.unitId, processId, defendantId]);
    if (rows[0]) return mapDefendant(rows[0]);
    return { id: defendantId, fullName, cpfLast4, alternativeId: storedAlternative, createdAt: new Date().toISOString() };
  }
}

type CodeResolvers = { tables: Pick<CnjTableService, 'resolve'>; court: Pick<CourtConsultationService, 'describe'> };

/** Nomes de classe e assuntos a partir dos números da tabela do CNJ: cópia local, depois a fonte externa, e por fim "Código N". */
export async function namesFromCodes(resolvers: CodeResolvers, cnj: string, classCode: number | null | undefined,
  subjectCodes: readonly number[] | undefined): Promise<{ className?: string; classCode?: number; subjects?: string[]; subjectCodes?: number[] }> {
  const result: { className?: string; classCode?: number; subjects?: string[]; subjectCodes?: number[] } = {};
  let described: Awaited<ReturnType<CodeResolvers['court']['describe']>> | undefined;
  const nameOf = async (kind: 'class' | 'subject', code: number): Promise<string> => {
    const local = await resolvers.tables.resolve(kind, code);
    if (local) return local.name;
    described ??= await resolvers.court.describe(cnj.replace(/\D/g, ''));
    const remote = kind === 'class' ? described?.class : described?.subjects.find((item) => item.code === code);
    return remote && remote.code === code && remote.name ? remote.name : `Código ${code}`;
  };
  if (classCode !== undefined && classCode !== null) {
    result.className = await nameOf('class', classCode);
    result.classCode = classCode;
  }
  if (subjectCodes && subjectCodes.length > 0) {
    const names = await Promise.all(subjectCodes.map((code) => nameOf('subject', code)));
    // Assuntos com o mesmo nome valem uma vez só; o código guardado é o do primeiro.
    const keep = names.map((name, index) => names.indexOf(name) === index);
    result.subjects = names.filter((_, index) => keep[index]);
    result.subjectCodes = subjectCodes.filter((_, index) => keep[index]);
  }
  return result;
}

export function registerProcessRoutes(app: FastifyInstance, pool: Pool, cpfSecret: string, resolvers?: CodeResolvers): void {
  const processes = new ProcessService(pool);
  const lists = new ProcessListService(pool);
  const defendants = new DefendantService(pool, cpfSecret);

  app.post<{ Body: LawProcessRegistration }>('/processes', {
    schema: {
      body: lawProcessRegistrationSchema,
      response: {
        200: { type: 'object', additionalProperties: false, required: ['process', 'reused'], properties: {
          process: lawProcessSchema, reused: { type: 'boolean', const: true },
        } },
        201: { type: 'object', additionalProperties: false, required: ['process', 'reused'], properties: {
          process: lawProcessSchema, reused: { type: 'boolean', const: false },
        } },
      },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.create')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.body.cnj)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    }
    if (!isLawProcessRegistration(request.body)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_process' });
    }
    try {
      const { classCode, subjectCodes, ...base } = request.body;
      const named = resolvers && (classCode != null || (subjectCodes?.length ?? 0) > 0)
        ? await namesFromCodes(resolvers, base.cnj, classCode, subjectCodes) : {};
      const result = await processes.createOrReuse(session, authorization.role, { ...base, ...named });
      reply.header('Cache-Control', 'no-store');
      return reply.code(result.reused ? 200 : 201).send(result);
    } catch (error) {
      if (error instanceof InvalidCnjError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
      if (error instanceof ProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_process' });
      throw error;
    }
  });

  registerSectorMoveRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);

  app.get<{ Querystring: { q?: string; limit?: number; sector?: string; class?: string; priority?: LawLegalPriorityCode } }>('/processes', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: {
        q: { type: 'string', maxLength: 30 }, sector: { type: 'string', maxLength: 64 },
        class: { type: 'string', minLength: 1, maxLength: 255 }, priority: { type: 'string', enum: [...LAW_LEGAL_PRIORITY_CODES] }, limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      } },
      response: { 200: lawProcessListSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    const processesList = await lists.list(session, authorization.role, { query: request.query.q, limit: request.query.limit ?? 50, sector: request.query.sector, className: request.query.class, priority: request.query.priority });
    return reply.header('Cache-Control', 'no-store').send({ processes: processesList });
  });

  app.get<{ Querystring: ProcessSummaryFilter }>('/processes/summary', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: { situation: { type: 'string', minLength: 1, maxLength: 120 }, class: { type: 'string', minLength: 1, maxLength: 255 } } },
      response: { 200: lawProcessSummarySchema, 403: { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    const { situation, class: className } = request.query;
    return reply.header('Cache-Control', 'no-store').send(await lists.summary(session, authorization.role, new Date(), {
      ...(situation !== undefined && { situation }), ...(className !== undefined && { class: className }),
    }));
  });

  app.patch<{ Params: { cnj: string }; Body: LawProcessUpdate }>('/processes/:cnj', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: {
        cnj: { type: 'string', minLength: 1, maxLength: 25 },
      } },
      body: lawProcessUpdateSchema,
      response: { 200: lawProcessSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'process.create')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    if (!isLawProcessUpdate(request.body)) return reply.code(422).send({ error: 'invalid_process' });
    try {
      const { classCode, subjectCodes, ...base } = request.body;
      const named = resolvers && (classCode != null || (subjectCodes?.length ?? 0) > 0)
        ? await namesFromCodes(resolvers, request.params.cnj, classCode, subjectCodes) : {};
      const cleared: LawProcessUpdate = {
        ...(classCode === null ? { className: null } : {}),
        ...(subjectCodes && subjectCodes.length === 0 ? { subjects: [] } : {}),
      };
      return await processes.update(session, authorization.role, request.params.cnj, { ...base, ...named, ...cleared });
    } catch (error) {
      if (error instanceof InvalidCnjError) return reply.code(422).send({ error: 'invalid_cnj' });
      if (error instanceof ProcessNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
      if (error instanceof ProcessPriorityLockedError) return reply.code(422).send({ error: 'priority_locked' });
      if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_process' });
      throw error;
    }
  });

  app.put<{ Params: { cnj: string }; Body: { text: string } }>('/processes/:cnj/situation', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      body: lawProcessSituationInputSchema,
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'process.create')) return reply.code(403).send({ error: 'permission_denied' });
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const text = request.body.text.trim();
    if (text !== '' && !(LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(text)) {
      return reply.code(422).send({ error: 'invalid_situation' });
    }
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const outcome = await lists.setManualSituation(session, process.id, text);
    if (outcome === 'not_found') return reply.code(404).send({ error: 'process_not_found' });
    return reply.code(204).send();
  });

  app.get<{ Params: { cnj: string } }>('/processes/:cnj/defendants', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      response: { 200: { type: 'object', additionalProperties: false, required: ['defendants'],
        properties: { defendants: { type: 'array', items: lawProcessDefendantSchema } } } },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    reply.header('Cache-Control', 'no-store');
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return { defendants: await defendants.list(session, process.id) };
  });

  app.post<{ Params: { cnj: string }; Body: LawProcessDefendantRegistration }>('/processes/:cnj/defendants', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      body: lawProcessDefendantRegistrationSchema,
      response: { 201: lawProcessDefendantSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.create')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    reply.header('Cache-Control', 'no-store');
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    try {
      return reply.code(201).send(await defendants.add(session, process.id, request.body));
    } catch (error) {
      if (error instanceof InvalidCpfError) return reply.code(422).send({ error: 'invalid_cpf' });
      if (error instanceof InvalidDefendantIdentityError) return reply.code(422).send({ error: 'invalid_defendant_identity' });
      if (error instanceof DuplicateDefendantError) return reply.code(409).send({ error: 'defendant_already_registered' });
      throw error;
    }
  });

  registerProcessPeopleRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);

  app.get<{ Params: { cnj: string } }>('/processes/:cnj', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: {
        cnj: { type: 'string', minLength: 1, maxLength: 25 },
      } },
      response: { 200: lawProcessSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    }
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    reply.header('Cache-Control', 'no-store');
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return process;
  });
}
