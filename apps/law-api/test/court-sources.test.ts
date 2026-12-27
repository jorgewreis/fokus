import { describe, expect, it } from 'vitest';
import { DJEN_MAX_PAGES, courtInstant, courtSourcesFromEnv, datajudCloudSource, datajudSource, djenSource, type CourtFetch } from '../src/court-sources.js';
import { serviceSignature } from '../src/unit-invitations.js';

const cnj = '05001234520238050001';
const signal = new AbortController().signal;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('DataJud, consulta prévia (dados sintéticos)', () => {
  it('devolve classe e assuntos com código, sem repetir assunto', async () => {
    const fetch: CourtFetch = async () => json({ hits: { hits: [{ _source: {
      classe: { codigo: 283, nome: 'Ação Penal' },
      assuntos: [{ codigo: 3370, nome: 'Roubo' }, [{ codigo: 3370, nome: 'Roubo' }, { codigo: 3438 }]],
    } }] } });
    const source = datajudSource({ endpoint: 'https://datajud.test/_search', authorization: 'Basic eA==', fetch });
    expect(await source.describe!(cnj, signal)).toEqual({
      class: { code: 283, name: 'Ação Penal' }, subjects: [{ code: 3370, name: 'Roubo' }, { code: 3438, name: null }],
    });
  });

  it('lê andamentos, classe e assuntos com uma só chamada ao DataJud', async () => {
    let calls = 0;
    const fetch: CourtFetch = async () => { calls += 1; return json({ hits: { hits: [{ _source: { classe: { codigo: 283, nome: 'Ação Penal' },
      assuntos: [{ codigo: 3370, nome: 'Roubo' }], movimentos: [{ codigo: 60, nome: 'Expedição de documento', dataHora: '2026-12-01T10:00:00.000Z' }] } }] } }); };
    const answer = await datajudSource({ endpoint: 'https://datajud.test/_search', authorization: 'Basic eA==', fetch }).read!(cnj, signal);
    expect(answer.entries).toMatchObject([{ title: 'Expedição de documento' }]);
    expect(answer.description).toEqual({ class: { code: 283, name: 'Ação Penal' }, subjects: [{ code: 3370, name: 'Roubo' }] });
    expect(calls).toBe(1);
  });

  it('devolve nulo sem processo e falha em erro de rede, nunca um vazio enganoso', async () => {
    const none = datajudSource({ endpoint: 'https://datajud.test', authorization: 'Basic eA==', fetch: async () => json({ hits: { hits: [] } }) });
    expect(await none.describe!(cnj, signal)).toBeNull();
    const refused = datajudSource({ endpoint: 'https://datajud.test', authorization: 'Basic eA==', fetch: async () => json({}, 503) });
    await expect(refused.describe!(cnj, signal)).rejects.toThrow();
  });
});

describe('hora dos andamentos do DataJud', () => {
  it('lê a hora do tribunal no fuso da unidade, apesar da marca de UTC', () => {
    expect(courtInstant('2026-11-30T14:05:09.120Z', 'America/Bahia')).toBe('2026-11-30T17:05:09.120Z');
    expect(courtInstant('2026-11-30T22:30:00.000Z', 'America/Bahia')).toBe('2026-12-01T01:30:00.000Z');
    expect(courtInstant('2026-11-30T14:05:09', 'America/Manaus')).toBe('2026-11-30T18:05:09.000Z');
    // No horário de verão antigo, a Bahia estava em -02:00.
    expect(courtInstant('2011-12-15T14:00:00.000Z', 'America/Bahia')).toBe('2011-12-15T16:00:00.000Z');
  });

  it('trata meia-noite exata como sem hora, respeita deslocamento explícito e recusa o ilegível', () => {
    expect(courtInstant('2026-11-30T00:00:00.000Z', 'America/Bahia')).toBeNull();
    expect(courtInstant('2026-11-30T00:00:01.000Z', 'America/Bahia')).toBe('2026-11-30T03:00:01.000Z');
    expect(courtInstant('2026-11-30T14:00:00-04:00', 'America/Bahia')).toBe('2026-11-30T18:00:00.000Z');
    for (const value of [null, '', '2026-11-30', '2026-13-40T10:00:00Z', 'ontem']) expect(courtInstant(value, 'America/Bahia')).toBeNull();
  });
});

