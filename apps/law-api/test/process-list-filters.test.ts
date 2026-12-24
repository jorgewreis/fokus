import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { ProcessListService } from '../src/processes.js';

const session = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-server', cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
} as LawSession;

function recordingPool() {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const pool = { execute: async (sql: string, values: unknown[] = []) => { calls.push({ sql, values }); return [[], []]; } } as unknown as Pool;
  return { pool, calls };
}

const listQuery = (calls: Array<{ sql: string; values: unknown[] }>) => calls.find((call) => call.sql.includes('SELECT p.process_id AS processId'))!;

describe('filtros do Acervo (REI-736)', () => {
  it('filtra pela classe exata e pela prioridade legal declarada no processo, na ordem dos parâmetros', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, query: '0000001', className: 'Ação Penal', priority: 'detained_defendant' });
    const { sql, values } = listQuery(calls);
    expect(sql).toContain('AND p.class_name = ?');
    expect(sql).toContain('law_process_legal_priorities lp');
    expect(values.slice(-3)).toEqual(['0000001%', 'Ação Penal', 'detained_defendant']);
  });

  it('não acrescenta condição quando os filtros não são informados', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50 });
    const { sql } = listQuery(calls);
    expect(sql).not.toContain('p.class_name = ?');
    expect(sql).not.toContain('law_process_legal_priorities lp');
  });
});

describe('drill-down dos KPIs do painel (REI-849)', () => {
  it('filtra novidade, restritos e sem situação com os mesmos critérios do summary', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, hasNews: true, restricted: true, situation: 'none' });
    const { sql } = listQuery(calls);
    // A coluna hasNews já usa `has_news = TRUE`; o filtro acrescenta um segundo EXISTS no WHERE.
    expect(sql.match(/c\.has_news = TRUE/g)?.length).toBe(2);
    expect(sql).toContain('p.confidentiality_level >= 2');
    expect(sql).toContain('p.manual_situation IS NULL');
    expect(sql).toContain('JSON_TYPE(');
  });

  it('não aplica os filtros de KPI quando omitidos', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50 });
    const { sql } = listQuery(calls);
    // Só a coluna hasNews; a visibilidade já menciona confidentiality_level >= 2.
    expect(sql.match(/c\.has_news = TRUE/g)?.length).toBe(1);
    expect(sql).not.toContain('p.manual_situation IS NULL');
    expect(sql).not.toContain('JSON_TYPE(');
  });
});

describe('filtro por situação no Acervo (REI-850)', () => {
  it('para situação nomeada não pagina no SQL (filtra após derivar manual/DataJud)', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, situation: 'Suspenso' });
    const { sql } = listQuery(calls);
    // Subconsultas ainda usam LIMIT 1; a listagem em si não pagina.
    expect(sql).not.toMatch(/LIMIT 50 OFFSET \d+\s*$/);
    expect(sql).not.toContain('p.manual_situation IS NULL');
  });

  it('mantém paginação no SQL quando a situação é none', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 25, situation: 'none' });
    const { sql } = listQuery(calls);
    expect(sql).toMatch(/LIMIT 25 OFFSET 0\s*$/);
    expect(sql).toContain('p.manual_situation IS NULL');
  });
});

describe('filtro por origem do setor no Acervo (REI-860)', () => {
  it('filtra por origin em law_process_sectors quando a origem é informada', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, sectorOrigin: 'datajud' });
    const { sql, values } = listQuery(calls);
    expect(sql).toContain('ps.origin = ?');
    expect(values).toContain('datajud');
  });

  it('filtra processos sem movimento de setor quando a origem é none', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, sectorOrigin: 'none' });
    const { sql, values } = listQuery(calls);
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM law_process_sectors ps');
    expect(sql).not.toContain('ps.origin = ?');
    expect(values).not.toContain('none');
  });

  it('não acrescenta condição de origem quando o filtro é omitido', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50 });
    const { sql } = listQuery(calls);
    expect(sql).not.toContain('ps.origin = ?');
  });
});

