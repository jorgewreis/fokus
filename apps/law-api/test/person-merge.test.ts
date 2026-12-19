import { describe, expect, it } from 'vitest';
import { decodeRow, encodeRow, listItemKey, PersonMergeConflictError, personMergeErrors } from '../src/person-merge.js';

// REI-842: a foto da unificação precisa voltar ao banco com os mesmos tipos, e a chave de cada item acha o que foi acrescentado.
describe('foto da unificação (REI-842)', () => {
  it('guarda datas e binários marcados e os devolve no tipo certo', () => {
    const row = { person_id: 'p1', birth_date: new Date('1990-05-17T00:00:00.000Z'), number_ciphertext: Buffer.from([1, 2, 3]), issuer: null, position: 2, is_primary: 0 };
    const encoded = encodeRow(row);
    expect(JSON.parse(JSON.stringify(encoded))).toEqual({ person_id: 'p1', birth_date: { $date: '1990-05-17T00:00:00.000Z' },
      number_ciphertext: { $bin: 'AQID' }, issuer: null, position: 2, is_primary: 0 });
    const decoded = decodeRow(JSON.parse(JSON.stringify(encoded)));
    expect(decoded.birth_date).toEqual(row.birth_date);
    expect(Buffer.isBuffer(decoded.number_ciphertext) && decoded.number_ciphertext.equals(row.number_ciphertext)).toBe(true);
    expect(decoded).toMatchObject({ person_id: 'p1', issuer: null, position: 2 });
  });

  it('identifica o item pelo conteúdo, sem caixa nem espaços, e o documento pelo cifrado', () => {
    expect(listItemKey('law_person_emails', { email: ' Ana@Exemplo.test ' })).toBe(listItemKey('law_person_emails', { email: 'ana@exemplo.test' }));
    expect(listItemKey('law_person_phones', { phone_number: '73999990000' })).toBe('73999990000');
    const address = { street: 'Rua A', street_number: '10', city: 'Ilhéus', state: 'BA', postal_code: '45650000', complement: 'casa' };
    expect(listItemKey('law_person_addresses', address)).toBe(listItemKey('law_person_addresses', { ...address, street: 'RUA A', complement: 'outro' }));
    const cipher = Buffer.from([9, 9]);
    expect(listItemKey('law_person_documents', { number_ciphertext: cipher }))
      .toBe(listItemKey('law_person_documents', encodeRow({ number_ciphertext: cipher })));
  });

  it('cada recusa tem o seu código, para a tela explicar o que decidir', () => {
    const mapping = personMergeErrors.find(([type]) => type === PersonMergeConflictError)![1];
    expect(typeof mapping === 'function' && mapping(new PersonMergeConflictError('process_role'))).toEqual({ statusCode: 409, body: { error: 'merge_process_role' } });
  });
});
