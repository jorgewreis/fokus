import { describe, expect, it } from 'vitest';
import { detailHeaderModel, primaryActionLabels } from './detail-header-model';
import { shortPersonName } from './format';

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
  it('shortens the assignee to the first name and the last surname', () => {
    expect(shortPersonName({ displayName: 'Servidora  Sintética dos Santos de Teste' })).toBe('Servidora Teste');
    expect(shortPersonName({ displayName: 'Servidora Sintética' })).toBe('Servidora Sintética');
    expect(shortPersonName({ displayName: 'Servidora' })).toBe('Servidora');
    expect(shortPersonName({ displayName: null })).toBe('Sem nome cadastrado');
  });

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
    expect(model.assigneeLine).toBe('Servidora Sintética (a confirmar)');
    expect(model.confidentialityLevel).toBe(1);
    expect(model.primaryAction).toBe('request_signature');
    expect(primaryActionLabels[model.primaryAction]).toBe('Pedir assinatura');
  });
});
