import { describe, expect, it } from 'vitest';
import { SectorInvalidError, sectorHealth, validateSector } from '../src/sectors.js';

const person = (subject: string, active = true) => ({ subject, displayName: subject, active });
const base = { name: 'Cartório', headTitle: 'Diretor de Secretaria' as string | null, responsibleSubject: 'ana', deputySubject: 'bruno', queue: ['ana', 'bruno'] };

describe('setores', () => {
  it('aceita um setor completo e um sem pessoas', () => {
    expect(() => validateSector(base)).not.toThrow();
    expect(() => validateSector({ name: 'Secretaria', headTitle: null, responsibleSubject: null, deputySubject: null, queue: [] })).not.toThrow();
  });
  it.each([
    [{ name: '' }], [{ name: ' Cartório' }], [{ headTitle: '' }], [{ deputySubject: 'ana' }], [{ queue: ['ana', 'ana'] }], [{ queue: [''] }],
  ])('recusa %j', (change) => {
    expect(() => validateSector({ ...base, ...change })).toThrow(SectorInvalidError);
  });
  it('destaca o setor sem responsável ativo nem suplente ativo', () => {
    expect(sectorHealth(person('ana'), person('bruno'))).toBe('complete');
    expect(sectorHealth(person('ana'), null)).toBe('no_deputy');
    expect(sectorHealth(person('ana', false), person('bruno'))).toBe('no_deputy');
    expect(sectorHealth(null, null)).toBe('no_responsible');
    expect(sectorHealth(person('ana', false), person('bruno', false))).toBe('no_responsible');
  });
});
