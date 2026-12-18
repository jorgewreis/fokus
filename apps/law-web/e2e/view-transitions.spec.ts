import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

// Etapa 4b: as trocas de visão passam pela View Transitions API (via <ViewTransition> do React). Cada chamada a
// document.startViewTransition fica registrada com seus tipos e com as animações que de fato rodaram nos
// pseudo-elementos, para provar qual movimento cada troca produz e que o resto da tela não anima.
type Recorded = { types: string[]; animations: Array<{ pseudo: string; name: string; duration: number }> | 'skipped' | null };

async function recordViewTransitions(page: Page) {
  await page.addInitScript(() => {
    const records: unknown[] = [];
    (window as unknown as { __viewTransitions: unknown[] }).__viewTransitions = records;
    const original = Document.prototype.startViewTransition;
    if (!original) return;
    Document.prototype.startViewTransition = function startViewTransition(this: Document, ...args: Parameters<typeof original>) {
      const options = args[0];
      const types = options && typeof options === 'object' && 'types' in options && options.types ? [...options.types] : [];
      const record: { types: string[]; animations: unknown } = { types, animations: null };
      records.push(record);
      const transition = original.apply(this, args);
      transition.ready.then(() => {
        record.animations = document.getAnimations()
          .map((animation) => ({ animation, effect: animation.effect as KeyframeEffect | null }))
          .filter(({ effect }) => effect?.pseudoElement?.startsWith('::view-transition'))
          .map(({ animation, effect }) => ({
            pseudo: effect!.pseudoElement!,
            name: (animation as CSSAnimation).animationName ?? '',
            duration: Number(effect!.getComputedTiming().duration),
          }));
      }, () => { record.animations = 'skipped'; });
      return transition;
    };
  });
  const read = () => page.evaluate(() => (window as unknown as { __viewTransitions: Recorded[] }).__viewTransitions);
  return {
    count: async () => (await read()).length,
    // Espera a transição de número `index` (a partir de 0) ficar pronta e devolve o que ela animou.
    at: async (index: number) => {
      await expect.poll(async () => (await read())[index]?.animations ?? null).not.toBeNull();
      return (await read())[index]!;
    },
  };
}

const names = (record: Recorded) => (record.animations === 'skipped' || !record.animations ? [] : record.animations.map((item) => item.name));

const withAccess = (permissions: string[]): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } },
});
const cnj = '0000001-59.2026.8.05.0001';
const cnj2 = '0000002-44.2026.8.05.0001';
const processItem = (id: string, number: string, className: string | null) => ({
  id, cnj: number, className, confidentialityLevel: 0, lastConsultedAt: null, lastConsultedSource: null, hasNews: false,
  situation: null, situationEditable: true, subjects: [], createdAt: '2026-12-01T12:00:00.000Z',
});
const processes: Replies = {
  ...withAccess(['process.read']),
  'GET /processes': { status: 200, body: { processes: [processItem('p1', cnj, 'Ação penal sintética'), processItem('p2', cnj2, 'Inquérito sintético')] } },
  'GET /processes/summary': { status: 200, body: {
    total: 2, withNews: 0, noSituation: 2, restricted: 0, recent: 2, situations: [{ label: null, value: 2 }],
    classes: [{ label: 'Ação penal sintética', value: 1 }, { label: 'Inquérito sintético', value: 1 }], generatedAt: '2026-12-10T12:00:00.000Z',
  } },
  [`GET /processes/${cnj}`]: { status: 200, body: { organizationId: 'org', unitId: 'unit', id: 'p1', cnj, defendantName: null, confidentialityLevel: 0, className: 'Ação penal sintética', subjects: [], legalPriorities: [], createdAt: '2026-12-01T12:00:00.000Z' } },
  [`GET /processes/${cnj2}`]: { status: 200, body: { organizationId: 'org', unitId: 'unit', id: 'p2', cnj: cnj2, defendantName: null, confidentialityLevel: 0, className: 'Inquérito sintético', subjects: [], legalPriorities: [], createdAt: '2026-12-01T12:00:00.000Z' } },
};

test('crossfades between the task views and leaves the rest of the screen still', async ({ page }) => {
  const transitions = await recordViewTransitions(page);
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [row({ id: 'a', title: 'Preparar mandado' })] } } });
  await page.goto('/tasks');
  await expect(page.getByRole('table')).toBeVisible();
  expect(await transitions.count()).toBe(0);

  await page.getByRole('button', { name: 'Quadro', exact: true }).click();
  await expect(page.getByRole('region', { name: /^Aberta: 1 tarefa/ })).toBeVisible();
  const toBoard = await transitions.at(0);
  expect(toBoard.types).toEqual(['tasks-view']);
  expect(names(toBoard)).toEqual(expect.arrayContaining(['law-vt-fade-out', 'law-vt-fade-in']));
  expect(names(toBoard)).not.toContain('law-vt-rise');

  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  expect(names(await transitions.at(1))).toContain('law-vt-fade-in');
});