describe('DataJud (dados sintéticos)', () => {
  it('envia a chave no cabeçalho e converte movimentos em entradas com data', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetch: CourtFetch = async (url, init) => { seen = { url, init }; return json({ hits: { hits: [{ _source: {
      movimentos: [{ dataHora: '2026-11-30T10:00:00.000Z', codigo: 581, nome: 'Juntada de petição' }, { dataHora: null, nome: ' ' }],
    } }] } }); };
    const source = datajudSource({ endpoint: 'https://datajud.test/_search', authorization: 'Basic c2ludGV0aWNv', fetch });
    const entries = await source.consult(cnj, signal);
    expect(entries).toEqual([{ date: '2026-11-30', at: '2026-11-30T13:00:00.000Z', code: 581, title: 'Juntada de petição' }]);
    expect(seen?.url).toBe('https://datajud.test/_search');
    expect((seen?.init.headers as Record<string, string>).Authorization).toBe('Basic c2ludGV0aWNv');
    expect(JSON.parse(String(seen?.init.body))).toMatchObject({ query: { match: { numeroProcesso: cnj } } });
  });

  it('trata resposta sem hits e status de erro como falha, não como resultado vazio', async () => {
    const withoutHits = datajudSource({ endpoint: 'https://datajud.test', authorization: 'Basic eA==', fetch: async () => json({}) });
    await expect(withoutHits.consult(cnj, signal)).rejects.toThrow('sem hits');
    const refused = datajudSource({ endpoint: 'https://datajud.test', authorization: 'Basic eA==', fetch: async () => json({}, 503) });
    await expect(refused.consult(cnj, signal)).rejects.toThrow('503');
  });
});

describe('DataJud pelo Fokus Cloud (dados sintéticos)', () => {
  const cloud = { baseUrl: 'https://cloud.synthetic.test', secret: 's'.repeat(40) };

  it('pede com a assinatura de serviço, sem chave do CNJ, e lê o mesmo formato', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetch = (async (url: string, init: RequestInit) => { seen = { url, init }; return json({ hits: { hits: [{ _source: {
      classe: { codigo: 283, nome: 'Ação Penal' }, movimentos: [{ dataHora: '2026-11-30T10:00:00.000Z', codigo: 581, nome: 'Juntada de petição' }],
    } }] } }); }) as unknown as typeof globalThis.fetch;
    const source = datajudCloudSource(cloud, { fetch });
    expect(await source.consult(cnj, signal)).toEqual([{ date: '2026-11-30', at: '2026-11-30T13:00:00.000Z', code: 581, title: 'Juntada de petição' }]);
    expect(JSON.parse(String(seen!.init.body))).toEqual({ process_number: cnj, court: null });
    expect((await source.describe!(cnj, signal, 'Tribunal de Justiça da Bahia'))?.class).toEqual({ code: 283, name: 'Ação Penal' });
    const headers = seen!.init.headers as Record<string, string>; const path = '/api/internal/law/datajud/search';
    expect(seen!.url).toBe(`https://cloud.synthetic.test${path}`);
    expect(JSON.parse(String(seen!.init.body))).toEqual({ process_number: cnj, court: 'Tribunal de Justiça da Bahia' });
    expect(headers.Authorization).toBeUndefined();
    expect(headers['x-fokus-signature']).toBe(serviceSignature(cloud.secret, headers['x-fokus-timestamp']!, headers['x-fokus-nonce']!, 'POST', path, String(seen!.init.body)));
  });

  it('trata recusa e limite do Cloud como falha, nunca como resultado vazio', async () => {
    for (const status of [429, 502, 503]) {
      const source = datajudCloudSource(cloud, { fetch: (async () => json({}, status)) as unknown as typeof globalThis.fetch });
      await expect(source.consult(cnj, signal)).rejects.toThrow(`answered ${status}`);
    }
  });
});

