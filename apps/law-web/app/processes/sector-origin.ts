/** Origens da movimentação de setor no Acervo (REI-860). */
export const SECTOR_MOVE_ORIGINS = ['manual', 'model', 'datajud', 'none'] as const;
export type SectorMoveOriginFilter = (typeof SECTOR_MOVE_ORIGINS)[number];

export const sectorOriginLabels = {
  manual: 'Manual',
  model: 'Modelo',
  datajud: 'DataJud',
  none: 'Sem movimento',
} as const;

export const sectorOriginNoteLabels = {
  manual: 'movido manualmente',
  model: 'modelo',
  datajud: 'DataJud',
} as const;

export function isSectorOriginFilter(value: string | null | undefined): value is SectorMoveOriginFilter {
  return (SECTOR_MOVE_ORIGINS as readonly string[]).includes(value ?? '');
}

/** Texto da coluna “Origem do setor”. */
export function sectorOriginColumnLabel(origin: 'manual' | 'model' | 'datajud' | null | undefined): string {
  if (!origin) return sectorOriginLabels.none;
  return sectorOriginLabels[origin];
}
