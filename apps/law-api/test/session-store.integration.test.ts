import type { LawSession } from '@fokus/auth';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import { createLawDatabase } from '../src/database.js';
import { MysqlLawSessionStore } from '../src/mysql-session-store.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const subject = 'session-expiry-synthetic';
const organizationId = 'synthetic-org';
const unitId = 'synthetic-unit';
const cpfHash = 'b'.repeat(64);
const HOUR = 60 * 60 * 1000;

const session = (now: number, overrides: Partial<LawSession> = {}): LawSession => ({
  issuer, subject, cpfHash, issuedAt: now, authenticatedAt: now, mfaVerifiedAt: now, mfaMethods: ['totp'],
  tenant: { organizationId, unitId }, expiresAt: now + 12 * HOUR, idleExpiresAt: now + HOUR, ...overrides,
});

integration('sessão comum no MySQL expira pelo prazo total e por inatividade', () => {
  let pool: Pool;
  let store: MysqlLawSessionStore;

  beforeAll(async () => {
    pool = createLawDatabase({
      host: process.env.LAW_DATABASE_HOST!,
      port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!,
      user: process.env.LAW_DATABASE_USER!,
      password: process.env.LAW_DATABASE_PASSWORD!,
    });
    store = new MysqlLawSessionStore(pool);
    // A leitura da sessão exige lotação, perfil e vínculo de CPF ativos; sem eles a linha não volta.
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, ?, ?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active'`, [issuer, subject, organizationId, unitId]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
      VALUES (?, ?, ?, ?, 'server', 'active') ON DUPLICATE KEY UPDATE status = 'active'`, [issuer, subject, organizationId, unitId]);
    await pool.execute(`INSERT INTO law_user_identity_links (issuer, subject, cpf_hash, cpf_last_four, organization_id, unit_id, linked_by_issuer, linked_by_subject)
      VALUES (?, ?, ?, '0000', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE cpf_hash = VALUES(cpf_hash)`,
    [issuer, subject, cpfHash, organizationId, unitId, issuer, subject]);
  });

  afterAll(async () => {
    await pool.execute('DELETE FROM law_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
    await pool.end();
  });

  // Desde a 086 (REI-845) a pessoa pode ter várias sessões; cada cenário começa sem nenhuma, para a contagem não misturar.
  beforeEach(async () => {
    await pool.execute('DELETE FROM law_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
  });
  const hash = (label: string) => `${label}-session-`.padEnd(64, 'a');

  it('grava e lê os prazos e renova a inatividade com touch', async () => {
    const now = Date.now();
    await store.put(hash('live'), session(now));
    const live = await store.get(hash('live'));
    expect(live?.expiresAt).toBe(now + 12 * HOUR);
    expect(live?.idleExpiresAt).toBe(now + HOUR);

    await store.touch(hash('live'), now + 2 * HOUR);
    expect((await store.get(hash('live')))?.idleExpiresAt).toBe(now + 2 * HOUR);
  });

  it('não devolve sessão parada além do prazo de inatividade e a limpeza a remove', async () => {
    const now = Date.now();
    await store.put(hash('idle'), session(now - 2 * HOUR, { idleExpiresAt: now - HOUR }));
    expect(await store.get(hash('idle'))).toBeNull();
    expect(await store.deleteExpired(now)).toBeGreaterThanOrEqual(1);
    const [rows] = await pool.execute<Array<{ session_hash: string } & import('mysql2/promise').RowDataPacket>>(
      'SELECT session_hash FROM law_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
    expect(rows).toEqual([]);
  });

  it('não devolve sessão além do prazo total mesmo com inatividade em dia', async () => {
    const now = Date.now();
    await store.put(hash('old'), session(now - 13 * HOUR, { expiresAt: now - HOUR, idleExpiresAt: now + HOUR }));
    expect(await store.get(hash('old'))).toBeNull();
    await store.deleteExpired(now);
    // A sessão vigente que entra depois sobrevive à limpeza.
    await store.put(hash('kept'), session(now));
    await store.deleteExpired(now);
    expect((await store.get(hash('kept')))?.expiresAt).toBe(now + 12 * HOUR);
  });
});
