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

const listQuery = (calls: Array<{ sql: string; values: unknown[] }>) => calls.find((call) => call.sql.includes('FROM law_processes p'))!;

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
    expect(sql).not.toMatch(/LIMIT 50\s*$/);
    expect(sql).not.toContain('p.manual_situation IS NULL');
  });

  it('mantém paginação no SQL quando a situação é none', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 25, situation: 'none' });
    const { sql } = listQuery(calls);
    expect(sql).toMatch(/LIMIT 25\s*$/);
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
