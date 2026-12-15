import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import type { LawExpeditionTemplate } from '@fokus/contracts';
import { AuthorizationService, primaryRole, type LawRole } from './authorization.js';
import { CourtConsultationService, type CourtSource } from './court-consultations.js';
import { ExpeditionTemplateNotFoundError } from './expedition-errors.js';
import { ExpeditionService } from './expeditions.js';
import {
  canonicalTemplate, emptyCounts, INITIAL_LOAD_ENTITIES, INITIAL_LOAD_FORMAT_VERSION, INITIAL_LOAD_OUT_OF_SCOPE, nameKey, prepareInitialLoad,
  processRegistration, resolveProfileRoles, sameTerms, sampleOf, taskModelTerms,
  type Indexed, type InitialLoadEntity, type InitialLoadInput, type InitialLoadMember, type InitialLoadOutcome, type InitialLoadProcess,
  type InitialLoadReport, type InitialLoadSector, type PreparedInput, type SkipReason, type SkippedRecord, type VerificationCount,
  type VerificationSample, type WarningCode, warningLine,
} from './initial-load-input.js';
import { InvalidCnjError, ProcessNotFoundError, ProcessService } from './processes.js';
import { lockOrganizationUnit } from './production-policy-lock.js';
import { activeSectorNamesOf, MULTI_SECTOR_ROLES, sectorsBlockingProfileChange } from './profile-sectors.js';
import { plain, SectorMoveService } from './sector-moves.js';
import {
  SectorInUseError, SectorInvalidError, SectorNameTakenError, SectorNotFoundError, SectorPersonInAnotherSectorError, SectorPersonNotFoundError, SectorService,
} from './sectors.js';
import { TaskCatalogAlreadyInitializedError, TaskCatalogService } from './task-catalog.js';
import {
  TaskModelAssigneeNotFoundError, TaskModelInvalidError, TaskModelNameTakenError, TaskModelNotFoundError, TaskModelService, type TaskModelInput,
} from './task-models.js';

/**
 * Executor da carga inicial (REI-693). Ordem: unidade, lotação técnica, pessoas, espaços, catálogo, setores, modelos de tarefa,
 * modelos de expedição, processos, setor de cada processo e fila do DataJud. Cada passo decide primeiro, só com leitura, entre
 * criar, manter e atualizar; o ensaio (`dryRun`) para aí. Na execução, os serviços do domínio gravam (com a própria auditoria).
 * SQL direto só onde não há serviço: a lotação e os perfis (a rota de perfis exige um administrador logado; a gravação segue a
 * projeção do Cloud em unit-projection.ts e o provision-member.sh), o espaço de trabalho (como o seed-work-space.sh), a
 * lotação técnica e as leituras de decisão e de contagem.
 *
 * Idempotência: o que já está igual não é tocado, nem pela auditoria. Rodar de novo o mesmo arquivo não grava nada.
 */

/** Ator técnico da carga. A barra não existe nos identificadores do Cloud, então não colide com conta real. */
export const INITIAL_LOAD_SUBJECT = 'system/initial-load';
export const INITIAL_LOAD_DISPLAY_NAME = 'Carga inicial (sistema)';

export class InitialLoadUnitError extends Error {}

export interface InitialLoadOptions {
  dryRun: boolean;
  /** Registros relidos pelos serviços, por entidade, na verificação. */
  sampleSize: number;
  /** Bytes do arquivo de entrada, para o SHA-256 do relatório. */
  rawInput?: string;
  random?: (limit: number) => number;
  /** Reativa lotação ou papel suspenso de quem está no arquivo. Sem isso, a pessoa suspensa é pulada (`member_suspended`). */
  reactivateSuspended?: boolean;
}

/**
 * Sessão sintética da carga. Não vem do Cloud e não passa pelo login: existe só dentro deste processo. Toda gravação feita
 * pelos serviços leva `actor_subject = system/initial-load`, que tem lotação própria (suspensa e sem papel) só para a chave
 * estrangeira da auditoria. Ela não lê nada pela autorização (sem papel, `resolve` devolve nulo) e não aparece em Membros.
 */
export function initialLoadSession(input: Pick<InitialLoadInput, 'issuer' | 'organizationId' | 'unitId'>, now = Date.now()): LawSession {
  return {
    issuer: input.issuer, subject: INITIAL_LOAD_SUBJECT, cpfHash: '0'.repeat(64), issuedAt: now, authenticatedAt: now, mfaVerifiedAt: now,
    mfaMethods: [], tenant: { organizationId: input.organizationId, unitId: input.unitId },
  };
}

/** Fonte só de fila: a carga pede a consulta; quem consulta é o worker da API, com a credencial real do DataJud. */
const datajudQueueOnly: CourtSource = {
  code: 'datajud',
  consult: () => Promise.reject(new Error('A carga inicial só enfileira a consulta; o worker da API consulta.')),
};

type Row = RowDataPacket & Record<string, unknown>;
type LoadedProcess = { item: Indexed<InitialLoadProcess & { cnjDigits: string }>; processId: string | null; level: number; created: boolean };

/** Recusas conhecidas dos serviços: o registro é pulado com o código; qualquer outro erro interrompe a carga. */
const sectorRefusals: ReadonlyArray<[new (...args: never[]) => Error, string]> = [
  [SectorNameTakenError, 'sector_name_taken'], [SectorInvalidError, 'invalid_sector'], [SectorNotFoundError, 'sector_not_found'], [SectorInUseError, 'sector_in_use'],
];
const taskModelRefusals: ReadonlyArray<[new (...args: never[]) => Error, string]> = [
  [TaskModelNameTakenError, 'task_model_name_taken'], [TaskModelInvalidError, 'invalid_task_model'], [TaskModelNotFoundError, 'task_model_not_found'],
];
const serviceRefusal = (error: unknown, known: ReadonlyArray<[new (...args: never[]) => Error, string]>): string | null =>
  known.find(([type]) => error instanceof type)?.[1] ?? null;

