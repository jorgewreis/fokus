import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { TenantContext } from '@fokus/auth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundJobs } from '../src/background-jobs.js';
import { describeDue } from '../src/work-listing.js';
import { activeUnitZones, activeUnitsIn, UnitTimeZoneResolver, zonedDay } from '../src/unit-time-zone.js';
import { parseSummaryPayload, readUnitSummary, storeUnitSummary } from '../src/unit-summary.js';

const organizationId = 'tjba';
const units = [
  { unitId: 'vara-bahia-sintetica', zone: 'America/Bahia', name: 'Vara Sintética da Bahia', brand: 'Marca Bahia', logo: 'https://assets.example.test/bahia.png' },
  { unitId: 'vara-manaus-sintetica', zone: 'America/Manaus', name: 'Vara Sintética de Manaus', brand: 'Marca Manaus', logo: 'https://assets.example.test/manaus.png' },
];

function syntheticPool() {
  const zones = new Map(units.map((unit) => [unit.unitId, unit.zone]));
  const profiles = new Map<string, Record<string, unknown>>();
  const execute = async (sql: string, params: unknown[] = []): Promise<[RowDataPacket[], unknown]> => {
    if (sql.includes('FROM law_organizations')) return [[{ 1: 1 } as RowDataPacket], undefined];
    if (sql.includes('SELECT DISTINCT time_zone')) {
      return [[...new Set([...zones.values()])].map((timeZone) => ({ timeZone }) as RowDataPacket), undefined];
    }
    if (sql.includes('SELECT organization_id AS organizationId')) {
      return [units.map((unit) => ({ organizationId, unitId: unit.unitId, timeZone: zones.get(unit.unitId) }) as RowDataPacket), undefined];
    }
    if (sql.includes('SELECT time_zone AS timeZone')) {
      const timeZone = zones.get(String(params[1]));
      return [timeZone ? [{ timeZone } as RowDataPacket] : [], undefined];
    }
    if (sql.includes('FROM law_units')) {
      const unitId = String(params[1]);
      return [zones.has(unitId) ? [{ 1: 1 } as RowDataPacket] : [], undefined];
    }
    if (sql.includes('source_updated_at AS sourceUpdatedAt')) return [[], undefined];
    if (sql.includes('FROM law_unit_profile')) {
      const profile = profiles.get(String(params[1]));
      return [profile ? [profile as RowDataPacket] : [], undefined];
    }
    if (sql.includes('FROM law_unit_subscription')) return [[], undefined];
    if (sql.includes('FROM law_unit_subscription_modules')) return [[], undefined];
    if (sql.startsWith('UPDATE law_units SET time_zone')) {
      zones.set(String(params[2]), String(params[0]));
      return [[] as RowDataPacket[], { affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO law_unit_profile')) {
      const [, unitId, name, publicName, organizationName, document, address, city, contact, court, comarca, division, cnjOrganCode, logoUrl, email, syncedAt] = params;
      profiles.set(String(unitId), { name, publicName, organizationName, document, address, city, contact, court, comarca, division, cnjOrganCode, logoUrl, email, syncedAt });
    }
    return [[] as RowDataPacket[], { affectedRows: 1 }];
  };
  const connection = {
    execute, beginTransaction: async () => undefined, commit: async () => undefined,
    rollback: async () => undefined, release: () => undefined,
  };
  return { pool: { execute, getConnection: async () => connection } as unknown as Pool };
}

function summaryPayload(unit: (typeof units)[number], updatedAt: string): string {
  return Buffer.from(JSON.stringify({
    updated_at: updatedAt,
    unit: { name: unit.name, public_name: unit.brand, logo_url: unit.logo, time_zone: unit.zone },
    subscription: { status: 'none', modules: [] },
  })).toString('base64');
}

describe('integra identidade e fuso entre duas unidades sintéticas (REI-836)', () => {
  let jobs: BackgroundJobs | null = null;
  afterEach(() => { jobs?.stop(); jobs = null; vi.useRealTimers(); });

  it('projeta marcas distintas, conta dias e prazos por fuso e executa o job diário no horário local de cada unidade', async () => {
    const { pool } = syntheticPool();
    for (const [index, unit] of units.entries()) {
      const summary = parseSummaryPayload(summaryPayload(unit, `2026-12-18T12:00:0${index}.000Z`));
      expect(summary).not.toBeNull();
      expect(await storeUnitSummary(pool, { organizationId, unitId: unit.unitId }, summary!)).toBe('stored');
    }

    const projected = await Promise.all(units.map((unit) => readUnitSummary(pool, { organizationId, unitId: unit.unitId }, null)));
    expect(projected.map((summary) => summary.unit)).toMatchObject([
      { publicName: 'Marca Bahia', logoUrl: units[0]!.logo },
      { publicName: 'Marca Manaus', logoUrl: units[1]!.logo },
    ]);

    const zones = new UnitTimeZoneResolver(pool);
    const resolved = await Promise.all(units.map((unit) => zones.zoneOf({ organizationId, unitId: unit.unitId } as TenantContext)));
    expect(resolved).toEqual(['America/Bahia', 'America/Manaus']);
    expect(await activeUnitZones(pool)).toEqual(['America/Bahia', 'America/Manaus']);
    expect(await activeUnitsIn(pool, 'America/Manaus')).toEqual([{ organizationId, unitId: 'vara-manaus-sintetica' }]);

    const now = new Date('2026-12-08T03:30:00.000Z');
    const due = new Date('2026-12-08T04:30:00.000Z');
    expect(resolved.map((zone) => zonedDay(now, zone))).toEqual(['2026-12-08', '2026-12-07']);
    expect(resolved.map((zone) => describeDue(due, false, now, zone).daysUntilDue)).toEqual([0, 1]);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T02:59:30.000Z'));
    const runs: string[] = [];
    const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
    const scheduler = new BackgroundJobs(log);
    jobs = scheduler;
    scheduler.dailyInZones('synthetic-unit-daily', 0, 5, () => activeUnitZones(pool), async (zone) => { runs.push(zone); });
    await vi.advanceTimersByTimeAsync(7 * 60_000);
    expect(runs).toEqual(['America/Bahia']);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(runs).toEqual(['America/Bahia', 'America/Manaus']);
  });
});
