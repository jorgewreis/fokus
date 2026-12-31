export type LawSessionView = {
  subject: string;
  userIdentifier: string;
  displayName: string | null;
  unitName: string | null;
  /** Fuso da unidade (REI-830); sem ele, o padrão de `lib/dates.ts`. */
  unitTimeZone?: string;
  authenticatedAt: number;
  /** Present only in a platform support session (ADR-0003). */
  support?: { ticket: string; expiresAt: number };
};

export type LawAuthorizationView = {
  role: 'administrator' | 'judge' | 'lead' | 'server';
  profileCode?: string;
  profileName?: string;
  /** Só vem para quem tem mais de um perfil na unidade: os perfis entre os quais a pessoa escolhe com qual atuar. */
  availableProfiles?: Array<{ profileCode: string; profileName: string | null; role: LawAuthorizationView['role'] }>;
  /** Perfil escolhido para atuar; nulo quando a pessoa atua com todos (permissões em união). */
  activeProfileCode?: string | null;
  moduleEnabled: boolean;
  permissions: string[];
  policies: Record<string, boolean>;
  substitute: boolean;
};

export type LawRoleProfileView = {
  profileCode: string;
  displayName: string;
  baseRole: LawAuthorizationView['role'];
  custom: boolean;
  permissions: string[];
};

export type LawUnitMemberView = {
  subject: string;
  userIdentifier: string;
  cpfLinked: boolean;
  displayName: string | null;
  role: LawAuthorizationView['role'];
  profileCode: string;
  profileName: string;
  /** Todos os perfis da pessoa na unidade; as permissões efetivas são a união deles. */
  profiles: Array<{ profileCode: string; profileName: string; role: LawAuthorizationView['role'] }>;
  status: 'active' | 'suspended';
  updatedAt: string;
  /** Último dia de validade da lotação (AAAA-MM-DD) e tipo de vínculo, decididos no Cloud (REI-845). */
  validUntil?: string | null;
  bondType?: string | null;
};

/** Convite ou cadastro ainda sem aceite (REI-727). Nunca traz CPF nem o e-mail inteiro. */
export type LawInvitationView = {
  invitationId: string;
  kind: 'invite' | 'register';
  displayName: string | null;
  emailMasked: string;
  roleCode: LawAuthorizationView['role'];
  invitedBySubject: string;
  createdAt: string;
  expiresAt: string;
  state: 'pending' | 'expired';
};

export type LawInvitationList = { available: boolean; items: LawInvitationView[] };

export type LawProfileAuditView = {
  occurredAt: string;
  action: string;
  resourceId: string;
  actorSubject: string;
  /** A frase em português: quem fez e o que mudou. */
  text: string;
  eventData: Record<string, unknown>;
};

export const roleNames: Record<LawAuthorizationView['role'], string> = {
  administrator: 'Administrador',
  judge: 'Magistrada',
  lead: 'Chefia',
  server: 'Servidor',
};

// Inlined by `next build`: the API address has to be set when the web app is built.
export const lawApiBaseUrl = process.env.NEXT_PUBLIC_LAW_API_BASE_URL ?? '';

export class LawApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail?: string,
    /** Pessoas de mesmo nome, no aviso person_name_duplicate (REI-705). */
    readonly matches?: ReadonlyArray<{ id: string; fullName: string }>,
    /** Campos recusados, para a mensagem dizer onde corrigir. */
    readonly fields?: readonly string[]) {
    super(`Law API respondeu ${status} (${code}).`);
    this.name = 'LawApiError';
  }
}

const LOGIN_MARK = 'law.login-redirect-at';
const LOGIN_RETRY_WINDOW_MS = 30_000;

/**
 * Sends the browser to the Cloud login. Returns false when it already did so moments ago,
 * so a session the API keeps refusing does not become a redirect loop.
 */
