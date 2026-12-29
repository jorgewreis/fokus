import { describe, expect, it } from 'vitest';
import { LAW_SUGGESTION_KINDS, LAW_SUGGESTION_STATUSES, lawSuggestionStatusLabel } from '@fokus/contracts';
import { LawApiError } from '../../lib/law-api';
import { betaLeft, failureText, listPath, screenOf, stepOf, viewFrom } from './suggestions-model';

describe('sugestões', () => {
  it('leva ao endereço só os filtros escolhidos, e Novidades dispensa a situação', () => {
    expect(listPath({ view: 'todas', kind: '', status: '', search: ' ', page: 1 })).toBe('/suggestions?view=todas');
    expect(listPath({ view: 'minhas', kind: 'problema', status: 'planejada', search: 'pauta', page: 2 })).toBe('/suggestions?view=minhas&kind=problema&status=planejada&search=pauta&page=2');
    expect(listPath({ view: 'novidades', kind: '', status: 'planejada', search: '', page: 1 })).toBe('/suggestions?view=novidades');
    expect(['minhas', 'novidades', 'outra', null].map(viewFrom)).toEqual(['minhas', 'novidades', 'todas', 'todas']);
  });

  it('a tela informada não leva número de processo nem identificador', () => {
    expect(['/', '/processos/acervo', '/processos/8000123-45.2026.8.05.0103', '/expedicoes/tarefas/0b8f8a52-2f0c-4a7e-9d5b-0d6c1f0a1b2c'].map(screenOf))
      .toEqual(['/', '/processos/acervo', '/processos/…', '/expedicoes/tarefas/…']);
  });

  it('toda situação tem nome, e só as cinco do andamento têm etapa', () => {
    for (const status of LAW_SUGGESTION_STATUSES) for (const kind of LAW_SUGGESTION_KINDS) expect(lawSuggestionStatusLabel(status, kind)).toBeTruthy();
    expect([lawSuggestionStatusLabel('concluida', 'problema'), lawSuggestionStatusLabel('concluida', 'melhoria')]).toEqual(['Corrigida', 'Implementada']);
    expect(LAW_SUGGESTION_STATUSES.map(stepOf)).toEqual([1, 2, 3, 4, 5, 0, 0]);
  });

  it('diz quanto falta do beta e o que fazer quando o envio falha', () => {
    expect([90, 1, 0].map((daysLeft) => betaLeft({ daysLeft }))).toEqual(['90 dias restantes', '1 dia restante', 'termina hoje']);
    expect(failureText(new LawApiError(409, 'cloud_refused', 'Esta sugestão já foi encerrada.'))).toBe('Esta sugestão já foi encerrada.');
    expect(failureText(new LawApiError(422, 'sensitive_text', 'CPF'))).toContain('O texto traz CPF');
    expect(failureText(new LawApiError(502, 'cloud_unavailable'))).toContain('Seu texto continua aqui');
  });
});
