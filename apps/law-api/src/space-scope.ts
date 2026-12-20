import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { LAW_ALL_SPACES } from '@fokus/contracts';

/**
 * Escopo de espaço das leituras (REI-830). Uma rota `/workspaces/:spaceId/...` lê um espaço ativo da unidade; com o
 * identificador reservado `all` (`LAW_ALL_SPACES`), as leituras que o aceitam somam todos os espaços ativos da unidade
 * da sessão. Só leituras aceitam o escopo agregado: toda escrita continua exigindo o espaço da própria tarefa.
 *
 * Nenhuma permissão é por espaço (as permissões são da unidade), e o sigilo do processo continua em cada consulta:
 * o escopo só troca o predicado `space_id = ?` por `space_id IN (...)` dos espaços ativos, sempre com organização e unidade.
 */
export { LAW_ALL_SPACES };

export type SpaceRef = { id: string; name: string };
export type SpaceScope = {
  /** Verdadeiro no escopo agregado (`all`). */
  all: boolean;
  /** Espaços ativos lidos, em ordem de nome; no escopo de um espaço, só ele. */
  spaces: SpaceRef[];
};

export const isAllSpaces = (spaceId: string): boolean => spaceId === LAW_ALL_SPACES;

/**
 * Espaços que a leitura cobre, ou null se o espaço pedido não existe, está inativo ou é de outra unidade.
 * O escopo agregado vale mesmo sem espaço ativo: as contagens saem zeradas.
 */
export async function readSpaceScope(pool: Pick<Pool, 'execute'>, session: LawSession, spaceId: string): Promise<SpaceScope | null> {
  const all = isAllSpaces(spaceId);
  const [rows] = await pool.execute<Array<RowDataPacket & { id: string; name: string }>>(`SELECT space_id AS id, name
    FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND status = 'active'${all ? '' : ' AND space_id = ?'}
    ORDER BY name, space_id`,
  all ? [session.tenant.organizationId, session.tenant.unitId] : [session.tenant.organizationId, session.tenant.unitId, spaceId]);
  if (!all) return rows.length ? { all, spaces: [{ id: spaceId, name: rows[0]!.name ?? spaceId }] } : null;
  return { all, spaces: rows.map((row) => ({ id: row.id, name: row.name ?? row.id })) };
}

/**
 * Predicado de espaço para a coluna `space_id` do alias. O alias é constante da aplicação; os identificadores vão
 * como parâmetros. Sem espaço ativo, o predicado é falso e nada é contado.
 */
export function spaceScopeSql(alias: string, scope: SpaceScope): { sql: string; values: string[] } {
  if (!/^[a-z]{1,20}$/.test(alias)) throw new Error('Space scope alias is invalid.');
  const ids = scope.spaces.map((space) => space.id);
  if (!ids.length) return { sql: 'FALSE', values: [] };
  if (ids.length === 1) return { sql: `${alias}.space_id = ?`, values: ids };
  return { sql: `${alias}.space_id IN (${ids.map(() => '?').join(', ')})`, values: ids };
}
