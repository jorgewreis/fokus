import type { LawDetaineeCharge } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { chargeFacts, custodyName, detainedFor } from './detainee-model';

const today = '2026-12-31';
const charge: LawDetaineeCharge = { title: 'Furto qualificado', reference: 'Código Penal, art. 155, § 4º', receivedOn: '2026-09-02', stage: 'instruction', expectedSentenceOn: '2027-03-15', sentenceKind: null, sentenceOn: null, appliedDays: null, fineOnly: false, regime: null, prescriptionOn: '2038-09-01' };

describe('cartão do réu preso', () => {
  it('conta os dias de prisão', () => {
    expect(detainedFor('2026-07-19', today)).toBe('preso há 165 dias');
    expect(detainedFor('2026-12-30', today)).toBe('preso há 1 dia');
    expect(detainedFor(today, today)).toBe('preso desde hoje');
    expect(detainedFor(null, today)).toBeNull();
  });
  it('encurta o nome da prisão', () => {
    expect((['flagrante', 'temporary', 'preventive', 'sentence', 'other'] as const).map(custodyName)).toEqual(['Flagrante', 'Temporária', 'Preventiva', 'Condenação', 'Outra prisão']);
  });
  it('mostra a fase antes da sentença e a pena depois dela', () => {
    expect(chargeFacts(charge, today)).toEqual([
      { label: 'Fase', lines: ['Denúncia recebida em 02/09/2026', 'Instrução', 'Sentença prevista para 15/03/2027'] }, { label: 'Pena', lines: ['Sem sentença'] }, { label: 'Prescrição', lines: ['limite em 01/09/2038'] }]);
    const convicted = chargeFacts({ ...charge, receivedOn: null, sentenceKind: 'conviction', sentenceOn: '2026-10-20', appliedDays: 2400, regime: 'closed', prescriptionOn: '2026-12-01' }, today);
    expect(convicted.map((fact) => fact.label)).toEqual(['Sentença', 'Pena', 'Prescrição']);
    expect(convicted[0]!.lines).toEqual(['Condenatória, de 20/10/2026']);
    expect(convicted[1]!.lines[0]).toMatch(/anos.*, regime fechado$/);
    expect(convicted[2]!.lines).toEqual(['limite passou em 01/12/2026, conferir']);
  });
});
