import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { lawDefaultNoticeFrequency, lawNoticeFrequencyAllowed } from '@fokus/contracts';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import type { ChannelAdapter, MessageChannel } from '../src/channels.js';
import { emit } from '../src/domain-events.js';
import { NoticeDispatcher, NoticeService, noticeDigest, whatsAppDigest, noticeMessage } from '../src/system-notices.js';

// REI-840: central de avisos. Um banco em memória responde só às consultas deste módulo.
type Notice = {
  id: string; organizationId: string; unitId: string; issuer: string; subject: string; type: string; dedupeKey: string;
  title: string; link: string | null; processId: string | null; createdAt: Date; readAt: Date | null; dismissedAt?: Date;
};
type Contact = { issuer: string; subject: string; channel: MessageChannel; address: string };

const ORG = 'org-1';
const UNIT = 'unit-1';
const ana = { issuer: 'https://cloud.invalid', subject: 'ana' };
const bia = { issuer: 'https://cloud.invalid', subject: 'bia' };

function fakeDatabase(options: { contacts?: Contact[]; processes?: Array<{ processId: string; confidentialityLevel: number }>; zone?: string;
  platform?: Array<{ id: string; kind: string; message: string }> } = {}) {
  const notices: Notice[] = [];
  const preferences = new Map<string, string>();
  const deliveries = new Map<string, string>();
  const execute = async (sql: string, params: unknown[] = []): Promise<[unknown, unknown]> => {
    const text = sql.replace(/\s+/g, ' ');
    if (text.startsWith('INSERT IGNORE INTO law_system_notices')) {
      let inserted = 0;
      for (let index = 0; index < params.length; index += 10) {
        const [id, organizationId, unitId, issuer, subject, type, dedupeKey, title, link, processId] = params.slice(index, index + 10) as string[];
        if (notices.some((notice) => notice.issuer === issuer && notice.subject === subject && notice.dedupeKey === dedupeKey)) continue;
        notices.push({ id, organizationId, unitId, issuer, subject, type, dedupeKey, title, link, processId, createdAt: new Date(), readAt: null });
        inserted += 1;
      }
      return [{ affectedRows: inserted }, undefined];
    }
    const view = (notice: Notice) => ({ ...notice, issuer: notice.issuer, subject: notice.subject });
    if (text.includes('FROM law_system_notices AS n')) {
      return [notices.filter((notice) => !notice.readAt).map(view), undefined];
    }
    if (text.includes('FROM law_platform_notices')) return [options.platform ?? [], undefined];
    if (text.startsWith('SELECT notice_id AS id')) {
      const [, , issuer, subject] = params as string[];
      return [notices.filter((notice) => notice.issuer === issuer && notice.subject === subject
        && (!text.includes('read_at IS NULL') || !notice.readAt) && (!text.includes('dismissed_at IS NULL') || !notice.dismissedAt)).map(view), undefined];
    }
    if (text.startsWith('UPDATE law_system_notices SET read_at')) {
      const [, , issuer, subject, ...ids] = params as string[];
      for (const notice of notices) {
        if (notice.issuer === issuer && notice.subject === subject && (!ids.length || ids.includes(notice.id))) notice.readAt = new Date();
      }
      return [{ affectedRows: 1 }, undefined];
    }
    if (text.startsWith('UPDATE law_system_notices SET dismissed_at')) {
      const [, , issuer, subject, ...ids] = params as string[];
      for (const notice of notices) {
        if (notice.issuer === issuer && notice.subject === subject && ids.includes(notice.id)) { notice.dismissedAt = new Date(); notice.readAt ??= new Date(); }
      }
      return [{ affectedRows: 1 }, undefined];
    }
    if (text.startsWith('SELECT notice_type AS type, channel, frequency FROM law_notice_preferences')) {
      const [issuer, subject] = params as string[];
      return [[...preferences].filter(([key]) => key.startsWith(`${issuer}|${subject}|`))
        .map(([key, frequency]) => ({ type: key.split('|')[2], channel: key.split('|')[3], frequency })), undefined];
    }
    if (text.startsWith('INSERT INTO law_notice_preferences')) {
      const [issuer, subject, , , type, channel, frequency] = params as string[];
      preferences.set(`${issuer}|${subject}|${type}|${channel}`, frequency);
      return [{ affectedRows: 1 }, undefined];
    }
    if (text.startsWith('SELECT channel, address FROM law_message_contacts')) {
      const [, , issuer, subject, ...channels] = params as string[];
      return [(options.contacts ?? []).filter((contact) => contact.issuer === issuer && contact.subject === subject && channels.includes(contact.channel)), undefined];
    }
    if (text.startsWith('INSERT INTO law_message_deliveries')) {
      const key = (params as string[]).slice(1, 8).join('|');
      if (deliveries.has(key)) throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });
      deliveries.set(key, 'queued');
      return [{ affectedRows: 1 }, undefined];
    }
    if (text.startsWith('UPDATE law_message_deliveries SET status = \'queued\'')) return [{ affectedRows: 0 }, undefined];
    if (text.startsWith('UPDATE law_message_deliveries')) return [{ affectedRows: 1 }, undefined];
    if (text.startsWith('INSERT INTO law_audit_events')) return [{ affectedRows: 1 }, undefined];
    if (text.includes('FROM law_processes')) {
      const ids = (params as string[]).slice(2);
      return [(options.processes ?? []).filter((process) => ids.includes(process.processId)), undefined];
    }
    if (text.includes('FROM law_process_inclusions')) return [[], undefined];
    if (text.includes('FROM law_units')) return [[{ organizationId: ORG, unitId: UNIT, timeZone: options.zone ?? 'America/Bahia' }], undefined];
    if (text.startsWith('SELECT issuer, subject FROM law_user_unit_assignments')) return [[ana, bia], undefined];
    if (text.includes('FROM law_work_spaces')) return [[], undefined];
    if (text.includes('FROM law_beta_units')) return [[], undefined];
    throw new Error(`consulta inesperada: ${text.slice(0, 120)}`);
  };
  return { pool: { execute } as unknown as Pool, notices, preferences, deliveries };
}

