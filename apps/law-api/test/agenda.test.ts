import Fastify, { type FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import type { AuthorizationService, AuthorizationSnapshot } from '../src/authorization.js';
import {
  AbsenceProtector, AgendaInvalidError, UnitCalendar, addDays, isCalendarDate, registerAgendaRoutes, spanInDays, todayInUnit, validateAbsence, validateEvent,
} from '../src/agenda.js';

const secret = 'synthetic-secret-with-more-than-32-bytes!!';
const session: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-lead', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};

// Só o relógio é simulado: "hoje" é 07/12/2026 (America/Bahia) em todos os testes deste arquivo.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-07T15:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

describe('datas da agenda', () => {
  it('aceita só datas de calendário reais', () => {
    expect(isCalendarDate('2026-12-25')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    for (const bad of ['2026-02-29', '2026-13-01', '2026-1-1', '26-12-25', '', null, 20261225]) expect(isCalendarDate(bad)).toBe(false);
  });
  it('soma dias e conta o período com os dois extremos', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(spanInDays('2026-12-24', '2026-12-26')).toBe(3);
  });
});

describe('validação de eventos e afastamentos', () => {
  const event = { kind: 'municipal_holiday' as const, startsOn: '2026-12-08', endsOn: '2026-12-08', description: ' Dia da Padroeira ', coverage: 'full' as const };
  it('apara a descrição e recusa período invertido, descrição vazia e tipo desconhecido', () => {
    expect(validateEvent(event).description).toBe('Dia da Padroeira');
    for (const bad of [{ endsOn: '2026-12-07' }, { description: '   ' }, { kind: 'carnival' }, { coverage: 'quarter' }, { startsOn: '2026-02-30' }]) {
      expect(() => validateEvent({ ...event, ...bad } as never)).toThrow(AgendaInvalidError);
    }
  });
  const absence = { kind: 'vacation' as const, startsOn: '2026-12-10', endsOn: '2026-12-20', reason: ' Férias regulamentares ', note: '' };
  it('guarda texto vazio como ausente e recusa texto acima do limite', () => {
    expect(validateAbsence(absence)).toMatchObject({ reason: 'Férias regulamentares', note: null });
    expect(() => validateAbsence({ ...absence, reason: 'a'.repeat(201) })).toThrow(AgendaInvalidError);
    expect(() => validateAbsence({ ...absence, note: 'a'.repeat(501) })).toThrow(AgendaInvalidError);
    expect(() => validateAbsence({ ...absence, endsOn: '2026-12-09' })).toThrow(AgendaInvalidError);
    expect(() => validateAbsence({ ...absence, kind: 'sabbatical' as never })).toThrow(AgendaInvalidError);
  });
});

describe('data retroativa', () => {
  const event = { kind: 'municipal_holiday' as const, startsOn: '2026-12-08', endsOn: '2026-12-08', description: 'Dia da Padroeira', coverage: 'full' as const };
  const absence = { kind: 'vacation' as const, startsOn: '2026-12-10', endsOn: '2026-12-20', reason: null, note: null };
  it('usa o dia de Salvador, não o de Greenwich', () => {
    expect(todayInUnit(new Date('2026-12-08T02:30:00Z'))).toBe('2026-12-07');
    expect(todayInUnit(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-08');
  });
  it('aceita hoje e datas futuras e recusa início ou fim anterior a hoje', () => {
    expect(() => validateEvent({ ...event, startsOn: '2026-12-07', endsOn: '2026-12-07' })).not.toThrow();
    expect(() => validateEvent({ ...event, startsOn: '2026-12-06', endsOn: '2026-12-08' })).toThrow(expect.objectContaining({ message: 'retroactive' }));
    expect(() => validateEvent({ ...event, startsOn: '2026-12-01', endsOn: '2026-12-02' })).toThrow(AgendaInvalidError);
    expect(() => validateAbsence({ ...absence, startsOn: '2026-12-06', endsOn: '2026-12-20' })).toThrow(expect.objectContaining({ message: 'retroactive' }));
  });
  it('na edição, o período gravado pode ficar; alterar o início para o passado não', () => {
    const stored = { startsOn: '2026-12-01', endsOn: '2026-12-20' };
    expect(() => validateAbsence({ ...absence, ...stored }, { previous: stored })).not.toThrow();
    expect(() => validateAbsence({ ...absence, startsOn: '2026-12-01', endsOn: '2026-12-09' }, { previous: stored })).not.toThrow();
    expect(() => validateAbsence({ ...absence, startsOn: '2026-12-02', endsOn: '2026-12-20' }, { previous: stored })).toThrow(AgendaInvalidError);
    expect(() => validateAbsence({ ...absence, startsOn: '2026-12-01', endsOn: '2026-12-05' }, { previous: stored })).toThrow(AgendaInvalidError);
    expect(() => validateEvent({ ...event, startsOn: '2026-12-01', endsOn: '2026-12-02' }, { previous: { startsOn: '2026-12-01', endsOn: '2026-12-02' } })).not.toThrow();
  });
  it('a carga de feriados nacionais pode gravar datas passadas', () => {
    expect(() => validateEvent({ ...event, kind: 'national_holiday', startsOn: '2026-04-21', endsOn: '2026-04-21' }, { allowPast: true })).not.toThrow();
  });
});

describe('calendário de expediente', () => {
  // 2026-12-08 é terça-feira; 2026-12-12 é sábado.
  const calendar = new UnitCalendar([
    { startsOn: '2026-12-08', endsOn: '2026-12-08', coverage: 'full' },
    { startsOn: '2026-12-09', endsOn: '2026-12-09', coverage: 'half' },
    { startsOn: '2026-12-24', endsOn: '2027-01-06', coverage: 'full' },
  ]);
  it('exclui fim de semana e expediente integral, mas mantém meio expediente como dia útil', () => {
    expect(calendar.isBusinessDay('2026-12-07')).toBe(true);
    expect(calendar.isBusinessDay('2026-12-08')).toBe(false);
    expect(calendar.isBusinessDay('2026-12-09')).toBe(true);
    expect(calendar.isBusinessDay('2026-12-12')).toBe(false);
    expect(calendar.isBusinessDay('2026-12-13')).toBe(false);
  });
  it('conta dias úteis de uma data a outra, com os dois extremos', () => {
    expect(calendar.businessDaysBetween('2026-12-07', '2026-12-11')).toBe(4);
    expect(calendar.businessDaysBetween('2026-12-12', '2026-12-13')).toBe(0);
    expect(calendar.businessDaysBetween('2026-12-10', '2026-12-10')).toBe(1);
  });
  it('prorroga para o próximo dia útil quando a data cai em dia sem expediente', () => {
    expect(calendar.nextBusinessDay('2026-12-10')).toBe('2026-12-10');
    expect(calendar.nextBusinessDay('2026-12-08')).toBe('2026-12-09');
    expect(calendar.nextBusinessDay('2026-12-12')).toBe('2026-12-14');
    expect(calendar.nextBusinessDay('2026-12-24')).toBe('2027-01-07');
  });
});

describe('proteção do motivo do afastamento', () => {
  const protector = new AbsenceProtector(secret);
  it('cifra, não deixa o texto em claro e abre só no mesmo escopo', () => {
    const sealed = protector.seal('Tratamento de saúde', 'org/unit/abs-1');
    expect(sealed.toString('utf8')).not.toContain('saúde');
    expect(protector.open(sealed, 'org/unit/abs-1')).toBe('Tratamento de saúde');
    expect(() => protector.open(sealed, 'org/unit/abs-2')).toThrow();
    expect(() => new AbsenceProtector(secret).open(sealed, 'org/unit/abs-1')).not.toThrow();
    expect(() => new AbsenceProtector('x'.repeat(32)).open(sealed, 'org/unit/abs-1')).toThrow();
  });
  it('cabe nas colunas mesmo no pior caso de bytes', () => {
    expect(protector.seal('😀'.repeat(200), 's').length).toBeLessThanOrEqual(1024);
    expect(protector.seal('😀'.repeat(500), 's').length).toBeLessThanOrEqual(2048);
  });
});

/** Banco falso: guarda o que as rotas gravam e devolve o que elas leem, sem MySQL. */
function fakePool() {
  const absences: Array<Record<string, unknown>> = [];
  const events: Array<Record<string, unknown>> = [];
  const audits: Array<{ action: string; data: Record<string, unknown> }> = [];
  const members = new Set(['maria', 'jose', 'ana', 'bia']);
  const requests: Array<Record<string, unknown>> = [];
  const execute = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('INSERT INTO law_staff_absences')) {
      const [, , id, , subject, startsOn, endsOn, kind, reasonSealed, noteSealed] = params;
      absences.push({ id, subject, displayName: subject === 'maria' ? 'Maria' : 'José', startsOn, endsOn, kind, reasonSealed, noteSealed });
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('INSERT INTO law_staff_absence_requests')) {
      const [, , id, , subject, startsOn, endsOn, kind, reasonSealed, noteSealed] = params;
      requests.push({ id, subject, displayName: subject, startsOn, endsOn, kind, reasonSealed, noteSealed, status: 'pending', absenceId: null, createdAt: new Date('2026-12-11T12:00:00Z') });
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('UPDATE law_staff_absence_requests')) {
      const target = requests.find((row) => row.id === params[params.length - 1])!;
      target.status = sql.includes("status = 'cancelled'") ? 'cancelled' : params[0];
      if (!sql.includes("status = 'cancelled'")) target.absenceId = params[1];
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('FROM law_staff_absence_requests AS r')) {
      if (sql.includes('r.request_id = ?')) {
        const own = sql.includes('r.subject = ?');
        return [requests.filter((row) => row.id === params[2] && (!own || row.subject === params[4])), []];
      }
      if (sql.includes("r.status = 'pending'")) return [requests.filter((row) => row.status === 'pending'), []];
      return [requests.filter((row) => row.subject === params[3]), []];
    }
    if (sql.includes('INSERT INTO law_unit_calendar_events')) {
      const [, , id, kind, startsOn, endsOn, description, coverage] = params;
      events.push({ id, kind, startsOn, endsOn, description, coverage });
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) {
      audits.push({ action: String(params[5]), data: JSON.parse(String(params[8])) });
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('FROM law_user_unit_assignments') && sql.includes('LIMIT 1')) return [members.has(String(params[1])) ? [{ 1: 1 }] : [], []];
    if (sql.includes('FROM law_staff_absences AS a')) {
      const id = sql.includes('a.absence_id = ?') ? params[2] : null;
      return [absences.filter((row) => id === null || row.id === id), []];
    }
    if (sql.includes('FROM law_unit_calendar_events')) return [events, []];
    if (sql.includes('FROM law_work_items AS wi')) return [[{ id: 'tarefa-1', title: 'Minutar decisão', dueAt: new Date('2026-12-16T15:00:00Z') }], []];
    if (sql.includes('AS isLead')) return [[{ isLead: params[1] === 'maria' ? 1 : 0 }], []];
    if (sql.includes('NOT EXISTS (SELECT 1 FROM law_staff_absences')) return [[{ subject: 'jose', displayName: 'José' }], []];
    return [[], []];
  };
  const pool = {
    execute,
    getConnection: async () => ({ execute, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }),
  } as unknown as Pool;
  return { pool, absences, events, audits, requests };
}

describe('rotas da agenda', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());

  async function build(permissions: AuthorizationSnapshot['permissions'], moduleEnabled = true, db = fakePool(), subject = session.subject) {
    app = Fastify();
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { request.lawSession = { ...session, subject }; });
    app.decorate('authorizationService', {
      resolve: async () => ({ role: 'server', moduleEnabled, permissions, policies: {}, substitute: false }),
    } as unknown as AuthorizationService);
    registerAgendaRoutes(app, db.pool, secret);
    await app.ready();
    return db;
  }
  const absence = { subject: 'maria', kind: 'medical_leave', startsOn: '2026-12-14', endsOn: '2026-12-18', reason: 'Cirurgia', note: 'Retorno com atestado' };
  const range = '?from=2026-12-01&to=2026-12-31';

  it('quem só consulta recebe pessoa e período, sem tipo, motivo nem observação', async () => {
    const db = await build(['absences.manage']);
    const created = await app.inject({ method: 'POST', url: '/agenda/absences', payload: absence });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ subject: 'maria', kind: 'medical_leave', reason: 'Cirurgia', note: 'Retorno com atestado' });
    // No banco o motivo está cifrado.
    expect((db.absences[0]!.reasonSealed as Buffer).toString('utf8')).not.toContain('Cirurgia');
    await app.close();
    await build(['work.read'], true, db);
    const seen = await app.inject({ method: 'GET', url: `/agenda/absences${range}` });
    expect(seen.statusCode).toBe(200);
    expect(seen.json()).toEqual([{ id: db.absences[0]!.id, subject: 'maria', displayName: 'Maria', startsOn: '2026-12-14', endsOn: '2026-12-18' }]);
    expect(seen.body).not.toMatch(/Cirurgia|medical_leave|atestado/);
    const absent = await app.inject({ method: 'GET', url: '/agenda/absent?date=2026-12-15' });
    expect(absent.json()).toEqual([expect.not.objectContaining({ reason: expect.anything() })]);
    expect(absent.body).not.toMatch(/Cirurgia|medical_leave/);
  });

  it('o gerente de afastamentos lê o motivo ao listar', async () => {
    const db = await build(['absences.manage']);
    await app.inject({ method: 'POST', url: '/agenda/absences', payload: absence });
    const listed = await app.inject({ method: 'GET', url: `/agenda/absences${range}` });
    expect(listed.json()).toMatchObject([{ subject: 'maria', kind: 'medical_leave', reason: 'Cirurgia', note: 'Retorno com atestado' }]);
    expect(db.absences).toHaveLength(1);
  });

  it('a auditoria registra pessoa e período, nunca tipo, motivo ou observação', async () => {
    const db = await build(['absences.manage']);
    await app.inject({ method: 'POST', url: '/agenda/absences', payload: absence });
    expect(db.audits).toEqual([{ action: 'agenda.absence.created', data: { subject: 'maria', startsOn: '2026-12-14', endsOn: '2026-12-18' } }]);
    expect(JSON.stringify(db.audits)).not.toMatch(/Cirurgia|medical|atestado/);
  });

  it('recusa quem não gerencia, módulo desabilitado e pessoa fora da unidade', async () => {
    await build(['agenda.manage']);
    expect((await app.inject({ method: 'POST', url: '/agenda/absences', payload: absence })).statusCode).toBe(403);
    await app.close();
    await build(['absences.manage']);
    expect((await app.inject({ method: 'POST', url: '/agenda/events',
      payload: { kind: 'recess', startsOn: '2026-12-20', endsOn: '2027-01-06', description: 'Recesso', coverage: 'full' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/agenda/absences', payload: { ...absence, subject: 'fantasma' } })).statusCode).toBe(422);
    await app.close();
    await build(['work.read'], false);
    expect((await app.inject({ method: 'GET', url: `/agenda/events${range}` })).statusCode).toBe(403);
  });

  it('recusa evento e afastamento retroativos com o motivo, e libera só a carga de feriados', async () => {
    await build(['agenda.manage', 'absences.manage']);
    const past = { kind: 'national_holiday', startsOn: '2026-04-21', endsOn: '2026-04-21', description: 'Tiradentes', coverage: 'full' };
    const refused = await app.inject({ method: 'POST', url: '/agenda/events', payload: past });
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ error: 'invalid_agenda', reason: 'retroactive' });
    expect((await app.inject({ method: 'POST', url: '/agenda/events?holidayLoad=true', payload: past })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/agenda/events?holidayLoad=true', payload: { ...past, kind: 'municipal_holiday' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/agenda/events?holidayLoad=true', payload: { ...past, kind: 'recess' } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/agenda/absences', payload: { ...absence, startsOn: '2026-12-01' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'travel', startsOn: '2026-12-01', endsOn: '2026-12-09', reason: null, note: null } })).statusCode).toBe(422);
  });

  it('gerencia eventos, audita e usa os eventos no cálculo de dias úteis', async () => {
    const db = await build(['agenda.manage']);
    const created = await app.inject({ method: 'POST', url: '/agenda/events',
      payload: { kind: 'municipal_holiday', startsOn: '2026-12-08', endsOn: '2026-12-08', description: ' Dia da Padroeira ', coverage: 'full' } });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ description: 'Dia da Padroeira' });
    expect(db.audits.map((audit) => audit.action)).toEqual(['agenda.event.created']);
    const days = await app.inject({ method: 'GET', url: '/agenda/business-days?from=2026-12-07&to=2026-12-11' });
    expect(days.json()).toEqual({ from: '2026-12-07', to: '2026-12-11', businessDays: 4 });
    const next = await app.inject({ method: 'GET', url: '/agenda/next-business-day?date=2026-12-08' });
    expect(next.json()).toEqual({ date: '2026-12-08', nextBusinessDay: '2026-12-09' });
  });

  it('depois do afastamento, mostra as tarefas abertas e quem pode substituir a chefia (REI-718)', async () => {
    const db = await build(['absences.manage']);
    await app.inject({ method: 'POST', url: '/agenda/absences', payload: absence });
    const id = db.absences[0]!.id;
    const followUp = await app.inject({ method: 'GET', url: `/agenda/absences/${id}/follow-up` });
    expect(followUp.statusCode).toBe(200);
    expect(followUp.json()).toMatchObject({
      absence: { id, subject: 'maria', startsOn: '2026-12-14', endsOn: '2026-12-18' }, openTaskCount: 1, moreTasks: false,
      tasks: [{ id: 'tarefa-1', title: 'Minutar decisão', dueAt: '2026-12-16T15:00:00.000Z' }],
      isLead: true, candidates: [{ subject: 'jose', displayName: 'José' }], substituteSubject: null,
    });
    // Só a própria chefia indica o substituto: quem registrou o afastamento de outra pessoa não vê essa opção.
    expect(followUp.json().canAssignSubstitute).toBe(session.subject === 'maria');
    expect(followUp.body).not.toMatch(/Cirurgia|medical_leave/);
  });

  it('o acompanhamento do afastamento exige gerenciar afastamentos', async () => {
    const db = await build(['absences.manage']);
    await app.inject({ method: 'POST', url: '/agenda/absences', payload: absence });
    const id = db.absences[0]!.id;
    await app.close();
    await build(['agenda.manage'], true, db);
    expect((await app.inject({ method: 'GET', url: `/agenda/absences/${id}/follow-up` })).statusCode).toBe(403);
    await app.close();
    await build(['absences.manage'], true, db);
    expect((await app.inject({ method: 'GET', url: '/agenda/absences/00000000-0000-4000-8000-000000000000/follow-up' })).statusCode).toBe(404);
  });

  it('recusa datas e períodos inválidos com 422 ou 400', async () => {
    await build(['agenda.manage']);
    const invalid = { kind: 'recess', startsOn: '2026-12-20', endsOn: '2026-12-10', description: 'Recesso', coverage: 'full' };
    expect((await app.inject({ method: 'POST', url: '/agenda/events', payload: invalid })).statusCode).toBe(422);
    expect((await app.inject({ method: 'GET', url: '/agenda/events?from=2026-02-30&to=2026-03-01' })).statusCode).toBe(422);
    expect((await app.inject({ method: 'GET', url: '/agenda/events?from=2020-01-01&to=2026-12-31' })).statusCode).toBe(422);
    expect((await app.inject({ method: 'GET', url: '/agenda/events?from=abc&to=2026-12-31' })).statusCode).toBe(400);
  });

  it('quem só consulta pede o próprio afastamento sem que ele entre na agenda (solicitação)', async () => {
    const db = await build(['work.read'], true, fakePool(), 'ana');
    const asked = await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'medical_leave', startsOn: '2026-12-14', endsOn: '2026-12-18', reason: 'Cirurgia', note: null } });
    expect(asked.statusCode).toBe(201);
    expect(asked.json()).toMatchObject({ subject: 'ana', status: 'pending', kind: 'medical_leave', reason: 'Cirurgia', absenceId: null });
    expect((db.requests[0]!.reasonSealed as Buffer).toString('utf8')).not.toContain('Cirurgia');
    expect(db.absences).toEqual([]);
    expect(db.audits.map((audit) => audit.action)).toEqual(['agenda.absence.requested']);
    expect(JSON.stringify(db.audits)).not.toMatch(/Cirurgia|medical_leave/);
    // Quem pediu lê o próprio pedido; o pedido de outra pessoa não aparece.
    const mine = await app.inject({ method: 'GET', url: '/agenda/absence-requests' });
    expect(mine.json()).toMatchObject([{ subject: 'ana', status: 'pending', reason: 'Cirurgia' }]);
    await app.close();
    await build(['work.read'], true, db, 'bia');
    expect((await app.inject({ method: 'GET', url: '/agenda/absence-requests' })).json()).toEqual([]);
  });

  it('só a chefia decide: aprovar cria o afastamento em nome de quem pediu; recusar não cria', async () => {
    const db = await build(['work.read'], true, fakePool(), 'ana');
    const first = (await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'vacation', startsOn: '2026-12-21', endsOn: '2026-12-23', reason: null, note: null } })).json() as { id: string };
    const second = (await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'training', startsOn: '2026-12-28', endsOn: '2026-12-29', reason: null, note: null } })).json() as { id: string };
    expect((await app.inject({ method: 'POST', url: `/agenda/absence-requests/${first.id}/approve` })).statusCode).toBe(403);
    await app.close();

    await build(['absences.manage'], true, db);
    expect((await app.inject({ method: 'GET', url: '/agenda/absence-requests' })).json()).toHaveLength(2);
    const approved = await app.inject({ method: 'POST', url: `/agenda/absence-requests/${first.id}/approve` });
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({ request: { status: 'approved' }, absence: { subject: 'ana', startsOn: '2026-12-21', endsOn: '2026-12-23', kind: 'vacation' } });
    expect(db.absences).toHaveLength(1);
    expect(db.absences[0]!.subject).toBe('ana');
    const rejected = await app.inject({ method: 'POST', url: `/agenda/absence-requests/${second.id}/reject` });
    expect(rejected.json()).toMatchObject({ request: { status: 'rejected' }, absence: null });
    expect(db.absences).toHaveLength(1);
    // Um pedido já decidido não se decide de novo.
    expect((await app.inject({ method: 'POST', url: `/agenda/absence-requests/${first.id}/reject` })).statusCode).toBe(409);
    expect(db.audits.map((audit) => audit.action)).toEqual(['agenda.absence.requested', 'agenda.absence.requested', 'agenda.absence.created', 'agenda.absence.request_approved', 'agenda.absence.request_rejected']);
  });

  it('quem pediu pode desistir; outra pessoa não; módulo desabilitado e período inválido são recusados', async () => {
    const db = await build(['work.read'], true, fakePool(), 'ana');
    const asked = (await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'travel', startsOn: '2026-12-14', endsOn: '2026-12-15', reason: null, note: null } })).json() as { id: string };
    expect((await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'travel', startsOn: '2026-12-15', endsOn: '2026-12-14', reason: null, note: null } })).statusCode).toBe(422);
    await app.close();
    await build(['work.read'], true, db, 'bia');
    expect((await app.inject({ method: 'DELETE', url: `/agenda/absence-requests/${asked.id}` })).statusCode).toBe(404);
    await app.close();
    await build(['work.read'], true, db, 'ana');
    expect((await app.inject({ method: 'DELETE', url: `/agenda/absence-requests/${asked.id}` })).statusCode).toBe(204);
    expect(db.requests[0]!.status).toBe('cancelled');
    expect((await app.inject({ method: 'DELETE', url: `/agenda/absence-requests/${asked.id}` })).statusCode).toBe(409);
    await app.close();
    await build(['work.read'], false, db, 'ana');
    expect((await app.inject({ method: 'POST', url: '/agenda/absence-requests', payload: { kind: 'travel', startsOn: '2026-12-14', endsOn: '2026-12-15', reason: null, note: null } })).statusCode).toBe(403);
  });
});
