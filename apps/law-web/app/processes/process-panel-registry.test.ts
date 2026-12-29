import { describe, expect, it } from 'vitest';
import { processPanelsFor, registerProcessPanel, registeredProcessPanels } from './process-panel-registry';

// REI-843: um módulo fictício registra o seu painel e ele entra na ficha sem mudança em process-detail.
describe('registro de painéis da ficha do processo', () => {
  const Empty = () => null;

  it('mostra o painel de um módulo na ordem, conforme a permissão e o grau de sigilo', () => {
    const removeCore = registerProcessPanel({ id: 'nucleo-teste', label: 'Núcleo', order: 10, Component: Empty });
    const removeModule = registerProcessPanel({ id: 'modulo-ficticio', label: 'Fictício', order: 100, permission: 'fictitious.read', Component: Empty });
    const removeSecret = registerProcessPanel({ id: 'so-sigiloso', label: 'Sigiloso', order: 50, minConfidentiality: 2, Component: Empty });
    try {
      const ids = (level: number, permissions: string[]) => processPanelsFor({ confidentialityLevel: level as 0 }, permissions).map((panel) => panel.id);
      expect(ids(0, ['fictitious.read'])).toEqual(['nucleo-teste', 'modulo-ficticio']);
      expect(ids(0, [])).toEqual(['nucleo-teste']);
      expect(ids(2, ['fictitious.read'])).toEqual(['nucleo-teste', 'so-sigiloso', 'modulo-ficticio']);
      // Registrar de novo pelo mesmo id troca o painel, sem duplicar a aba.
      const removeReplaced = registerProcessPanel({ id: 'modulo-ficticio', label: 'Fictício 2', order: 5, Component: Empty });
      expect(processPanelsFor({ confidentialityLevel: 0 }, []).map((panel) => panel.label)).toEqual(['Fictício 2', 'Núcleo']);
      removeReplaced();
      expect(processPanelsFor({ confidentialityLevel: 0 }, []).map((panel) => panel.id)).toEqual(['nucleo-teste']);
    } finally {
      removeCore();
      removeModule();
      removeSecret();
    }
    const removePrescription = registerProcessPanel({ id: 'imputacoes-teste', label: 'Imputações', order: 25, prescription: true, Component: Empty });
    try {
      // Sem resposta sobre as competências, a aba aparece; só some quando a unidade não usa a prescrição.
      expect(([undefined, 'offered', 'kept', 'none'] as const).map((use) => processPanelsFor({ confidentialityLevel: 0 }, [], use).length)).toEqual([1, 1, 1, 0]);
    } finally { removePrescription(); }
    expect(() => registerProcessPanel({ id: 'Inválido!', label: 'x', order: 1, Component: Empty })).toThrow();
  });

  it('lista todos os painéis registrados sem filtrar por permissão (REI-864)', () => {
    const removeOpen = registerProcessPanel({ id: 'aberto', label: 'Aberto', order: 20, Component: Empty });
    const removeRestricted = registerProcessPanel({
      id: 'restrito', label: 'Restrito', order: 10, permission: 'secret.read', minConfidentiality: 2, Component: Empty,
    });
    try {
      expect(registeredProcessPanels().map((panel) => ({
        id: panel.id, permission: panel.permission ?? null, minConfidentiality: panel.minConfidentiality ?? 0,
      }))).toEqual([
        { id: 'restrito', permission: 'secret.read', minConfidentiality: 2 },
        { id: 'aberto', permission: null, minConfidentiality: 0 },
      ]);
      expect(processPanelsFor({ confidentialityLevel: 0 }, []).map((panel) => panel.id)).toEqual(['aberto']);
    } finally {
      removeOpen();
      removeRestricted();
    }
  });
});
