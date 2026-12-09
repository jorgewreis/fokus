import type { LawTaskModelStageState } from '@fokus/contracts';

/** Linha da linha do tempo das etapas do modelo de tarefa na tela da tarefa (REI-662). */
export type ModelStageRow = {
  position: number;
  name: string;
  status: 'done' | 'current' | 'next';
  detail: string;
  notice: string;
};

const NOTICE: Record<LawTaskModelStageState['stages'][number]['notify'], string> = {
  assignee: 'avisa o responsável', lead: 'avisa a chefia', both: 'avisa o responsável e a chefia', nobody: 'sem aviso',
};

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit' });
const days = (value: number) => `${value} ${value === 1 ? 'dia' : 'dias'}`;
const DAY_MS = 86_400_000;

export function modelStageRows(state: LawTaskModelStageState, now: Date): ModelStageRow[] {
  return state.stages.map((stage): ModelStageRow => {
    if (stage.position < state.current) return { position: stage.position, name: stage.name, status: 'done', detail: `${days(stage.maximumDays)} · concluída`, notice: NOTICE[stage.notify] };
    if (stage.position > state.current) return { position: stage.position, name: stage.name, status: 'next', detail: days(stage.maximumDays), notice: NOTICE[stage.notify] };
    const due = new Date(state.dueAt);
    const verb = due.getTime() < now.getTime() ? 'venceu' : 'vence';
    return { position: stage.position, name: stage.name, status: 'current',
      detail: `${days(stage.maximumDays)} · entrou em ${day.format(new Date(state.enteredAt))} · ${verb} em ${day.format(due)}`, notice: NOTICE[stage.notify] };
  });
}

/** Aviso de atraso da etapa atual: quantos dias passaram do tempo máximo, ou null quando está no prazo. */
export function modelStageDelay(state: LawTaskModelStageState, now: Date): string | null {
  if (!state.overdue) return null;
  const current = state.stages.find((stage) => stage.position === state.current);
  const late = Math.max(1, Math.floor((now.getTime() - new Date(state.dueAt).getTime()) / DAY_MS));
  return `${current?.name ?? 'A etapa'} passou ${days(late)} do máximo`;
}

export const canGoBack = (state: LawTaskModelStageState): boolean => state.current > (state.stages[0]?.position ?? 1);
export const canGoForward = (state: LawTaskModelStageState): boolean => state.current < (state.stages[state.stages.length - 1]?.position ?? 1);