describe('busca por nome da parte no Acervo (REI-856)', () => {
  it('casa nome (e nome fantasia) em pessoas vinculadas, sem filtrar CNJ', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, query: 'Ana Sintética' });
    const { sql, values } = listQuery(calls);
    expect(sql).toContain('law_process_people l');
    expect(sql).toContain('pe.full_name LIKE ?');
    expect(sql).toContain('pe.trade_name LIKE ?');
    expect(sql).not.toContain('p.cnj_digits LIKE ?');
    expect(values).toContain('%Ana Sintética%');
  });

  it('combina CNJ e nome quando a busca traz dígitos e letras', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, query: '0000001 Ana' });
    const { sql, values } = listQuery(calls);
    expect(sql).toContain('p.cnj_digits LIKE ?');
    expect(sql).toContain('law_process_people l');
    expect(sql).toMatch(/cnj_digits LIKE \? OR[\s\S]*law_process_people/);
    expect(values).toEqual(expect.arrayContaining(['0000001%', '%Ana%']));
  });

  it('escapa curingas do LIKE no nome, como na lista de pessoas', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, query: 'Zeca 100%_x' });
    const { values } = listQuery(calls);
    // Dígitos vão ao CNJ; o trecho com nome leva o %/_ escapados.
    expect(values).toContain('100%');
    expect(values).toContain('%Zeca \\%\\_x%');
  });
});

describe('páginas do Acervo (REI-924)', () => {
  /** Banco sintético: `total` processos na contagem; na lista, `rows` linhas com a mesma situação. */
  function pagedPool(total: number, rows = 0) {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const listed = Array.from({ length: rows }, (_, n) => ({
      processId: `p${n}`, cnjDigits: '00000015920268050001', className: null, confidentialityLevel: 0, createdAt: '2026-12-01T12:00:00.000Z',
      manualSituation: n % 2 === 0 ? 'Suspenso' : 'Em andamento', subjectNames: null, datajudEntries: null, lastConsultedAt: null, lastConsultedSource: null, hasNews: 0,
    }));
    const pool = { execute: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      return [sql.startsWith('SELECT COUNT(*)') ? [{ total: String(total) }] : sql.includes('SELECT p.process_id AS processId') ? listed : [], []];
    } } as unknown as Pool;
    return { pool, calls };
  }

  it('conta com os mesmos filtros e a mesma visibilidade da lista', async () => {
    const { pool, calls } = pagedPool(1300);
    const result = await new ProcessListService(pool).list(session, 'server', { limit: 50, page: 3, query: 'Ana', className: 'Ação Penal', restricted: true });
    expect(result).toMatchObject({ total: 1300, page: 3, pageSize: 50 });
    const count = calls.find((call) => call.sql.startsWith('SELECT COUNT(*)'))!;
    const list = listQuery(calls);
    expect(list.sql).toMatch(/ORDER BY p\.created_at DESC, p\.process_id\s+LIMIT 50 OFFSET 100\s*$/);
    expect(count.values).toEqual(list.values);
    const where = (sql: string) => sql.slice(sql.lastIndexOf('WHERE p.organization_id = ? AND p.unit_id = ?')).replace(/\s*ORDER BY p\.created_at[\s\S]*$/, '');
    expect(where(count.sql)).toBe(where(list.sql));
  });

  it('além da última página, responde a última; sem processos, a primeira', async () => {
    const past = pagedPool(120);
    expect(await new ProcessListService(past.pool).list(session, 'lead', { limit: 50, page: 9 })).toMatchObject({ total: 120, page: 3 });
    expect(listQuery(past.calls).sql).toMatch(/OFFSET 100\s*$/);
    const none = pagedPool(0);
    expect(await new ProcessListService(none.pool).list(session, 'lead', { limit: 50, page: 2 })).toEqual({ processes: [], total: 0, page: 1, pageSize: 50 });
  });

  it('com situação nomeada, pagina e conta depois de derivar a situação', async () => {
    const { pool } = pagedPool(0, 7);
    const result = await new ProcessListService(pool).list(session, 'lead', { limit: 3, page: 2, situation: 'Suspenso' });
    expect(result).toMatchObject({ total: 4, page: 2, pageSize: 3 });
    expect(result.processes.map((item) => item.id)).toEqual(['p6']);
  });
});
