import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { LAW_IDLE_FILTERS, LAW_IDLE_PAUSES, LAW_JUDICIAL_ACT_LABELS, lawJudicialActInputSchema, type LawAlertLimits, type LawIdleFilter, type LawIdleListFilter, type LawIdlePause, type LawJudicialActInput, type LawJudicialActKind,
  type LawProcessIdle } from '@fokus/contracts';
import { recordAudit } from './audit-log.js';
import type { LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { unitToday } from './unit-calendar.js';
import { civilDaysBetween, zonedDay } from './unit-time-zone.js';

/**
 * Processos parados (Jorge, 28/12/2026): dias corridos desde o último despacho, decisão ou sentença. O ato vem dos andamentos já guardados
 * da consulta ao DataJud ou do registro da unidade, valendo o mais recente. Processo suspenso, arquivado ou em recurso não conta, e aparece
 * como pausado. Sem nenhuma informação, o estado é "sem informação", nunca "em dia".
 */

/** Tabela de movimentos do CNJ: Decisão (3), Despacho (11009) e Julgamento (193), com os filhos, são os atos do juiz. */
const JUDGE_ROOTS = [3, 11009, 193] as const;
/** Suspensão ou Sobrestamento (25) e Levantamento da Causa Suspensiva ou de Sobrestamento (14974), com os filhos. */
const SUSPENSION_ROOT = 25;
const LIFTING_ROOT = 14974;

export type MovementTree = { all: ReadonlySet<number>; judge: ReadonlySet<number>; suspension: ReadonlySet<number>; lifting: ReadonlySet<number> };
export type IdleEntry = { date: string | null; at?: string | null; code?: number | null; title: string };
export type IdleSource = {
  manualSituation: string | null; entries: readonly IdleEntry[];
  manualAct: { on: string; kind: LawJudicialActKind } | null;
};
export type IdleContext = { tree: MovementTree; limits: LawAlertLimits; today: string; zone: string };

export function movementTreeOf(items: ReadonlyArray<{ code: number; parentCode: number | null }>): MovementTree {
  const children = new Map<number, number[]>();
  for (const { code, parentCode } of items) if (parentCode !== null) children.set(parentCode, [...(children.get(parentCode) ?? []), code]);
  const under = (roots: readonly number[]) => {
    const found = new Set<number>(roots);
    // Percorrer o conjunto enquanto ele cresce visita cada código uma vez, mesmo com ciclo na tabela.
    for (const code of found) for (const child of children.get(code) ?? []) found.add(child);
    return found;
  };
  return { all: new Set(items.map((item) => item.code)), judge: under(JUDGE_ROOTS), suspension: under([SUSPENSION_ROOT]), lifting: under([LIFTING_ROOT]) };
}

/** Inclui os códigos que o CNJ já retirou: os andamentos antigos continuam com eles. */
export async function loadMovementTree(db: Pick<Pool, 'execute'>): Promise<MovementTree> {
  const [rows] = await db.execute<Array<RowDataPacket & { code: number; parentCode: number | null }>>(
    "SELECT code, parent_code AS parentCode FROM law_cnj_table_items WHERE kind = 'movement'");
  return movementTreeOf(rows.map((row) => ({ code: Number(row.code), parentCode: row.parentCode === null ? null : Number(row.parentCode) })));
}

const plain = (value: string): string => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Atos de secretaria que citam o ato do juiz sem serem um: "Conclusos para despacho", "Juntada de decisão", "Publicada a sentença". */
const CLERK_TITLE = /^(ato ordinatorio|audiencia|certidao|certific|conclus|decorrid|disponibiliza|distribui|entrega|expedi|expedid|intima|juntad|mandado|petica|publica|recebid|recebimento|remess|remetid|transit|vista)/;

export function isJudgeAct(entry: IdleEntry, tree: MovementTree): boolean {
  if (entry.code && tree.judge.has(entry.code)) return true;
  // Código conhecido fora da árvore do juiz não é ato dele; sem código ou sem a tabela, resta o título.
  if (entry.code && tree.all.has(entry.code)) return false;
  const title = plain(entry.title);
  return !CLERK_TITLE.test(title) && /\b(despacho|decisao|sentenca|julgamento|julgad[oa])\b/.test(title);
}

/** O andamento abre ou encerra uma pausa. `undefined`: não diz nada sobre isso. */
export function pauseOf(entry: IdleEntry, tree: MovementTree): LawProcessIdle['pause'] | undefined {
  if (entry.code && tree.lifting.has(entry.code)) return null;
  if (entry.code && tree.suspension.has(entry.code)) return 'suspended';
  const title = plain(entry.title);
  if (/levantamento da (causa suspensiva|suspens)|dessobrest|desarquiv|reativa|retomad[ao] d[ao] (curso|processo|andamento)|(revog|cessa|encerra)\w* a? ?suspens/.test(title)) return null;
  if (/recebi(dos?|mento).*(tribunal|instancia superior|turma recursal|grau de recurso)/.test(title)) return null;
  if (/^arquiva(mento|do)|baixa definitiva/.test(title)) return 'archived';
  if (/(remess|remetid).*(recurso|tribunal|instancia superior|turma recursal)/.test(title)) return 'appeal';
  if (/^(suspens|suspenso|sobrest)|processo suspenso|suspensao ou sobrestamento/.test(title) && !/prazo|pena|audiencia|expediente|medida|direito/.test(title)) return 'suspended';
  return undefined;
}

const PAUSED_SITUATIONS: Readonly<Record<string, NonNullable<LawProcessIdle['pause']>>> = {
  Suspenso: 'suspended', 'Em Grau de Recurso': 'appeal', 'Arquivado Provisoriamente': 'archived', 'Arquivado Definitivamente': 'archived',
};

/** Dia do andamento no fuso da unidade; sem a hora, o dia que o tribunal informou. */
function dayOf(entry: IdleEntry, zone: string): string | null {
  const instant = entry.at ? new Date(entry.at) : null;
  if (instant && !Number.isNaN(instant.getTime())) return zonedDay(instant, zone);
  return entry.date && /^\d{4}-\d{2}-\d{2}/.test(entry.date) ? entry.date.slice(0, 10) : null;
}

/** Faixa do alerta e o prazo a que ela se refere. "Passar de 60" é a partir do dia 61. */
export function idleLevel(days: number, limits: LawAlertLimits): Pick<LawProcessIdle, 'level' | 'mark' | 'next'> {
  if (days > limits.idle_official) return { level: 'official', mark: limits.idle_official, next: null };
  if (days > limits.idle_over) return { level: 'over', mark: limits.idle_over, next: limits.idle_official };
  if (days >= limits.idle_near) return { level: 'near', mark: limits.idle_over, next: limits.idle_over };
  if (days > limits.idle_attention) return { level: 'attention', mark: limits.idle_attention, next: limits.idle_over };
  return { level: null, mark: null };
}

export function idleOf(source: IdleSource, { tree, limits, today, zone }: IdleContext): LawProcessIdle {
  const dated = source.entries.flatMap((entry) => { const day = dayOf(entry, zone); return day && day <= today ? [{ entry, day }] : []; })
    .sort((a, b) => b.day.localeCompare(a.day) || (b.entry.at ?? '').localeCompare(a.entry.at ?? ''));
  const judged = dated.find(({ entry }) => isJudgeAct(entry, tree));
  const manual = source.manualAct && source.manualAct.on <= today ? source.manualAct : null;
  const oldest = dated.at(-1);
  const base: Pick<LawProcessIdle, 'since' | 'act' | 'basis'> = manual && (!judged || manual.on > judged.day)
    ? { since: manual.on, act: LAW_JUDICIAL_ACT_LABELS[manual.kind], basis: 'manual' }
    : judged ? { since: judged.day, act: judged.entry.title.slice(0, 255), basis: 'datajud' }
      : { since: oldest?.day ?? null, act: null, basis: oldest ? 'first_movement' : null };
  const days = base.since ? civilDaysBetween(base.since, today) : null;
  // O segundo relógio: qualquer andamento, do juiz ou do cartório.
  const moved = dated[0]?.day ?? null;
  const movement = { movementOn: moved, movementDays: moved ? civilDaysBetween(moved, today) : null };
  // A situação escolhida pela unidade prevalece; sem ela, vale o último andamento que abriu ou encerrou uma pausa.
  const pause = source.manualSituation ? PAUSED_SITUATIONS[source.manualSituation] ?? null
    : dated.map(({ entry }) => pauseOf(entry, tree)).find((found) => found !== undefined) ?? null;
  if (pause) return { state: 'paused', days, ...base, level: null, mark: null, pause, ...movement };
  if (days === null) return { state: 'unknown', days, ...base, level: null, mark: null, pause: null, ...movement };
  return { state: 'counted', days, ...base, ...idleLevel(days, limits), pause: null, ...movement };
}

const CUMULATIVE: Readonly<Record<'attention' | 'over' | 'official', readonly string[]>> = {
  attention: ['attention', 'near', 'over', 'official'], over: ['over', 'official'], official: ['official'],
};
/** O mesmo critério no filtro do Acervo e nas contagens do painel. */
export function matchesIdle(idle: LawProcessIdle, filter: LawIdleListFilter): boolean {
  // Sem saber das expedições (perfil que não as lê), vale a lista inteira dos parados: esconder um deles seria pior.
  if (filter === 'forgotten') return idle.level !== null && !idle.expedition;
  if (filter === 'paused' || filter === 'unknown') return idle.state === filter;
  if (idle.level === null) return false;
  return filter === 'near' ? idle.level === 'near' : CUMULATIVE[filter].includes(idle.level);
}

export function countIdle(items: readonly LawProcessIdle[]): Record<LawIdleFilter, number> {
  return Object.fromEntries(LAW_IDLE_FILTERS.map((filter) => [filter, items.filter((item) => matchesIdle(item, filter)).length])) as Record<LawIdleFilter, number>;
}

export function countPauses(items: readonly LawProcessIdle[]): Record<LawIdlePause, number> {
  return Object.fromEntries(LAW_IDLE_PAUSES.map((pause) => [pause, items.filter((item) => item.state === 'paused' && item.pause === pause).length])) as Record<LawIdlePause, number>;
}

export class JudicialActDateError extends Error {}

/** Registra, corrige ou apaga (nulo) o último ato do juiz informado pela unidade. O valor anterior fica na auditoria. */
export async function recordJudicialAct(pool: Pool, session: LawSession, processId: string, act: LawJudicialActInput['act']): Promise<void> {
  const key = [session.tenant.organizationId, session.tenant.unitId, processId];
  if (act && act.on > await unitToday(pool, session.tenant)) throw new JudicialActDateError();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // O processo travado serializa duas gravações, inclusive a primeira, quando ainda não há linha para travar.
    await connection.execute('SELECT process_id FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? FOR UPDATE', key);
    const [rows] = await connection.execute<Array<RowDataPacket & { on: string; kind: LawJudicialActKind }>>(`SELECT DATE_FORMAT(acted_on, '%Y-%m-%d') AS \`on\`, act_kind AS kind
      FROM law_process_judicial_acts WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, key);
    const before = rows[0] ? { actedOn: rows[0].on, kind: rows[0].kind } : { actedOn: null, kind: null };
    const after = act ? { actedOn: act.on, kind: act.kind } : { actedOn: null, kind: null };
    if (before.actedOn !== after.actedOn || before.kind !== after.kind) {
      if (act) {
        await connection.execute(`INSERT INTO law_process_judicial_acts (organization_id, unit_id, process_id, acted_on, act_kind, recorded_by_issuer, recorded_by_subject)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE acted_on = VALUES(acted_on), act_kind = VALUES(act_kind),
            recorded_by_issuer = VALUES(recorded_by_issuer), recorded_by_subject = VALUES(recorded_by_subject)`, [...key, act.on, act.kind, session.issuer, session.subject]);
      } else {
        await connection.execute('DELETE FROM law_process_judicial_acts WHERE organization_id = ? AND unit_id = ? AND process_id = ?', key);
      }
      await recordAudit(connection, session, { action: 'process.judicial_act.changed', resourceType: 'process', resourceId: processId, before, after });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

const idleErrors: readonly DomainErrorMapping[] = [[JudicialActDateError, 422, 'invalid_judicial_act_date']];
type FindProcess = (session: LawSession, role: LawRole, cnj: string) => Promise<{ id: string } | null>;

export function registerJudicialActRoute(app: FastifyInstance, pool: Pool, find: FindProcess, isValidCnj: (cnj: string) => boolean): void {
  registerDomainErrors(app, idleErrors);
  app.put<{ Params: { cnj: string }; Body: LawJudicialActInput }>('/processes/:cnj/judicial-act', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      body: lawJudicialActInputSchema,
    },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    await recordJudicialAct(pool, session, process.id, request.body.act);
    return reply.code(204).send();
  });
}
