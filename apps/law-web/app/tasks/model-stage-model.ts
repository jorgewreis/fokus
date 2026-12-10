import type { LawTaskModelStageState } from '@fokus/contracts';

/** Linha da linha do tempo das etapas do modelo de tarefa na tela da tarefa (REI-662). */
export type ModelStageRow = {
  position: number;
  name: string;
  status: 'done' | 'current' | 'next';
  detail: string;
  notice: string;
  nature: LawTaskModelStageState['stages'][number]['nature'];
  requiresProof: boolean;
};

const NOTICE: Record<LawTaskModelStageState['stages'][number]['notify'], string> = {
  assignee: 'avisa o responsável', lead: 'avisa a chefia', both: 'avisa o responsável e a chefia', nobody: 'sem aviso',
};

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit' });
const days = (value: number) => `${value} ${value === 1 ? 'dia' : 'dias'}`;
const DAY_MS = 86_400_000;

export function modelStageRows(state: LawTaskModelStageState, now: Date): ModelStageRow[] {
  return state.stages.map((stage): ModelStageRow => {
    if (stage.position < state.current) return { position: stage.position, name: stage.name, status: 'done', detail: `${days(stage.maximumDays)} · concluída`, notice: NOTICE[stage.notify], nature: stage.nature, requiresProof: stage.requiresProof };
    if (stage.position > state.current) return { position: stage.position, name: stage.name, status: 'next', detail: days(stage.maximumDays), notice: NOTICE[stage.notify], nature: stage.nature, requiresProof: stage.requiresProof };
    const due = new Date(state.dueAt);
    const verb = due.getTime() < now.getTime() ? 'venceu' : 'vence';
    return { position: stage.position, name: stage.name, status: 'current',
      detail: `${days(stage.maximumDays)} · entrou em ${day.format(new Date(state.enteredAt))} · ${verb} em ${day.format(due)}`, notice: NOTICE[stage.notify], nature: stage.nature, requiresProof: stage.requiresProof };
  });
}

/** Aviso de atraso da etapa atual: quantos dias passaram do tempo máximo, ou null quando está no prazo. */
export function modelStageDelay(state: LawTaskModelStageState, now: Date): string | null {
  if (!state.overdue) return null;
  const current = state.stages.find((stage) => stage.position === state.current);
  const late = Math.max(1, Math.floor((now.getTime() - new Date(state.dueAt).getTime()) / DAY_MS));
  return `${current?.name ?? 'A etapa'} passou ${days(late)} do máximo`;
}

/** Destinos da etapa atual. Sem destinos gravados (resposta antiga), vale o fluxo linear: voltar uma etapa e avançar uma. */
const allowedOf = (state: LawTaskModelStageState): readonly number[] => {
  const current = state.stages.find((stage) => stage.position === state.current);
  if (current?.transitions) return current.transitions;
  const last = state.stages[state.stages.length - 1]?.position ?? state.current;
  return [...(state.current > (state.stages[0]?.position ?? 1) ? [state.current - 1] : []), state.current < last ? state.current + 1 : 0];
};

/** Destino de Avançar: o menor destino permitido acima da etapa atual. Concluída (0) não conta, porque se conclui pela tarefa. */
export const nextStage = (state: LawTaskModelStageState): number | null =>
  allowedOf(state).filter((target) => target > state.current).sort((a, b) => a - b)[0] ?? null;

/** Destino de Voltar: o maior destino permitido abaixo da etapa atual. */
export const previousStage = (state: LawTaskModelStageState): number | null =>
  allowedOf(state).filter((target) => target >= 1 && target < state.current).sort((a, b) => b - a)[0] ?? null;

/** Outros destinos permitidos além de Avançar e Voltar, com o nome da etapa, para o fluxo que pula etapas. */
export function otherStages(state: LawTaskModelStageState): { position: number; name: string }[] {
  const skip = new Set([nextStage(state), previousStage(state), 0]);
  return allowedOf(state).filter((target) => !skip.has(target))
    .flatMap((target) => state.stages.filter((stage) => stage.position === target).map((stage) => ({ position: stage.position, name: stage.name })));
}

export const canGoBack = (state: LawTaskModelStageState): boolean => previousStage(state) !== null;
export const canGoForward = (state: LawTaskModelStageState): boolean => nextStage(state) !== null;

export const NATURE_LABEL = { common: '', signature: 'Assinatura', dispatch: 'Envio' } as const;
export const PROOF_LABEL = { common: '', signature: 'exige anexo assinado', dispatch: 'exige comprovante de envio' } as const;
