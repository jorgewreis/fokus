import { describe, expect, it } from 'vitest';
import { acervoHrefForKpi } from './processes-kpi-links';

describe('drill-down dos KPIs do painel (REI-849)', () => {
  it('abre o Acervo com os mesmos critérios do summary', () => {
    expect(acervoHrefForKpi('total')).toBe('/processos/acervo');
    expect(acervoHrefForKpi('withNews')).toBe('/processos/acervo?novidade=1');
    expect(acervoHrefForKpi('noSituation')).toBe('/processos/acervo?situacao=none');
    expect(acervoHrefForKpi('restricted')).toBe('/processos/acervo?restritos=1');
  });
});
