import type { LawSectorMoveAct } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { blankAct, draftOfAct, withAct, withoutAct, withSuggestion } from './act-catalog';

const act = (name: string, more: Partial<LawSectorMoveAct> = {}): LawSectorMoveAct => ({
  act: name, enabled: true, sectorId: null, sectorArchived: false, templateId: null, movements: [], uses: 0, ...more,
});
const acts = [act('Despacho', { sectorId: 's1', templateId: 't1', movements: [{ code: 11009, name: 'Despacho' }] }), act('Petição'), act('Sentença', { enabled: false, sectorId: 's1' })];

describe('cadastro de atos', () => {
  it('manda a lista inteira: o ato alterado com os campos novos e os outros como estavam', () => {
    expect(withAct(acts, 'Petição', { act: '  Petição   intermediária ', sectorId: 's2', templateId: '', movements: [{ code: 85, name: 'Petição' }] })).toEqual([
      { act: 'Despacho', enabled: true, sectorId: 's1', templateId: 't1', movements: [11009] },
      { act: 'Petição intermediária', enabled: true, sectorId: 's2', templateId: null, movements: [85] },
      { act: 'Sentença', enabled: false, sectorId: 's1', templateId: null, movements: [] },
    ]);
  });
  it('põe o ato novo no fim, sem setor nem modelo quando nada foi escolhido', () => {
    expect(withAct(acts, null, { ...blankAct, act: 'Alvará' }).at(-1)).toEqual({ act: 'Alvará', enabled: true, sectorId: null, templateId: null, movements: [] });
  });
  it('mostra o ato desligado como o que não move, e retira só o pedido', () => {
    expect(draftOfAct(acts[2]!).sectorId).toBe('');
    expect(withoutAct(acts, 'Petição').map((item) => item.act)).toEqual(['Despacho', 'Sentença']);
  });
  it('troca a sugestão do modelo sem religar o ato nem perder o setor dele', () => {
    const saved = withSuggestion(acts, 't2', 'Despacho', 'Sentença');
    expect(saved[0]).toMatchObject({ act: 'Despacho', enabled: true, sectorId: 's1', templateId: null });
    expect(saved[2]).toEqual({ act: 'Sentença', enabled: false, sectorId: 's1', templateId: 't2', movements: [] });
    expect(withSuggestion(acts, 't1', 'Despacho', '')[0]).toMatchObject({ templateId: null, sectorId: 's1' });
  });
});
