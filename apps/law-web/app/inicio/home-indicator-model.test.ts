import { afterEach, describe, expect, it } from 'vitest';
import { COURT_TIME_ZONE, setCourtTimeZoneForTests } from '../../lib/dates';
import { activeProcesses, changeText, dueSoonRange, greeting, recorded, seriesChange } from './home-indicator-model';

const day = (date: string, value: number | null) => ({ day: date, value });

describe('saudação do Início (REI-892)', () => {
  afterEach(() => setCourtTimeZoneForTests(COURT_TIME_ZONE));

  it('segue a hora do relógio da unidade e usa só o primeiro nome', () => {
    // 11:59, 12:00, 18:00 e 04:59 em Salvador (UTC-3).
    expect(greeting('2026-12-21T14:59:00Z', 'Jorge Reis')).toBe('Bom dia, Jorge');
    expect(greeting('2026-12-21T15:00:00Z', 'Jorge Reis')).toBe('Boa tarde, Jorge');
    expect(greeting('2026-12-21T21:00:00Z', 'Jorge Reis')).toBe('Boa noite, Jorge');
    expect(greeting('2026-12-21T07:59:00Z', 'Jorge Reis')).toBe('Boa noite, Jorge');
    expect(greeting('2026-12-21T08:00:00Z', 'Jorge Reis')).toBe('Bom dia, Jorge');
    setCourtTimeZoneForTests('America/Manaus');
    expect(greeting('2026-12-21T15:00:00Z', 'Jorge Reis')).toBe('Bom dia, Jorge');
  });

  it('cumprimenta sem nome quando não há nome cadastrado', () => {
    expect(greeting('2026-12-21T14:00:00Z', null)).toBe('Bom dia');
    expect(greeting('2026-12-21T14:00:00Z', '  ')).toBe('Bom dia');
  });
});

describe('números dos indicadores (REI-892)', () => {
  it('não conta os dois arquivamentos entre os processos ativos', () => {
    expect(activeProcesses({ total: 10, situations: [{ label: 'Em andamento', value: 5 }, { label: 'Arquivado Definitivamente', value: 2 }, { label: 'Arquivado Provisoriamente', value: 1 }, { label: null, value: 2 }] })).toBe(7);
  });

  it('conta os prazos de hoje ao quinto dia seguinte, no dia da unidade', () => {
    expect(dueSoonRange('2026-12-29T02:00:00Z')).toEqual({ from: '2026-12-28', to: '2027-01-02' });
  });

  it('começa a série no primeiro dia com registro e mantém as lacunas do meio', () => {
    expect(recorded([day('2026-12-01', null), day('2026-12-02', 3), day('2026-12-03', null)])).toEqual([day('2026-12-02', 3), day('2026-12-03', null)]);
    expect(recorded([day('2026-12-01', null)])).toEqual([]);
  });

  it('calcula a variação só com dois dias e base maior que zero', () => {
    expect(seriesChange([day('2026-12-01', 1000), day('2026-12-02', null), day('2026-12-11', 1032)])).toEqual({ percent: 3.2, days: 10 });
    expect(seriesChange([day('2026-12-01', 1000)])).toBeNull();
    expect(seriesChange([day('2026-12-01', 0), day('2026-12-02', 5)])).toBeNull();
    expect(seriesChange([day('2026-12-01', 5), day('2026-12-02', 5)])).toBeNull();
  });

  it('escreve a variação por extenso para quem ouve', () => {
    expect(changeText({ percent: 3.2, days: 10 })).toEqual({ short: '+3,2%', full: 'Subiu 3,2% em 10 dias' });
    expect(changeText({ percent: -1, days: 1 })).toEqual({ short: '−1%', full: 'Caiu 1% em 1 dia' });
  });
});
