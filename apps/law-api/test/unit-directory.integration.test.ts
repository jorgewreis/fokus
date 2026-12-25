import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { registerUnitDirectoryRoute, unitDirectorySignature } from '../src/unit-directory.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const secret = 'synthetic-projection-secret-32-characters';

integration('unidades que o Cloud pode ligar, no MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  const app = Fastify();

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    registerUnitDirectoryRoute(app, pool, { secret, issuer });
    await app.ready();
    for (const [organization, status] of [['directory-active', 'active'], ['directory-suspended', 'suspended']]) {
      await pool.execute('INSERT INTO law_organizations (organization_id, display_name, status) VALUES (?, ?, ?)', [organization, `Comarca ${organization}`, status]);
    }
    for (const [organization, unit, status] of [['directory-active', 'open', 'active'], ['directory-active', 'empty', 'active'], ['directory-active', 'closed', 'suspended'], ['directory-suspended', 'open', 'active']]) {
      await pool.execute('INSERT INTO law_units (organization_id, unit_id, display_name, status) VALUES (?, ?, ?, ?)', [organization, unit, `Vara ${unit}`, status]);
    }
    for (const [subject, status] of [['first', 'active'], ['second', 'active'], ['former', 'suspended']]) {
      await pool.execute('INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status) VALUES (?, ?, ?, ?, ?)', [issuer, `directory-${subject}`, 'directory-active', 'open', status]);
    }
  });
  afterAll(async () => {
    await app.close();
    await pool?.end();
  });

  it('lista só unidade ativa de organização ativa e conta só os acessos ativos', async () => {
    const timestamp = String(Date.now());
    const nonce = `nonce-${randomUUID()}`;
    const response = await app.inject({ method: 'POST', url: '/internal/unit-directory', payload: { issuer },
      headers: { 'x-fokus-timestamp': timestamp, 'x-fokus-nonce': nonce, 'x-fokus-signature': unitDirectorySignature(secret, timestamp, nonce, issuer) } });
    expect(response.statusCode).toBe(200);
    const units = response.json<{ units: Array<{ unit: string }> }>().units.filter(({ unit }) => unit.startsWith('directory-'));
    expect(units).toEqual([
      { unit: 'directory-active/empty', name: 'Vara empty', organization: 'Comarca directory-active', people: 0 },
      { unit: 'directory-active/open', name: 'Vara open', organization: 'Comarca directory-active', people: 2 },
    ]);
  });
});
