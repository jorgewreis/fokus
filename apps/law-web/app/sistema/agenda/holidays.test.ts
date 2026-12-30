import { describe, expect, it } from 'vitest';
import { easterSunday, nationalHolidays } from './holidays';

describe('feriados nacionais sugeridos', () => {
  it('acha o domingo de Páscoa de vários anos', () => {
    expect(easterSunday(2024)).toBe('2024-03-31');
    expect(easterSunday(2025)).toBe('2025-04-20');
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
  });

  it('calcula os feriados móveis de 2026 a partir da Páscoa', () => {
    const byName = new Map(nationalHolidays(2026).map((holiday) => [holiday.description, holiday]));
    expect(byName.get('Carnaval (segunda-feira)')?.startsOn).toBe('2026-02-16');
    expect(byName.get('Carnaval (terça-feira)')?.startsOn).toBe('2026-02-17');
    expect(byName.get('Quarta-feira de Cinzas (até as 14h)')).toMatchObject({ startsOn: '2026-02-18', coverage: 'half' });
    expect(byName.get('Sexta-feira Santa')?.startsOn).toBe('2026-04-03');
    expect(byName.get('Corpus Christi')?.startsOn).toBe('2026-06-04');
  });

  it('traz os fixos, deixa o recesso como opcional e entrega em ordem de data', () => {
    const list = nationalHolidays(2027);
    expect(list.map((holiday) => holiday.startsOn)).toEqual([...list.map((holiday) => holiday.startsOn)].sort());
    expect(list.find((holiday) => holiday.description === 'Tiradentes')?.startsOn).toBe('2027-04-21');
    expect(list.find((holiday) => holiday.description === 'Dia da Consciência Negra')?.startsOn).toBe('2027-11-20');
    // O recesso fecha a unidade até 6 de janeiro; de 7 a 20 há expediente, com os prazos ainda suspensos.
    expect(list.filter((holiday) => holiday.optional)).toMatchObject([
      { kind: 'recess', startsOn: '2027-12-20', endsOn: '2028-01-06', coverage: 'full' },
      { kind: 'recess', startsOn: '2028-01-07', endsOn: '2028-01-20', coverage: 'half', suspendsDeadlines: true },
    ]);
  });
});
