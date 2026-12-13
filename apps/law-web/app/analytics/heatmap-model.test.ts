import { describe, expect, it } from 'vitest';
import { chartFileName } from './chart-export';
import { cellLabel, heatCells, heatSteps, heatTone } from './heatmap-model';

const day = (date: string, due: number, open = 0) => ({ day: date, due, open });

describe('heatCells', () => {
  it('places each day on its weekday row and starts a new column on Monday', () => {
    // 2026-12-05 é sábado; 2026-12-07 é segunda.
    const cells = heatCells([day('2026-12-05', 1), day('2026-12-06', 0), day('2026-12-07', 2), day('2026-12-08', 4)]);
    expect(cells.map((cell) => [cell.weekday, cell.week])).toEqual([[5, 0], [6, 0], [0, 1], [1, 1]]);
  });

  it('marks every day but the last as past, since the last one is today', () => {
    expect(heatCells([day('2026-12-07', 1), day('2026-12-08', 1)]).map((cell) => cell.past)).toEqual([true, false]);
    expect(heatCells([])).toEqual([]);
  });
});

describe('cellLabel', () => {
  it('says the weekday, the date and the counts, and warns when a past deadline is still open', () => {
    const [past, today] = heatCells([day('2026-12-07', 3, 1), day('2026-12-08', 1, 2)]);
    expect(cellLabel(past!)).toBe('seg, 07/12: 3 prazos, 1 ainda aberta (prazo passou)');
    expect(cellLabel(today!)).toBe('ter, 08/12: 1 prazo, 2 abertas');
    expect(cellLabel(heatCells([day('2026-12-09', 0)])[0]!)).toBe('qua, 09/12: 0 prazos');
  });
});

describe('heatSteps', () => {
  it('names the range of each tone and drops repeated ranges for small maxima', () => {
    expect(heatSteps(8).map((step) => step.label)).toEqual(['1–2', '3–4', '5–6', '7–8']);
    expect(heatSteps(2).map((step) => step.label)).toEqual(['1', '2']);
    expect(heatSteps(1).map((step) => step.label)).toEqual(['1']);
    expect(heatSteps(0)).toEqual([]);
  });

  it('agrees with the tone that paints each cell', () => {
    for (const max of [1, 2, 5, 13, 40]) {
      const tone = heatTone(max);
      for (const step of heatSteps(max)) {
        const [from, to] = step.label.split('–').map(Number);
        for (let value = from!; value <= (to ?? from!); value += 1) expect(tone(value)).toBe(step.color);
      }
    }
    expect(heatTone(1)(1)).toBe('var(--law-chart-seq-purple-1)');
  });

  it('uses only the single-hue sequential tokens', () => {
    expect(heatSteps(8).every((step) => step.color.startsWith('var(--law-chart-seq-purple-'))).toBe(true);
  });
});

describe('chartFileName', () => {
  it('drops accents and spaces and adds the date', () => {
    expect(chartFileName('Situação do prazo', new Date('2026-12-13T12:00:00Z'))).toBe('situacao-do-prazo-2026-12-13');
    expect(chartFileName('!!!', new Date('2026-12-13T12:00:00Z'))).toBe('grafico-2026-12-13');
  });
});
