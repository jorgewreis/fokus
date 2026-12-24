/**
 * Tipos que não são tarefas: a expedição é a raiz do caso e a determinação é o marco que a agrupa (REI-566).
 * Todo outro tipo ativo do espaço — o tipo `task` do modelo inicial ou um tipo configurado pelo usuário — é uma tarefa.
 */
export const ROOT_ITEM_TYPE_CODES = ['expedition', 'determination'] as const;

export function isTaskKindCode(code: string): boolean {
  return !(ROOT_ITEM_TYPE_CODES as readonly string[]).includes(code);
}

/** Código do tipo task do modelo inicial, cuja autoatribuição (self_claim) é mantida (REI-566). */
export const INITIAL_MODEL_TASK_CODE = 'task';
