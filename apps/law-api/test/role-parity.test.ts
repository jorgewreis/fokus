import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LAW_CLOUD_CAPABILITY_MAP, LAW_CLOUD_ROLE_MAP, LAW_CLOUD_ROLES_WITHOUT_ACCESS, LAW_PERMISSION_IDS, LAW_PERMISSION_LOCKS,
  LAW_PROJECTED_ROLES, LAW_ROLE_CATALOG, lawProfileMayHold,
} from '@fokus/contracts';
import { LAW_ROLES, resolveLawAuthorization } from '../src/authorization.js';
import { PROJECTED_LAW_ROLES } from '../src/unit-projection.js';

/**
 * Paridade do vocabulário de papéis e capacidades entre o Cloud (PHP) e o Law (REI-838). O teste lê os arquivos do
 * Cloud: um perfil ou uma capacidade nova de um lado sem correspondência no outro falha aqui, antes do deploy.
 */
const cloudDir = fileURLToPath(new URL('../../cloud/', import.meta.url));
const read = (path: string) => readFileSync(join(cloudDir, path), 'utf8');
const projection = read('app/Services/LawUnitProjection.php');
const authorizationService = read('app/Services/LawAuthorizationService.php');
const migrations = readdirSync(join(cloudDir, 'database/migrations')).filter((name) => name.endsWith('.php'))
  .map((name) => read(`database/migrations/${name}`));

function phpBlock(source: string, constant: string): string {
  const start = source.indexOf(`const ${constant} = [`);
  expect(start, `${constant} não encontrado no Cloud`).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf('];', start));
}

describe('paridade de papéis e capacidades Cloud ↔ Law (REI-838)', () => {
  it('o mapa de projeção do Cloud é o do catálogo de papéis', () => {
    const cloudMap = Object.fromEntries([...phpBlock(projection, 'ROLE_MAP').matchAll(/'(\w+)'\s*=>\s*'(\w+)'/g)].map((match) => [match[1], match[2]]));
    expect(cloudMap).toEqual(LAW_CLOUD_ROLE_MAP);
    expect([...PROJECTED_LAW_ROLES].sort()).toEqual([...new Set(Object.values(cloudMap))].sort());
    expect([...LAW_PROJECTED_ROLES].sort()).toEqual([...PROJECTED_LAW_ROLES].sort());
  });

  it('todo perfil padrão do Cloud chega a um papel do Law ou está registrado como sem acesso', () => {
    const cloudRoles = [...phpBlock(authorizationService, 'DEFAULT_ROLES').matchAll(/^\s*'(\w+)'\s*=>\s*\[/gm)].map((match) => match[1]!);
    expect(cloudRoles.length).toBeGreaterThan(0);
    const known = new Set([...Object.keys(LAW_CLOUD_ROLE_MAP), ...LAW_CLOUD_ROLES_WITHOUT_ACCESS]);
    for (const role of cloudRoles) expect(known.has(role), `perfil do Cloud sem correspondência: ${role}`).toBe(true);
    for (const role of known) expect(cloudRoles, `perfil do catálogo que o Cloud não tem: ${role}`).toContain(role);
  });

  it('todo papel do Law vem do Cloud ou está registrado como exclusivo do Law', () => {
    expect(LAW_ROLE_CATALOG.map((role) => role.code)).toEqual([...LAW_ROLES]);
    for (const role of LAW_ROLE_CATALOG) {
      expect(role.cloudRoles.length > 0 || role.lawOnly === true, `papel sem origem: ${role.code}`).toBe(true);
      expect(role.cloudRoles.length > 0 && role.lawOnly).toBeFalsy();
    }
    expect(LAW_ROLE_CATALOG.find((role) => role.code === 'judge')?.lawOnly).toBe(true);
  });

  it('toda capacidade law.* do Cloud tem correspondência registrada, e nenhuma sobra no catálogo', () => {
    const cloudCapabilities = new Set<string>();
    for (const text of [authorizationService, ...migrations]) {
      for (const match of text.matchAll(/law\.[a-z_]+(?:\.[a-z_]+)+/g)) cloudCapabilities.add(match[0]);
    }
    const mapped = new Set(Object.keys(LAW_CLOUD_CAPABILITY_MAP));
    for (const capability of cloudCapabilities) expect(mapped.has(capability), `capacidade do Cloud sem correspondência: ${capability}`).toBe(true);
    for (const capability of mapped) expect(cloudCapabilities.has(capability), `capacidade do catálogo que o Cloud não tem: ${capability}`).toBe(true);
    for (const permission of Object.values(LAW_CLOUD_CAPABILITY_MAP)) {
      if (permission !== null) expect(LAW_PERMISSION_IDS).toContain(permission);
    }
  });

  it('as permissões padrão de cada papel respeitam as travas e resolvem iguais ao catálogo', () => {
    for (const role of LAW_ROLE_CATALOG) {
      for (const permission of role.defaultPermissions) {
        expect(LAW_PERMISSION_IDS).toContain(permission);
        expect(lawProfileMayHold(role.code, permission), `${role.code} não pode ter ${permission}`).toBe(true);
      }
      for (const [permission, lock] of Object.entries(LAW_PERMISSION_LOCKS)) {
        if (lock?.alwaysFor?.includes(role.code)) expect(role.defaultPermissions).toContain(permission);
      }
      const snapshot = resolveLawAuthorization({ role: role.code, entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
      expect([...snapshot.permissions].sort()).toEqual([...role.defaultPermissions].sort());
    }
    for (const permission of Object.keys(LAW_PERMISSION_LOCKS)) expect(LAW_PERMISSION_IDS).toContain(permission);
  });
});
