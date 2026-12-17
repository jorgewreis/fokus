import type { LawProcessPreview } from '@fokus/contracts';

/**
 * Estados da prévia DataJud no cadastro (REI-859 / protótipo REI-657):
 * consultando (esqueleto), preenchido (selo) e sem resultado (ausência ≠ inexistência).
 */
export type PreviewOutcome =
  | { kind: 'idle' }
  | { kind: 'consulting' }
  | { kind: 'filled'; source: 'datajud' }
  | { kind: 'empty' }
  | { kind: 'blocked' };

export const PREVIEW_CONSULTING_LABEL = 'Consultando o DataJud…';
export const PREVIEW_FILLED_SEAL = 'Preenchido pelo DataJud';
export const PREVIEW_EMPTY_NOTE =
  'O DataJud não respondeu para este número agora. Isso não significa que o processo não exista. Informe classe e assuntos pelo número da tabela do CNJ.';
export const PREVIEW_BLOCKED_NOTE =
  'A prévia do DataJud também não é pedida neste grau. Informe classe e assuntos pelo número da tabela do CNJ.';

type PreviewInput =
  | { status: 'idle' | 'loading' | 'failed' }
  | { status: 'ready'; data: LawProcessPreview };

/** Deriva o desfecho visível a partir da consulta e do grau de sigilo. */
export function previewOutcome(preview: PreviewInput, allowsPreview: boolean): PreviewOutcome {
  if (!allowsPreview) return { kind: 'blocked' };
  if (preview.status === 'idle') return { kind: 'idle' };
  if (preview.status === 'loading') return { kind: 'consulting' };
  if (preview.status === 'failed') return { kind: 'empty' };
  if (preview.status === 'ready' && preview.data.found) return { kind: 'filled', source: 'datajud' };
  return { kind: 'empty' };
}
