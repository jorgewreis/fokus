import Fastify from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lawSensitiveText } from '@fokus/contracts';
import { authorizationErrors } from '../src/authorization-routes.js';
import { registerDomainErrors } from '../src/http-errors.js';
import { registerErrorBoundary } from '../src/observability.js';
import { registerPermissionGate } from '../src/permission-gate.js';
import { reminderRound } from '../src/law-beta.js';
import { registerSuggestionRoutes, SuggestionSync } from '../src/suggestions.js';
import { unitInvitationErrors } from '../src/unit-invitations.js';

const cloud = { baseUrl: 'https://cloud.synthetic.test', secret: 'synthetic-service-secret-32-characters' };
const session = { issuer: cloud.baseUrl, subject: 'USR_ANA', tenant: { organizationId: 'org', unitId: 'unit' } };
const requestId = '0b8f8a52-2f0c-4a7e-9d5b-0d6c1f0a1b2c';
const fromCloud = { id: 1, code: 'SG-0001', kind: 'melhoria', module: 'expedicoes', status: 'planejada', title: 'Pauta por semana', text: 'Mostrar a semana inteira.', original: null,
  reply: null, mine: false, published: true, votes: 3, wanted: false, merged_into: null, created_at: '2026-12-29T12:00:00+00:00', status_at: '2026-12-29T12:00:00+00:00' };

type Sent = { url: string; body: Record<string, unknown> };
function build(answer: (sent: Sent) => Response, options: { support?: boolean; cloud?: typeof cloud | null } = {}) {
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (url: string, init: { body: string }) => { const call = { url, body: JSON.parse(init.body) as Record<string, unknown> }; sent.push(call); return answer(call); });
  const execute = vi.fn(async () => [{ affectedRows: 1 }]);
  const app = Fastify();
  registerErrorBoundary(app);
  registerDomainErrors(app, [...authorizationErrors, ...unitInvitationErrors]);
  app.decorateRequest('lawSession', null);
  app.addHook('onRequest', async (request) => { Object.assign(request, { lawSession: { ...session, ...(options.support ? { support: { ticket: 'CH-0001' } } : {}) } }); });
  app.decorate('authorizationService', { resolve: async () => ({ role: 'server', roles: ['server'], moduleEnabled: true, permissions: [] }) } as never);
  registerPermissionGate(app);
  registerSuggestionRoutes(app, { execute } as unknown as Pool, options.cloud === undefined ? cloud : options.cloud, { fetch: fetchMock as unknown as typeof fetch });
  return { app, sent, execute };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const draft = { requestId, kind: 'melhoria', module: 'expedicoes', title: 'Pauta por semana', text: 'Quero ver a semana inteira.' };

