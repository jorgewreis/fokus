import { describe, expect, it } from 'vitest';
import {
  panelConfidentialityLabel,
  panelPermissionLabel,
  processPanelRows,
} from './panels-model';

describe('linhas dos painéis da ficha (REI-864)', () => {
  it('nomeia permissão ausente e grau mínimo', () => {
    expect(panelPermissionLabel(undefined)).toBe('Todos que abrem a ficha');
    expect(panelPermissionLabel(null)).toBe('Todos que abrem a ficha');
    expect(panelPermissionLabel('work.read')).toMatch(/^Quem pode /);
    expect(panelConfidentialityLabel(undefined)).toBe('Qualquer grau');
    expect(panelConfidentialityLabel(2)).toBe('A partir do grau 2');
  });

  it('monta as linhas na ordem do registro', () => {
    const Empty = () => null;
    expect(processPanelRows([
      { id: 'dados', label: 'Dados', order: 10, Component: Empty },
      { id: 'prazos', label: 'Prazos', order: 50, permission: 'work.read', Component: Empty },
    ])).toEqual([
      {
        id: 'dados', label: 'Dados',
        permission: 'Todos que abrem a ficha', minConfidentiality: 'Qualquer grau',
      },
      {
        id: 'prazos', label: 'Prazos',
        permission: panelPermissionLabel('work.read'), minConfidentiality: 'Qualquer grau',
      },
    ]);
  });
});
