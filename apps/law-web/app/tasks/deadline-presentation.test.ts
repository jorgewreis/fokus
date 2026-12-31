import { describe, expect, it } from 'vitest';
import {
  DEADLINE_DISCLAIMER,
  DEADLINE_NATURE,
  deadlineCreationHint,
  deadlineDetailModel,
  deadlineExampleLine,
  deadlineKindFromExpedition,
  deadlineListHint,
  deadlineOriginLine,
  deadlineStatusLine,
  formatDeadlineDay,
} from './deadline-presentation-model';

describe('deadline origin and nature', () => {
  it('distinguishes standalone creation from joint expedition initial date', () => {
    expect(deadlineOriginLine('standalone')).toMatch(/criação da tarefa avulsa/);
    expect(deadlineOriginLine('expedition')).toMatch(/quando a tarefa é liberada/);
    expect(deadlineOriginLine('expedition')).toMatch(/nasce com a expedição/);
    expect(deadlineKindFromExpedition(null)).toBe('standalone');
    expect(deadlineKindFromExpedition('exp-1')).toBe('expedition');
  });

  it('labels the deadline as managerial calendar days without processual effect', () => {
    expect(DEADLINE_NATURE).toBe('Prazo gerencial, contado pela regra do modelo da tarefa e pela Agenda da unidade.');
    expect(DEADLINE_DISCLAIMER).toMatch(/não substitui prazo processual/);
    expect(deadlineCreationHint('standalone')).toMatch(/criação desta tarefa/);
    expect(deadlineCreationHint('expedition')).toMatch(/data inicial da expedição/);
    expect(deadlineCreationHint('expedition')).toMatch(/Não há seletor de data inicial/);
  });
});

describe('examples and empty deadline', () => {
  it('builds a dated example from a synthetic start', () => {
    const start = new Date('2026-12-08T15:00:00.000Z');
    expect(deadlineExampleLine(start, 15)).toMatch(/15 dias corridos a partir de 08\/12\/2026/);
    expect(deadlineExampleLine(start, 15)).toMatch(/23\/12\/2026/);
    expect(deadlineExampleLine(start, 1)).toMatch(/1 dia corrido/);
    expect(deadlineExampleLine(start, -1)).toMatch(/Informe os dias corridos/);
  });

  it('formats Bahia calendar days and the empty managerial case', () => {
    expect(formatDeadlineDay('2026-12-20T15:00:00.000Z')).toMatch(/20\/12\/2026/);
    expect(formatDeadlineDay(null)).toBeNull();
    expect(deadlineStatusLine({
      dueAt: null,
      dueStatus: 'upcoming',
      daysUntilDue: null,
    })).toBe('Sem prazo gerencial definido.');
    expect(deadlineStatusLine({
      dueAt: '2026-12-20T15:00:00.000Z',
      dueStatus: 'upcoming',
      daysUntilDue: 10,
    })).toMatch(/Data-limite gerencial: 20\/12\/2026 · em 10 dias/);
  });
});

describe('detail and list presentation', () => {
  it('composes the task detail explanation for a joint deadline with a date', () => {
    const model = deadlineDetailModel('expedition', {
      dueAt: '2026-11-20T15:00:00.000Z',
      dueStatus: 'overdue',
      daysUntilDue: -3,
    });
    expect(model.fieldLabel).toBe('Prazo gerencial de cumprimento');
    expect(model.nature).toBe(DEADLINE_NATURE);
    expect(model.origin).toMatch(/quando a tarefa é liberada/);
    expect(model.status).toMatch(/20\/11\/2026/);
    expect(model.status).toMatch(/Vencida há 3 dias/);
    expect(model.disclaimer).toBe(DEADLINE_DISCLAIMER);
    expect(model.adjustmentNote).toMatch(/controle gerencial/);
  });

  it('explains the empty detail field without inventing a processual effect', () => {
    const model = deadlineDetailModel('standalone', {
      dueAt: null,
      dueStatus: 'upcoming',
      daysUntilDue: null,
    });
    expect(model.status).toBe('Sem prazo gerencial definido.');
    expect(model.adjustmentNote).toMatch(/ausência de prazo gerencial/);
    expect(model.disclaimer).not.toMatch(/processual produz|vence o prazo judicial/i);
  });

  it('builds a compact list hint with origin and absolute date or sem prazo', () => {
    expect(deadlineListHint('standalone', {
      dueAt: '2026-12-19T15:00:00.000Z',
      dueStatus: 'upcoming',
      daysUntilDue: 10,
    })).toMatch(/origem: criação da tarefa/);
    expect(deadlineListHint('standalone', {
      dueAt: '2026-12-19T15:00:00.000Z',
      dueStatus: 'upcoming',
      daysUntilDue: 10,
    })).toMatch(/data-limite: 19\/12\/2026/);
    expect(deadlineListHint('expedition', {
      dueAt: null,
      dueStatus: 'upcoming',
      daysUntilDue: null,
    })).toMatch(/situação: sem prazo/);
  });
});
