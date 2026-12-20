import { describe, expect, it } from 'vitest';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { CnjTableService, parseCnjTable } from '../src/cnj-tables.js';
import { namesFromCodes } from '../src/process-routes.js';

const sample = [
  { cod_item: 1116, nome: ' Execução Fiscal ', cod_item_pai: 1111, situacao: 'A', data_versao: '2026-11-01' },
  { cod_item: '283', nome: 'Ação Penal', cod_item_pai: null, situacao: 'I' },
  { cod_item: 'x', nome: 'Sem código' },
  { cod_item: 5, nome: '  ' },
  null,
];

function fakePool(lastSyncMs: number | null = null) {
  const inserts: unknown[][] = [];
  const execute = async (sql: string, values: unknown[] = []) => {
    if (sql.includes('INSERT INTO law_cnj_table_items')) { inserts.push(values); return [{ affectedRows: values.length }, []]; }
    if (sql.includes('MAX(synced_at)')) return [[{ at: lastSyncMs }] as RowDataPacket[], []];
    return [[{ code: 283, name: 'Ação Penal', parentCode: null, active: 0, version: null }] as RowDataPacket[], []];
  };
  return { pool: { execute } as unknown as Pool, inserts };
}
const ok = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body });

describe('tabelas unificadas do CNJ (REI-658)', () => {
  it('converte a lista, aparando nomes e descartando itens sem código ou nome', () => {
    expect(parseCnjTable(sample)).toEqual([
      { code: 1116, name: 'Execução Fiscal', parentCode: 1111, active: true, version: '2026-11-01' },
      { code: 283, name: 'Ação Penal', parentCode: null, active: false, version: null },
    ]);
    expect(() => parseCnjTable({})).toThrow();
    expect(() => parseCnjTable([{ nome: 'x' }])).toThrow();
  });

  it('aceita a tabela de movimentos, que pode trazer id e movimento no lugar de cod_item e nome', () => {
    expect(parseCnjTable([{ id: 581, movimento: 'Juntada', cod_item_pai: 1 }, { cod_movimento: '22', nome: 'Baixa' }]))
      .toEqual([
        { code: 581, name: 'Juntada', parentCode: 1, active: true, version: null },
        { code: 22, name: 'Baixa', parentCode: null, active: true, version: null },
      ]);
  });

  it('carrega as duas tabelas na primeira vez e não repete antes de 30 dias', async () => {
    const first = fakePool(null);
    const service = new CnjTableService(first.pool, 'https://cnj.example.test/download/', ok(sample));
    expect(await service.syncDue()).toEqual(['class', 'subject', 'movement']);
    expect(first.inserts).toHaveLength(3);

    const recent = fakePool(Date.now() - 24 * 3600 * 1000);
    expect(await new CnjTableService(recent.pool, 'https://cnj.example.test/download', ok(sample)).syncDue()).toEqual([]);
    expect(recent.inserts).toHaveLength(0);

    const old = fakePool(Date.now() - 40 * 24 * 3600 * 1000);
    expect(await new CnjTableService(old.pool, 'https://cnj.example.test/download', ok(sample)).syncDue()).toEqual(['class', 'subject', 'movement']);
  });

  it('não grava nada quando o CNJ falha e não faz nada sem endereço configurado', async () => {
    const { pool, inserts } = fakePool(null);
    const failing = new CnjTableService(pool, 'https://cnj.example.test', async () => ({ ok: false, status: 503, json: async () => ({}) }));
    await expect(failing.syncDue()).rejects.toThrow('HTTP 503');
    expect(inserts).toHaveLength(0);
    expect(await new CnjTableService(pool, null).syncDue()).toEqual([]);
  });

  it('resolve o nome pelo código', async () => {
    const service = new CnjTableService(fakePool().pool, null);
    expect(await service.resolve('class', 283)).toEqual({ code: 283, name: 'Ação Penal', parentCode: null, active: false, version: null });
  });
});

describe('nomes a partir dos números da tabela do CNJ (REI-658)', () => {
  const tables = (known: Record<string, string>) => ({
    resolve: async (kind: string, code: number) => (known[`${kind}:${code}`] ? { code, name: known[`${kind}:${code}`]!, parentCode: null, active: true, version: null } : null),
  });
  const court = (found: { class: { code: number; name: string | null } | null; subjects: Array<{ code: number; name: string | null }> } | null) => ({
    describe: async () => (found ? { description: found, source: 'datajud' as const } : null),
  });

  it('usa a cópia local e, na falta dela, a fonte externa, e por fim o código', async () => {
    const names = await namesFromCodes(
      { tables: tables({ 'class:283': 'Ação Penal' }), court: court({ class: null, subjects: [{ code: 3370, name: 'Roubo' }] }) },
      '0000001-59.2026.8.05.0001', 283, [3370, 9999]);
    expect(names).toEqual({ className: 'Ação Penal', classCode: 283, subjects: ['Roubo', 'Código 9999'], subjectCodes: [3370, 9999] });
  });

  it('mantém nome e código alinhados quando dois códigos têm o mesmo nome', async () => {
    const names = await namesFromCodes(
      { tables: tables({ 'subject:1': 'Roubo', 'subject:2': 'Roubo', 'subject:3': 'Furto' }), court: court(null) },
      '0000001-59.2026.8.05.0001', undefined, [1, 2, 3]);
    expect(names).toEqual({ subjects: ['Roubo', 'Furto'], subjectCodes: [1, 3] });
  });

  it('não inventa nome quando a fonte descreve outro código', async () => {
    const names = await namesFromCodes(
      { tables: tables({}), court: court({ class: { code: 1, name: 'Outra' }, subjects: [] }) }, '0000001-59.2026.8.05.0001', 283, undefined);
    expect(names).toEqual({ className: 'Código 283', classCode: 283 });
  });

  it('não devolve nada quando nada foi informado', async () => {
    expect(await namesFromCodes({ tables: tables({}), court: court(null) }, '0000001-59.2026.8.05.0001', null, [])).toEqual({});
  });
});
