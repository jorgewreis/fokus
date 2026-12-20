import { describe, expect, it } from 'vitest';
import { isSectorOriginFilter, sectorOriginColumnLabel, sectorOriginLabels } from './sector-origin';

describe('origem do setor no Acervo (REI-860)', () => {
  it('reconhece o filtro da URL', () => {
    expect(isSectorOriginFilter('manual')).toBe(true);
    expect(isSectorOriginFilter('none')).toBe(true);
    expect(isSectorOriginFilter('outro')).toBe(false);
  });

  it('rótulos da coluna e do filtro', () => {
    expect(sectorOriginColumnLabel('datajud')).toBe(sectorOriginLabels.datajud);
    expect(sectorOriginColumnLabel(null)).toBe(sectorOriginLabels.none);
  });
});
