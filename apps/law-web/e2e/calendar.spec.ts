import { expect, test } from '@playwright/test';
import { list, mockApi, row, signedIn } from './support';

const items = [
  row({ id: 'late', title: 'Enviar intimação', dueAt: '2026-12-02T15:00:00.000Z', dueStatus: 'overdue', daysUntilDue: -2 }),
  row({ id: 'soon', title: 'Juntar comprovante', dueAt: '2026-12-09T15:00:00.000Z', dueStatus: 'upcoming', daysUntilDue: 5 }),
];

test('shows the tasks by due day, month and week, with the filters of the list', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T15:00:00.000Z'));
  const calls = await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 2 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();

  const month = page.getByRole('list', { name: 'Prazos: dezembro de 2026' });
  await expect(month.getByRole('listitem', { name: '2 de dezembro: 1 tarefa' }).getByRole('button', { name: 'Enviar intimação, vencida' })).toBeVisible();
  await expect(month.getByRole('button', { name: 'Juntar comprovante, no prazo' })).toBeVisible();
  await page.getByLabel('Destacar como próximas as que vencem em até').selectOption('5');
  await expect(month.getByRole('button', { name: 'Juntar comprovante, próxima do vencimento' })).toBeVisible();

  const asked = (part: string) => expect.poll(() => calls.some((call) => call.query.includes(part))).toBe(true);
  await asked('dueFrom=2026-11-29&dueTo=2027-01-02');
  await page.getByRole('button', { name: 'Semanal' }).click();
  await asked('dueFrom=2026-11-29&dueTo=2026-12-05');
  await page.getByRole('button', { name: 'Próximo' }).click();
  await asked('dueFrom=2026-12-06&dueTo=2026-12-12');
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('mine=true') && call.query.includes('dueFrom=2026-12-06'))).toBe(true);
});
