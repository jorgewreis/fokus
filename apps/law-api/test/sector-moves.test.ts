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

  it('takes the act that comes first in the title, the longer one on a tie, and only at the start of a word (REI-932)', () => {
    expect(matchingAct(['Conclusão para despacho'], ['Despacho', 'Conclusão'])).toBe('Conclusão');
    expect(matchingAct(['Decisão interlocutória de mérito'], ['Decisão', 'Decisão interlocutória'])).toBe('Decisão interlocutória');
    expect(matchingAct(['Autos inconclusos'], ['Conclusos'])).toBeNull();
    expect(matchingAct(['Ato (art. 5) publicado'], ['Ato (art. 5)'])).toBe('Ato (art. 5)');
  });

  it('follows the newest title that cites an act, which the consultation brings first', () => {
    expect(matchingAct(['Juntada', 'Conclusos ao juiz', 'Despacho'], ['Despacho', 'Conclusos'])).toBe('Conclusos');
  });
});