describe('DJEN (dados sintéticos)', () => {
  it('consulta pelo número do processo e descreve cada comunicação', async () => {
    let requested = '';
    const fetch: CourtFetch = async (url) => { requested = url; return json({ items: [
      { datadisponibilizacao: '2026-12-01', tipoComunicacao: 'Intimação', siglaTribunal: 'TJBA' },
      { datadisponibilizacao: null, tipoComunicacao: null, siglaTribunal: null },
    ] }); };
    const entries = await djenSource({ endpoint: 'https://djen.test/api/v1/comunicacao', fetch }).consult(cnj, signal);
    expect(new URL(requested).searchParams.get('numeroProcesso')).toBe(cnj);
    expect(new URL(requested).searchParams.get('itensPorPagina')).toBe('100');
    expect(entries).toEqual([{ date: '2026-12-01', title: 'Intimação (TJBA)' }, { date: null, title: 'Comunicação' }]);
  });

  it('aceita a data de disponibilização nas duas grafias do esquema publicado', async () => {
    const fetch: CourtFetch = async () => json({ status: 'success', count: 1, items: [
      { data_disponibilizacao: '2026-12-02', tipoComunicacao: 'Edital', siglaTribunal: 'TJBA' },
    ] });
    const entries = await djenSource({ endpoint: 'https://djen.test/api/v1/comunicacao', fetch }).consult(cnj, signal);
    expect(entries).toEqual([{ date: '2026-12-02', title: 'Edital (TJBA)' }]);
  });

  it('percorre as páginas até esgotar o total anunciado', async () => {
    const pages: string[] = [];
    const full = (n: number) => Array.from({ length: n }, () => ({ datadisponibilizacao: '2026-12-01', tipoComunicacao: 'Intimação', siglaTribunal: 'TJBA' }));
    const fetch: CourtFetch = async (url) => {
      const page = new URL(url).searchParams.get('pagina') ?? '1';
      pages.push(page);
      return json({ count: 230, items: full(page === '3' ? 30 : 100) });
    };
    const entries = await djenSource({ endpoint: 'https://djen.test/api/v1/comunicacao', fetch }).consult(cnj, signal);
    expect(pages).toEqual(['1', '2', '3']);
    expect(entries).toHaveLength(230);
  });

  it('para no limite de páginas mesmo que o total anunciado seja maior', async () => {
    let calls = 0;
    const fetch: CourtFetch = async () => { calls += 1; return json({ count: 99999, items: Array.from({ length: 100 }, () => ({})) }); };
    const entries = await djenSource({ endpoint: 'https://djen.test', fetch }).consult(cnj, signal);
    expect(calls).toBe(DJEN_MAX_PAGES);
    expect(entries).toHaveLength(DJEN_MAX_PAGES * 100);
  });

  it('trata limite de uso (429) como falha com nova tentativa', async () => {
    const source = djenSource({ endpoint: 'https://djen.test', fetch: async () => json({}, 429) });
    await expect(source.consult(cnj, signal)).rejects.toThrow('429');
  });

  it('falha quando a resposta não traz a lista de comunicações', async () => {
    const source = djenSource({ endpoint: 'https://djen.test', fetch: async () => json({ status: 'manutenção' }) });
    await expect(source.consult(cnj, signal)).rejects.toThrow('sem items');
  });
});

describe('registro por ambiente', () => {
  it('não registra fonte sem configuração', () => {
    expect(courtSourcesFromEnv({})).toEqual([]);
    expect(courtSourcesFromEnv({ LAW_DATAJUD_URL: 'https://datajud.test' })).toEqual([]);
  });

  it('registra cada fonte configurada', () => {
    const sources = courtSourcesFromEnv({ LAW_DATAJUD_URL: 'https://datajud.test', LAW_DATAJUD_AUTHORIZATION: 'Basic eA==', LAW_DJEN_URL: 'https://djen.test' });
    expect(sources.map((source) => source.code)).toEqual(['datajud', 'djen']);
  });

  it('em produção usa o endereço público do CNJ; o DataJud espera a chave e off desliga a fonte', () => {
    const codes = (env: NodeJS.ProcessEnv) => courtSourcesFromEnv({ NODE_ENV: 'production', ...env }).map((source) => source.code);
    expect(codes({})).toEqual(['djen']);
    expect(codes({ LAW_DATAJUD_AUTHORIZATION: 'Basic eA==' })).toEqual(['datajud', 'djen']);
    expect(codes({ LAW_DATAJUD_AUTHORIZATION: 'Basic eA==', LAW_DATAJUD_URL: 'off', LAW_DJEN_URL: 'off' })).toEqual([]);
    const viaCloud = (env: NodeJS.ProcessEnv) => courtSourcesFromEnv(env, { baseUrl: 'https://cloud.synthetic.test', secret: 's'.repeat(40) }).map((source) => source.code);
    expect(viaCloud({ NODE_ENV: 'production' })).toEqual(['datajud', 'djen']);
    expect(viaCloud({ NODE_ENV: 'production', LAW_DATAJUD_URL: 'off' })).toEqual(['djen']);
    expect(viaCloud({})).toEqual([]);
  });
});
