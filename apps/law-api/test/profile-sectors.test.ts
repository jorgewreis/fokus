import { describe, expect, it } from 'vitest';
import { sectorsBlockingProfileChange } from '../src/profile-sectors.js';

describe('troca de perfil e setores (REI-738)', () => {
  it('recusa virar servidor ou administrador atuando em mais de um setor', () => {
    expect(sectorsBlockingProfileChange(['server'], ['Cartório', 'Gabinete'])).toEqual(['Cartório', 'Gabinete']);
    expect(sectorsBlockingProfileChange(['administrator'], ['Cartório', 'Gabinete'])).toEqual(['Cartório', 'Gabinete']);
  });

  it('aceita quando a pessoa atua em um setor só ou em nenhum', () => {
    expect(sectorsBlockingProfileChange(['server'], ['Cartório'])).toEqual([]);
    expect(sectorsBlockingProfileChange(['server'], [])).toEqual([]);
  });

  it('chefia e magistrado seguem livres para vários setores', () => {
    expect(sectorsBlockingProfileChange(['lead'], ['Cartório', 'Gabinete'])).toEqual([]);
    expect(sectorsBlockingProfileChange(['judge'], ['Cartório', 'Gabinete'])).toEqual([]);
  });

  it('um perfil isento entre vários mantém a isenção', () => {
    expect(sectorsBlockingProfileChange(['server', 'lead'], ['Cartório', 'Gabinete'])).toEqual([]);
  });
});
