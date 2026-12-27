import type { Page, Route } from '@playwright/test';

// Synthetic responses, intercepted only in the tests. The web app must have been built with
// NEXT_PUBLIC_LAW_API_BASE_URL=http://127.0.0.1:3401.
const API = 'http://127.0.0.1:3401';
const cors = {
  'access-control-allow-origin': 'http://127.0.0.1:3400',
  'access-control-allow-credentials': 'true',
};

export type Reply = { status: number; body?: unknown; hold?: Promise<void> };
export type Replies = Record<string, Reply | ((url: URL, body: unknown) => Reply)>;
export type Call = { key: string; query: string; csrf: string | undefined; body: unknown };

export const session = {
  subject: 'lead-synthetic', displayName: 'Chefia Sintética', unitName: 'Unidade Sintética', mfaMethods: ['totp'], authenticatedAt: 0,
  tenant: { organizationId: 'org', unitId: 'unit' },
};

export const authorization = {
  role: 'lead', moduleEnabled: true, substitute: false,
  permissions: ['work.read', 'work.update', 'work.assign', 'work.confirm_assignment'],
  policies: { assignments_require_confirmation: false },
};

const columns = ['select', 'cnj', 'type', 'title', 'stage', 'assignee', 'due', 'priorities'];

export const preferences = { columns: columns.map((id) => ({ id, visible: true })), density: 'compact', theme: 'light' };

type RowOverrides = Record<string, unknown> & { id: string; title: string };

export function row(overrides: RowOverrides) {
  return {
    expeditionId: null, cnj: '0000001-00.2026.8.05.0001', type: { code: 'task', name: 'Tarefa' },
    stage: { code: 'open', name: 'Aberta', category: 'open' }, nextStages: [{ code: 'doing', name: 'Em andamento' }],
    assignee: null, assignmentPending: false, allowSelfClaimWhenAllocated: false,
    dueAt: null, dueStatus: 'upcoming', daysUntilDue: null, priority: 'medium', legalPriorities: [],
    confidentialityLevel: 0, updatedAt: '2026-12-01T12:00:00.000Z', ranking: { score: 0, criteria: [] }, document: null, ...overrides,
  };
}

export const rows = [
  row({ id: 'loose', title: 'Certidão avulsa' }),
  row({
    id: 'late', title: 'Enviar intimação', expeditionId: 'exp-late', confidentialityLevel: 1, legalPriorities: ['elderly'],
    ranking: { score: 1380, criteria: [{ code: 'overdue', points: 1030, days: 3 }, { code: 'legal_priorities', points: 350, uncappedPoints: 600, cap: 350 }] },
    assignmentPending: true,
    dueStatus: 'overdue', daysUntilDue: -3, assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
  }),
  row({ id: 'calm', title: 'Preparar mandado', expeditionId: 'exp-calm', daysUntilDue: 5, nextStages: [] }),
];

export const list = {
  items: rows,
  groups: [
    { expeditionId: null, title: null, createdAt: null, origin: null, total: 1, overdue: 0, dueToday: 0, progress: 0, step: null },
    { expeditionId: 'exp-late', title: 'Ofício sintético', createdAt: '2026-11-20T12:00:00.000Z', origin: null, total: 1, overdue: 1, dueToday: 0, progress: 33, step: { position: 2, total: 3, title: 'Enviar intimação', others: 0 } },
    { expeditionId: 'exp-calm', title: 'Carta sintética', createdAt: '2026-11-18T12:00:00.000Z', origin: null, total: 1, overdue: 0, dueToday: 0, progress: 75, step: { position: 4, total: 4, title: 'Preparar mandado', others: 0 } },
  ],
  total: 3, visibleTotal: 3, page: 1, pageSize: 25, quickCounts: { mine: 0, overdue: 1, dueToday: 0, pendingConfirmation: 1 },
};

export const emptyList = { ...list, items: [], groups: [], total: 0, visibleTotal: 0, quickCounts: { mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 } };

