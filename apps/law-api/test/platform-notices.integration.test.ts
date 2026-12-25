import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { activePlatformNotices, deleteEndedPlatformNotices, platformNoticeSignature, registerPlatformNoticeRoute, type PlatformNoticeBody } from '../src/platform-notices.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const secret = 'synthetic-projection-secret-32-characters';

integration('avisos do Cloud no topo do Law, no MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let clock = Date.now();
  const app = Fastify();
  const start = clock;
  const here = { organizationId: 'comarca-aviso', unitId: 'vara-1' };
  const other = { organizationId: 'comarca-aviso', unitId: 'vara-10' };

  async function send(change: Partial<PlatformNoticeBody>, at = clock) {
    const payload: PlatformNoticeBody = { issuer, id: 'LNT_01', kind: 'manutencao', starts_at: start, ends_at: start + 60_000, units: null, message: 'Manutenção sintética hoje às 22h.', ...change };
    const nonce = `nonce-${randomUUID()}`;
    const response = await app.inject({ method: 'POST', url: '/internal/platform-notices', payload,
      headers: { 'x-fokus-timestamp': String(at), 'x-fokus-nonce': nonce, 'x-fokus-signature': platformNoticeSignature(secret, String(at), nonce, payload) } });
    expect(response.statusCode).toBe(204);
  }
  const ids = async (tenant: typeof here, at: number) => (await activePlatformNotices(pool, tenant, at)).map(({ id }) => id);

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    registerPlatformNoticeRoute(app, pool, { secret, issuer, now: () => clock });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await pool?.end();
  });

  it('mostra só no período marcado e só às unidades escolhidas', async () => {
    await send({});
    await send({ id: 'LNT_02', kind: 'instabilidade', units: ['comarca-aviso/vara-1'], starts_at: start + 10 });
    expect(await activePlatformNotices(pool, here, start + 20)).toEqual([
      { id: 'LNT_01', kind: 'manutencao', message: 'Manutenção sintética hoje às 22h.' },
      { id: 'LNT_02', kind: 'instabilidade', message: 'Manutenção sintética hoje às 22h.' },
    ]);
    // "vara-1" não vale para "vara-10", nem para quem tem o mesmo código em outra organização.
    expect(await ids(other, start + 20)).toEqual(['LNT_01']);
    expect(await ids({ ...here, organizationId: 'outra-comarca' }, start + 20)).toEqual(['LNT_01']);
    expect(await ids(here, start - 1)).toEqual([]);
    expect(await ids(here, start + 60_000)).toEqual([]);
  });

  it('o envio mais novo vale, e um envio atrasado não desfaz o encerramento', async () => {
    clock = start + 1_000;
    await send({ ends_at: start + 500 });
    expect(await ids(other, start + 700)).toEqual([]);
    await send({}, start + 900);
    expect(await ids(other, start + 700)).toEqual([]);
  });

  it('apaga os avisos encerrados há mais de trinta dias', async () => {
    const day = 24 * 60 * 60 * 1000;
    expect(await deleteEndedPlatformNotices(pool, start + 29 * day)).toBe(0);
    expect(await deleteEndedPlatformNotices(pool, start + 31 * day)).toBe(2);
  });
});
