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
  await page.getByRole('button', { name: 'Visualização' }).click();
  await page.getByRole('button', { name: '5 dias', exact: true }).click();
  await expect(month.getByRole('button', { name: 'Juntar comprovante, próxima do vencimento' })).toBeVisible();

  const asked = (part: string) => expect.poll(() => calls.some((call) => call.query.includes(part))).toBe(true);
  await asked('dueFrom=2026-11-29&dueTo=2027-01-02');
  await page.getByRole('button', { name: 'Visualização' }).click();
  await page.getByRole('button', { name: 'Semanal' }).click();
  await asked('dueFrom=2026-11-29&dueTo=2026-12-05');
  await page.getByRole('button', { name: 'Próximo' }).click();
  await asked('dueFrom=2026-12-06&dueTo=2026-12-12');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('mine=true') && call.query.includes('dueFrom=2026-12-06'))).toBe(true);
});

test('reads the period again when the court day changes', async ({ page }) => {
  // 23:59:30 of 3 December in America/Bahia.
  await page.clock.install({ time: new Date('2026-12-04T02:59:30.000Z') });
  const calls = await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 2 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(page.getByRole('button', { name: 'Enviar intimação, vencida' })).toBeVisible();
  const reads = () => calls.filter((call) => call.query.includes('dueFrom=')).length;
  const before = reads();
  await page.clock.fastForward('01:00');
  await expect.poll(reads).toBeGreaterThan(before);
});
