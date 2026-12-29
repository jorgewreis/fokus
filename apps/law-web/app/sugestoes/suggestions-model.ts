import type { LawBetaPeriod, LawBetaRating, LawSuggestion, LawSuggestionStatus } from '@fokus/contracts';
import { LawApiError } from '../../lib/law-api';

export const SUGGESTIONS_PATH = '/sugestoes';

/** As abas e o parâmetro `ver` do endereço, usado também pelos avisos do sino. */
export const VIEWS = { todas: 'Todas', minhas: 'Minhas', novidades: 'Novidades' } as const;
export type View = keyof typeof VIEWS;
export const viewFrom = (value: string | null): View => (value === 'minhas' || value === 'novidades' ? value : 'todas');

/** O andamento, na ordem. Rejeitada e repetida ficam fora: encerram sem percorrê-lo. */
export const STEPS = ['recebida', 'em_analise', 'planejada', 'em_desenvolvimento', 'concluida'] as const satisfies readonly LawSuggestionStatus[];
export const stepOf = (status: LawSuggestionStatus): number => (STEPS as readonly string[]).indexOf(status) + 1;
export const statusTone = (status: LawSuggestionStatus): 'ok' | 'err' | 'info' | 'warn' | 'done' =>
  ({ recebida: 'warn', em_analise: 'info', planejada: 'info', em_desenvolvimento: 'info', concluida: 'ok', rejeitada: 'err', repetida: 'done' } as const)[status];
export const isClosed = (status: LawSuggestionStatus): boolean => ['concluida', 'rejeitada', 'repetida'].includes(status);

export const RATINGS: Readonly<Record<LawBetaRating, string>> = { ajudando: 'Está ajudando', pode_melhorar: 'Pode melhorar', atrapalhando: 'Está atrapalhando' };

/** "90 dias restantes", "1 dia restante" ou "termina hoje". */
export const betaLeft = ({ daysLeft }: Pick<LawBetaPeriod, 'daysLeft'>): string => (daysLeft <= 0 ? 'termina hoje' : `${daysLeft} ${daysLeft === 1 ? 'dia restante' : 'dias restantes'}`);

export function votesText({ votes, status }: Pick<LawSuggestion, 'votes' | 'status'>): string {
  const [one, many] = isClosed(status) ? ['pediu', 'pediram'] : ['precisa', 'precisam'];
  return votes === 1 ? `1 pessoa ${one}` : `${votes} pessoas ${many}`;
}

export type Filters = { view: View; kind: string; status: string; search: string; page: number };
export function listPath({ view, kind, status, search, page }: Filters): string {
  const params = new URLSearchParams({ view });
  if (kind) params.set('kind', kind);
  // Novidades já são as concluídas.
  if (status && view !== 'novidades') params.set('status', status);
  if (search.trim()) params.set('search', search.trim());
  if (page > 1) params.set('page', String(page));
  return `/suggestions?${params}`;
}

const SCREEN_KEY = 'fokus-law.last-screen';
/** A tela em que a pessoa estava ao abrir Sugestões, para acompanhar o problema informado. Identificadores e números saem dela. */
export function screenOf(pathname: string): string {
  return pathname.split('/').map((part) => (/\d{3}|^[0-9a-f-]{20,}$/i.test(part) ? '…' : part)).join('/').slice(0, 200) || '/';
}
export function rememberScreen(pathname: string): void {
  if (pathname === SUGGESTIONS_PATH) return;
  try { window.sessionStorage.setItem(SCREEN_KEY, screenOf(pathname)); } catch { /* sem armazenamento: o problema vai sem a tela */ }
}
export function lastScreen(): string | null {
  try { return window.sessionStorage.getItem(SCREEN_KEY); } catch { return null; }
}

/** O que dizer quando o envio falha. O texto digitado continua na tela. */
export function failureText(error: unknown): string {
  if (error instanceof LawApiError) {
    if (error.code === 'sensitive_text') return `O texto traz ${error.detail}. Retire-o antes de enviar.`;
    if (error.code === 'cloud_refused' && error.detail) return error.detail;
    if (error.status === 403) return 'Esta sessão não pode enviar sugestões.';
    if (error.code === 'invitations_unavailable') return 'As sugestões ainda não estão ligadas nesta instalação.';
  }
  return 'O Fokus Cloud não respondeu. Seu texto continua aqui: tente de novo em instantes.';
}
