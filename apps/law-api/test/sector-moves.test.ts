import { describe, expect, it } from 'vitest';
import { matchingAct, plain } from '../src/sector-moves.js';

describe('sector move acts', () => {
  it('compares without accents, case or repeated spaces', () => {
    expect(plain('  DECISÃO   Interlocutória ')).toBe('decisao interlocutoria');
  });

  it('matches a movement title that cites an enabled act', () => {
    const acts = ['Despacho', 'Sentença', 'Decisão interlocutória', 'Termo de audiência'];
    expect(matchingAct(['Juntada de petição', 'Expedição de despacho'], acts)).toBe('Despacho');
    expect(matchingAct(['SENTENCA publicada'], acts)).toBe('Sentença');
    expect(matchingAct(['Juntada de petição'], acts)).toBeNull();
    expect(matchingAct(['Despacho'], [])).toBeNull();
  });
});
