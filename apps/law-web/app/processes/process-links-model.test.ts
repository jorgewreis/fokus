import type { LawProcessImportPreview, LawProcessLinkItem, LawProcessSeveranceView } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { LawApiError } from '../../lib/law-api';
import { custodyLine, importCurrent, importDraft, importInput, linkFailure, linkNote, severanceCurrent, severanceDraft, severanceInput, severanceProblem, toggled } from './process-links-model';

const item = (more: Partial<LawProcessLinkItem>): LawProcessLinkItem => ({ linkId: 'l', relation: 'origin', cnj: '1', className: 'Inquérito Policial', situation: null, people: [], reason: null, since: null, ...more });
const person = (personId: string, more: object = {}) => ({ personId, fullName: personId, from: 'Investigado', to: 'Réu', linked: false, refusal: null, custody: null, lists: [], charges: [], ...more });
const preview = (more: Partial<LawProcessImportPreview> = {}): LawProcessImportPreview => ({ cnj: '1', className: null, situation: null, kind: 'succession', kinds: ['succession'], subjects: ['Furto'], priorities: [], secrecy: 2,
  people: [person('ana', { charges: [{ id: 'c1', title: 'Furto', reference: '', factOn: null }] }), person('bia', { refusal: 'underage' }), person('caio', { charges: [{ id: 'c2', title: 'Roubo', reference: '', factOn: null }] })], ...more } as LawProcessImportPreview);

describe('processos ligados na tela', () => {
  it('diz quem ficou na origem e quem saiu no desmembramento', () => {
    expect(linkNote(item({ people: ['Ana'] }))).toBe('Ana ficou neste processo');
    expect(linkNote(item({ people: ['Ana', 'Bia'] }))).toBe('Ana e Bia ficaram neste processo');
    expect([linkNote(item({})), linkNote(item({ relation: 'result', people: ['Ana'] })), linkNote(item({ relation: 'support' }))]).toEqual([null, null, null]);
    expect(linkNote(item({ relation: 'severed', people: ['Caio'], reason: 'absent' }))).toBe('Desmembrado: Caio');
    expect([linkNote(item({ relation: 'sibling' })), linkNote(item({ relation: 'sibling', reason: 'detained', people: ['Ana'] }))]).toEqual(['Outra ação da mesma origem', 'Outro desmembrado: Ana']);
    expect(custodyLine({ type: 'preventive', startedOn: '2026-07-19' })).toMatch(/preventiva, desde 19\/07\/2026$/);
  });
  it('tudo o que pode vir começa marcado, e o crime de quem fica não vem', () => {
    const draft = importDraft(preview());
    expect([[...draft.people], [...draft.charges], draft.archive, draft.subjects, draft.priorities, draft.secrecy]).toEqual([['ana', 'caio'], ['c1', 'c2'], true, true, false, true]);
    expect(importInput({ ...draft, people: toggled(draft.people, 'caio', false) }, preview())).toMatchObject({ people: ['ana'], charges: ['c1'] });
    expect(importDraft(preview({ kind: 'support' })).archive).toBe(false);
    // Na mesma fase, foi a unidade que disse qual veio antes: arquivar fica para ela marcar.
    expect(importDraft(preview({ kinds: ['support', 'succession'] }))).toMatchObject({ kind: 'succession', archive: false });
    // Se o sigilo da origem subiu no meio, a opção volta marcada.
    const open = { ...draft, secrecy: false };
    expect([importCurrent(open, preview()).secrecy, importCurrent(open, preview({ secrecy: 3 })).secrecy, importCurrent(open, preview({ secrecy: null })).shownSecrecy]).toEqual([false, true, null]);
    // Relida a origem, quem saiu dela não segue no pedido.
    expect(importInput(draft, preview({ people: [person('ana') as never] }))).toMatchObject({ people: ['ana'], charges: [] });
  });
  it('o desmembramento pede réu dos dois lados e data para quem fica suspenso', () => {
    const view: LawProcessSeveranceView = { today: '2026-12-31', lists: [], defendants: ['ana', 'caio'].map((personId) => ({ personId, fullName: personId, custody: null, lists: [], charges: 0, refusal: null })),
      others: [{ personId: 'vera', fullName: 'vera', role: 'Vítima', suggested: true, refusal: null }, { personId: 'lia', fullName: 'lia', role: 'Advogado', suggested: false, refusal: null }] };
    const draft = { ...severanceDraft(view), cnj: ' 123 ' };
    expect([...draft.others]).toEqual(['vera']);
    expect(severanceProblem(draft, view)).toBe('Escolha quem vai para o novo processo.');
    expect(severanceProblem({ ...draft, leaving: new Set(['ana', 'caio']) }, view)).toBe('Deixe ao menos um réu neste processo.');
    const ready = { ...draft, leaving: new Set(['caio']), suspended: { caio: { startedOn: '2026-12-01', list: true } } };
    expect(severanceProblem({ ...ready, suspended: { caio: { startedOn: '', list: true } } }, view)).toContain('data da suspensão');
    expect(severanceProblem({ ...ready, reason: 'detained', suspended: { caio: { startedOn: '', list: true } } }, view)).toBeNull();
    expect(severanceProblem(ready, view)).toBeNull();
    expect(severanceInput(ready, 'lista')).toEqual({ cnj: '123', reason: 'absent', defendants: ['caio'], others: ['vera'], suspended: [{ personId: 'caio', startedOn: '2026-12-01', listId: 'lista' }] });
    expect(severanceCurrent(ready, { ...view, defendants: view.defendants.slice(0, 1), others: [] })).toMatchObject({ leaving: new Set(), others: new Set(), suspended: {} });
    expect(severanceCurrent(ready, view)).toEqual(ready);
    expect(severanceInput({ ...ready, reason: 'detained' }, 'lista').suspended).toEqual([]);
  });
  it('explica a recusa do servidor e, sem código conhecido, diz que nada mudou', () => {
    expect(linkFailure(new LawApiError(409, 'process_link_cycle'))).toContain('círculo');
    expect(linkFailure(new Error('x'))).toBe('Não foi possível concluir. Nada foi alterado.');
  });
});
