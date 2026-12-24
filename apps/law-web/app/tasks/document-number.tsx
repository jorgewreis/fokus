import type { LawTaskDocument } from '@fokus/contracts';

export const documentText = (document: Omit<LawTaskDocument, 'own'>): string => `${document.type} ${document.number}${document.cancelled ? ' (cancelado)' : ''}`;

/** O número gerado, como "Ofício 48/2026". Sem número, nada aparece. */
export function DocumentNumber({ document }: { document: Omit<LawTaskDocument, 'own'> | null | undefined }) {
  return document ? <span className="task-tag">{documentText(document)}</span> : null;
}
