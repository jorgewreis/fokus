import { describe, expect, it } from 'vitest';
import { absentDaysIn, byLightestLoad } from '../src/sector-distribution.js';

const load = (subject: string, points: number, absentDays = 0) => ({ subject, points, absentDays });

describe('distribuição dentro do setor', () => {
  it('dá a tarefa a quem teve menos pontos e só usa a fila para desempatar', () => {
    expect(byLightestLoad([load('ana', 9), load('bruno', 4), load('carla', 4)])).toEqual(['bruno', 'carla', 'ana']);
    expect(byLightestLoad([load('ana', 0), load('bruno', 0)])).toEqual(['ana', 'bruno']);
  });

  it('compara pontos por dia presente: quem voltou de férias não recebe tudo o que não recebeu', () => {
    // 5 pontos em 10 dias presentes pesam mais do que 12 em 30.
    expect(byLightestLoad([load('ana', 12), load('bruno', 5, 20)])).toEqual(['ana', 'bruno']);
    expect(byLightestLoad([load('ana', 12), load('bruno', 3, 20)])).toEqual(['bruno', 'ana']);
    expect(byLightestLoad([load('ana', 1), load('bruno', 0, 30)])).toEqual(['bruno', 'ana']);
  });

  it('conta uma vez só os dias cobertos por mais de um afastamento, e só os da janela', () => {
    expect(absentDaysIn([{ from: '2026-12-01', to: '2026-12-05' }, { from: '2026-12-04', to: '2026-12-10' }], '2026-12-03', '2026-12-31')).toBe(8);
    expect(absentDaysIn([{ from: '2026-12-30', to: '2027-01-15' }, { from: '2026-12-31', to: '2026-12-31' }], '2026-12-03', '2026-12-31')).toBe(2);
    expect(absentDaysIn([], '2026-12-03', '2026-12-31')).toBe(0);
  });
});
