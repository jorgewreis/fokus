import { expect, test } from '@playwright/test';
import { emptyList, mockApi, row, signedIn } from './support';

// Long synthetic labels prove the list keeps the full text available (wrap + horizontal scroll),
// instead of dropping characters behind an inaccessible truncation.
const longTitle = 'Determinação sintética com título muito longo para conferir que o texto permanece acessível na lista sem cortar o sentido operacional da leitura';
const longAssignee = 'Servidora Sintética com nome composto extensíssimo para prova de quebra na coluna de responsável';

const scannable = {
  ...emptyList,
  items: [
    row({
      id: 'vacant',
      title: 'Certidão avulsa sintética',
      cnj: '0000001-00.2026.8.05.0001',
      type: { code: 'task', name: 'Tarefa' },
      stage: { code: 'open', name: 'Aberta', category: 'open' },
      assignee: null,
      dueStatus: 'upcoming',
      daysUntilDue: null,
    }),
    row({
      id: 'overdue',
      title: longTitle,
      expeditionId: 'exp-scan',
      cnj: '0000002-44.2026.8.05.0001',
      type: { code: 'oficio', name: 'Ofício' },
      stage: { code: 'doing', name: 'Em andamento', category: 'active' },
      assignee: { subject: 'server-synthetic', displayName: longAssignee },
      assignmentPending: true,
      dueStatus: 'overdue',
      daysUntilDue: -3,
      ranking: { score: 100, criteria: [{ code: 'overdue', points: 100, days: 3 }] },
    }),
    row({
      id: 'today',
      title: 'Juntar comprovante sintético',
      expeditionId: 'exp-scan',
      cnj: '0000003-29.2026.8.05.0001',
      type: { code: 'task', name: 'Tarefa' },
      stage: { code: 'waiting', name: 'Aguardando', category: 'open' },
      assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
      dueStatus: 'today',
      daysUntilDue: 0,
    }),
    row({
      id: 'closed',
      title: 'Preparar mandado sintético',
      expeditionId: 'exp-scan',
      cnj: '0000004-14.2026.8.05.0001',
      type: { code: 'task', name: 'Tarefa' },
      stage: { code: 'done', name: 'Encerrada', category: 'completed' },
      assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' },
      dueStatus: 'closed',
      daysUntilDue: 5,
      nextStages: [],
    }),
  ],
  groups: [
    { expeditionId: null, title: null, createdAt: null, origin: null, total: 1, overdue: 0, dueToday: 0, progress: 0 },
    {
      expeditionId: 'exp-scan',
      title: 'Ofício de escaneabilidade',
      createdAt: '2026-11-20T12:00:00.000Z',
      origin: null,
      total: 3,
      overdue: 1,
      dueToday: 1,
      progress: 25,
    },
  ],
  total: 4,
  visibleTotal: 4,
  quickCounts: { mine: 0, overdue: 1, dueToday: 1, pendingConfirmation: 1 },
};

test('shows essential columns with clear headers across synthetic states and keeps long text accessible', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /workspaces/space/tasks': { status: 200, body: scannable },
  });
  await page.goto('/tasks');

  const table = page.getByRole('table', { name: 'Tarefas por expedição' });
  for (const header of ['Processo (CNJ)', 'Tipo', 'Título', 'Etapa', 'Responsável', 'Prazo']) {
    await expect(table.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
  }

  const scroll = page.getByRole('region', { name: 'Lista de tarefas por expedição; role horizontalmente para ver as colunas' });
  await expect(scroll).toBeVisible();
  await expect(scroll).toHaveAttribute('tabindex', '0');

  const vacant = page.getByRole('row', { name: /Certidão avulsa sintética/ });
  await expect(vacant).toContainText('0000001-00.2026.8.05.0001');
  await expect(vacant).toContainText('Tarefa');
  await expect(vacant).toContainText('Aberta');
  await expect(vacant).toContainText('Sem responsável');
  await expect(vacant).toContainText('Sem prazo');

  const overdue = page.getByRole('row', { name: new RegExp(longTitle.slice(0, 48)) });
  await expect(overdue).toContainText('0000002-44.2026.8.05.0001');
  await expect(overdue).toContainText('Ofício');
  await expect(overdue).toContainText(longTitle);
  await expect(overdue).toContainText('Em andamento');
  await expect(overdue).toContainText(longAssignee);
  await expect(overdue).toContainText('Aguardando confirmação');
  await expect(overdue).toContainText('▲ Vencida há 3 dias');

  const today = page.getByRole('row', { name: /Juntar comprovante sintético/ });
  await expect(today).toContainText('0000003-29.2026.8.05.0001');
  await expect(today).toContainText('Aguardando');
  await expect(today).toContainText('Servidora Sintética');
  await expect(today).toContainText('● Vence hoje');

  const closed = page.getByRole('row', { name: /Preparar mandado sintético/ });
  await expect(closed).toContainText('0000004-14.2026.8.05.0001');
  await expect(closed).toContainText('Encerrada');
});
