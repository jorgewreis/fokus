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
    expect(matchingAct(['Redespacho'], ['Despacho'])).toBeNull();
    expect(matchingAct(['Ato (art. 5) publicado'], ['Ato (art. 5)'])).toBe('Ato (art. 5)');
  });

  it('follows the newest title that cites an act, which the consultation brings first', () => {
    expect(matchingAct(['Juntada', 'Conclusão ao juiz', 'Despacho'], ['Despacho', 'Conclusão'])).toBe('Conclusão');
  });

  it('reads "conclusos" as a state, which moves nothing, and "conclusão" as the act (REI-933)', () => {
    const acts = ['Despacho', 'Sentença', 'Conclusão'];
    for (const title of ['Conclusos', 'Conclusos para despacho', 'Autos conclusos para sentença', 'Concluso']) expect(matchingAct([title], acts), title).toBeNull();
    expect(matchingAct(['Conclusão - conclusos para despacho'], acts)).toBe('Conclusão');
    expect(matchingAct(['Despacho; autos conclusos'], acts)).toBe('Despacho');
  });
});