export const signedIn: Replies = {
  'GET /auth/session': { status: 200, body: session },
  'GET /auth/authorization': { status: 200, body: authorization },
  'GET /auth/csrf': { status: 200, body: { token: 'csrf-synthetic' } },
  'POST /auth/logout': { status: 204 },
  'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'gestao-expedicoes', name: 'Gestão de Expedições' }] },
  'GET /workspaces/space/tasks': { status: 200, body: list },
  'GET /workspaces/space/members': { status: 200, body: [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server' }] },
  'GET /workspaces/space/assignment-candidates': { status: 200, body: [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server' }] },
  'GET /workspaces/space/signatures': { status: 200, body: [] },
  'GET /workspaces/space/notifications': { status: 200, body: { items: [], unread: 0 } },
  'GET /workspaces/space/task-catalog': { status: 200, body: { workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'done', name: 'Encerrada', terminal: true }] }, taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }] } },
  'GET /workspaces/space/task-models': { status: 200, body: [] },
  'GET /workspaces/space/sectors': { status: 200, body: [{ id: 's-cartorio', name: 'Cartório' }, { id: 's-gabinete', name: 'Gabinete' }].map((sector) => ({ ...sector, headTitle: null, status: 'active', responsible: null, deputy: null, queue: [], inUse: 0, health: 'complete' })) },
  'GET /workspaces/space/expedition-template-drafts': { status: 200, body: [] },
  'GET /workspaces/space/document-types': { status: 200, body: [{ id: 'type-oficio', name: 'Ofício' }] },
  'GET /workspaces/space/document-numbers': { status: 200, body: { types: [{ id: 'type-oficio', name: 'Ofício' }], typeId: 'type-oficio', year: 2026, years: [2026],
    counters: [{ sectorId: 's-cartorio', sector: 'Cartório', last: 48, editable: false }, { sectorId: 's-gabinete', sector: 'Gabinete', last: 0, editable: true }],
    numbers: [
      { number: 48, sector: 'Cartório', cnj: '0000001-59.2026.8.05.0001', expeditionId: 'exp-1', issuedBy: 'Servidora Sintética', issuedAt: '2026-12-22T15:00:00.000Z', status: 'issued' },
      { number: 47, sector: 'Cartório', cnj: null, expeditionId: null, issuedBy: 'Servidora Sintética', issuedAt: '2026-12-21T15:00:00.000Z', status: 'cancelled' },
    ] } },
  'GET /control-lists': { status: 200, body: { lists: [{ id: 'l1', name: 'Monitoramento eletrônico', description: null, source: 'manual', reviewDays: 90, alertDays: 15, fields: [], closeReasons: ['Revogação'], archived: false, counts: { active: 1, overdue: 1, upcoming: 0 } }] } },
  'GET /control-lists/l1/records': { status: 200, body: { list: { id: 'l1', name: 'Monitoramento eletrônico', description: null, source: 'manual', reviewDays: 90, alertDays: 15, fields: [], closeReasons: ['Revogação'], archived: false, counts: { active: 1, overdue: 1, upcoming: 0 } },
    total: 1, page: 1, pageSize: 50, today: '2026-12-26', items: [{ id: 'r1', cnj: '0000001-59.2026.8.05.0001', personId: 'pe1', personName: 'Fulano Fictício', baseOn: '2026-09-01', nextReviewOn: '2026-11-30', reason: 'Decisão fictícia', values: {}, closedOn: null, closeReason: null }] } },
  'GET /sector-move-acts': { status: 200, body: { sectors: [], entrySectorId: null,
    acts: ['Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade'].map((act) => ({ act, enabled: true, sectorId: null, sectorArchived: false, templateId: null, movements: [], uses: 0 })) } },
  'GET /me/view-preferences/tasks': { status: 200, body: preferences },
  'PUT /me/view-preferences/tasks': { status: 204 },
};

/**
 * A Central e o Painel geral leem todos os espaços da unidade em `/workspaces/all/...` (REI-830). A unidade sintética
 * destas respostas tem um espaço só ('space'), e com um espaço só o agregado é esse espaço: sem resposta própria para
 * `all`, vale a do espaço. Os testes com mais de um espaço respondem `all` explicitamente.
 */
function unitWideFallback(key: string): string {
  return key.replace(/^GET \/workspaces\/all\/(tasks|central\/history|central\/deadlines|notifications|signatures)$/, 'GET /workspaces/space/$1');
}

/** A lista do Acervo responde uma página com o total (REI-924); quem só simula os processos recebe a página única. */
function withPage(key: string, body: unknown): unknown {
  const listed = key === 'GET /processes' ? (body as { processes?: unknown } | undefined)?.processes : undefined;
  return Array.isArray(listed) ? { total: listed.length, page: 1, pageSize: 50, ...(body as object) } : body;
}

/** A previsão de conclusão do servidor, para um relógio fixo: `days` dias corridos depois de `start`, sem feriado no caminho. */
export const forecastFrom = (start: string) => (url: URL): Reply => ({
  status: 200, body: { dueAt: new Date(Date.parse(start) + Number(url.searchParams.get('days')) * 86_400_000).toISOString() },
});

export async function mockApi(page: Page, replies: Replies, menuEntry = false): Promise<Call[]> {
  const calls: Call[] = [];
  // O menu já entrou nesta sessão: os testes medem o painel parado. A entrada tem o teste dela (menu-entrada.spec.ts).
  if (!menuEntry) await page.addInitScript(() => { try { sessionStorage.setItem('law-nav-entered', '1'); } catch { /* quadro sem armazenamento */ } });
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname}`;
    const sent: unknown = request.postData() ? request.postDataJSON() : undefined;
    calls.push({ key, query: url.search, csrf: request.headers()['x-csrf-token'], body: sent });
    const entry = replies[key] ?? replies[unitWideFallback(key)] ?? { status: 404, body: { error: 'not_found' } };
    const reply = typeof entry === 'function' ? entry(url, sent) : entry;
    await reply.hold;
    await route.fulfill({ status: reply.status, headers: cors, contentType: 'application/json', body: reply.body === undefined ? '' : JSON.stringify(withPage(key, reply.body)) });
  });
  return calls;
}

export async function mockLogin(page: Page): Promise<void> {
  await page.route('**/auth/login', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<h1>Login sintético</h1>' }));
}

/** Fills the document step of the new expedition panel and advances to the tasks step. */
export async function completeDocumentStep(panel: import('@playwright/test').Locator): Promise<void> {
  await panel.getByRole('button', { name: 'Avançar: diligências' }).click();
}
