import { describe, expect, it } from 'vitest';
import {
  changeDescription,
  formatHistoryMoment,
  modelOriginLabel,
  panelHistoryModel,
  responsibleLabel,
  sortHistoryEntries,
} from './panel-history-model';

const stages = [
  { code: 'open', name: 'Aberta' },
  { code: 'doing', name: 'Em andamento' },
  { code: 'done', name: 'Encerrada' },
];

const members = [
  { subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server' as const },
];

const older = {
  fromStage: 'open',
  toStage: 'doing',
  actorSubject: 'server-synthetic',
  occurredAt: '2026-11-28T15:00:00.000Z',
  reason: null,
};

const newer = {
  fromStage: 'doing',
  toStage: 'done',
  actorSubject: 'server-synthetic',
  occurredAt: '2026-11-30T12:00:00.000Z',
  reason: 'Cumprida em audiência',
};

describe('sortHistoryEntries', () => {
  it('orders synthetic events by occurredAt ascending and keeps equal timestamps stable', () => {
    const sameTime = { ...newer, fromStage: 'open', toStage: 'open', reason: 'eco' };
    expect(sortHistoryEntries([newer, older, sameTime]).map((entry) => entry.reason))
      .toEqual([null, 'Cumprida em audiência', 'eco']);
  });
});

describe('labels', () => {
  it('builds a readable change, responsible and Bahia date', () => {
    expect(changeDescription(newer, stages)).toBe('Em andamento → Encerrada');
    expect(responsibleLabel('server-synthetic', members)).toBe('Servidora Sintética');
    expect(responsibleLabel('unknown', members)).toBe('Responsável não identificado');
    expect(responsibleLabel('server-synthetic', null)).toBe('Responsável não listável neste perfil');
    expect(formatHistoryMoment('2026-11-30T12:00:00.000Z')).toMatch(/30\/11\/2026/);
  });

  it('describes model origin for expedition, standalone and missing payload', () => {
    expect(modelOriginLabel(false, undefined)).toBe('Tarefa avulsa — sem modelo de expedição.');
    expect(modelOriginLabel(true, null)).toBe('Expedição criada sem modelo.');
    expect(modelOriginLabel(true, undefined)).toBe('Versão de origem do modelo indisponível neste detalhe.');
    expect(modelOriginLabel(true, undefined, false, true))
      .toBe('Origem do modelo ocultada: expedição fora do escopo de acesso simulado.');
    expect(modelOriginLabel(true, {
      templateName: 'Ofício sintético',
      version: 2,
      publishedAt: '2026-11-01T12:00:00.000Z',
    })).toMatch(/Modelo “Ofício sintético”, versão 2, publicada em .*01\/11\/2026/);
  });
});

describe('panelHistoryModel', () => {
  it('returns ordered events with change, responsible and readable date', () => {
    const model = panelHistoryModel({
      entries: [newer, older],
      failed: false,
      stages,
      members,
      hasExpedition: true,
      modelOrigin: {
        templateName: 'Ofício sintético',
        version: 2,
        publishedAt: '2026-11-01T12:00:00.000Z',
      },
    });

    expect(model.title).toBe('Histórico de alterações');
    expect(model.originLabel).toContain('versão 2');
    expect(model.state).toBe('ready');
    expect(model.events.map((event) => event.change)).toEqual([
      'Aberta → Em andamento',
      'Em andamento → Encerrada',
    ]);
    expect(model.events[1]).toMatchObject({
      responsible: 'Servidora Sintética',
      reason: 'Cumprida em audiência',
    });
    expect(model.events[1].occurredAtLabel).toMatch(/30\/11\/2026/);
  });

  it('treats absence of history without leaking restricted content', () => {
    const empty = panelHistoryModel({
      entries: [],
      failed: false,
      stages,
      members,
      hasExpedition: false,
      modelOrigin: undefined,
    });
    expect(empty.state).toBe('empty');
    expect(empty.statusMessage).toBe('Nenhuma alteração registrada até agora.');
    expect(empty.originLabel).toContain('Tarefa avulsa');

    const forbidden = panelHistoryModel({
      entries: null,
      failed: true,
      failureCode: 'work_item_not_found',
      stages,
      members,
      hasExpedition: true,
      modelOrigin: {
        templateName: 'Sigiloso',
        version: 9,
        publishedAt: '2026-11-01T12:00:00.000Z',
      },
    });
    expect(forbidden.state).toBe('forbidden');
    expect(forbidden.events).toEqual([]);
    expect(forbidden.originLabel).toContain('fora do escopo');
    expect(forbidden.statusMessage).toContain('Nenhum conteúdo restrito');
    expect(forbidden.originLabel).not.toContain('Sigiloso');
  });
});
