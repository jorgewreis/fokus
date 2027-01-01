import { readFileSync } from 'node:fs';
import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthorizationService } from '../src/authorization.js';
import type { ChannelAdapter, OutgoingMessage } from '../src/channels.js';
import { createLawDatabase } from '../src/database.js';
import { CONTACT_CODE_LIMIT, deleteExpiredContactCodes, NoticeContactService, rememberAccountEmail } from '../src/notice-contact.js';
import { MysqlFixedWindowLimiter } from '../src/rate-limit.js';
import { splitStatements } from '../scripts/migrate-lib.js';
import { NoticeDispatcher, NoticeService } from '../src/system-notices.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Notice contact integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const sessionFor = (subject: string): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
});

integration('e-mail dos avisos no MySQL isolado (Jorge, 30/12/2026)', { timeout: 30_000 }, () => {
  let pool: Pool;
  const sent: OutgoingMessage[] = [];
  const email: ChannelAdapter = { channel: 'email', simulated: false, async send(message) { sent.push(message); return { providerMessageId: 'm1' }; } };
  let now = Date.now();
  const service = () => new NoticeContactService(pool, { secret: 'synthetic-secret-'.padEnd(48, 'x'), email, now: () => now,
    perMember: new MysqlFixedWindowLimiter(pool, 'notice-contact-member', CONTACT_CODE_LIMIT), perAddress: new MysqlFixedWindowLimiter(pool, 'notice-contact-address', CONTACT_CODE_LIMIT) });
  const codeOf = (message: OutgoingMessage) => /(\d{6})/.exec(message.text)![1]!;

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
  }, 60_000);
  afterAll(async () => pool?.end());

  it('o resumo do dia só chega depois da confirmação, e só ao endereço da própria pessoa', async () => {
    const lead = sessionFor('lead-synthetic');
    const authorization = { resolve: async () => ({ role: 'lead', roles: ['lead'], moduleEnabled: true, permissions: [], policies: {}, substitute: false }) } as unknown as AuthorizationService;
    const dispatcher = new NoticeDispatcher(pool, authorization, { email });
    const [[unit]] = await pool.execute<Array<RowDataPacket & { zone: string }>>(`SELECT time_zone AS zone FROM law_units WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit'`);
    await new NoticeService(pool, authorization).sendTest(lead);

    await service().request(lead, 'chefia@example.test');
    expect(sent.map((message) => message.to)).toEqual(['chefia@example.test']);
    expect((await dispatcher.runDigest(unit!.zone)).sent).toBe(0);

    expect(await service().verify(lead, codeOf(sent[0]!))).toEqual({ available: true, email: 'c***@example.test', source: 'typed', account: null, pending: null });
    expect((await dispatcher.runDigest(unit!.zone)).sent).toBe(1);
    expect(sent.at(-1)).toMatchObject({ to: 'chefia@example.test', subject: 'Fokus Law · avisos do dia' });
    expect(sent.every((message) => message.to === 'chefia@example.test')).toBe(true);

    const [events] = await pool.execute<Array<RowDataPacket & { data: unknown }>>(`SELECT event_data AS data FROM law_audit_events
      WHERE organization_id = 'synthetic-org' AND action_code = 'message.contact.verified' AND actor_subject = 'lead-synthetic'`);
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0]!.data)).not.toContain('example.test');
  });

  it('o erro de código conta no banco, e o pedido vencido é apagado', async () => {
    const server = sessionFor('server-synthetic');
    await service().request(server, 'servidor@example.test');
    const code = codeOf(sent.at(-1)!);
    await expect(service().verify(server, code === '000000' ? '000001' : '000000')).rejects.toMatchObject({ code: 'contact_code_invalid' });
    const rows = async () => (await pool.execute<Array<RowDataPacket & { attempts: number }>>(`SELECT attempts FROM law_message_contact_codes WHERE organization_id = 'synthetic-org' AND subject = 'server-synthetic'`))[0];
    expect(await rows()).toEqual([expect.objectContaining({ attempts: 1 })]);
    now += 16 * 60_000;
    expect(await deleteExpiredContactCodes(pool, now)).toBe(1);
    expect(await rows()).toHaveLength(0);
    expect((await service().view(server)).email).toBeNull();
  });

  it('o e-mail do cadastro vale sem código, acompanha a troca no Cloud e respeita quem escolheu outro ou o retirou', async () => {
    const person: LawSession = { ...sessionFor('server-synthetic'), tenant: { organizationId: 'synthetic-org', unitId: 'other-unit' } };
    const current = () => service().view(person);
    const before = sent.length;
    await rememberAccountEmail(pool, person, 'ana@example.test');
    expect(await current()).toEqual({ available: true, email: 'a***@example.test', source: 'account', account: 'a***@example.test', pending: null });
    await rememberAccountEmail(pool, person, 'nova@example.test');
    expect(await current()).toMatchObject({ email: 'n***@example.test', source: 'account' });
    expect(sent).toHaveLength(before);

    await service().request(person, 'pessoal@example.org');
    await service().verify(person, codeOf(sent.at(-1)!));
    await rememberAccountEmail(pool, person, 'outra@example.test');
    expect(await current()).toMatchObject({ email: 'p***@example.org', source: 'typed', account: 'o***@example.test' });
    expect(await service().useAccount(person)).toMatchObject({ email: 'o***@example.test', source: 'account' });

    await service().remove(person, true);
    await rememberAccountEmail(pool, person, 'outra@example.test');
    expect(await current()).toMatchObject({ email: null, source: null, account: 'o***@example.test' });
    expect(await service().useAccount(person)).toMatchObject({ email: 'o***@example.test' });
    // Retirou antes de o cadastro chegar ao Law: a entrada seguinte não religa.
    await pool.execute(`UPDATE law_message_contacts SET account_address = NULL, source = 'typed', address = 'pessoal@example.org' WHERE subject = ? AND unit_id = 'other-unit'`, [person.subject]);
    await service().remove(person, true);
    expect(await current()).toMatchObject({ email: null, account: null });
    await rememberAccountEmail(pool, person, 'outra@example.test');
    expect(await current()).toMatchObject({ email: null, account: 'o***@example.test' });
    // Depois de um retorno de versão, o endereço digitado pela API anterior (que não muda `source`) continua valendo.
    await pool.execute(`UPDATE law_message_contacts SET address = 'pessoal@example.org', enabled = TRUE WHERE subject = ? AND unit_id = 'other-unit'`, [person.subject]);
    await rememberAccountEmail(pool, person, 'outra@example.test');
    expect(await current()).toMatchObject({ email: 'p***@example.org', source: 'typed' });
    await expect(service().useAccount(sessionFor('sem-cadastro'))).rejects.toMatchObject({ code: 'account_email_unknown' });
    // Nada vaza para outra pessoa da mesma unidade.
    expect(await service().view({ ...person, subject: 'lead-synthetic' })).toMatchObject({ email: null, account: null });
  });

  it('a migração guarda a retirada feita antes dela', async () => {
    const person: LawSession = { ...sessionFor('lead-synthetic'), tenant: { organizationId: 'synthetic-org', unitId: 'other-unit' } };
    await service().request(person, 'antiga@example.test');
    await service().verify(person, codeOf(sent.at(-1)!));
    await service().remove(person, true);
    // Como a versão anterior deixava: sem linha, só com o evento na auditoria.
    await pool.execute(`DELETE FROM law_message_contacts WHERE subject = ? AND unit_id = 'other-unit'`, [person.subject]);
    const source = readFileSync(new URL('../database/migrations/125_account_email_notices.sql', import.meta.url), 'utf8');
    await pool.query(splitStatements(source).find((statement) => statement.includes('INSERT INTO law_message_contacts'))!);
    await rememberAccountEmail(pool, person, 'lider@example.test');
    expect(await service().view(person)).toMatchObject({ email: null, account: 'l***@example.test' });
  });
});
