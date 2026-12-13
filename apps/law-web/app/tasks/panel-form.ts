/** Helpers compartilhados pelos painéis de criação (tarefa avulsa e expedição). */
import type { AskConfirm } from '../confirm-dialog';

export const DISCARD_EDITS_MESSAGE = 'Há edições não salvas. Deseja descartá-las e fechar?';

/** Mensagens de erro na ordem em que as chaves aparecem no objeto. */
export function listedErrors(errors: Record<string, string | undefined>): string[] {
  return Object.values(errors).filter((message): message is string => Boolean(message));
}

/** Foca o primeiro campo inválido do painel; se não houver, o resumo. */
export function focusFirstInvalid(root: ParentNode | null, fallback?: HTMLElement | null): void {
  window.requestAnimationFrame(() => {
    const first = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (first ?? fallback)?.focus();
  });
}

/** Protege o fechamento quando há edição em andamento: pergunta pelo ConfirmDialog (Etapa 4e). Resolve true para fechar. */
export function confirmDiscardEdits(dirty: boolean, ask: AskConfirm): Promise<boolean> {
  if (!dirty) return Promise.resolve(true);
  return ask({ title: 'Descartar edições?', message: DISCARD_EDITS_MESSAGE, confirmLabel: 'Descartar', cancelLabel: 'Continuar editando', tone: 'danger' });
}