class SkipError extends Error {
  constructor(readonly reason: SkipReason, readonly detail?: string) { super(reason); }
}

class InitialLoad {
  private readonly session: LawSession;
  private readonly prepared: PreparedInput;
  private readonly counts = emptyCounts();
  private readonly skipped: SkippedRecord[] = [];
  private readonly warnings: string[] = [];
  /** O que ficou carregado (criado, mantido ou atualizado), por entidade, para a verificação. */
  private readonly loaded = new Map<InitialLoadEntity, Array<{ ref: string; verify: () => Promise<string | null>; exists: () => Promise<boolean> }>>();
  private readonly knownSpaces = new Set<string>();
  private readonly knownSubjects = new Set<string>();
  private readonly exemptSubjects = new Set<string>();
  private readonly processes = new Map<string, LoadedProcess>();
  /** Administração dada e tirada nesta execução: no ensaio o banco não muda, e a regra do último administrador precisa disso. */
  private readonly administratorsAdded = new Set<string>();
  private readonly administratorsDropped = new Set<string>();
  private systemPrincipal: InitialLoadReport['systemPrincipal'] = 'not_written';
  private readonly random: (limit: number) => number;

  constructor(private readonly pool: Pool, private readonly input: InitialLoadInput, private readonly options: InitialLoadOptions) {
    this.session = initialLoadSession(input);
    this.prepared = prepareInitialLoad(input);
    this.random = options.random ?? ((limit) => randomInt(limit));
  }

  private get dryRun() { return this.options.dryRun; }
  private get scope() { return [this.input.organizationId, this.input.unitId] as const; }

  private outcome(entity: InitialLoadEntity, outcome: InitialLoadOutcome, ref: string, verify: () => Promise<string | null>, exists: () => Promise<boolean>) {
    this.counts[entity][outcome] += 1;
    const list = this.loaded.get(entity) ?? [];
    list.push({ ref, verify, exists });
    this.loaded.set(entity, list);
  }

  private warn(ref: string, code: WarningCode) {
    this.warnings.push(warningLine(ref, code));
  }

  private skip(entity: InitialLoadEntity, ref: string, reason: SkipReason, detail?: string) {
    this.counts[entity].skipped += 1;
    this.skipped.push({ entity, ref, reason, ...(detail ? { detail } : {}) });
  }

  private async rows(sql: string, values: readonly (string | number | null)[]): Promise<Row[]> {
    const [rows] = await this.pool.execute<Row[]>(sql, [...values]);
    return rows;
  }