export function redirectToLogin(): boolean {
  // Inside the Vara shell's iframe the Cloud login (which refuses to be framed) cannot load, and
  // browsers block a top-level navigation without a click; the "Entrar" link (target=_top) handles it.
  if (isEmbedded()) return false;
  const last = Number(window.sessionStorage.getItem(LOGIN_MARK) ?? 0);
  if (Date.now() - last < LOGIN_RETRY_WINDOW_MS) return false;
  window.sessionStorage.setItem(LOGIN_MARK, String(Date.now()));
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- route handler that leaves for the Cloud
  window.location.assign('/auth/login');
  return true;
}

/** True when the page runs inside another page's frame, such as the Vara site's shell. */
export function isEmbedded(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function clearLoginRedirectMark(): void {
  window.sessionStorage.removeItem(LOGIN_MARK);
}

async function call(path: string, init: RequestInit): Promise<Response> {
  if (!lawApiBaseUrl) throw new LawApiError(0, 'api_not_configured');
  let response: Response;
  try {
    response = await fetch(`${lawApiBaseUrl}${path}`, { ...init, credentials: 'include', cache: 'no-store' });
  } catch (error) {
    // Um pedido cancelado (a tela saiu, a consulta foi trocada) não é falha de rede: quem cancelou descarta o resultado.
    if (init.signal?.aborted) throw error;
    throw new LawApiError(0, 'api_unreachable');
  }
  if (response.ok) return response;
  const body = await response.json().catch(() => null) as { error?: unknown; reason?: unknown; matches?: unknown; fields?: unknown } | null;
  throw new LawApiError(response.status, typeof body?.error === 'string' ? body.error : 'request_failed', typeof body?.reason === 'string' ? body.reason : undefined,
    Array.isArray(body?.matches) ? body.matches as Array<{ id: string; fullName: string }> : undefined,
    Array.isArray(body?.fields) ? body.fields.filter((field): field is string => typeof field === 'string') : undefined);
}

/** A 401 on any call means the session ended: go back to the login. */
async function request(path: string, init: RequestInit): Promise<Response> {
  try {
    return await call(path, init);
  } catch (error) {
    if (error instanceof LawApiError && error.status === 401) redirectToLogin();
    throw error;
  }
}

/**
 * Com `guard`, a resposta só é aceita se tiver a forma esperada (sem ele, basta ser objeto ou lista); senão vira `LawApiError` 502 `unexpected_payload`
 * em vez de quebrar mais tarde numa tela (REI-695).
 */
export async function lawGet<T>(path: string, guard?: (value: unknown) => value is T, options?: { signal?: AbortSignal }): Promise<T> {
  const response = await request(path, { method: 'GET', signal: options?.signal });
  const body: unknown = await response.json();
  // Sem guarda específico, ao menos um objeto ou lista: `null` ou texto solto quebraria quem lê campos da resposta.
  if (guard ? !guard(body) : typeof body !== 'object' || body === null) throw new LawApiError(502, 'unexpected_payload');
  return body as T;
}

/** Lê a resposta como texto, para arquivos como o CSV da auditoria. */
export async function lawGetText(path: string): Promise<string> {
  const response = await request(path, { method: 'GET' });
  return await response.text();
}

type LawWriteListener = (path: string) => void;
const writeListeners = new Set<LawWriteListener>();

/** Avisa a camada de cache de cada gravação bem-sucedida, sem que este módulo dependa dela. */
export function onLawWrite(listener: LawWriteListener): () => void {
  writeListeners.add(listener);
  return () => { writeListeners.delete(listener); };
}

export async function lawSend(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Response> {
  const { token } = await lawGet<{ token: string }>('/auth/csrf');
  const response = await request(path, {
    method,
    headers: body === undefined ? { 'x-csrf-token': token } : { 'x-csrf-token': token, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const listener of writeListeners) listener(path);
  return response;
}

/** Substituição de chefia (REI-674); `state` vem do servidor, derivado das datas e do status gravado. */
export type LawSubstituteView = {
  leadSubject: string;
  leadName: string | null;
  substituteSubject: string;
  substituteName: string | null;
  validFrom: string;
  validUntil: string | null;
  state: 'scheduled' | 'active' | 'ended' | 'revoked';
};
