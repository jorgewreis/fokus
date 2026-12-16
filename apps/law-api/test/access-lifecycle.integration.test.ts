import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import Fastify from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { MysqlLawSessionStore } from '../src/mysql-session-store.js';
import { MysqlFixedWindowLimiter, rateLimitBucketHash } from '../src/rate-limit.js';
import { SessionDeviceService } from '../src/session-devices.js';
import { projectionSignature, registerUnitProjectionRoutes, type UnitProjectionRequest } from '../src/unit-projection.js';
import { addCivilDays, zonedDay } from '../src/unit-time-zone.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const config = () => ({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
  database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
const issuer = 'https://cloud.synthetic.test';
const subject = 'lifecycle-synthetic';
const organizationId = 'synthetic-org';
const unitId = 'synthetic-unit';
const cpfHash = 'e'.repeat(64);
const secret = 'segredo-sintetico-do-ciclo-de-vida-com-mais-de-32-bytes';
const HOUR = 60 * 60 * 1000;

integration('ciclo de vida de acesso no MySQL (REI-845)', { timeout: 60_000 }, () => {
  let pool: Pool;
  let other: Pool;
  let store: MysqlLawSessionStore;
  const app = Fastify();

  const session = (now: number): LawSession => ({ issuer, subject, cpfHash, issuedAt: now, authenticatedAt: now, mfaVerifiedAt: now,
    mfaMethods: ['totp'], tenant: { organizationId, unitId }, expiresAt: now + 12 * HOUR, idleExpiresAt: now + HOUR });
  const hash = (label: string) => `${label}-lifecycle-`.padEnd(64, 'f');
  const project = async (roleCode: UnitProjectionRequest['roleCode'], validUntil: string | null) => {
    const request: UnitProjectionRequest = { issuer, subject, organizationId, unitId, roleCode, lifecycle: { bondType: 'intern', validUntil } };
    const timestamp = String(Date.now());
    const nonce = `nonce-${randomUUID()}`;
    const response = await app.inject({ method: 'POST', url: '/internal/unit-projections',
      headers: { 'x-fokus-timestamp': timestamp, 'x-fokus-nonce': nonce, 'x-fokus-signature': projectionSignature(secret, timestamp, nonce, request) },
      payload: { issuer, subject, organization_id: organizationId, unit_id: unitId, role_code: roleCode, bond_type: 'intern', valid_until: validUntil } });
    expect(response.statusCode).toBe(200);
  };
  const sessionsLeft = async () => (await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM law_sessions WHERE issuer = ? AND subject = ?',
    [issuer, subject]))[0][0]!.total as number;

  beforeAll(async () => {
    pool = createLawDatabase(config());
    other = createLawDatabase(config());
    store = new MysqlLawSessionStore(pool);
    registerUnitProjectionRoutes(app, pool, { secret, issuer });
    await app.ready();
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, ?, ?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active'`, [issuer, subject, organizationId, unitId]);
    await pool.execute(`INSERT INTO law_user_identity_links (issuer, subject, cpf_hash, cpf_last_four, organization_id, unit_id, linked_by_issuer, linked_by_subject)
      VALUES (?, ?, ?, '0000', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE cpf_hash = VALUES(cpf_hash)`, [issuer, subject, cpfHash, organizationId, unitId, issuer, subject]);
  });

  afterAll(async () => {
    await pool?.execute('DELETE FROM law_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
    await app.close();
    await other?.end();
    await pool?.end();
  });

  it('duas instâncias, cada uma com o seu pool, dividem o mesmo contador (E6)', async () => {
    const key = `ip-${randomUUID()}`;
    // Janela de um dia: as três batidas não atravessam a virada de janela no meio do teste.
    const limit = { max: 2, windowMs: 86_400_000 };
    const first = new MysqlFixedWindowLimiter(pool, 'auth-ip', limit);
    const second = new MysqlFixedWindowLimiter(other, 'auth-ip', limit);
    const decisions = [await first.hit(key), await second.hit(key), await first.hit(key)];
    expect(decisions.map((decision) => decision.allowed)).toEqual([true, true, false]);
    // Uma linha só, com a chave em hash: o endereço não aparece na tabela.
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT hits FROM law_rate_limit_buckets WHERE bucket_key_hash = ?', [rateLimitBucketHash('auth-ip', key)]);
    expect(rows.map((row) => Number(row.hits))).toEqual([3]);
  });

  it('suspensão derruba as sessões, validade vencida recusa e a reativação com nova data devolve o acesso (E1 e E2)', async () => {
    const future = addCivilDays(zonedDay(new Date(), 'America/Bahia'), 30);
    await project('server', future);
    const now = Date.now();
    await store.put(hash('a'), session(now));
    expect(await store.get(hash('a'))).not.toBeNull();

    // O Cloud suspende: a sessão some da tabela na hora, não só na próxima leitura.
    await project(null, future);
    expect(await sessionsLeft()).toBe(0);

    // Reativação com validade já vencida (projeção atrasada): a sessão nova é recusada pela defesa em profundidade.
    await project('server', addCivilDays(zonedDay(new Date(), 'America/Bahia'), -2));
    await store.put(hash('b'), session(Date.now()));
    expect(await store.get(hash('b'))).toBeNull();

    // Nova validade: o acesso volta.
    await project('server', future);
    await store.put(hash('c'), session(Date.now()));
    expect(await store.get(hash('c'))).not.toBeNull();
    const [assignment] = await pool.execute<RowDataPacket[]>(`SELECT bond_type AS bondType, DATE_FORMAT(valid_until, '%Y-%m-%d') AS validUntil
      FROM law_user_unit_assignments WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [issuer, subject, organizationId, unitId]);
    expect(assignment[0]).toMatchObject({ bondType: 'intern', validUntil: future });
  });

  it('lista várias sessões, marca a atual e encerra as outras, que deixam de valer na próxima requisição (E5)', async () => {
    await pool.execute('DELETE FROM law_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
    const now = Date.now();
    await store.put(hash('atual'), session(now));
    await store.describe(hash('atual'), { clientSummary: 'Firefox 140 · Linux', ipMasked: '203.0.x.x', lastSeenAt: now });
    await store.put(hash('outra'), session(now - 1000));
    const devices = new SessionDeviceService(pool);
    const listed = await devices.list(session(now), hash('atual'));
    expect(listed).toHaveLength(2);
    expect(listed.find((item) => item.current)).toMatchObject({ client: 'Firefox 140 · Linux', ip: '203.0.x.x' });
    expect(JSON.stringify(listed)).not.toContain('203.0.113');
    expect(await devices.revokeOthers(session(now), hash('atual'))).toBe(1);
    expect(await store.get(hash('outra'))).toBeNull();
    expect(await store.get(hash('atual'))).not.toBeNull();
  });
});