  async run(): Promise<InitialLoadReport> {
    const startedAt = new Date().toISOString();
    for (const entity of INITIAL_LOAD_ENTITIES) this.counts[entity].input = this.inputCount(entity);
    for (const item of this.prepared.skipped) this.skip(item.entity, item.ref, item.reason, item.detail);

    await this.checkUnit();
    await this.ensureSystemPrincipal();
    await this.loadMembers();
    await this.loadSpaces();
    await this.loadTaskCatalogs();
    await this.loadSectors();
    await this.loadTaskModels();
    await this.loadExpeditionTemplates();
    await this.loadProcesses();
    await this.loadProcessSectors();
    await this.loadConsultations();
    const inputSha256 = createHash('sha256').update(this.options.rawInput ?? JSON.stringify(this.input)).digest('hex');
    await this.auditRun(inputSha256);
    const verification = this.dryRun ? null : await this.verify();
    return {
      tool: 'fokus-law-initial-load', formatVersion: INITIAL_LOAD_FORMAT_VERSION, mode: this.dryRun ? 'dry-run' : 'apply',
      startedAt, finishedAt: new Date().toISOString(), inputSha256, unit: { organizationId: this.input.organizationId, unitId: this.input.unitId },
      systemPrincipal: this.systemPrincipal, counts: this.counts, skipped: this.skipped.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true })),
      warnings: this.warnings, verification, outOfScope: INITIAL_LOAD_OUT_OF_SCOPE,
    };
  }

  private inputCount(entity: InitialLoadEntity): number {
    switch (entity) {
      case 'taskCatalogs': return this.input.spaces.filter((space) => space.initializeTaskCatalog !== false).length;
      case 'processSectors': return this.input.processes.filter((process) => process.sector !== undefined).length;
      case 'consultations': return this.input.processes.length;
      default: return this.input[entity].length;
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Unidade e ator técnico

  private async checkUnit(): Promise<void> {
    const [unit] = await this.rows(`SELECT o.status AS organizationStatus, u.status AS unitStatus,
        EXISTS (SELECT 1 FROM law_module_entitlements e WHERE e.organization_id = o.organization_id AND e.module_code = 'fokus_law'
          AND e.status = 'active' AND (e.valid_until IS NULL OR e.valid_until > CURRENT_TIMESTAMP(3))) AS entitled
      FROM law_organizations AS o JOIN law_units AS u ON u.organization_id = o.organization_id
      WHERE o.organization_id = ? AND u.unit_id = ? LIMIT 1`, this.scope);
    if (!unit) throw new InitialLoadUnitError('A organização ou a unidade do arquivo não existe no banco. A carga não cria unidade: rode antes o provisionamento.');
    if (unit.organizationStatus !== 'active' || unit.unitStatus !== 'active') throw new InitialLoadUnitError('A organização ou a unidade está suspensa.');
    if (!Number(unit.entitled)) this.warnings.push('O módulo fokus_law não está ativo para a organização: ninguém entra até a assinatura ser ativada.');
  }

  private async ensureSystemPrincipal(): Promise<void> {
    const [current] = await this.rows(`SELECT status FROM law_user_unit_assignments WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
      [this.input.issuer, INITIAL_LOAD_SUBJECT, ...this.scope]);
    if (current) {
      this.systemPrincipal = 'kept';
      if (current.status !== 'suspended') this.warnings.push('A lotação técnica da carga está ativa; ela deveria ficar suspensa.');
      return;
    }
    if (this.dryRun) return;
    // Suspensa e sem papel: só existe para a auditoria ter um ator com lotação (chave estrangeira de law_audit_events).
    await this.pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, display_name, status)
      VALUES (?, ?, ?, ?, ?, 'suspended')`, [this.input.issuer, INITIAL_LOAD_SUBJECT, ...this.scope, INITIAL_LOAD_DISPLAY_NAME]);
    this.systemPrincipal = 'created';
  }

  private async audit(connection: Pool | PoolConnection, action: string, resourceType: string, resourceId: string, data: Record<string, unknown>) {
    await connection.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), ...this.scope, this.input.issuer, INITIAL_LOAD_SUBJECT, action, resourceType, resourceId,
      JSON.stringify({ source: 'initial_load', ...data })]);
  }

  private async auditRun(inputSha256: string): Promise<void> {
    const changed = INITIAL_LOAD_ENTITIES.some((entity) => this.counts[entity].created + this.counts[entity].updated > 0);
    if (this.dryRun || (!changed && this.systemPrincipal !== 'created')) return;
    const summary = Object.fromEntries(INITIAL_LOAD_ENTITIES.map((entity) => {
      const { created, kept, updated, skipped } = this.counts[entity];
      return [entity, { created, kept, updated, skipped }];
    }));
    await this.audit(this.pool, 'unit.initial_load.applied', 'initial_load', inputSha256, { formatVersion: INITIAL_LOAD_FORMAT_VERSION, counts: summary });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Pessoas: lotação e perfis (SQL; ver o comentário do topo)

  private async loadMembers(): Promise<void> {
    const custom = new Map<string, LawRole>((await this.rows(`SELECT profile_code AS code, base_role AS role FROM law_unit_role_profiles
      WHERE organization_id = ? AND unit_id = ? AND status = 'active'`, this.scope)).map((row) => [String(row.code), row.role as LawRole]));
    const [existingActive, existingExempt] = await Promise.all([
      this.rows(`SELECT subject FROM law_user_unit_assignments WHERE issuer = ? AND organization_id = ? AND unit_id = ? AND status = 'active'`,
        [this.input.issuer, ...this.scope]),
      this.rows(`SELECT DISTINCT p.subject FROM law_user_unit_role_profiles AS p JOIN law_user_unit_roles AS r ON r.issuer = p.issuer
          AND r.subject = p.subject AND r.organization_id = p.organization_id AND r.unit_id = p.unit_id AND r.status = 'active'
        WHERE p.issuer = ? AND p.organization_id = ? AND p.unit_id = ? AND p.role_code IN ('judge', 'lead')`, [this.input.issuer, ...this.scope]),
    ]);
    for (const row of existingActive) this.knownSubjects.add(String(row.subject));
    for (const row of existingExempt) this.exemptSubjects.add(String(row.subject));

    for (const item of this.prepared.members) {
      const roles = resolveProfileRoles(item.value.profiles, custom);
      if (!roles) { this.skip('members', item.ref, 'unknown_profile'); continue; }
      try {
        const outcome = await this.loadMember(item.value, roles);
        this.knownSubjects.add(item.value.subject);
        if ([...roles.values()].some((role) => MULTI_SECTOR_ROLES.includes(role))) this.exemptSubjects.add(item.value.subject);
        else this.exemptSubjects.delete(item.value.subject);
        this.outcome('members', outcome, item.ref, () => this.verifyMember(item.value, roles), () => this.memberExists(item.value.subject));
      } catch (error) {
        if (error instanceof SkipError) this.skip('members', item.ref, error.reason, error.detail);
        else throw error;
      }
    }
  }

  private async loadMember(member: InitialLoadMember, roles: Map<string, LawRole>): Promise<InitialLoadOutcome> {
    const key = [this.input.issuer, member.subject, ...this.scope];
    const [current] = await this.rows(`SELECT a.status AS assignmentStatus, a.display_name AS displayName, r.role_code AS roleCode,
        r.profile_code AS profileCode, r.status AS roleStatus
      FROM law_user_unit_assignments AS a LEFT JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
      WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ?`, key);
    const profiles = await this.rows(`SELECT profile_key AS profileKey, role_code AS roleCode FROM law_user_unit_role_profiles
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, key);
    const principal = primaryRole([...roles.values()]);
    const principalCode = [...roles.entries()].find(([, role]) => role === principal)![0];
    const profileCode = principalCode === principal ? null : principalCode;
    const wanted = [...roles.entries()].map(([code, role]) => `${code}:${role}`).sort().join(',');
    const stored = profiles.map((row) => `${String(row.profileKey)}:${String(row.roleCode)}`).sort().join(',');
    // Suspensão é decisão da unidade (ou do Cloud): a carga não reativa ninguém sem a opção explícita.
    const suspended = Boolean(current) && (current!.assignmentStatus !== 'active' || (current!.roleStatus != null && current!.roleStatus !== 'active'));
    if (suspended && !this.options.reactivateSuspended) throw new SkipError('member_suspended');
    const fillsName = Boolean(member.displayName) && (current?.displayName ?? null) === null;
    if (current && current.assignmentStatus === 'active' && current.roleStatus === 'active' && current.roleCode === principal
      && (current.profileCode ?? null) === profileCode && stored === wanted && !fillsName) return 'kept';

    // Mesma trava das trocas de perfil pela tela: quem não é chefia nem magistrado atua em um setor só.
    if (current) {
      const connection = await this.pool.getConnection();
      try {
        const blocking = sectorsBlockingProfileChange([...roles.values()], await activeSectorNamesOf(connection, this.session, member.subject));
        if (blocking.length) throw new SkipError('profile_leaves_many_sectors');
      } finally { connection.release(); }
    }
    // Mesma regra de setMemberProfiles: a unidade não fica sem administrador ativo. Conferida aqui para o ensaio e de novo
    // dentro da transação, depois da trava da unidade, com leitura travada (FOR UPDATE).
    const dropsAdministrator = Boolean(current) && current!.assignmentStatus === 'active' && current!.roleStatus === 'active'
      && profiles.some((row) => row.roleCode === 'administrator') && ![...roles.values()].includes('administrator');
    if (dropsAdministrator && !await this.hasOtherAdministrator(this.pool, member.subject, false)) throw new SkipError('last_administrator');
    const outcome: InitialLoadOutcome = current ? 'updated' : 'created';
    const track = () => {
      if ([...roles.values()].includes('administrator')) { this.administratorsAdded.add(member.subject); this.administratorsDropped.delete(member.subject); }
      if (dropsAdministrator) { this.administratorsDropped.add(member.subject); this.administratorsAdded.delete(member.subject); }
    };
    if (this.dryRun) { track(); return outcome; }

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      if (!await lockOrganizationUnit(connection, this.input.organizationId, this.input.unitId)) throw new InitialLoadUnitError('A unidade sumiu durante a carga.');
      if (dropsAdministrator && !await this.hasOtherAdministrator(connection, member.subject, true)) throw new SkipError('last_administrator');
      await connection.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, display_name, status)
        VALUES (?, ?, ?, ?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active', display_name = COALESCE(display_name, VALUES(display_name))`,
      [...key, member.displayName ?? null]);
      await connection.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, profile_code, status)
        VALUES (?, ?, ?, ?, ?, ?, 'active') ON DUPLICATE KEY UPDATE role_code = VALUES(role_code), profile_code = VALUES(profile_code), status = 'active'`,
      [...key, principal, profileCode]);
      await connection.execute(`DELETE FROM law_user_unit_role_profiles WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, key);
      for (const [code, role] of roles) {
        await connection.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
          VALUES (?, ?, ?, ?, ?, ?)`, [...key, code, role]);
      }
      await this.audit(connection, current ? 'authorization.member.initial_load.updated' : 'authorization.member.initial_load.created',
        'law_user_unit_role', member.subject, { profileCodes: [...roles.keys()], previousProfileCodes: profiles.map((row) => row.profileKey), baseRole: principal });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    track();
    return outcome;
  }

  /**
   * Outro administrador ativo na unidade (lotação e papel ativos), além de `subject`. Fora da transação (ensaio e pré-checagem),
   * desconta quem esta execução já tirou da administração e conta quem ela já deu. Dentro dela (`lock`), vale só o banco.
   */
  private async hasOtherAdministrator(executor: Pool | PoolConnection, subject: string, lock: boolean): Promise<boolean> {
    const dropped = lock ? [] : [...this.administratorsDropped].filter((other) => other !== subject);
    if (!lock && [...this.administratorsAdded].some((other) => other !== subject)) return true;
    const [rows] = await executor.execute<Row[]>(`SELECT r.subject FROM law_user_unit_roles AS r
      JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id
      JOIN law_user_unit_role_profiles AS p ON p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.status = 'active' AND a.status = 'active' AND p.role_code = 'administrator'
        AND NOT (r.issuer = ? AND r.subject = ?)${dropped.length ? ` AND r.subject NOT IN (${dropped.map(() => '?').join(', ')})` : ''}
      LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [...this.scope, this.input.issuer, subject, ...dropped]);
    return rows.length > 0;
  }

  private async memberExists(subject: string): Promise<boolean> {
    return (await this.rows(`SELECT 1 FROM law_user_unit_assignments AS a JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
      AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
      WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ? AND a.status = 'active' AND r.status = 'active'`,
    [this.input.issuer, subject, ...this.scope])).length === 1;
  }

  /** Relê pela autorização, como no login: os perfis efetivos têm de ser os do arquivo. */
  private async verifyMember(member: InitialLoadMember, roles: Map<string, LawRole>): Promise<string | null> {
    const snapshot = await new AuthorizationService(this.pool, 'initial-load-sem-cpf').resolve({ ...this.session, subject: member.subject });
    if (!snapshot) return 'a autorização não reconhece a pessoa na unidade';
    const got = [...(snapshot.availableProfiles?.map((profile) => profile.profileCode) ?? snapshot.profileCodes ?? [])].sort().join(',');
    return got === [...roles.keys()].sort().join(',') ? null : 'perfis diferentes do arquivo';
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Espaços (SQL, como o seed-work-space.sh) e catálogo (TaskCatalogService)

  private async loadSpaces(): Promise<void> {
    for (const row of await this.rows(`SELECT space_id AS id FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND status = 'active'`, this.scope)) {
      this.knownSpaces.add(String(row.id));
    }
    for (const item of this.prepared.spaces) {
      const space = item.value;
      const [current] = await this.rows(`SELECT code, name, status FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND space_id = ?`,
        [...this.scope, space.spaceId]);
      let outcome: InitialLoadOutcome;
      if (!current) {
        const taken = await this.rows(`SELECT 1 FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND code = ?`, [...this.scope, space.code]);
        if (taken.length) { this.skip('spaces', item.ref, 'space_code_taken'); continue; }
        outcome = 'created';
        if (!this.dryRun) {
          await this.pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, ?, ?, 'active')`,
            [...this.scope, space.spaceId, space.code, space.name]);
          await this.audit(this.pool, 'work.space.initial_load.created', 'work_space', space.spaceId, { code: space.code });
        }
      } else if (current.status !== 'active') { this.skip('spaces', item.ref, 'space_archived'); continue; } else if (current.code !== space.code) {
        this.skip('spaces', item.ref, 'space_code_mismatch'); continue;
      } else if (current.name === space.name) outcome = 'kept';
      else {
        outcome = 'updated';
        if (!this.dryRun) {
          await this.pool.execute(`UPDATE law_work_spaces SET name = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ?`,
            [space.name, ...this.scope, space.spaceId]);
          await this.audit(this.pool, 'work.space.initial_load.renamed', 'work_space', space.spaceId, {});
        }
      }
      this.knownSpaces.add(space.spaceId);
      this.outcome('spaces', outcome, item.ref, async () => {
        // O serviço do catálogo recusa espaço inexistente ou arquivado: ler sem erro confirma o espaço ativo.
        try { await new TaskCatalogService(this.pool).read(this.session, space.spaceId); return null; } catch { return 'o espaço não está ativo para o serviço'; }
      }, async () => (await this.rows(`SELECT 1 FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' AND name = ?`,
        [...this.scope, space.spaceId, space.name])).length === 1);
    }
  }

  private async loadTaskCatalogs(): Promise<void> {
    const accepted = new Set((this.loaded.get('spaces') ?? []).map((entry) => entry.ref));
    for (const [index, space] of this.input.spaces.entries()) {
      if (space.initializeTaskCatalog === false) continue;
      const ref = `spaces[${index}]`;
      if (!accepted.has(ref)) { this.skip('taskCatalogs', ref, 'parent_not_loaded'); continue; }
      const hasCatalog = async () => (await this.rows(`SELECT 1 FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = 'task' LIMIT 1`,
        [...this.scope, space.spaceId])).length === 1;
      let outcome: InitialLoadOutcome = await hasCatalog() ? 'kept' : 'created';
      if (outcome === 'created' && !this.dryRun) {
        try { await new TaskCatalogService(this.pool).initialize(this.session, space.spaceId); } catch (error) {
          if (!(error instanceof TaskCatalogAlreadyInitializedError)) throw error;
          outcome = 'kept';
        }
      }
      this.outcome('taskCatalogs', outcome, ref, async () => {
        const catalog = await new TaskCatalogService(this.pool).read(this.session, space.spaceId);
        return catalog.workflow && catalog.taskTypes.some((type) => type.code === 'task') ? null : 'catálogo sem fluxo ou sem o tipo Tarefa';
      }, hasCatalog);
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Setores (SectorService)

  private async loadSectors(): Promise<void> {
    const service = new SectorService(this.pool);
    const placed = new Map<string, string>();
    const before = new Map<string, Awaited<ReturnType<InitialLoad['rawSectors']>>>();
    for (const item of this.prepared.sectors) {
      const sector = item.value;
      if (!this.knownSpaces.has(sector.spaceId)) { this.skip('sectors', item.ref, 'unknown_space'); continue; }
      const key = `${sector.spaceId}\n${nameKey(sector.name)}`;
      // Estado de antes da carga: listar pelo serviço semeia Cartório e Gabinete, e o semeado não conta como já existente.
      if (!before.has(sector.spaceId)) before.set(sector.spaceId, await this.rawSectors(sector.spaceId));
      const current = before.get(sector.spaceId)!.find((row) => nameKey(row.name) === nameKey(sector.name));
      if (current?.status === 'archived') { this.skip('sectors', item.ref, 'archived_in_unit'); continue; }
      const headTitle = sector.headTitle === undefined ? current?.headTitle ?? null : sector.headTitle;
      const same = Boolean(current && current.headTitle === headTitle && current.responsible === sector.responsible && current.deputy === sector.deputy
        && current.queue.join('\n') === sector.queue.join('\n') && current.name === sector.name);
      // A carga semeia; a tela é a dona depois. Setor já preenchido (com responsável, suplente ou fila) nunca é sobrescrito.
      // Só o setor vazio, como o Cartório e o Gabinete semeados ao abrir a tela de setores, recebe o que veio do arquivo.
      const empty = Boolean(current && current.responsible === null && current.deputy === null && current.queue.length === 0);
      if (current && (same || !empty)) {
        if (!same) this.warn(item.ref, 'sector_differs_kept');
        for (const subject of [current.responsible, current.deputy, ...current.queue]) if (subject) placed.set(subject, key);
        this.outcome('sectors', 'kept', item.ref, () => same ? this.verifySector(sector) : this.verifySectorExists(sector), async () => (await this.rawSectors(sector.spaceId))
          .some((row) => row.status === 'active' && nameKey(row.name) === nameKey(sector.name)));
        continue;
      }
      const people: Array<[string, string | null]> = [['responsible', sector.responsible], ['deputy', sector.deputy], ...sector.queue.map((subject) => ['queue', subject] as [string, string])];
      const unknown = people.find(([, subject]) => subject !== null && !this.knownSubjects.has(subject));
      if (unknown) { this.skip('sectors', item.ref, 'unknown_user', unknown[0]); continue; }
      // A regra de um setor por servidor, dentro do próprio arquivo; o serviço confere o resto da unidade ao gravar.
      const clash = people.map(([, subject]) => subject).find((subject): subject is string => subject !== null && !this.exemptSubjects.has(subject)
        && placed.has(subject) && placed.get(subject) !== key);
      if (clash) { this.skip('sectors', item.ref, 'person_in_another_sector'); continue; }
      const outcome: InitialLoadOutcome = current ? 'updated' : 'created';
      if (!this.dryRun) {
        try {
          // Listar semeia Cartório e Gabinete no espaço sem setores; o setor do arquivo então atualiza o semeado.
          const listed = (await service.list(this.session, sector.spaceId)).find((row) => row.status === 'active' && nameKey(row.name) === nameKey(sector.name));
          const data = { name: sector.name, headTitle: sector.headTitle === undefined ? listed?.headTitle ?? null : sector.headTitle,
            responsibleSubject: sector.responsible, deputySubject: sector.deputy, queue: sector.queue };
          if (listed) await service.update(this.session, sector.spaceId, listed.id, data); else await service.create(this.session, sector.spaceId, data);
        } catch (error) {
          if (error instanceof SectorPersonInAnotherSectorError) { this.skip('sectors', item.ref, 'person_in_another_sector'); continue; }
          if (error instanceof SectorPersonNotFoundError) { this.skip('sectors', item.ref, 'unknown_user'); continue; }
          const code = serviceRefusal(error, sectorRefusals);
          if (code) { this.skip('sectors', item.ref, 'rejected_by_service', code); continue; }
          throw error;
        }
      }
      for (const [, subject] of people) if (subject) placed.set(subject, key);
      this.outcome('sectors', outcome, item.ref, () => this.verifySector(sector), async () => (await this.rawSectors(sector.spaceId))
        .some((row) => row.status === 'active' && nameKey(row.name) === nameKey(sector.name)));
    }
  }

  private async rawSectors(spaceId: string) {
    const scope = [...this.scope, spaceId];
    const sectors = await this.rows(`SELECT sector_id AS id, name, head_title AS headTitle, status, responsible_subject AS responsible,
      deputy_subject AS deputy FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ?`, scope);
    const queue = await this.rows(`SELECT sector_id AS id, subject FROM law_sector_queue WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      ORDER BY sector_id, position`, scope);
    return sectors.map((row) => ({
      id: String(row.id), name: String(row.name), headTitle: (row.headTitle as string | null) ?? null, status: String(row.status),
      responsible: (row.responsible as string | null) ?? null, deputy: (row.deputy as string | null) ?? null,
      queue: queue.filter((entry) => entry.id === row.id).map((entry) => String(entry.subject)),
    }));
  }

  /** Setor mantido com diferença: a tela é a dona, então basta o serviço encontrá-lo ativo. */
  private async verifySectorExists(sector: InitialLoadSector): Promise<string | null> {
    return (await new SectorService(this.pool).list(this.session, sector.spaceId))
      .some((row) => row.status === 'active' && nameKey(row.name) === nameKey(sector.name)) ? null : 'setor não encontrado';
  }

  private async verifySector(sector: InitialLoadSector & { queue: string[] }): Promise<string | null> {
    const found = (await new SectorService(this.pool).list(this.session, sector.spaceId))
      .find((row) => row.status === 'active' && nameKey(row.name) === nameKey(sector.name));
    if (!found) return 'setor não encontrado';
    if (found.responsible?.subject !== (sector.responsible ?? undefined) || found.deputy?.subject !== (sector.deputy ?? undefined)) return 'responsável ou suplente diferente';
    if (found.queue.map((person) => person.subject).join('\n') !== sector.queue.join('\n')) return 'fila diferente';
    if (sector.headTitle !== undefined && found.headTitle !== sector.headTitle) return 'cargo do chefe diferente';
    return null;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Modelos de tarefa (TaskModelService) e de expedição (ExpeditionService)

  private async loadTaskModels(): Promise<void> {
    const service = new TaskModelService(this.pool);
    for (const item of this.prepared.taskModels) {
      const model = item.value;
      if (!this.knownSpaces.has(model.spaceId)) { this.skip('taskModels', item.ref, 'unknown_space'); continue; }
      const unknown = (model.rules ?? []).find((rule) => rule.criterion === 'user' && !this.knownSubjects.has(rule.assigneeSubject ?? ''));
      if (unknown) { this.skip('taskModels', item.ref, 'unknown_user', 'rules'); continue; }
      const data: TaskModelInput = { name: model.name, points: model.points, minimumPriority: model.minimumPriority, maximumDays: model.maximumDays,
        overdueDaysPerLevel: model.overdueDaysPerLevel ?? 5, rules: model.rules ?? [] };
      const current = (await service.list(this.session, model.spaceId)).find((row) => nameKey(row.name) === nameKey(model.name));
      if (current?.status === 'archived') { this.skip('taskModels', item.ref, 'archived_in_unit'); continue; }
      const version = current?.versions.find((entry) => entry.number === current.currentVersion);
      const same = Boolean(current && version && current.name === model.name && sameTerms(taskModelTerms(version), taskModelTerms(model)));
      const find = async () => (await service.list(this.session, model.spaceId)).find((row) => row.status !== 'archived' && nameKey(row.name) === nameKey(model.name));
      const exists = async () => (await this.rows(`SELECT 1 FROM law_task_models WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND name = ? AND status <> 'archived'`,
        [...this.scope, model.spaceId, current?.name ?? model.name])).length === 1;
      // Modelo que já existe é da tela: a carga não publica versão nova, nem quando o arquivo traz outros termos.
      if (current && !same) {
        this.warn(item.ref, 'task_model_differs_kept');
        this.outcome('taskModels', 'kept', item.ref, async () => (await find()) ? null : 'modelo não encontrado', exists);
        continue;
      }
      const outcome: InitialLoadOutcome = same ? 'kept' : 'created';
      if (outcome === 'created' && !this.dryRun) {
        try {
          await service.create(this.session, model.spaceId, data);
        } catch (error) {
          if (error instanceof TaskModelAssigneeNotFoundError) { this.skip('taskModels', item.ref, 'unknown_user', 'rules'); continue; }
          const code = serviceRefusal(error, taskModelRefusals);
          if (code) { this.skip('taskModels', item.ref, 'rejected_by_service', code); continue; }
          throw error;
        }
      }
      this.outcome('taskModels', outcome, item.ref, async () => {
        const found = await find();
        const terms = found?.versions.find((entry) => entry.number === found.currentVersion);
        if (!found || !terms) return 'modelo não encontrado';
        return sameTerms(taskModelTerms(terms), taskModelTerms(model)) ? null : 'pontuação, prazo, piso ou regras diferentes';
      }, exists);
    }
  }

  private async loadExpeditionTemplates(): Promise<void> {
    const service = new ExpeditionService(this.pool);
    const currentTerms = (template: LawExpeditionTemplate) => {
      const version = template.versions.find((entry) => entry.number === template.currentVersion);
      return version ? canonicalTemplate(version.tasks, version.questions ?? []) : '';
    };
    for (const item of this.prepared.expeditionTemplates) {
      const template = item.value;
      if (!this.knownSpaces.has(template.spaceId)) { this.skip('expeditionTemplates', item.ref, 'unknown_space'); continue; }
      const active = (await service.listTemplates(this.session, template.spaceId))
        .filter((row) => row.status === 'active' && nameKey(row.name) === nameKey(template.name));
      if (active.length > 1) { this.skip('expeditionTemplates', item.ref, 'ambiguous_in_unit'); continue; }
      const current = active[0];
      const wanted = canonicalTemplate(template.tasks, template.questions ?? []);
      const exists = async () => (await this.rows(`SELECT 1 FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND name = ? AND status = 'active'`,
        [...this.scope, template.spaceId, current?.name ?? template.name])).length >= 1;
      // Mesma regra dos modelos de tarefa: o que já existe é da tela, sem versão nova publicada pela carga.
      if (current && currentTerms(current) !== wanted) {
        this.warn(item.ref, 'expedition_template_differs_kept');
        this.outcome('expeditionTemplates', 'kept', item.ref, async () => (await service.listTemplates(this.session, template.spaceId))
          .some((row) => row.status === 'active' && nameKey(row.name) === nameKey(template.name)) ? null : 'modelo não encontrado', exists);
        continue;
      }
      const outcome: InitialLoadOutcome = current ? 'kept' : 'created';
      if (outcome === 'created' && !this.dryRun) {
        try {
          await service.createTemplate(this.session, template.spaceId, { name: template.name, tasks: template.tasks, questions: template.questions ?? [] });
        } catch (error) {
          if (error instanceof TypeError) { this.skip('expeditionTemplates', item.ref, 'invalid_expedition_template'); continue; }
          if (error instanceof ExpeditionTemplateNotFoundError) { this.skip('expeditionTemplates', item.ref, 'rejected_by_service', 'template_not_found'); continue; }
          throw error;
        }
      }
      this.outcome('expeditionTemplates', outcome, item.ref, async () => {
        const found = (await service.listTemplates(this.session, template.spaceId)).filter((row) => row.status === 'active' && nameKey(row.name) === nameKey(template.name));
        if (found.length !== 1) return 'modelo não encontrado ou repetido';
        return currentTerms(found[0]!) === wanted ? null : 'tarefas, prazos ou perguntas diferentes';
      }, exists);
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Processos (ProcessService), setor (SectorMoveService) e fila do DataJud (CourtConsultationService)

  private async storedProcess(cnjDigits: string): Promise<{ processId: string; level: number } | null> {
    const [row] = await this.rows(`SELECT process_id AS processId, confidentiality_level AS level FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ? LIMIT 1`, [...this.scope, cnjDigits]);
    return row ? { processId: String(row.processId), level: Number(row.level) } : null;
  }

  private async loadProcesses(): Promise<void> {
    const service = new ProcessService(this.pool);
    for (const item of this.prepared.processes) {
      const process = item.value;
      const stored = await this.storedProcess(process.cnjDigits);
      let outcome: InitialLoadOutcome = stored ? 'kept' : 'created';
      let processId = stored?.processId ?? null;
      // Para a fila do DataJud vale o maior grau entre o banco e o arquivo: qualquer sinal de sigilo segura o número em casa.
      const level = Math.max(stored?.level ?? process.confidentialityLevel, process.confidentialityLevel);
      // O cadastro já existente nunca é sobrescrito (a correção de sigilo e classe é feita pela tela, com auditoria própria).
      if (stored && stored.level !== process.confidentialityLevel) this.warn(item.ref, 'confidentiality_differs_kept');
      if (!stored && !this.dryRun) {
        try {
          const created = await service.createOrReuse(this.session, 'administrator', processRegistration(process));
          processId = created.process.id;
          if (created.reused) outcome = 'kept';
        } catch (error) {
          if (error instanceof InvalidCnjError) { this.skip('processes', item.ref, 'invalid_cnj'); continue; }
          if (error instanceof ProcessNotFoundError) { this.skip('processes', item.ref, 'process_unreadable'); continue; }
          if (error instanceof TypeError) { this.skip('processes', item.ref, 'invalid_process'); continue; }
          throw error;
        }
      }
      this.processes.set(item.ref, { item, processId, level, created: outcome === 'created' });
      this.outcome('processes', outcome, item.ref, () => this.verifyProcess(process), async () => (await this.storedProcess(process.cnjDigits)) !== null);
    }
  }

  /** Grau 0 e 1 são relidos pelo serviço. Grau 2 a 5 só pelo banco: ler pelo serviço registraria um acesso a conteúdo sigiloso. */
  private async verifyProcess(process: InitialLoadProcess & { cnjDigits: string }): Promise<string | null> {
    const stored = await this.storedProcess(process.cnjDigits);
    if (!stored) return 'processo não encontrado';
    if (stored.level >= 2) return stored.level === process.confidentialityLevel ? null : 'grau de sigilo diferente';
    const found = await new ProcessService(this.pool).findByCnj(this.session, 'lead', process.cnj);
    if (!found) return 'o serviço não encontrou o processo';
    return found.confidentialityLevel === process.confidentialityLevel ? null : 'grau de sigilo diferente';
  }

  private async loadProcessSectors(): Promise<void> {
    const moves = new SectorMoveService(this.pool);
    const plannedSectors = new Set(this.prepared.sectors.map((item) => `${item.value.spaceId}\n${plain(item.value.name)}`));
    for (const [index, process] of this.input.processes.entries()) {
      if (process.sector === undefined) continue;
      const ref = `processes[${index}]`;
      const loaded = this.processes.get(ref);
      if (!loaded) { this.skip('processSectors', ref, 'parent_not_loaded'); continue; }
      const resolved = await moves.resolve(this.session.tenant);
      // No ensaio, o Cartório e o Gabinete podem ainda não existir: valem os do arquivo, num espaço que também será carregado.
      const willResolve = resolved !== null || (this.dryRun && [...this.knownSpaces].some((space) => plannedSectors.has(`${space}\ncartorio`) && plannedSectors.has(`${space}\ngabinete`)));
      if (!willResolve) { this.skip('processSectors', ref, 'sectors_missing'); continue; }
      // Sem registro de movimentação, o processo está no Cartório (regra do SectorMoveService).
      const state = loaded.processId && resolved ? await moves.current(this.session.tenant, loaded.processId) : null;
      const same = plain(state?.name ?? 'Cartório') === plain(process.sector);
      // O setor do arquivo só vale para processo cadastrado nesta execução ou ainda sem movimentação registrada. Depois disso,
      // quem move é a tela: rodar o arquivo de novo não desfaz a movimentação.
      if (!same && !loaded.created && state?.since) {
        this.warn(ref, 'process_sector_differs_kept');
        this.outcome('processSectors', 'kept', ref, async () => {
          const stored = await this.storedProcess(loaded.item.value.cnjDigits);
          return stored && await moves.current(this.session.tenant, stored.processId) ? null : 'processo sem setor';
        }, async () => (await this.storedProcess(loaded.item.value.cnjDigits)) !== null);
        continue;
      }
      const outcome: InitialLoadOutcome = same ? 'kept' : 'created';
      if (outcome === 'created' && !this.dryRun) {
        if (!resolved || !loaded.processId) throw new Error('Processo ou setores sumiram durante a carga.');
        await moves.move(this.session, loaded.processId, plain(process.sector) === 'gabinete' ? resolved.gabinete.id : resolved.cartorio.id);
      }
      this.outcome('processSectors', outcome, ref, async () => {
        const stored = await this.storedProcess(loaded.item.value.cnjDigits);
        const now = stored ? await moves.current(this.session.tenant, stored.processId) : null;
        return now && plain(now.name) === plain(process.sector!) ? null : 'setor do processo diferente';
      }, async () => {
        const stored = await this.storedProcess(loaded.item.value.cnjDigits);
        const now = stored ? await moves.current(this.session.tenant, stored.processId) : null;
        return Boolean(now && plain(now.name) === plain(process.sector!));
      });
    }
  }

  private async loadConsultations(): Promise<void> {
    const court = new CourtConsultationService(this.pool, [datajudQueueOnly]);
    for (const index of this.input.processes.keys()) {
      const ref = `processes[${index}]`;
      const loaded = this.processes.get(ref);
      if (!loaded) { this.skip('consultations', ref, 'parent_not_loaded'); continue; }
      // Como em CourtConsultationService.request: número de processo com sigilo não vai a base externa.
      if (loaded.level > 0) { this.skip('consultations', ref, 'confidential_not_queued'); continue; }
      const queued = async () => {
        const stored = await this.storedProcess(loaded.item.value.cnjDigits);
        return stored !== null && (await this.rows(`SELECT 1 FROM law_court_consultations WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = 'datajud'`,
          [...this.scope, stored.processId])).length === 1;
      };
      const outcome: InitialLoadOutcome = loaded.processId && await queued() ? 'kept' : 'created';
      if (outcome === 'created' && !this.dryRun) await court.request(this.session, 'administrator', loaded.item.value.cnj);
      this.outcome('consultations', outcome, ref, async () => {
        const list = await court.list(this.session, 'administrator', loaded.item.value.cnj);
        return list.consultations.some((entry) => entry.source === 'datajud') ? null : 'consulta não está na fila';
      }, queued);
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Verificação: contagem pelo banco e amostra relida pelos serviços

  private async verify(): Promise<NonNullable<InitialLoadReport['verification']>> {
    const counts: VerificationCount[] = [];
    const sample: VerificationSample[] = [];
    for (const entity of INITIAL_LOAD_ENTITIES) {
      const entries = this.loaded.get(entity) ?? [];
      let found = 0;
      for (const entry of entries) if (await entry.exists()) found += 1;
      counts.push({ entity, expected: entries.length, found, ok: found === entries.length });
      for (const entry of sampleOf(entries, this.options.sampleSize, this.random)) {
        const problem = await entry.verify();
        sample.push({ entity, ref: entry.ref, ok: problem === null, ...(problem ? { problem } : {}) });
      }
    }
    return { counts, sample, ok: counts.every((count) => count.ok) && sample.every((item) => item.ok) };
  }
}

/** Roda a carga (ou o ensaio, com `dryRun`) e devolve o relatório. Lança InitialLoadUnitError se a unidade não existir. */
export async function runInitialLoad(pool: Pool, input: InitialLoadInput, options: InitialLoadOptions): Promise<InitialLoadReport> {
  return new InitialLoad(pool, input, options).run();
}
