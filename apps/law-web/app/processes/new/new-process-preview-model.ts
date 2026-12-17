import type { LawProcessPreview } from '@fokus/contracts';

/**
 * Estados da prévia no cadastro (REI-859 / REI-863):
 * consultando (esqueleto), preenchido com a fonte que respondeu, ou sem resultado (ausência ≠ inexistência).
 */
export type PreviewSource = NonNullable<LawProcessPreview['source']>;

export type PreviewOutcome =
  | { kind: 'idle' }
  | { kind: 'consulting' }
  | { kind: 'filled'; source: PreviewSource }
  | { kind: 'empty' }
  | { kind: 'blocked' };

export const PREVIEW_SOURCE_NAMES: Record<PreviewSource, string> = {
  datajud: 'DataJud',
  djen: 'DJEN',
};

export const PREVIEW_CONSULTING_LABEL = 'Consultando as fontes…';
export const PREVIEW_EMPTY_NOTE =
  'Nenhuma fonte respondeu para este número agora. Isso não significa que o processo não exista. Informe classe e assuntos pelo número da tabela do CNJ.';
export const PREVIEW_BLOCKED_NOTE =
  'A prévia das fontes também não é pedida neste grau. Informe classe e assuntos pelo número da tabela do CNJ.';

export function previewFilledSeal(source: PreviewSource): string {
  return `Preenchido pelo ${PREVIEW_SOURCE_NAMES[source]}`;
}

export function previewFilledFieldHelp(source: PreviewSource, field: 'class' | 'subjects'): string {
  const name = PREVIEW_SOURCE_NAMES[source];
  return field === 'class'
    ? `Preenchida pelo ${name} e bloqueada para edição.`
    : `Preenchidos pelo ${name} e bloqueados para edição.`;
}

type PreviewInput =
  | { status: 'idle' | 'loading' | 'failed' }
  | { status: 'ready'; data: LawProcessPreview };

/** Deriva o desfecho visível a partir da consulta e do grau de sigilo. */
export function previewOutcome(preview: PreviewInput, allowsPreview: boolean): PreviewOutcome {
  if (!allowsPreview) return { kind: 'blocked' };
  if (preview.status === 'idle') return { kind: 'idle' };
  if (preview.status === 'loading') return { kind: 'consulting' };
  if (preview.status === 'failed') return { kind: 'empty' };
  if (preview.status === 'ready' && preview.data.found && preview.data.source) {
    return { kind: 'filled', source: preview.data.source };
  }
  return { kind: 'empty' };
}
