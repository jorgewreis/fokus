import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { AUDIT_TOPICS, describeAudit } from '../src/audit-text.js';
import { auditCsv, auditWhere, csvCell, isAuditDay, registerUnitAuditRoutes } from '../src/unit-audit.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const session = { issuer: 'https://dev.fokuscloud.com.br', subject: 'chefe', tenant: { organizationId: 'tjba', unitId: '1vcrime-ilheus' } } as LawSession;
const names = { actor: 'Chefe Sintético', affected: 'Maria Sintética' };

describe('textos da auditoria', () => {
  it('chama o perfil criado na unidade pelo nome, e pelo termo geral quando ele já não existe', () => {
    const text = (profiles?: Map<string, string>) => describeAudit('authorization.profile.permissions.updated', 'custom-1', { permissionCount: 23 }, { ...names, profiles })!.text;
    expect(text(new Map([['custom-1', 'Estagiário']]))).toBe('Chefe Sintético alterou as permissões de Estagiário, que passou a ter 23 permissões.');
    expect(text()).toContain('perfil personalizado');
    expect(describeAudit('authorization.profile.created', 'custom-1', { baseRole: 'server', permissionCount: 1 }, { ...names, profiles: new Map([['custom-1', 'Estagiário']]) })!.text)
      .toBe('Chefe Sintético criou o perfil Estagiário com base em Servidor e 1 permissão.');
  });

  it('descreve afastamento só com pessoa e período, nunca com o motivo', () => {
    const data = { subject: 'maria', startsOn: '2026-12-10', endsOn: '2026-12-20', reason: 'Motivo sigiloso', note: 'Observação sigilosa', kind: 'medical_leave' };
    const described = describeAudit('agenda.absence.created', 'a1', data, names)!;
    expect(described.topic).toBe('absences');
    expect(described.text).toBe('Chefe Sintético registrou o afastamento de Maria Sintética em 10/12/2026 a 20/12/2026.');
    expect(JSON.stringify(described)).not.toMatch(/sigilos|medical/);
    const updated = describeAudit('agenda.absence.updated', 'a1', { ...data, endsOn: '2026-12-22', previous: { startsOn: '2026-12-10', endsOn: '2026-12-20' } }, names)!;
    expect(updated.changes).toEqual([{ label: 'Período', before: '10/12/2026 a 20/12/2026', after: '10/12/2026 a 22/12/2026' }]);
  });
  it('mostra antes e depois da política e do evento de agenda', () => {
    const policy = describeAudit('unit.policy.changed', 'assignments_require_confirmation',
      { name: 'Exigir confirmação ao trocar o responsável', previous: false, enabled: true }, names)!;
    expect(policy.text).toBe('Chefe Sintético ligou a política “Exigir confirmação ao trocar o responsável”.');
    expect(policy.changes).toEqual([{ label: 'Exigir confirmação ao trocar o responsável', before: 'Desligada', after: 'Ligada' }]);
    const event = describeAudit('agenda.event.updated', 'e1', { kind: 'municipal_holiday', startsOn: '2026-12-08', endsOn: '2026-12-08', description: 'Padroeira', previous: { kind: 'municipal_holiday', startsOn: '2026-12-07', endsOn: '2026-12-07', description: 'Padroeira' } }, names)!;
    expect(event.changes).toEqual([{ label: 'Período', before: '07/12/2026', after: '08/12/2026' }]);
  });
  it('não diz que alguém concluiu ou pediu o processo quando foi só a consulta ao tribunal', () => {
    const text = (action: string, resourceType: string, data = {}) => describeAudit(action, 'x', data, names, resourceType)!.text;
    expect(text('process.consultation.requested', 'process')).toBe('Chefe Sintético pediu a consulta de um processo ao tribunal.');
    expect(text('process.consultation.completed', 'process', { source: 'datajud' })).toBe('A consulta de um processo ao DataJud terminou.');
    expect(text('process.consultation.completed', 'process', { source: 'djen' })).toBe('A consulta de um processo ao DJEN terminou.');
    expect(text('process.consultation.movement', 'process', { source: 'datajud', outcome: 'applied' })).toBe('Um andamento do DataJud mudou o setor de um processo.');
    expect(text('process.consultation.movement', 'process', { source: 'datajud', outcome: 'skipped' })).toBe('Um andamento do DataJud foi analisado e não mudou o setor do processo.');
    expect(text('work.signature.requested', 'work_item')).toBe('Chefe Sintético pediu uma assinatura.');
    expect(text('work.expedition.completed', 'work_item')).toBe('Chefe Sintético concluiu uma expedição.');
    expect(text('person.document.revealed', 'person')).toBe('Chefe Sintético viu o documento completo de uma pessoa.');
  });
  it('toda ação gravada pelo código tem uma frase que diz o que aconteceu', () => {
    const directory = join(import.meta.dirname, '..', 'src');
    const codes = new Set(readdirSync(directory).filter((name) => name.endsWith('.ts') && !name.startsWith('audit'))
      .flatMap((name) => [...readFileSync(join(directory, name), 'utf8').matchAll(/(?:action: |[aA]udit\([^']{0,60})'([a-z_]+\.[a-z_.]+)'/g)].map((match) => match[1]!)));
    expect(codes.size).toBeGreaterThan(50);
    const vague = [...codes].filter((code) => describeAudit(code, 'x', {}, names, 'work_item')?.text.includes('registrou uma ação'));
    expect(vague).toEqual([]);
  });
  it('cobre os códigos de evento do módulo e ignora os que não são dele', () => {
    const codes = ['authorization.unit.projected', 'authorization.member.identity.linked', 'authorization.member.profile.changed', 'authorization.member.activated',
      'authorization.member.suspended', 'authorization.active_profile.changed', 'authorization.profile.created', 'authorization.profile.permissions.updated',
      'authorization.substitute.assigned', 'authorization.substitute.revoked', 'agenda.event.created', 'agenda.event.deleted', 'agenda.event.updated',
      'agenda.absence.created', 'agenda.absence.deleted', 'agenda.absence.updated', 'unit.policy.changed'];
    for (const code of codes) expect(describeAudit(code, 'x', {}, names), code).not.toBeNull();
    expect(AUDIT_TOPICS).toHaveLength(13);
    // Código fora de todos os assuntos segue sem frase: a tela nunca mostra o que não conhece.
    expect(describeAudit('billing.charge.created', 'p1', {}, names)).toBeNull();
  });
});

describe('filtros e CSV', () => {
  it('monta a condição com unidade, assuntos fechados, período em Bahia, pessoa e autor', () => {
    const where = auditWhere({ organizationId: 'tjba', unitId: 'u' }, { from: '2026-12-01', to: '2026-12-10', actor: 'chefe', person: 'maria', topic: 'policies' });
    expect(where.sql).toContain('action_code LIKE ?');
    expect(where.params).toContain('unit.policy.%');
    expect(where.params).not.toContain('agenda.event.%');
    expect(where.params).toContainEqual(new Date('2026-12-01T03:00:00.000Z'));
    expect(where.params).toContainEqual(new Date('2026-12-11T03:00:00.000Z'));
    expect(where.params.filter((item) => item === 'maria')).toHaveLength(2);
  });
  it('valida datas de calendário', () => {
    expect(isAuditDay('2026-12-11')).toBe(true);
    for (const bad of ['2026-02-30', '11/12/2026', '', 20261211]) expect(isAuditDay(bad)).toBe(false);
  });
  it('escapa aspas e neutraliza fórmulas no CSV', () => {
    expect(csvCell('diz "oi"')).toBe('"diz ""oi"""');
    expect(csvCell('=SOMA(A1)')).toBe('"\'=SOMA(A1)"');
    const csv = auditCsv([{ id: '1', occurredAt: '2026-12-11T15:00:00.000Z', topic: 'policies', topicLabel: 'Políticas da unidade', text: 'Texto', actor: { subject: 'c', name: 'Chefe' }, affected: null, changes: [{ label: 'P', before: 'Desligada', after: 'Ligada' }] }]);
    expect(csv.startsWith('﻿"Data e hora";"Assunto"')).toBe(true);
    expect(csv).toContain('"P: Desligada → Ligada"');
  });
});

describe('rota da auditoria do Sistema', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());
  const rows = [
    { id: 'e2', occurredAt: new Date('2026-12-11T15:00:00Z'), action: 'unit.policy.changed', resourceType: 'unit_policy', resourceId: 'assignment_changes_enabled', actorSubject: 'chefe',
      eventData: JSON.stringify({ name: 'Permitir trocar o responsável da tarefa', previous: true, enabled: false }) },
    { id: 'e1', occurredAt: new Date('2026-12-10T15:00:00Z'), action: 'agenda.absence.created', resourceType: 'staff_absence', resourceId: 'a1', actorSubject: 'chefe',
      eventData: { subject: 'maria', startsOn: '2026-12-10', endsOn: '2026-12-12' } },
  ];
  async function build(permissions: AuthorizationSnapshot['permissions'], moduleEnabled = true) {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const pool = { execute: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('FROM law_user_unit_assignments')) return [[{ subject: 'chefe', name: 'Chefe Sintético' }, { subject: 'maria', name: 'Maria Sintética' }], []];
      return [rows, []];
    } } as unknown as Pool;
    app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions, { role: 'lead', moduleEnabled }) });
    registerUnitAuditRoutes(app, pool);
    await app.ready();
    return queries;
  }
  it('lista os eventos com nomes, assunto e antes e depois', async () => {
    await build(['audit.read']);
    const response = await app.inject({ method: 'GET', url: '/unit/audit?from=2026-12-01' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.events).toHaveLength(2);
    expect(body.events[0]).toMatchObject({ topicLabel: 'Políticas da unidade', actor: { name: 'Chefe Sintético' }, changes: [{ before: 'Ligada', after: 'Desligada' }] });
    expect(body.events[1]).toMatchObject({ affected: { name: 'Maria Sintética' } });
    expect(body.topics).toHaveLength(13);
    // Com assunto escolhido, só os eventos daquele assunto voltam (REI-839).
    const policies = (await app.inject({ method: 'GET', url: '/unit/audit?topic=policies' })).json();
    expect(policies.events.map((item: { id: string }) => item.id)).toEqual(['e2']);
    expect(body.people).toHaveLength(2);
  });
  it('exporta CSV só com audit.read', async () => {
    await build(['audit.read']);
    const csv = await app.inject({ method: 'GET', url: '/unit/audit?format=csv' });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('auditoria-sistema.csv');
    expect(csv.body).toContain('Maria Sintética');
    await app.close();
    await build(['profiles.read']);
    expect((await app.inject({ method: 'GET', url: '/unit/audit' })).statusCode).toBe(403);
    await app.close();
    await build(['audit.read'], false);
    expect((await app.inject({ method: 'GET', url: '/unit/audit' })).statusCode).toBe(403);
  });
  it('recusa filtros inválidos sem consultar o banco', async () => {
    const queries = await build(['audit.read']);
    for (const url of ['/unit/audit?from=2026-02-30', '/unit/audit?topic=processos', '/unit/audit?from=2026-12-10&to=2026-12-01']) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(422);
    }
    expect(queries).toEqual([]);
  });
});
