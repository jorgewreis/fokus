import { expect, test, type Page } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

/** Synthetic replies for the four essential flows of REI-623 (list, filters, create, detail). */
const prototype = {
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: { ...authorization, permissions: [...authorization.permissions, 'work.create'] },
  },
  'GET /workspaces/space/work-items/loose/stage-history': { status: 200, body: [] },
};

const group = (page: Page, name: RegExp) => page.getByRole('button', { name });

async function openGroupedList(page: Page) {
  await mockApi(page, prototype);
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  await expect(group(page, /Tarefas avulsas/)).toHaveAttribute('aria-expanded', 'true');
  await expect(group(page, /Ofício sintético · criada em 20\/11\/2026/)).toHaveAttribute('aria-expanded', 'true');
  await expect(group(page, /Expedição · Carta sintética/)).toHaveAttribute('aria-expanded', 'false');
}

async function demonstrateFilters(page: Page) {
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  const mine = page.getByRole('button', { name: 'Minhas' });
  await mine.click();
  await expect(mine).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status', { name: 'Filtros ativos' })).toContainText('Minhas tarefas');
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await expect(page.locator('#task-filters')).toBeVisible();
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('task');
  await expect(page.getByRole('status', { name: 'Filtros ativos' })).toContainText('Tipo: Tarefa');
}

async function demonstrateCreateAndDetail(page: Page) {
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const create = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await expect(create).toBeVisible();
  await expect(create.getByText('Associe a tarefa a um processo e revise os dados antes de confirmar.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(create).toHaveCount(0);

  const actions = page.getByRole('button', { name: 'Ações de Certidão avulsa' });
  await actions.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await actions.click();
  const openDetail = page.getByRole('button', { name: 'Detalhes de Certidão avulsa' });
  await openDetail.evaluate((element: HTMLButtonElement) => element.click());
  const detail = page.getByRole('dialog', { name: 'Detalhes da tarefa' });
  await expect(detail).toBeVisible();
  const context = detail.getByRole('region', { name: 'Contexto do processo' });
  await expect(context).toContainText('0000001-00.2026.8.05.0001');
  await expect(context).toContainText('Situação: Aberta');
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
}

test('desktop demonstrates grouped list, filters, contextual create and detail with keyboard', async ({ page }) => {
  await openGroupedList(page);

  await group(page, /Expedição · Carta sintética/).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('cell', { name: /^Preparar mandado/ })).toBeVisible();

  await demonstrateFilters(page);
  await demonstrateCreateAndDetail(page);
});

test('mobile demonstrates the same essential flows without sideways page scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openGroupedList(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await group(page, /Expedição · Carta sintética/).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('cell', { name: /^Preparar mandado/ })).toBeVisible();

  await demonstrateFilters(page);
  await demonstrateCreateAndDetail(page);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
