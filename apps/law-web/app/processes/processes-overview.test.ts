import { describe, expect, it } from 'vitest';
import type { LawProcessSummary } from '@fokus/contracts';
import { acervoHrefForIdle, acervoHrefForKpi } from './processes-kpi-links';
import { insightOf, overviewOf } from './processes-overview-model';

describe('drill-down dos KPIs do painel (REI-849)', () => {
  it('abre o Acervo com os mesmos critérios do summary', () => {
    expect(acervoHrefForKpi('total')).toBe('/processos/acervo');
    expect(acervoHrefForKpi('withNews')).toBe('/processos/acervo?novidade=1');
    expect(acervoHrefForKpi('noSituation')).toBe('/processos/acervo?situacao=none');
    expect(acervoHrefForKpi('restricted')).toBe('/processos/acervo?restritos=1');
  });
});

describe('frase do painel com processos parados', () => {
  const summary = (more: Partial<LawProcessSummary>): LawProcessSummary => ({
    total: 7, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations: [], classes: [], generatedAt: '2026-12-28T12:00:00.000Z', ...more,
  });
  const idle = { attention: 4, near: 1, over: 2, official: 1, paused: 0, unknown: 0 };
  it('não diz que está tudo em ordem quando há processo além do limite', () => {
    expect(insightOf(overviewOf(summary({ idle })))).toBe('2 processos passaram do limite de dias sem ato do juiz. Comece pelos parados há mais tempo.');
    expect(insightOf(overviewOf(summary({ idle, custodySignals: { arrest: 1, release: 0 } })))).toBe('1 processo tem prisão ou soltura sem registro na ficha; 2 processos passaram do limite de dias sem ato do juiz. Comece pelos de prisão ou soltura a conferir.');
    expect(insightOf(overviewOf(summary({})))).toContain('Nenhum processo pede atenção agora');
    expect(insightOf(overviewOf(summary({ withNews: 1 })))).toContain('Comece pelos que têm novidade.');
  });
  it('cada faixa abre a sua lista', () => expect(acervoHrefForIdle('over')).toBe('/processos/acervo?parado=over'));
});
