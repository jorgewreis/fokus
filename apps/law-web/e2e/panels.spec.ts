import { expect, test, type Page } from '@playwright/test';
import { list, mockApi, row, signedIn } from './support';

const waiting = row({ id: 'waiting', title: 'Preparar mandado', nextStages: [{ code: 'done', name: 'Encerrada' }] });
const replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [waiting] } },
  'GET /workspaces/space/work-items/waiting/stage-history': { status: 200, body: [] },
};

/**
 * Records how dialogs were animated. Motion moves the panel with the Web Animations API, so each frame looks at the
 * animations running on dialogs and keeps the ones that move them; a dialog marked as leaving is noted too.
 */
async function watchPanels(page: Page) {
  await page.evaluate(() => {
    const seen = { moves: [] as { duration: number; transform: boolean }[], leaving: false };
    (window as unknown as { panels: typeof seen }).panels = seen;
    const known = new WeakSet<Animation>();
    const frame = () => {
      for (const dialog of document.querySelectorAll('dialog')) {
        if (dialog.hasAttribute('data-leaving')) seen.leaving = true;
        for (const animation of dialog.getAnimations()) {
          if (known.has(animation) || !(animation.effect instanceof KeyframeEffect)) continue;
          known.add(animation);
          const frames = JSON.stringify(animation.effect.getKeyframes());
          seen.moves.push({ duration: Number(animation.effect.getTiming().duration) || 0, transform: /transform|translate/.test(frames) });
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
/** Slides that took time: a transform animated over more than a frame. */
const panelState = (page: Page) => page.evaluate(() => {
  const { moves, leaving } = (window as unknown as { panels: { moves: { duration: number; transform: boolean }[]; leaving: boolean } }).panels;
  return { slides: moves.filter((move) => move.transform && move.duration > 20).length, leaving };
});

async function openTask(page: Page) {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Quadro' }).click();
  const title = page.getByRole('button', { name: 'Preparar mandado', exact: true });
  await expect(title).toBeVisible();
  await watchPanels(page);
  await title.click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Detalhes da tarefa' })).toBeVisible();
  return title;
}

test('slides the task panel in and out and gives the focus back to the card', async ({ page }) => {
  await mockApi(page, replies);
  const title = await openTask(page);
  await expect.poll(async () => (await panelState(page)).slides).toBe(1);

  await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await panelState(page)).toEqual({ slides: 2, leaving: true });
  // Before, the panel left the page at once and the focus fell to the page body.
  await expect(title).toBeFocused();
});

test('closes the task panel with Escape through the same animated way out', async ({ page }) => {
  await mockApi(page, replies);
  const title = await openTask(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await panelState(page)).leaving).toBe(true);
  await expect(title).toBeFocused();
});

test('opens and closes the task panel without sliding when the system asks for reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies);
  const title = await openTask(page);
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The exit is instant, so the panel is not even marked as leaving for a whole frame.
  expect((await panelState(page)).slides).toBe(0);
  await expect(title).toBeFocused();
});
