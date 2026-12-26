import { expect, test } from '@playwright/test';
import { list, mockApi, row, signedIn } from './support';

const items = [
  row({ id: 'late', title: 'Enviar intimação', dueAt: '2026-12-02T15:00:00.000Z', dueStatus: 'overdue', daysUntilDue: -2 }),
  row({ id: 'today', title: 'Oficiar a polícia', dueAt: '2026-12-04T15:00:00.000Z', dueStatus: 'today', daysUntilDue: 0 }),
  row({ id: 'soon', title: 'Certificar prazo', dueAt: '2026-12-09T15:00:00.000Z', dueStatus: 'upcoming', daysUntilDue: 5 }),
];

test('shows overdue, today and future text and keeps the list filters', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T15:00:00.000Z'));
  const calls = await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 3 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();

  await expect(page.getByText(/Prazo gerencial em dias corridos/)).toBeVisible();
  await expect(page.getByText(/não substitui prazo processual/)).toBeVisible();
  await expect(page.getByText('Prazo próximo', { exact: true })).toHaveCount(0);

  const month = page.getByRole('grid', { name: 'Prazos: dezembro de 2026' });
  await expect(month.getByRole('gridcell', { name: /quarta-feira, 2 de dezembro de 2026/ })).toBeVisible();
  await expect(month.getByRole('button', { name: /Enviar intimação, vencida, prazo gerencial/ })).toBeVisible();
  await expect(month.getByRole('button', { name: /Oficiar a polícia, vence hoje, prazo gerencial/ })).toBeVisible();
  await expect(month.getByRole('button', { name: /Certificar prazo, futuro, prazo gerencial/ })).toBeVisible();
  await expect(month.getByRole('button', { name: /Certificar prazo, futuro/ })).toContainText('futuro');
  await expect(month.getByRole('button', { name: /Oficiar a polícia, vence hoje/ })).toContainText('vence hoje');

  await page.getByRole('button', { name: 'Visualização' }).click();
  // Prazo próximo é fixo em 3 dias corridos: o menu não oferece mais ajuste por usuário.
  await expect(page.getByRole('button', { name: '5 dias', exact: true })).toHaveCount(0);
  await expect(page.getByText('Destacar próximas em')).toHaveCount(0);
  await page.keyboard.press('Escape');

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

test('offers a list alternative with accessible dates and synced selection', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T15:00:00.000Z'));
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 3 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();

  const month = page.getByRole('grid', { name: 'Prazos: dezembro de 2026' });
  await month.getByRole('button', { name: /Enviar intimação, vencida/ }).click();
  await expect(page.getByRole('dialog', { name: 'Detalhes da tarefa' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  const agenda = page.getByRole('list', { name: 'Lista de prazos: dezembro de 2026' });
  await expect(agenda.getByRole('button', { name: 'quarta-feira, 2 de dezembro de 2026', exact: true })).toBeVisible();
  await expect(agenda.locator('time[datetime="2026-12-02"]')).toHaveText(/2 de dezembro de 2026/);
  await expect(agenda.getByRole('button', { name: /Enviar intimação, vencida/ })).toHaveAttribute('aria-current', 'true');
  await expect(agenda.locator('.task-calendar-list__day.is-selected')).toContainText('2 de dezembro de 2026');

  await agenda.getByRole('button', { name: /^sexta-feira, 4 de dezembro de 2026/ }).click();
  await page.getByRole('button', { name: 'Grade', exact: true }).click();
  await expect(month.getByRole('gridcell', { name: /sexta-feira, 4 de dezembro de 2026.*hoje/ })).toHaveAttribute('aria-selected', 'true');
  await expect(month.getByRole('button', { name: /Oficiar a polícia, vence hoje/ })).toBeVisible();
});

test('moves the focused day with the keyboard', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T15:00:00.000Z'));
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 3 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();

  const todayCell = page.getByRole('gridcell', { name: /sexta-feira, 4 de dezembro de 2026.*hoje/ });
  await todayCell.getByRole('button').first().focus();
  await expect(todayCell.getByRole('button').first()).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  const previous = page.getByRole('gridcell', { name: /quinta-feira, 3 de dezembro de 2026/ });
  await expect(previous.getByRole('button').first()).toBeFocused();

  await page.keyboard.press('Home');
  const weekStart = page.getByRole('gridcell', { name: /domingo, 29 de novembro de 2026.*fora do mês/ });
  await expect(weekStart.getByRole('button').first()).toBeFocused();
  await expect(weekStart).toHaveAttribute('aria-selected', 'true');
});

test('reads the period again when the court day changes', async ({ page }) => {
  // 23:59:30 of 3 December in America/Bahia.
  await page.clock.install({ time: new Date('2026-12-04T02:59:30.000Z') });
  const calls = await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 3 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(page.getByRole('button', { name: /Enviar intimação, vencida/ })).toBeVisible();
  const reads = () => calls.filter((call) => call.query.includes('dueFrom=')).length;
  const before = reads();
  await page.clock.fastForward('01:00');
  await expect.poll(reads).toBeGreaterThan(before);
});

test('a grade cabe no celular, sem alargar a página, e o toque abre a tarefa', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-04T15:00:00.000Z'));
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 3 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();
  const month = page.getByRole('grid', { name: 'Prazos: dezembro de 2026' });
  await expect(month.getByRole('button', { name: /Enviar intimação, vencida/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(await page.locator('.task-calendar-scroll').evaluate((box) => box.scrollWidth <= box.clientWidth)).toBe(true);
  await month.getByRole('button', { name: /Certificar prazo, futuro/ }).click();
  await expect(page.getByRole('dialog', { name: 'Detalhes da tarefa' })).toBeVisible();
});

test('em tela média a grade rola dentro da própria área', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.clock.setFixedTime(new Date('2026-12-04T15:00:00.000Z'));
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items, total: 3 } } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(page.getByRole('grid', { name: 'Prazos: dezembro de 2026' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(800);
});