const snapshot = (role: AuthorizationSnapshot['role'], permissions: string[]): AuthorizationSnapshot =>
  ({ role, roles: [role], moduleEnabled: true, permissions } as unknown as AuthorizationSnapshot);
const authorizationFor = (bySubject: Record<string, AuthorizationSnapshot | null>) => ({
  resolve: async (session: LawSession) => bySubject[session.subject] ?? null,
});
const sessionOf = (person: { issuer: string; subject: string }): LawSession => ({
  ...person, cpfHash: '', issuedAt: 0, authenticatedAt: 0, mfaVerifiedAt: 0, mfaMethods: [], tenant: { organizationId: ORG, unitId: UNIT },
});

function recordingAdapter(channel: MessageChannel) {
  const sent: Array<{ to: string; subject?: string; text: string }> = [];
  const adapter: ChannelAdapter = { channel, simulated: false, async send(message) { sent.push(message); return { providerMessageId: `p-${sent.length}` }; } } as ChannelAdapter;
  return { adapter, sent };
}

describe('preferências padrão (REI-840)', () => {
  it('e-mail em resumo, mensageiros na hora, tarefas nunca na hora', () => {
    expect(lawDefaultNoticeFrequency('invite', 'email')).toBe('digest');
    expect(lawDefaultNoticeFrequency('invite', 'telegram')).toBe('immediate');
    expect(lawDefaultNoticeFrequency('tasks', 'whatsapp')).toBe('digest');
    expect(lawNoticeFrequencyAllowed('tasks', 'immediate')).toBe(false);
    expect(lawNoticeFrequencyAllowed('permission_changed', 'off')).toBe(true);
  });

  it('o texto no canal é só o título genérico', () => {
    expect(noticeMessage('Seus perfis mudaram.')).toBe('Fokus Law · Seus perfis mudaram.\nAbra o sistema para ver o aviso.');
    expect(noticeDigest(['A', 'B']).text).toBe('• A\n• B\n\nAbra o sistema para ver os avisos.');
  });
});

