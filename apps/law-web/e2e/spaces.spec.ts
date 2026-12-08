import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

const configuration = {
  version: 3,
  workflows: [{ id: 'wf', code: 'default', name: 'Fluxo padrão', transitions: [], stages: [
    { id: 's1', code: 'open', name: 'Aberta', category: 'open', position: 1, terminal: false, itemCount: 6 },
    { id: 's2', code: 'doing', name: 'Em andamento', category: 'active', position: 2, terminal: false, itemCount: 3 },
    { id: 's3', code: 'done', name: 'Concluída', category: 'completed', position: 3, terminal: true, itemCount: 1 },
  ] }],
  itemTypes: [
    { id: 't1', code: 'task', name: 'Tarefa', workflowId: 'wf', requiresAssignee: false, requiresDueDate: false, status: 'active', itemCount: 8 },
    { id: 't2', code: 'expedition', name: 'Expedição', workflowId: 'wf', requiresAssignee: false, requiresDueDate: true, status: 'active', itemCount: 2 },
  ],
  customFields: [],
  versions: [],
};

test('summarises the configuration with indicators and an insight', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'one', name: 'Primeiro' }] },
    'GET /workspaces/space/configuration': { status: 200, body: configuration },
  });
  await page.goto('/spaces');
  const summary = page.getByRole('region', { name: 'Resumo da configuração' });
  await expect(summary).toContainText('3versão');
  await expect(summary).toContainText('3etapas');
  await expect(summary).toContainText('2tipos');
  await expect(summary).toContainText('A etapa “Aberta” concentra 60% dos 10 itens do espaço');
});
