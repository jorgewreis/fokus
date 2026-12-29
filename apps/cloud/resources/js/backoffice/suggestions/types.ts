import type { Page } from '../shared/pagination';

export type SuggestionStatus = 'recebida' | 'em_analise' | 'planejada' | 'em_desenvolvimento' | 'concluida' | 'rejeitada' | 'repetida';
export type SuggestionKind = 'problema' | 'melhoria' | 'funcionalidade';

export interface Suggestion {
    id: number;
    code: string;
    kind: SuggestionKind;
    module: string;
    status: SuggestionStatus;
    votes: number;
    original: { title: string; text: string };
    public_title: string | null;
    public_text: string | null;
    published: boolean;
    reply: string | null;
    tracker_url: string | null;
    merged_into: string | null;
    author: string | null;
    unit: string | null;
    company: { id: string; name: string };
    page_path: string | null;
    app_version: string | null;
    created_at: string;
    status_at: string;
    handled_by: string | null;
}

export interface SuggestionsResponse extends Page<Suggestion> { counts: Partial<Record<SuggestionStatus, number>> }

export interface Participant { id: number; company: { id: string; name: string }; starts_on: string; ends_on: string; state: 'ativo' | 'agendado' | 'encerrado' }
export interface Checkin { id: number; rating: string; comment: string | null; author: string | null; company: { id: string; name: string }; created_at: string }
export interface BetaResponse extends Page<Checkin> { participants: Participant[]; companies: { id: string; name: string }[] }
