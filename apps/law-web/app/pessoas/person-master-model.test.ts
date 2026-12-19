import { describe, expect, it } from 'vitest';
import { draftOf, toRegistration } from './person-form-model';
import { canSetConfidentiality, duplicateReasonsText, mergeMovedText, mergeReasonProblem, provenanceText } from './person-master-model';

const masked = {
  id: 'p1', unitId: 'u', nature: 'natural', fullName: 'Ana Sintética', tradeName: null, birthDate: null, birthplace: null, parentId: null, parent: null,
  confidentialityLevel: 0, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  documents: [{ type: 'cpf', number: '***.***.*47-25', issuer: null, masked: true }],
  addresses: [], whatsapps: [], companies: [], members: [],
  phones: [{ number: '73999990000', label: null, category: 'mobile', primary: true,
    provenance: { source: 'police', informedBy: 'DT Ilhéus', informedAt: '2026-12-10', verifiedAt: '2026-12-12T13:00:00.000Z' } }],
  emails: [{ address: 'ana@exemplo.test' }],
} as never;

describe('ficha da pessoa mestre (REI-842)', () => {
  it('o documento mascarado volta à API como chegou, sem conferir dígitos; a procedência também volta', () => {
    const draft = draftOf(masked);
    expect(draft.documents).toEqual([{ type: 'cpf', number: '***.***.*47-25', issuer: '', masked: true }]);
    const { body, problems } = toRegistration(draft, '2026-12-16', false);
    expect(problems).toEqual({});
    expect(body.documents).toEqual([{ type: 'cpf', number: '***.***.*47-25', issuer: null, masked: true }]);
    expect(body.phones?.[0]).toMatchObject({ provenance: { source: 'police', informedBy: 'DT Ilhéus', informedAt: '2026-12-10' } });
    expect(body.phones?.[0]?.provenance).not.toHaveProperty('verifiedAt');
    expect(body.emails).toEqual([{ address: 'ana@exemplo.test' }]);
    expect(body.confidentialityLevel).toBe(0);
  });

  it('cobra a origem quando há quem informou e recusa data futura', () => {
    const draft = draftOf(masked);
    const noSource = toRegistration({ ...draft, emails: [{ address: 'b@exemplo.test', source: '', informedBy: 'Fulano', informedAt: '', verifiedAt: null }] }, '2026-12-16', false);
    expect(noSource.problems['emails.0']).toBe('Escolha a procedência do contato.');
    const future = toRegistration({ ...draft, emails: [{ address: 'b@exemplo.test', source: 'person', informedBy: '', informedAt: '2026-12-20', verifiedAt: null }] }, '2026-12-16', false);
    expect(future.problems['emails.0']).toBe('A data em que foi informado não pode ser futura.');
    // No cadastro, o sigilo zero não vai.
    expect(toRegistration({ ...draftOf(null), fullName: 'Nova' }, '2026-12-16').body).not.toHaveProperty('confidentialityLevel');
  });

  it('textos da procedência, das duplicatas, da unificação e quem marca o sigilo', () => {
    expect(provenanceText(draftOf(masked).phones[0]!)).toBe('Polícia ou inquérito · informado por DT Ilhéus em 10/12/2026 · conferido em 12/12/2026');
    expect(provenanceText({ source: '' })).toBeNull();
    expect(duplicateReasonsText(['same_name', 'document_hint'])).toContain(';');
    expect(mergeMovedText({ phones: 2, processes: 1, emails: 0 })).toBe('2 telefones, 1 processo');
    expect(mergeMovedText({})).toBe('nada além do que já havia');
    expect(mergeReasonProblem('abc')).not.toBeNull();
    expect(mergeReasonProblem('Mesmo RG nos autos')).toBeNull();
    expect([canSetConfidentiality('judge'), canSetConfidentiality('lead'), canSetConfidentiality('administrator'), canSetConfidentiality('server')])
      .toEqual([true, true, false, false]);
  });
});
