import type { LawCompetenceImpact, LawUnitCompetence } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { competenceState, impactLines } from './competences-model';

const item = (more: Partial<LawUnitCompetence>): LawUnitCompetence => ({ code: 'criminal', label: 'Vara Criminal', stage: 'available', status: 'active', since: '2026-12-29T21:00:00.000Z', ...more });
const impact = (more: Partial<LawCompetenceImpact>): LawCompetenceImpact => ({ code: 'criminal', action: 'remove', prescription: 'none', chargedProcesses: 0, lists: [], offeredLists: [], suggestedTemplates: [], ...more });

describe('competências da unidade na tela', () => {
  it('diz a situação de cada uma', () => {
    expect(competenceState(item({}))).toBe('Em uso desde 29/12/2026');
    expect(competenceState(item({ status: 'removed' }))).toBe('Removida em 29/12/2026');
    expect(competenceState(item({ status: 'never', since: null }))).toBe('Não importada');
    expect(competenceState(item({ status: 'never', since: null, stage: 'soon' }))).toBe('Em preparação');
  });

  it('a remoção conta o que continua, no singular, no plural e sem número para quem não lê todos os graus', () => {
    const first = (total: number | null) => impactLines(impact({ prescription: 'kept', chargedProcesses: total }))[0];
    expect(first(1)).toMatch(/^O único processo com imputação registrada continua acompanhado, com/);
    expect(first(1240)).toMatch(/^Os 1\.240 processos com imputação registrada continuam acompanhados, com/);
    expect(first(null)).toMatch(/^Processo que já tem imputação registrada continua acompanhado, com/);
    const lines = impactLines(impact({ lists: ['Bens', 'Réus presos'], offeredLists: ['Réus presos'] }));
    expect(lines[0]).toContain('deixam de aparecer');
    expect(lines[2]).toContain('continuam em uso, com registros e revisões: Bens e Réus presos');
    expect(lines.at(-1)).toContain('Documentos, expedições, numeração e histórico ficam como estão');
  });

  it('a importação diz o que passa a valer', () => {
    expect(impactLines(impact({ action: 'import', prescription: 'offered', offeredLists: ['Réus presos'] }))).toEqual([
      'A aba Imputações e o controle de prescrição passam a valer para todos os processos.', 'Modelos de lista que passam a ser oferecidos: Réus presos.', 'Nada do que a unidade já tem é alterado.',
    ]);
    // A segunda competência criminal não anuncia como novidade a prescrição que a unidade já tinha.
    expect(impactLines(impact({ action: 'import', prescription: 'offered', suggestedTemplates: ['Um', 'Dois'] }), false, true)).toEqual([
      'Modelos de expedição sugeridos, em Modelos: Um e Dois. Cada um só vale depois de conferido e publicado.', 'Nada do que a unidade já tem é alterado.',
    ]);
    expect(impactLines(impact({ action: 'import', suggestedTemplates: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] }))[0]).toContain('em Modelos: A, B, C, D, E e mais 2. Cada um');
    expect(impactLines(impact({ suggestedTemplates: ['Um'] })).join(' ')).toContain('Os modelos já publicados continuam em uso');
  });
});
