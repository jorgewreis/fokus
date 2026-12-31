import { describe, expect, it } from 'vitest';
import { forecastText } from './due-forecast';

describe('previsão de conclusão antes de criar', () => {
  it('mostra a data que o servidor contou pela Agenda', () => {
    expect(forecastText({ days: 10, rule: 'CPC_219' }, '2027-01-21T15:00:00.000Z', false)).toEqual({ date: '21/01/2027', text: 'Conclusão prevista para 21/01/2027' });
  });
  it('diz quando o prazo da defesa foi contado em dobro', () => {
    expect(forecastText({ days: 10, defense: true }, '2027-01-21T15:00:00.000Z', false, 'public_defender')).toEqual({ date: '21/01/2027', doubled: 'public_defender',
      text: 'Conclusão prevista para 21/01/2027 (em dobro, pela Defensoria Pública: 20 dias)' });
  });
  it('sem resposta não arrisca uma data', () => {
    expect(forecastText({ days: 10 }, undefined, false)).toEqual({ date: null, text: 'Calculando a conclusão prevista…' });
    expect(forecastText({ days: 10, rule: 'CPC_219' }, undefined, true)).toEqual({ date: null, text: 'Prazo de 10 dias úteis, pela agenda da unidade' });
    expect(forecastText({ days: 10, rule: 'COMPETENCE' }, undefined, true).text).toBe('Prazo de 10 dias, pela competência do processo e pela agenda da unidade');
    expect(forecastText({ days: 1 }, undefined, true).text).toBe('Prazo de 1 dia corrido, pela agenda da unidade');
  });
});
