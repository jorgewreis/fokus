import type { Label } from '../shared/format';
import type { Suggestion, SuggestionStatus } from './types';

export const KINDS: Record<Suggestion['kind'], string> = { problema: 'Problema', melhoria: 'Melhoria', funcionalidade: 'Nova funcionalidade' };
export const MODULES: Record<string, string> = { inicio: 'Início', expedicoes: 'Expedições', processos: 'Processos', pessoas: 'Pessoas', sistema: 'Gestão do Sistema', novo: 'Módulo novo', geral: 'O sistema todo' };
export const STATUSES: Record<SuggestionStatus, Label> = {
    recebida: ['Recebida', 'warning'], em_analise: ['Em análise', 'info'], planejada: ['Planejada', 'info'], em_desenvolvimento: ['Em desenvolvimento', 'info'],
    concluida: ['Concluída', 'success'], rejeitada: ['Rejeitada', 'danger'], repetida: ['Repetida', 'secondary'],
};
/** As que a equipe escolhe; "Repetida" só vem da união com outra. */
export const CHOICES = ['recebida', 'em_analise', 'planejada', 'em_desenvolvimento', 'concluida', 'rejeitada'] as const satisfies readonly SuggestionStatus[];
export const RATINGS: Record<string, Label> = { ajudando: ['Está ajudando', 'success'], pode_melhorar: ['Pode melhorar', 'warning'], atrapalhando: ['Está atrapalhando', 'danger'] };
