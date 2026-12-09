import { describe, expect, it } from 'vitest';
import { detailHeaderModel, primaryActionLabels } from './detail-header-model';

const base = {
  cnj: '0000001-00.2026.8.05.0001',
  type: { code: 'task', name: 'Tarefa' },
  stage: { code: 'open', name: 'Aberta', category: 'open' as const },
  assignee: null,
  assignmentPending: false,
  priority: 'medium' as const,
  confidentialityLevel: 0 as const,
};

describe('detailHeaderModel', () => {
  it('highlights CNJ, type and situation for an editable open task', () => {
    const model = detailHeaderModel(base, { editable: true, canRequestSignature: false });
    expect(model).toMatchObject({
      cnj: '0000001-00.2026.8.05.0001',
      typeName: 'Tarefa',
      situation: 'Aberta',
      assigneeLine: 'Sem responsável',
      priorityLabel: 'Média',
      primaryAction: 'save',
      confidentialityLevel: 0,
    });
    expect(primaryActionLabels[model.primaryAction]).toBe('Salvar alterações');
  });

  it('keeps Fechar as the only primary action when the task is closed', () => {
    const model = detailHeaderModel(
      { ...base, stage: { code: 'done', name: 'Encerrada', category: 'completed' } },
      { editable: false, canRequestSignature: false },
    );
    expect(model.situation).toBe('Encerrada');
    expect(model.primaryAction).toBe('close');
    expect(primaryActionLabels[model.primaryAction]).toBe('Fechar');
  });

  it('surfaces Pedir assinatura when that transition is available', () => {
    const model = detailHeaderModel(
      {
        ...base,
        assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
        assignmentPending: true,
        confidentialityLevel: 1,
        stage: { code: 'doing', name: 'Em andamento', category: 'active' },
      },
      { editable: true, canRequestSignature: true },
    );
    expect(model.assigneeLine).toBe('Servidora Sintética (aguardando confirmação)');
    expect(model.confidentialityLevel).toBe(1);
    expect(model.primaryAction).toBe('request_signature');
    expect(primaryActionLabels[model.primaryAction]).toBe('Pedir assinatura');
  });
});