describe('sugestões pelo Law', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('consulta em nome de quem está na sessão e devolve no formato do Law', async () => {
    const { app, sent } = build(() => json({ data: [fromCloud], meta: { current_page: 1, total: 1, last_page: 1 } }));
    const response = await app.inject('/suggestions?view=todas&kind=melhoria&search=pauta');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ total: 1, page: 1, lastPage: 1, items: [{ id: 1, code: 'SG-0001', kind: 'melhoria', module: 'expedicoes', status: 'planejada', title: 'Pauta por semana',
      text: 'Mostrar a semana inteira.', original: null, reply: null, mine: false, published: true, votes: 3, wanted: false, mergedInto: null, createdAt: fromCloud.created_at, statusAt: fromCloud.status_at }] });
    expect(sent).toEqual([{ url: 'https://cloud.synthetic.test/api/internal/law/suggestions/list',
      body: { organization_id: 'org', unit_id: 'unit', actor_subject: 'USR_ANA', view: 'todas', kind: 'melhoria', status: null, search: 'pauta', page: '1' } }]);
  });

  it('manda a tela e a versão só nos problemas, sem número de processo no endereço', async () => {
    const { app, sent } = build(() => json({ suggestion: { ...fromCloud, mine: true, published: false } }, 201));
    const technical = { pagePath: '/processos/8000123-45.2026.8.05.0103', appVersion: 'abc123' };
    expect((await app.inject({ method: 'POST', url: '/suggestions', payload: { ...draft, ...technical } })).statusCode).toBe(201);
    await app.inject({ method: 'POST', url: '/suggestions', payload: { ...draft, ...technical, kind: 'problema' } });
    expect(sent.map(({ body }) => [body.page_path, body.app_version])).toEqual([[null, null], ['/processos/…', 'abc123']]);
  });

  it('recusa número de processo e CPF sem falar com o Cloud', async () => {
    const { app, sent } = build(() => json({}));
    const refused = await app.inject({ method: 'POST', url: '/suggestions', payload: { ...draft, text: 'O processo 8000123-45.2026.8.05.0103 sumiu.' } });
    expect([refused.statusCode, refused.json()]).toEqual([422, { error: 'sensitive_text', reason: 'número de processo' }]);
    expect((await app.inject({ method: 'POST', url: '/suggestions/beta', payload: { requestId, rating: 'ajudando', comment: 'CPF 123.456.789-09' } })).statusCode).toBe(422);
    expect(sent).toEqual([]);
  });

  it('o suporte consulta, mas não envia, não vota nem opina', async () => {
    const { app, sent } = build(() => json({ data: [], meta: {} }), { support: true });
    expect((await app.inject('/suggestions')).statusCode).toBe(200);
    for (const request of [{ method: 'POST' as const, url: '/suggestions', payload: draft }, { method: 'PUT' as const, url: '/suggestions/1/vote', payload: { wanted: true } },
      { method: 'POST' as const, url: '/suggestions/beta', payload: { requestId, rating: 'ajudando' } }]) expect((await app.inject(request)).statusCode).toBe(403);
    expect(sent).toHaveLength(1);
  });

  it('repassa a recusa do Cloud e avisa quando ele não responde ou não está configurado', async () => {
    const refused = await build(() => json({ message: 'Esta sugestão já foi encerrada.' }, 409)).app.inject({ method: 'PUT', url: '/suggestions/1/vote', payload: { wanted: true } });
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'cloud_refused', reason: 'Esta sugestão já foi encerrada.' }]);
    expect((await build(() => json({}, 500)).app.inject('/suggestions')).statusCode).toBe(502);
    expect((await build(() => json({ data: [{ id: 1 }], meta: {} })).app.inject('/suggestions')).statusCode).toBe(502);
    expect((await build(() => json({}), { cloud: null }).app.inject('/suggestions')).statusCode).toBe(503);
  });

  it('a opinião só conta para o lembrete depois que o Cloud a recebeu', async () => {
    const lost = build(() => json({}, 500));
    expect((await lost.app.inject({ method: 'POST', url: '/suggestions/beta', payload: { requestId, rating: 'ajudando' } })).statusCode).toBe(502);
    expect(lost.execute).not.toHaveBeenCalled();
    const kept = build(() => new Response(null, { status: 204 }));
    expect((await kept.app.inject({ method: 'POST', url: '/suggestions/beta', payload: { requestId, rating: 'ajudando' } })).statusCode).toBe(204);
    expect(kept.execute).toHaveBeenCalledWith(expect.stringContaining('law_beta_checkins'), [session.issuer, 'USR_ANA', 'org', 'unit']);
  });

  it('a busca no Cloud avisa o autor, e quem pediu junto só na conclusão, sem levar o texto da sugestão', async () => {
    const connection = { beginTransaction: vi.fn(), execute: vi.fn(async () => [[]]), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
    const execute = vi.fn<(sql: string, params: unknown[]) => Promise<unknown>>(async () => [{ affectedRows: 1 }]);
    const person = (subject: string) => ({ subject, organization_id: 'org', unit_id: 'unit' });
    const answer = json({ changes: [{ id: 1, code: 'SG-0001', kind: 'problema', status: 'concluida', revision: 2, author: person('USR_ANA'), voters: [person('USR_BIA')] }, { id: 'x' }],
      beta: [{ organization_id: 'org', unit_id: 'unit', starts_on: '2026-12-29', ends_on: '2027-03-29' }, { organization_id: 'org', unit_id: 'outra', starts_on: 'ontem', ends_on: 'hoje' }] });
    const created = await new SuggestionSync({ execute, getConnection: async () => connection } as unknown as Pool, cloud, cloud.baseUrl, { fetch: (async () => answer) as unknown as typeof fetch }).run();
    expect(created).toBe(2);
    expect(connection.execute.mock.calls.map((call) => (call as unknown[])[1])).toEqual([undefined, ['org', 'unit', '2026-12-29', '2027-03-29']]);
    expect(execute.mock.calls.map(([, params]) => [params[4], params[6], params[7], params[8]])).toEqual([
      ['USR_ANA', 'suggestion:1:2', 'Sua sugestão SG-0001 teve resposta. Situação: corrigida.', '/sugestoes?ver=minhas'],
      ['USR_BIA', 'suggestion:1:2', 'A sugestão SG-0001, que você também pediu, foi corrigida.', '/sugestoes?ver=novidades'],
    ]);
  });
});

describe('texto com dado reservado', () => {
  it('acha número de processo e CPF válido, e deixa passar telefone e protocolo', () => {
    expect(['8000123-45.2026.8.05.0103', '80001234520268050103', 'CPF 12345678909', '123.456.789-09'].map(lawSensitiveText)).toEqual(['número de processo', 'número de processo', 'CPF', 'CPF']);
    expect(['ligue 73999990000', 'protocolo 111.111.111-11', 'prazo de 15 dias', ''].map(lawSensitiveText)).toEqual([null, null, null, null]);
  });
});

describe('lembrete do beta', () => {
  it('começa depois de uma semana e volta a cada quinzena', () => {
    expect(['2026-12-29', '2027-01-04', '2027-01-05', '2027-01-18', '2027-01-19', '2027-02-02'].map((day) => reminderRound('2026-12-29', day))).toEqual([null, null, 0, 0, 1, 2]);
  });
});