test('slides the process card in and out and crossfades from one process to another', async ({ page }) => {
  const transitions = await recordViewTransitions(page);
  const calls = await mockApi(page, processes);
  await page.goto('/processes');
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });

  await page.getByRole('button', { name: cnj }).click();
  await expect(detail.getByRole('heading', { name: cnj })).toBeVisible();
  expect(names(await transitions.at(0))).toContain('law-vt-slide-in');

  await page.getByRole('button', { name: cnj2 }).click();
  await expect(detail.getByRole('heading', { name: cnj2 })).toBeVisible();
  const swapped = await transitions.at(1);
  expect(swapped.types).toEqual(['process-swap']);
  const swap = names(swapped);
  expect(swap).toEqual(expect.arrayContaining(['law-vt-fade-out', 'law-vt-fade-in']));
  expect(swap).not.toContain('law-vt-slide-in');

  await detail.getByRole('button', { name: 'Fechar' }).click();
  await expect(detail).toHaveCount(0);
  expect(names(await transitions.at(2))).toContain('law-vt-slide-out');
  // O foco volta ao processo que abriu o card, como antes do card ganhar a animação de saída.
  await expect(page.getByRole('button', { name: cnj2 })).toBeFocused();

  // Um filtro navega pelo roteador (também uma transição do React), mas nada de nomeado muda: nenhuma animação.
  await page.getByRole('combobox', { name: 'Filtrar por classe' }).selectOption('Inquérito sintético');
  await expect(page).toHaveURL(/classe=/);
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes' && call.query.includes('class='))).toBe(true);
  await expect(page.getByRole('button', { name: cnj2 })).toBeVisible();
  expect(await transitions.count()).toBe(3);
});

test('closes the card with Escape through the same exit transition', async ({ page }) => {
  const transitions = await recordViewTransitions(page);
  await mockApi(page, processes);
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('heading', { name: cnj })).toBeVisible();
  // O Escape vale a partir de quando o foco entra no card. Na primeira abertura o React espera a fonte do título carregar
  // antes dos efeitos de layout, então o card pode aparecer alguns milissegundos antes de receber o foco.
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector('dialog[open]')?.contains(document.activeElement)))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  expect(names(await transitions.at(1))).toContain('law-vt-slide-out');
});

test('animates the content only when the menu switches modules', async ({ page }) => {
  const transitions = await recordViewTransitions(page);
  await mockApi(page, processes);
  await page.goto('/processos/acervo');
  await expect(page.getByRole('button', { name: cnj })).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await nav.getByRole('button', { name: 'Expedições', exact: true }).click();
  await nav.getByRole('link', { name: 'Painel', exact: true }).click();
  await expect(page).toHaveURL(/\/expedicoes$/);
  const toModule = await transitions.at(0);
  expect(toModule.types).toEqual(['module-switch']);
  expect(names(toModule)).toEqual(expect.arrayContaining(['law-vt-fade-out', 'law-vt-rise']));

  // Dentro do módulo, o painel lateral navega sem animar o conteúdo.
  await page.getByRole('link', { name: 'Tarefas e expedições', exact: true }).click();
  await expect(page).toHaveURL(/\/expedicoes\/tarefas$/);
  await expect(page.getByRole('group', { name: 'Visão da lista' })).toBeVisible();
  expect(await transitions.count()).toBe(1);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('swaps the card and the views at once', async ({ page }) => {
    const transitions = await recordViewTransitions(page);
    await mockApi(page, { ...processes, 'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [row({ id: 'a', title: 'Preparar mandado' })] } } });
    await page.goto('/processes');
    await page.getByRole('button', { name: cnj }).click();
    await expect(page.getByRole('dialog', { name: 'Detalhe do processo' }).getByRole('heading', { name: cnj })).toBeVisible();
    // A transição acontece (o React não sabe da preferência), mas cada animação dela dura zero.
    const opened = await transitions.at(0);
    expect(opened.animations).not.toBe('skipped');
    const animations = opened.animations as Exclude<Recorded['animations'], 'skipped' | null>;
    expect(animations.map((item) => item.name)).toContain('law-vt-slide-in');
    expect(animations.map((item) => item.duration)).toEqual(animations.map(() => 0));

    // As visões das tarefas, na mesma página, também trocam sem movimento.
    await page.goto('/tasks');
    await page.getByRole('button', { name: 'Quadro', exact: true }).click();
    const swapped = await transitions.at(0);
    const swapAnimations = swapped.animations as Exclude<Recorded['animations'], 'skipped' | null>;
    expect(swapAnimations.length).toBeGreaterThan(0);
    expect(swapAnimations.map((item) => item.duration)).toEqual(swapAnimations.map(() => 0));
  });
});
