import type { Pool, RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { AccessExpiryNotifier } from '../src/access-expiry.js';
import { countInWindow, MysqlFixedWindowLimiter, rateLimitBucketHash } from '../src/rate-limit.js';
import { displayIp, publicSessionId, registerSessionDeviceRoutes, SessionDeviceService } from '../src/session-devices.js';
import { accessEndsAt, isCivilDate, parseUnitProjectionBody, projectionSignature, verifyProjectionSignature } from '../src/unit-projection.js';
import { buildRouteTestApp, syntheticAuthorization, syntheticSession } from './helpers/route-app.js';

/** Tabela de contadores em memória que responde como o MySQL ao upsert com LAST_INSERT_ID. */
function bucketPool() {
  const buckets = new Map<string, number>();
  const execute = async (sql: string, values: unknown[]) => {
    if (!sql.startsWith('INSERT INTO law_rate_limit_buckets')) return [[], []];
    const key = `${values[0]}|${values[1]}`;
    const existed = buckets.has(key);
    const hits = (buckets.get(key) ?? 0) + 1;
    buckets.set(key, hits);
    return [{ insertId: existed ? hits : 0, affectedRows: existed ? 2 : 1 }, []];
  };
  return { pool: { execute } as unknown as Pool, buckets };
}

describe('limite de requisições no MySQL (REI-845, E6)', () => {
  it('duas instâncias contam no mesmo contador e recusam juntas ao passar do limite', async () => {
    const { pool, buckets } = bucketPool();
    let clock = 120_000;
    const limit = { max: 3, windowMs: 60_000 };
    const first = new MysqlFixedWindowLimiter(pool, 'auth-ip', limit, () => clock);
    const second = new MysqlFixedWindowLimiter(pool, 'auth-ip', limit, () => clock);
    expect(await first.hit('203.0.113.7')).toEqual({ allowed: true });
    expect(await second.hit('203.0.113.7')).toEqual({ allowed: true });
    expect(await first.hit('203.0.113.7')).toEqual({ allowed: true });
    expect(await second.hit('203.0.113.7')).toEqual({ allowed: false, retryAfterSeconds: 60 });
    // Outra janela começa do zero; a chave guardada é só o hash.
    clock += 60_000;
    expect(await first.hit('203.0.113.7')).toEqual({ allowed: true });
    expect([...buckets.keys()].every((key) => !key.includes('203.0.113.7'))).toBe(true);
    expect(rateLimitBucketHash('auth-ip', 'x')).not.toBe(rateLimitBucketHash('auth-account', 'x'));
    expect(await countInWindow(pool, 'global', 'k', 60_000, 150_000)).toEqual({ current: 1, ttl: 30_000 });
  });
});

describe('sessões da pessoa (REI-845, E5)', () => {
  it('mostra o IP mascarado: IPv4 a.b.x.x e IPv6 no /48', () => {
    expect(displayIp('203.0.113.77')).toBe('203.0.x.x');
    expect(displayIp('::ffff:198.51.100.9')).toBe('198.51.x.x');
    expect(displayIp('2001:db8:85a3:8d3:1319:8a2e:370:7348')).toBe('2001:db8:85a3::/48');
    expect(displayIp('2001:db8::1')).toBe('2001:db8:0::/48');
    expect(displayIp(undefined)).toBeNull();
    expect(displayIp('não é ip')).toBeNull();
    expect(publicSessionId('a'.repeat(64))).toHaveLength(24);
  });

  it('o administrador só encerra com motivo, e quem não administra não encerra', async () => {
    const executed: string[] = [];
    const connection = {
      beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined,
      execute: async (sql: string) => {
        executed.push(sql);
        if (sql.includes('FROM law_user_unit_assignments')) return [[{ 1: 1 }], []];
        if (sql.startsWith('DELETE FROM law_sessions')) return [{ affectedRows: 2 }, []];
        return [{ affectedRows: 1 }, []];
      },
    };
    const pool = { getConnection: async () => connection, execute: connection.execute } as unknown as Pool;
    const service = new SessionDeviceService(pool);
    const build = (roles: Array<'administrator' | 'server'>) => {
      const app = buildRouteTestApp({ authorization: syntheticAuthorization(['profiles.manage'], { roles, role: roles[0] }) });
      registerSessionDeviceRoutes(app, service, () => null);
      return app;
    };
    const url = '/authorization/members/outra-pessoa/sessions/revoke';
    const server = build(['server']);
    expect((await server.inject({ method: 'POST', url, payload: { reason: 'Saída do setor confirmada' } })).statusCode).toBe(403);
    await server.close();
    const admin = build(['administrator']);
    expect((await admin.inject({ method: 'POST', url, payload: { reason: 'curto' } })).json()).toMatchObject({ error: 'reason_required' });
    expect(executed.some((sql) => sql.startsWith('DELETE FROM law_sessions'))).toBe(false);
    const done = await admin.inject({ method: 'POST', url, payload: { reason: 'Notebook do setor extraviado' } });
    expect(done.json()).toEqual({ revoked: 2 });
    expect(executed.some((sql) => sql.includes('INSERT INTO law_audit_events'))).toBe(true);
    expect(executed.some((sql) => sql.includes('INSERT IGNORE INTO law_system_notices'))).toBe(true);
    await admin.close();
  });

  it('a pessoa não encerra a própria sessão atual por aqui, só as outras', async () => {
    const pool = { execute: async () => [{ affectedRows: 1 }, []] } as unknown as Pool;
    const service = new SessionDeviceService(pool);
    const current = 'c'.repeat(64);
    await expect(service.revokeOwn(syntheticSession, publicSessionId(current), current)).rejects.toThrow();
    await expect(service.revokeOwn(syntheticSession, 'não-é-id', current)).rejects.toThrow();
    await expect(service.revokeOwn(syntheticSession, publicSessionId('d'.repeat(64)), current)).resolves.toBeUndefined();
  });
});

describe('validade projetada pelo Cloud (REI-845, E2)', () => {
  const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
  const issuer = 'https://dev.fokuscloud.com.br';
  const body = { issuer, subject: 'USR-01ABC', organization_id: 'tjba', unit_id: '1vcrime-ilheus', role_code: 'server' };

  it('recebe tipo de vínculo e validade, assinados; a chamada antiga, sem eles, segue valendo', () => {
    const withLifecycle = parseUnitProjectionBody({ ...body, bond_type: 'intern', valid_until: '2027-06-30' }, issuer)!;
    expect(withLifecycle.lifecycle).toEqual({ bondType: 'intern', validUntil: '2027-06-30' });
    const old = parseUnitProjectionBody(body, issuer)!;
    expect(old.lifecycle).toBeUndefined();
    const timestamp = String(Date.now());
    const nonce = 'nonce-sintetico-da-projecao';
    const signed = projectionSignature(secret, timestamp, nonce, withLifecycle);
    expect(verifyProjectionSignature(secret, timestamp, nonce, signed, withLifecycle, Date.now())).toBe(true);
    // Trocar a data depois de assinada invalida a chamada.
    expect(verifyProjectionSignature(secret, timestamp, nonce, signed, { ...withLifecycle, lifecycle: { bondType: 'intern', validUntil: '2099-12-31' } }, Date.now())).toBe(false);
    expect(verifyProjectionSignature(secret, timestamp, nonce, projectionSignature(secret, timestamp, nonce, old), old, Date.now())).toBe(true);
    expect(parseUnitProjectionBody({ ...body, valid_until: '2027-02-30' }, issuer)).toBeNull();
    expect(parseUnitProjectionBody({ ...body, bond_type: 'DROP TABLE' }, issuer)).toBeNull();
    expect(parseUnitProjectionBody({ ...body, bond_type: null, valid_until: null }, issuer)!.lifecycle).toEqual({ bondType: null, validUntil: null });
  });

  it('o acesso termina no fim do último dia, no fuso da unidade', () => {
    expect(new Date(accessEndsAt('2026-12-31', 'America/Bahia')).toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(new Date(accessEndsAt('2026-12-31', 'America/Manaus')).toISOString()).toBe('2027-01-01T04:00:00.000Z');
    expect(isCivilDate('2028-02-29')).toBe(true);
    expect(isCivilDate('2027-02-29')).toBe(false);
  });
});

describe('avisos de vencimento (REI-845, E3)', () => {
  type Row = { issuer: string; subject: string; validUntil: string; status: string };
  function noticePool(rows: Row[]) {
    const notices: Array<{ type: string; dedupe: string; title: string; recipient: string }> = [];
    const execute = async (sql: string, values: unknown[] = []) => {
      if (sql.includes('FROM law_units')) return [[{ organizationId: 'org', unitId: 'unit', timeZone: 'America/Bahia' }], []];
      if (sql.includes('FROM law_user_unit_assignments AS a') && sql.includes('valid_until IN')) {
        const days = values.slice(2, 6) as string[];
        const yesterday = values[6] as string;
        return [rows.filter((row) => days.includes(row.validUntil) && (row.status === 'active' || row.validUntil === yesterday)) as RowDataPacket[], []];
      }
      if (sql.includes('law_user_unit_role_profiles') || sql.includes("role_code = 'administrator'")) return [[{ issuer: 'iss', subject: 'admin' }], []];
      if (sql.startsWith('INSERT IGNORE INTO law_system_notices')) {
        for (let at = 0; at < values.length; at += 10) {
          notices.push({ recipient: String(values[at + 4]), type: String(values[at + 5]), dedupe: String(values[at + 6]), title: String(values[at + 7]) });
        }
        return [{ affectedRows: values.length / 10 }, []];
      }
      return [[], []];
    };
    return { pool: { execute } as unknown as Pool, notices };
  }

  it('avisa aos 30, 7 e 1 dia, à pessoa e aos administradores, e a suspensão no dia seguinte ao vencimento', async () => {
    // 16/12/2026 às 09:30 em Salvador (12:30 UTC).
    const now = new Date('2026-12-16T12:30:00.000Z');
    const { pool, notices } = noticePool([
      { issuer: 'iss', subject: 'em-30', validUntil: '2027-01-15', status: 'active' },
      { issuer: 'iss', subject: 'em-7', validUntil: '2026-12-23', status: 'active' },
      { issuer: 'iss', subject: 'amanha', validUntil: '2026-12-17', status: 'active' },
      { issuer: 'iss', subject: 'venceu', validUntil: '2026-12-15', status: 'suspended' },
      { issuer: 'iss', subject: 'em-10', validUntil: '2026-12-26', status: 'active' },
    ]);
    await new AccessExpiryNotifier(pool).runInZone('America/Bahia', now);
    const personal = notices.filter((notice) => notice.recipient !== 'admin');
    expect(personal.map((notice) => notice.recipient).sort()).toEqual(['amanha', 'em-30', 'em-7']);
    const titleOf = (subject: string) => personal.find((notice) => notice.recipient === subject)!.title;
    expect(titleOf('amanha')).toBe('Seu acesso a esta unidade vence amanhã (17/12/2026). Fale com a administração para renovar.');
    expect(titleOf('em-7')).toContain('em 7 dias (23/12/2026)');
    const admin = notices.filter((notice) => notice.recipient === 'admin');
    expect(admin.map((notice) => notice.dedupe).sort()).toEqual([
      'access-expired:venceu:2026-12-15', 'access-expiry-admin:amanha:2026-12-17:1',
      'access-expiry-admin:em-30:2027-01-15:30', 'access-expiry-admin:em-7:2026-12-23:7',
    ]);
    expect(admin.find((notice) => notice.dedupe.startsWith('access-expired'))!.title).toContain('venceu em 15/12/2026 e foi suspenso');
    // Nenhum título leva o identificador ou o nome de alguém.
    expect(notices.every((notice) => !/em-30|em-7|amanha|venceu:/.test(notice.title))).toBe(true);
    expect(notices.every((notice) => notice.type === 'access_lifecycle')).toBe(true);
  });
});

describe('tipos de vínculo iguais no Cloud e no Law (REI-845, Decisão 3)', () => {
  it('a lista do Cloud é a mesma do pacote de contratos', async () => {
    const { readFile } = await import('node:fs/promises');
    const { LAW_BOND_TYPES, LAW_TEMPORARY_BOND_TYPES } = await import('@fokus/contracts');
    const php = await readFile(new URL('../../cloud/app/Support/LawBondTypes.php', import.meta.url), 'utf8');
    const listOf = (name: string) => [...(php.match(new RegExp(`const ${name} = \\[([^\\]]+)\\]`))?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
    expect(listOf('TYPES')).toEqual([...LAW_BOND_TYPES]);
    expect(listOf('TEMPORARY')).toEqual([...LAW_TEMPORARY_BOND_TYPES]);
  });
});

describe('módulos que o catálogo do Cloud libera no Law', () => {
  it('o manifesto do Cloud é o gerado a partir do manifesto de módulos', async () => {
    const { readFile } = await import('node:fs/promises');
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const php = await readFile(new URL('../../cloud/app/Support/LawModuleManifest.php', import.meta.url), 'utf8');
    const generator = fileURLToPath(new URL('../../../scripts/contracts/law-module-manifest-php.mjs', import.meta.url));
    // Diferença aqui: rode `node scripts/contracts/law-module-manifest-php.mjs` e inclua o arquivo gerado no commit.
    expect(php).toBe(execFileSync(process.execPath, [generator, '--print'], { encoding: 'utf8' }));
  });

  it('cada código do catálogo aponta para um módulo, e cada módulo diz a quem atende', async () => {
    const { LAW_AUDIENCES, LAW_MODULE_MANIFEST, LAW_PLANNED_MODULES, lawCatalogCode } = await import('@fokus/contracts');
    const audiences = LAW_AUDIENCES.map((audience) => audience.code);
    for (const entry of LAW_MODULE_MANIFEST) {
      expect(entry.audiences?.length, entry.key).toBeGreaterThan(0);
      expect(entry.audiences!.filter((code) => !audiences.includes(code)), entry.key).toEqual([]);
      expect(new Set(entry.features!.map((feature) => feature.key)).size, entry.key).toBe(entry.features!.length);
      expect(entry.features!.filter((feature) => !feature.key.startsWith(`${entry.key}.`)), entry.key).toEqual([]);
    }
    // Um segmento do catálogo tem exatamente um público assumido quando o plano não diz qual é.
    for (const segment of new Set(LAW_AUDIENCES.map((audience) => audience.segment))) {
      expect(LAW_AUDIENCES.filter((audience) => audience.segment === segment && audience.segmentDefault), segment).toHaveLength(1);
    }
    const delivered = LAW_MODULE_MANIFEST.flatMap((entry) => entry.planCodes);
    expect(LAW_PLANNED_MODULES.flatMap((entry) => entry.planCodes).filter((code) => delivered.includes(code))).toEqual([]);
    expect(lawCatalogCode('tarefas')).toEqual({ status: 'available', key: 'expedicoes', name: 'Gestão de Expedições' });
    expect(lawCatalogCode('contatos')).toMatchObject({ status: 'available', key: 'pessoas' });
    expect(lawCatalogCode('audiencias_externo')).toEqual({ status: 'soon', key: 'audiencias', name: 'Gestão de Audiências' });
    expect(lawCatalogCode('inexistente')).toEqual({ status: 'unknown', key: null, name: null });
  });

  it('o site põe cada plano na coluna do público dele, sem ler o nome do plano', async () => {
    const { readFile } = await import('node:fs/promises');
    const { LAW_AUDIENCES } = await import('@fokus/contracts');
    const script = await readFile(new URL('../../cloud/public/marketing/products/fokus-law-offers.js', import.meta.url), 'utf8');
    const profileOf = script.match(/const profileOf = \(plan\) => (.+);\n/)?.[1] ?? '';
    expect(profileOf).not.toMatch(/name|module_codes|test\(/);
    const resolve = new Function('plan', `return ${profileOf};`) as (plan: { audience?: string | null }) => string | null;
    for (const audience of LAW_AUDIENCES) expect(resolve({ audience: audience.code }), audience.code).toBe(audience.profile);
    expect(resolve({ audience: null })).toBeNull();
    const pages = await Promise.all(['fokus-law.html', 'fokus-law-planos.html'].map((file) => readFile(new URL(`../../cloud/public/marketing/products/${file}`, import.meta.url), 'utf8')));
    for (const page of pages) for (const audience of LAW_AUDIENCES) expect(page).toContain(`data-law-offer="${audience.profile}"`);
  });
});
