import { LAW_CHARGE_FIELDS, type LawChargeInput } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { CHARGE_COLUMNS } from '../src/charge-records.js';
import { ChargeDataError, checkedCharge } from '../src/charges.js';
import { describeAudit } from '../src/audit-text.js';

const base: LawChargeInput = {
  provisionCode: 'cp-155', crime: null, device: null, manualMaxDays: null, factOn: '2020-03-10', termOn: null, termReason: null, attempted: false, increase: null, decrease: null, heinous: null,
  sexualViolenceAgainstWoman: false, imprescriptible: false, receivedOn: '2020-08-05', pronouncedOn: null, pronouncementConfirmedOn: null, stage: null, expectedSentenceOn: null, sentenceKind: null,
  sentenceOn: null, sentencePublishedOn: null, appealDecisionOn: null, appliedDays: null, regime: null, fineOnly: false, fineDays: null, fineNumerator: null, fineDenominator: null, finalForProsecutionOn: null, finalOn: null, closeReason: null,
};
const today = '2026-12-28';
const wrong = (change: Partial<LawChargeInput>) => { try { checkedCharge({ ...base, ...change }, today); return []; } catch (error) { return (error as ChargeDataError).fields; } };

describe('dados da imputação', () => {
  it('todo campo do contrato tem coluna', () => expect(CHARGE_COLUMNS.map(([field]) => field).sort()).toEqual([...LAW_CHARGE_FIELDS].sort()));
  it('do catálogo, descarta o texto digitado; fora dele, exige crime e dispositivo', () => {
    expect(checkedCharge({ ...base, crime: 'outro' }, today).crime).toBeNull();
    expect(wrong({ provisionCode: null })).toEqual(['crime', 'device']); expect(wrong({ provisionCode: 'nao-existe' })).toEqual(['provisionCode']);
    expect(checkedCharge({ ...base, provisionCode: null, crime: '  Crime   ambiental ', device: 'art. 54' }, today).crime).toBe('Crime ambiental');
  });
  it.each<[string, Partial<LawChargeInput>, string[]]>([
    ['denúncia antes do fato', { receivedOn: '2020-03-09' }, ['receivedOn']], ['fato no futuro', { factOn: '2026-12-29', receivedOn: null }, ['factOn']],
    ['publicação antes da sentença', { sentenceKind: 'conviction', sentenceOn: '2024-02-01', sentencePublishedOn: '2024-01-31' }, ['sentencePublishedOn']],
    ['sentença sem data', { sentenceKind: 'acquittal' }, ['sentenceOn']], ['data sem tipo', { sentenceOn: '2024-02-01' }, ['sentenceKind']],
    ['pena em absolvição', { sentenceKind: 'acquittal', sentenceOn: '2024-02-01', appliedDays: 360 }, ['appliedDays']], ['termo inicial sem motivo', { termOn: '2020-04-01' }, ['termReason']],
    ['fração abaixo de um trinta avos', { sentenceKind: 'conviction', sentenceOn: '2024-02-01', fineDays: 10, fineNumerator: 1, fineDenominator: 31 }, ['fineNumerator']],
    ['fração sem dias', { sentenceKind: 'conviction', sentenceOn: '2024-02-01', fineNumerator: 1, fineDenominator: 30 }, ['fineNumerator']],
  ])('recusa %s', (_name, change, fields) => expect(wrong(change)).toEqual(fields));
  it('aceita sentença prevista no futuro e o valor máximo do dia-multa', () => {
    expect(wrong({ expectedSentenceOn: '2027-05-01' })).toEqual([]);
    expect(wrong({ sentenceKind: 'conviction', sentenceOn: '2024-02-01', fineDays: 10, fineNumerator: 5, fineDenominator: 1 })).toEqual([]);
  });
  it('a auditoria diz o que foi feito, sem crime, data nem pena: quem a lê pode não alcançar o processo', () => {
    const data = { chargeId: 'c1', changes: { provision: { from: null, to: 'Estupro de vulnerável' }, appliedDays: { from: null, to: 1995 } } };
    expect(describeAudit('process.charge.updated', 'p1', data, { actor: 'Ana' } as never, 'process')).toEqual({ topic: 'processes', text: 'Ana alterou uma imputação de um processo.', changes: [] });
  });
  it('o acórdão que reforma a absolvição traz a pena; só multa não convive com pena de prisão', () => {
    const reversed = { sentenceKind: 'acquittal' as const, sentenceOn: '2024-02-01', appealDecisionOn: '2025-02-01' };
    expect(wrong({ ...reversed, appliedDays: 360, finalForProsecutionOn: '2025-03-01' })).toEqual([]);
    expect(wrong({ ...reversed, appealDecisionOn: '2024-01-31' })).toEqual(['appealDecisionOn']);
    expect(wrong({ ...reversed, appliedDays: 360, fineOnly: true })).toEqual(['fineOnly']); expect(wrong({ appealDecisionOn: '2025-02-01' })).toEqual(['sentenceKind']);
  });
});