describe('central de avisos (REI-840)', () => {
  it('um evento de teste aparece no sino e sai no canal preferido pelo job, sem chamada manual', async () => {
    const db = fakeDatabase({ contacts: [{ ...ana, channel: 'telegram', address: '@ana' }, { ...ana, channel: 'email', address: 'ana@exemplo.invalid' }] });
    const authorization = authorizationFor({ ana: snapshot('server', ['process.read']) });
    const service = new NoticeService(db.pool, authorization);
    await service.sendTest(sessionOf(ana));
    const bell = await service.bell(sessionOf(ana));
    expect(bell).toMatchObject({ unread: 1, tasksUnread: null, notices: [{ type: 'test', read: false }] });

    const telegram = recordingAdapter('telegram');
    const email = recordingAdapter('email');
    const dispatcher = new NoticeDispatcher(db.pool, authorization, { telegram: telegram.adapter, email: email.adapter });
    expect(await dispatcher.runImmediate()).toMatchObject({ sent: 1, failed: 0 });
    expect(telegram.sent).toEqual([expect.objectContaining({ to: '@ana', text: expect.stringContaining('Aviso de teste') })]);
    // O e-mail é resumo por padrão: nada sai na hora.
    expect(email.sent).toEqual([]);
    // A fila de entregas impede o reenvio.
    expect(await dispatcher.runImmediate()).toMatchObject({ sent: 0, skipped: 1 });
  });

  it('a falha de uma pessoa não atrasa os avisos das outras, e vai para o registro da rotina', async () => {
    const db = fakeDatabase({ contacts: [{ ...ana, channel: 'telegram', address: '@ana' }, { ...bia, channel: 'telegram', address: '@bia' }] });
    const people = authorizationFor({ ana: snapshot('server', ['process.read']), bia: snapshot('server', ['process.read']) });
    for (const person of [ana, bia]) await new NoticeService(db.pool, people).sendTest(sessionOf(person));
    const telegram = recordingAdapter('telegram');
    const failing = { resolve: async (session: LawSession) => { if (session.subject === 'ana') throw new Error('banco fora'); return people.resolve(session); } };
    await expect(new NoticeDispatcher(db.pool, failing, { telegram: telegram.adapter }).runImmediate()).rejects.toThrow('banco fora');
    expect(telegram.sent.map((message) => message.to)).toEqual(['@bia']);
  });

  it('o resumo do dia respeita a preferência de cada canal e roda no fuso da unidade', async () => {
    const db = fakeDatabase({ contacts: [{ ...ana, channel: 'email', address: 'ana@exemplo.invalid' }, { ...bia, channel: 'email', address: 'bia@exemplo.invalid' }],
      zone: 'America/Manaus' });
    const authorization = authorizationFor({ ana: snapshot('server', []), bia: snapshot('server', []) });
    await emit(db.pool, { type: 'invite', organizationId: ORG, unitId: UNIT, recipients: [ana, bia], title: 'Um novo convite foi enviado.', dedupeKey: 'invite:1' });
    const service = new NoticeService(db.pool, authorization);
    await service.setPreferences(sessionOf(bia), [{ type: 'invite', channel: 'email', frequency: 'off' }]);
    const email = recordingAdapter('email');
    const dispatcher = new NoticeDispatcher(db.pool, authorization, { email: email.adapter });
    // Outro fuso: a unidade não é dele, nada sai.
    expect(await dispatcher.runDigest('America/Bahia')).toMatchObject({ sent: 0 });
    expect(await dispatcher.runDigest('America/Manaus', new Date('2026-12-16T11:00:00Z'))).toMatchObject({ sent: 1 });
    expect(email.sent).toEqual([expect.objectContaining({ to: 'ana@exemplo.invalid', subject: 'Fokus Law · avisos do dia',
      text: expect.stringContaining('Um novo convite foi enviado.') })]);
  });

  it('aviso de processo sigiloso não aparece nem sai para quem não lê o processo', async () => {
    const db = fakeDatabase({ contacts: [{ ...ana, channel: 'telegram', address: '@ana' }, { ...bia, channel: 'telegram', address: '@bia' }],
      processes: [{ processId: 'p-sigiloso', confidentialityLevel: 3 }] });
    // Ana é servidora sem inclusão no processo; Bia é chefe de cartório e lê todos os graus.
    const authorization = authorizationFor({ ana: snapshot('server', ['process.read']), bia: snapshot('lead', ['process.read']) });
    await emit(db.pool, { type: 'deadline_adjusted', organizationId: ORG, unitId: UNIT, recipients: [ana, bia], processId: 'p-sigiloso',
      title: 'Um prazo de tarefa foi levado ao dia útil seguinte.', dedupeKey: 'deadline:t1' });
    const service = new NoticeService(db.pool, authorization);
    expect((await service.bell(sessionOf(ana))).notices).toEqual([]);
    expect((await service.bell(sessionOf(bia))).notices).toHaveLength(1);
    const telegram = recordingAdapter('telegram');
    await new NoticeDispatcher(db.pool, authorization, { telegram: telegram.adapter }).runImmediate();
    expect(telegram.sent.map((message) => message.to)).toEqual(['@bia']);
  });

  it('quem não lê processos não vê aviso de processo, e o sino marca lidos', async () => {
    const db = fakeDatabase({ processes: [{ processId: 'p-publico', confidentialityLevel: 0 }] });
    const authorization = authorizationFor({ ana: snapshot('server', []) });
    await emit(db.pool, { type: 'consultation_failed', organizationId: ORG, unitId: UNIT, recipients: [ana], processId: 'p-publico',
      title: 'Uma consulta ao tribunal não respondeu.', dedupeKey: 'c1' });
    await emit(db.pool, { type: 'permission_changed', organizationId: ORG, unitId: UNIT, recipients: [ana, ana], title: 'Seus perfis mudaram.', dedupeKey: 'perm1' });
    // Repetir a chave não duplica.
    expect(await emit(db.pool, { type: 'permission_changed', organizationId: ORG, unitId: UNIT, recipients: [ana], title: 'x', dedupeKey: 'perm1' })).toBe(0);
    const service = new NoticeService(db.pool, authorization);
    const bell = await service.bell(sessionOf(ana));
    expect(bell.notices.map((notice) => notice.type)).toEqual(['permission_changed']);
    await service.markRead(sessionOf(ana), null);
    expect((await service.bell(sessionOf(ana))).unread).toBe(0);
  });

  it('aviso removido sai só do sino de quem removeu, não vai mais para os canais e não volta', async () => {
    const db = fakeDatabase({ contacts: [{ ...ana, channel: 'telegram', address: '@ana' }, { ...bia, channel: 'telegram', address: '@bia' }] });
    const authorization = authorizationFor({ ana: snapshot('server', []), bia: snapshot('server', []) });
    const event = { type: 'permission_changed' as const, organizationId: ORG, unitId: UNIT, recipients: [ana, bia], title: 'Seus perfis mudaram.', dedupeKey: 'perm1' };
    await emit(db.pool, event);
    const service = new NoticeService(db.pool, authorization);
    const [fromAna] = (await service.bell(sessionOf(ana))).notices;
    // O aviso de outra pessoa não é removido, mesmo com o identificador certo.
    await service.dismiss(sessionOf(bia), [fromAna!.id]);
    expect((await service.bell(sessionOf(ana))).notices).toHaveLength(1);
    await service.dismiss(sessionOf(ana), [fromAna!.id]);
    expect(await service.bell(sessionOf(ana))).toMatchObject({ unread: 0, notices: [] });
    expect((await service.bell(sessionOf(bia))).notices).toHaveLength(1);
    expect(await emit(db.pool, event)).toBe(0);
    const telegram = recordingAdapter('telegram');
    await new NoticeDispatcher(db.pool, authorization, { telegram: telegram.adapter }).runImmediate();
    expect(telegram.sent.map((message) => message.to)).toEqual(['@bia']);
  });

  it('entrega o aviso do Cloud para a faixa, sem contar como não lido', async () => {
    const platform = [{ id: 'LNT_01', kind: 'manutencao', message: 'Manutenção sintética hoje às 22h.' }];
    const service = new NoticeService(fakeDatabase({ platform }).pool, authorizationFor({ ana: snapshot('server', []) }));
    expect(await service.bell(sessionOf(ana))).toMatchObject({ unread: 0, notices: [], platform });
  });

  it('recusa preferência inválida e sessão de suporte', async () => {
    const db = fakeDatabase();
    const service = new NoticeService(db.pool, authorizationFor({}));
    await expect(service.setPreferences(sessionOf(ana), [{ type: 'tasks', channel: 'email', frequency: 'immediate' }])).rejects.toThrow();
    await expect(service.setPreferences(sessionOf(ana), [{ type: 'invite', channel: 'email', frequency: 'off' }, { type: 'invite', channel: 'email', frequency: 'digest' }])).rejects.toThrow();
    await expect(service.sendTest({ ...sessionOf(ana), support: { ticket: 'T-1' } } as unknown as LawSession)).rejects.toThrow();
  });

  it('puts the task counts first in the WhatsApp summary and tells how many titles were left out', () => {
    expect(whatsAppDigest(['Aviso A'], ['2 tarefas vencidas'])).toBe('2 tarefas vencidas\nAviso A');
    const long = whatsAppDigest(Array.from({ length: 20 }, (_, index) => `Aviso ${index} ${'x'.repeat(60)}`), ['2 tarefas vencidas']);
    expect(long).toMatch(/^2 tarefas vencidas\n/);
    expect(long).toMatch(/\nmais 1\d avisos$/);
    expect(long.replaceAll('\n', ' · ').length).toBeLessThanOrEqual(600);
  });
});
