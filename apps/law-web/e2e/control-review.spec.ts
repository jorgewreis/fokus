import { expect, test } from '@playwright/test';
import { list, mockApi, row, signedIn, type Replies } from './support';

// Decisão da revisão periódica ao concluir a tarefa (Jorge, 27/12/2026). Pessoas e processos fictícios.
const cnj = '0000001-59.2026.8.05.0001';
const task = row({ id: 'draft', title: 'Revisar Monitoramento', controlReview: 'Monitoramento', nextStages: [{ code: 'completed', name: 'Concluída' }] });
const review = { list: { name: 'Monitoramento', reviewDays: 90 }, kind: 'record', cnj, personName: 'Davi Fictício', baseOn: '2026-09-20', nextReviewOn: '2026-12-19', today: '2026-12-27', reasons: [{ code: 'Revogação', label: 'Revogação' }], allowed: true };
const board = (body: object): Replies => ({
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
  'GET /workspaces/space/task-catalog': { status: 200, body: { workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'completed', name: 'Concluída', terminal: true }] }, taskTypes: [] } },
  'GET /workspaces/space/work-items/draft/number': { status: 200, body: { numbering: null } },
  'GET /workspaces/space/work-items/draft/control-entry': { status: 200, body: { control: null } },
  'GET /workspaces/space/work-items/draft/control-review': { status: 200, body: { review: body } },
  'PATCH /workspaces/space/work-items/draft/stage': { status: 204 },
});
const open = async (page: import('@playwright/test').Page) => {
  await page.goto('/expedicoes/tarefas?visao=quadro');
  await page.getByLabel('Ações de Revisar Monitoramento').click();
  await page.getByRole('button', { name: 'Mover para Concluída' }).click();
  return page.getByRole('dialog', { name: 'Concluir tarefa' });
};

test('a revisão só conclui com a decisão, e nada vem escolhido', async ({ page }) => {
  const calls = await mockApi(page, board(review));
  const dialog = await open(page);
  const confirm = dialog.getByRole('button', { name: 'Concluir tarefa' });
  await expect(dialog).toContainText('Davi Fictício');
  await expect(dialog.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Medida prorrogada' }).check();
  // A decisão que já valia não prorroga nada.
  await dialog.getByLabel('Data da decisão').fill('2026-09-20');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Data da decisão').fill('2026-12-20');
  await confirm.click();
  await expect(page.getByText('Decisão registrada em Monitoramento.')).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed', reviewDecision: { outcome: 'renewed', decidedOn: '2026-12-20' } });
});

test('encerra a prisão com o motivo; perfil sem permissão não decide', async ({ page }) => {
  const custody = { ...review, kind: 'custody', reasons: [{ code: 'revocation', label: 'Revogação da prisão' }] };
  const calls = await mockApi(page, board(custody));
  let dialog = await open(page);
  await dialog.getByRole('radio', { name: 'Prisão encerrada' }).check();
  await dialog.getByLabel('Data da decisão').fill('2026-12-20');
  await expect(dialog.getByRole('button', { name: 'Concluir tarefa' })).toBeDisabled();
  await dialog.getByRole('combobox', { name: /^Motivo/ }).selectOption('revocation');
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed', reviewDecision: { outcome: 'closed', decidedOn: '2026-12-20', reason: 'revocation' } });
  await mockApi(page, board({ ...custody, allowed: false }));
  dialog = await open(page);
  await expect(dialog.getByRole('alert')).toContainText('Seu perfil não altera a situação prisional.');
  await expect(dialog.getByRole('button', { name: 'Concluir tarefa' })).toBeDisabled();
});
