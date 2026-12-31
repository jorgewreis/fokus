import { describe, expect, it } from 'vitest';
import { distributionPeopleLabel, distributionPreviewInsight, productionPoints } from './distribution-model';

const person = {
  subject: 'bruno', displayName: 'Bruno', enabled: true, absent: false,
  productionUnits: 120, pendingTasks: 3, elapsedSinceLastDraw: 4,
};

describe('textos da prévia de distribuição (REI-854)', () => {
  it('explica sugestão, empate e ausência de elegíveis', () => {
    expect(distributionPreviewInsight({
      suggestedSubject: 'bruno',
      draw: {
        seed: 'abc', pendingLimit: 8,
        considered: [{ subject: 'bruno', productionUnits: 120, pendingTasks: 3, elapsedSinceLastDraw: 4 }],
        tied: [
          { subject: 'bruno', productionUnits: 120, pendingTasks: 3, elapsedSinceLastDraw: 4 },
          { subject: 'carla', productionUnits: 120, pendingTasks: 3, elapsedSinceLastDraw: 4 },
        ],
        subject: 'bruno',
      },
    }, [person])).toContain('Sorteio entre 2 empatados');
    expect(distributionPreviewInsight({
      suggestedSubject: null,
      draw: { seed: 'abc', pendingLimit: 8, considered: [], tied: [], subject: null },
    }, [])).toContain('Nenhuma pessoa elegível');
  });

  it('mostra a produção em pontos', () => {
    expect(productionPoints(125)).toBe('12,5 pontos');
    expect(productionPoints(10)).toBe('1 ponto');
    expect(productionPoints(0)).toBe('0 pontos');
  });

  it('marca afastados no rótulo', () => {
    expect(distributionPeopleLabel({ ...person, absent: true })).toBe('Bruno (afastado)');
  });
});
