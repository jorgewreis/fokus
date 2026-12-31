import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Processos ligados (31/12/2026): a linha na ficha, trazer dados e desmembrar. Nomes e números fictícios.
const [action, inquiry, arrest, severed] = ['0000300-36.2026.8.05.0001', '0000200-81.2026.8.05.0001', '0000100-29.2026.8.05.0001', '0000410-35.2026.8.05.0001'];
const base = `/processes/${encodeURIComponent(action!)}`;
const item = { id: 'p1', cnj: action, className: 'Ação Penal', confidentialityLevel: 0, lastConsultedAt: null, lastConsultedSource: null, hasNews: false, situationEditable: true, situation: null, subjects: [], createdAt: '2026-12-01T12:00:00.000Z', sector: null };
const node = (relation: string, cnj: string | null, more: object = {}) => ({ linkId: null, relation, cnj, className: cnj && 'Classe', situation: null, people: [], reason: null, since: null, ...more });
const family = { suggestions: [], items: [node('origin', arrest!, { className: 'Auto de Prisão em Flagrante', situation: 'Arquivado Definitivamente' }),
  node('origin', inquiry!, { linkId: 'l1', className: 'Inquérito Policial', people: ['Sicrano Modelo Lima'], since: '2026-12-31T15:00:00.000Z' }), node('current', action!, { className: 'Ação Penal' }),
  node('severed', severed!, { linkId: 'l2', className: 'Ação Penal', situation: 'Suspenso', people: ['Carlos Hipotético Alves'], reason: 'absent', since: '2026-12-31T15:00:00.000Z' }), node('support', null, { linkId: 'l3' })] };
const alone = { items: [node('current', action!)], suggestions: [{ cnj: inquiry, className: 'Inquérito Policial', kind: 'succession', common: 2 }] };
const person = (personId: string, fullName: string, more: object = {}) => ({ personId, fullName, from: 'Investigado', to: 'Réu', linked: false, refusal: null, custody: null, lists: [], charges: [], ...more });
const preview = { cnj: inquiry, className: 'Inquérito Policial', situation: null, kind: 'succession', kinds: ['succession'], subjects: ['Furto'], priorities: ['elderly'], secrecy: 1, people: [
  person('ana', 'Fulana Fictícia da Silva', { from: 'Indiciado', custody: { type: 'preventive', startedOn: '2026-07-19' }, charges: [{ id: 'c1', title: 'Furto qualificado', reference: 'Código Penal, art. 155, § 4º', factOn: '2026-07-18', exists: false }] }),
  person('bia', 'Beltrana Exemplo Souza', { lists: ['Comparecimento periódico em juízo'], charges: [{ id: 'c2', title: 'Receptação', reference: 'Código Penal, art. 180', factOn: null, exists: true }] }),
  person('leo', 'Leo Modelo Lima', { refusal: 'underage' }), person('vera', 'Vera Exemplo Santos', { from: 'Vítima', to: 'Vítima' })] };
const severance = { today: '2026-12-31', lists: [{ id: 'lista', name: 'Suspensos por citação em edital', suggested: true }, { id: 'outra', name: 'Outra', suggested: false }],
  defendants: [{ personId: 'ana', fullName: 'Fulana Fictícia da Silva', custody: { type: 'preventive', startedOn: '2026-07-19' }, lists: [], charges: 1, refusal: null }, { personId: 'caio', fullName: 'Carlos Hipotético Alves', custody: null, lists: [], charges: 1, refusal: null }],
  others: [{ personId: 'lia', fullName: 'Lia Advogada', role: 'Advogado de defesa', suggested: false, refusal: null }, { personId: 'vera', fullName: 'Vera Exemplo Santos', role: 'Vítima', suggested: true, refusal: null }] };
const replies = (links: object, more: Replies = {}, permissions = ['process.read', 'process.create', 'person.read']): Replies => ({
  ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } }, 'GET /processes': { status: 200, body: { processes: [item] } },
  [`GET ${base}`]: { status: 200, body: { ...item, legalPriorities: [], subjectCodes: [], competence: 'criminal' } }, [`GET ${base}/people`]: { status: 200, body: { people: [], formerDefendants: [] } },
  [`GET ${base}/links`]: { status: 200, body: links }, [`GET ${base}/links/preview`]: { status: 200, body: preview }, [`GET ${base}/severance`]: { status: 200, body: severance }, ...more });
async function open(page: Page, answers: Replies, width = 1280, query = '') {
  await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, answers);
  await page.goto(`/processos/${action}${query}`);
  return calls;
}
const block = (page: Page) => page.getByRole('region', { name: 'Processos ligados' });
const sent = (calls: { key: string; body?: unknown }[], key: string) => calls.findLast((call) => call.key.startsWith(key))?.body;

test('a ficha mostra a linha inteira, quem ficou, o desmembrado e o de apoio sem revelar o sigiloso', async ({ page }) => {
  await open(page, replies(family));
  const steps = block(page).locator('.pl-line li');
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(0)).toContainText('Auto de Prisão em Flagrante');
  await expect(steps.nth(1)).toContainText('Sicrano Modelo Lima ficou neste processo');
  await expect(steps.nth(2)).toContainText('Este processo');
  await expect(steps.nth(3)).toContainText('Desmembrado: Carlos Hipotético Alves');
  await expect(steps.nth(3)).toContainText('CPP, art. 366');
  await expect(steps.nth(1).getByRole('link', { name: inquiry })).toHaveAttribute('href', `/processos/${inquiry}`);
  await expect(block(page).locator('.pl-support li')).toContainText('Processo com sigilo');
  await expect(steps.nth(0).getByRole('button')).toHaveCount(0);
});

test('a sugestão abre a conferência, com tudo marcado, e o crime de quem fica não vem', async ({ page }) => {
  const calls = await open(page, replies(alone, { [`POST ${base}/links`]: { status: 204, body: null } }));
  await block(page).getByRole('button', { name: 'Conferir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Conferir antes de trazer' });
  await expect(dialog.getByRole('checkbox', { name: /Fulana Fictícia/ }).first()).toBeChecked();
  await expect(dialog).toContainText('Indiciado → Réu');
  await expect(dialog).toContainText('desde 19/07/2026: passa para cá, com o histórico');
  await expect(dialog).toContainText('Comparecimento periódico em juízo: passa para cá');
  await expect(dialog.getByRole('checkbox', { name: /Receptação/ })).toHaveAccessibleName(/Já cadastrado aqui/);
  await expect(dialog.getByRole('checkbox', { name: /Leo Modelo Lima/ })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /^Beltrana/ }).uncheck();
  await expect(dialog.getByRole('checkbox', { name: /Receptação/ })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /Copiar as prioridades/ }).uncheck();
  await dialog.getByRole('button', { name: 'Trazer os dados' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent(calls, `POST ${base}/links`)).toEqual({ cnj: inquiry, kind: 'succession', people: ['ana', 'vera'], charges: ['c1'], archive: true, subjects: true, priorities: false, secrecy: true, shownSecrecy: 1 });
});

test('a recusa do servidor aparece na janela, sem perder a escolha', async ({ page }) => {
  await open(page, replies(alone, { [`POST ${base}/links`]: { status: 409, body: { error: 'custody_already_active' } } }));
  await block(page).getByRole('button', { name: 'Conferir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Conferir antes de trazer' });
  await dialog.getByRole('checkbox', { name: /Vera/ }).uncheck();
  await dialog.getByRole('button', { name: 'Trazer os dados' }).click();
  await expect(dialog.getByRole('alert')).toContainText('já tem prisão ativa nos dois processos');
  await expect(dialog.getByRole('checkbox', { name: /Vera/ })).not.toBeChecked();
});

test('dados mudados no meio: a janela relê e mantém o aviso e a escolha', async ({ page }) => {
  await open(page, replies(alone, { [`POST ${base}/links`]: { status: 409, body: { error: 'process_link_changed' } } }));
  await block(page).getByRole('button', { name: 'Conferir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Conferir antes de trazer' });
  await dialog.getByRole('checkbox', { name: /Vera/ }).uncheck();
  const again = page.waitForResponse((response) => response.url().includes('/links/preview'));
  await dialog.getByRole('button', { name: 'Trazer os dados' }).click();
  await again;
  await page.waitForTimeout(200);
  await expect(dialog.getByRole('alert')).toContainText('Os dados mudaram');
  await expect(dialog.getByRole('checkbox', { name: /Vera/ })).not.toBeChecked();
});

test('na mesma fase, a unidade diz o que o outro processo é, e arquivar começa desmarcado', async ({ page }) => {
  const calls = await open(page, replies(alone, { [`GET ${base}/links/preview`]: { status: 200, body: { ...preview, kind: 'support', kinds: ['support', 'succession'] } } }));
  await block(page).getByRole('button', { name: 'Conferir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Conferir antes de trazer' });
  const choice = dialog.getByLabel('O que ele é para este processo');
  await expect(choice).toHaveValue('support');
  await expect(dialog.getByRole('checkbox', { name: /Arquivar a origem/ })).toHaveCount(0);
  await choice.selectOption('succession');
  await expect.poll(() => calls.filter((call) => call.key.startsWith(`GET ${base}/links/preview`)).length).toBeGreaterThan(1);
});

test('trazer dados procura por número ou nome e não oferece o próprio processo', async ({ page }) => {
  await open(page, replies({ ...alone, suggestions: [] }, { 'GET /processes': { status: 200, body: { processes: [item, { ...item, id: 'p2', cnj: inquiry, className: 'Inquérito Policial' }] } } }));
  await block(page).getByRole('button', { name: 'Trazer dados' }).click();
  await page.getByRole('searchbox', { name: 'Outro processo da unidade' }).fill('Fulana');
  const options = page.locator('.pl-picker li button');
  await expect(options).toHaveCount(1);
  await options.click();
  await expect(page.getByRole('dialog', { name: 'Conferir antes de trazer' })).toContainText(inquiry!);
});

test('desmembra réu por réu, com a suspensão do art. 366 e a lista', async ({ page }) => {
  const calls = await open(page, replies({ ...alone, suggestions: [] }, { [`POST ${base}/severance`]: { status: 201, body: { cnj: severed } } }));
  await block(page).getByRole('button', { name: 'Desmembrar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Desmembrar o processo' });
  const send = dialog.getByRole('button', { name: 'Desmembrar', exact: true });
  await dialog.getByLabel('Número do novo processo').fill(severed!);
  await send.click();
  await expect(dialog.getByRole('alert')).toHaveText('Escolha quem vai para o novo processo.');
  const carlos = dialog.getByRole('group', { name: 'Carlos Hipotético Alves' });
  await carlos.getByRole('radio', { name: 'Vai para o novo' }).check();
  await carlos.getByRole('checkbox', { name: /Suspenso por citação em edital/ }).check();
  await carlos.getByLabel('Suspenso desde').fill('2026-11-10');
  await expect(dialog.getByLabel('Lista de controle dos suspensos')).toHaveValue('lista');
  await expect(dialog.getByRole('checkbox', { name: /Lia Advogada/ })).not.toBeChecked();
  await send.click();
  await expect(dialog).toHaveCount(0);
  expect(sent(calls, `POST ${base}/severance`)).toEqual({ cnj: severed, reason: 'absent', defendants: ['caio'], others: ['vera'], suspended: [{ personId: 'caio', startedOn: '2026-11-10', listId: 'lista' }] });
});

test('desfazer avisa que o que foi trazido continua', async ({ page }) => {
  const calls = await open(page, replies(family, { [`DELETE ${base}/links/l1`]: { status: 204, body: null } }));
  await block(page).locator('.pl-line li').nth(1).getByRole('button', { name: 'Desfazer ligação' }).click();
  const dialog = page.getByRole('dialog', { name: 'Desfazer a ligação?' });
  await expect(dialog).toContainText('continuam onde estão agora');
  await dialog.getByRole('button', { name: 'Desfazer ligação' }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.some((call) => call.key === `DELETE ${base}/links/l1`)).toBe(true);
});

test('quem só consulta vê a linha sem botões, e nada quando não há ligação', async ({ page }) => {
  await open(page, replies(family, {}, ['process.read']));
  await expect(block(page).locator('.pl-line li')).toHaveCount(4);
  await expect(block(page).getByRole('button')).toHaveCount(0);
  await open(page, replies({ ...alone, suggestions: [] }, {}, ['process.read']));
  await expect(page.getByRole('tab', { name: 'Dados' })).toBeVisible();
  await expect(block(page)).toHaveCount(0);
});

test('o cadastro com processo de origem abre a ficha na conferência', async ({ page }) => {
  await open(page, replies({ ...alone, suggestions: [] }), 1280, `?origem=${inquiry}`);
  await expect(page.getByRole('dialog', { name: 'Conferir antes de trazer' })).toContainText('Fulana Fictícia da Silva');
});

for (const [name, theme] of [['claro', 'light'], ['escuro', 'dark']] as const) {
  test(`cabe em 360 px e tem contraste, tema ${name}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, replies(family), 360);
    await expect(block(page)).toBeVisible();
    await block(page).screenshot({ path: `/tmp/ficha-ligados-${theme}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    expect((await worstContrast(page, block(page), '.pl-block')).filter((entry) => entry.ratio < 4.5)).toEqual([]);
    await block(page).getByRole('button', { name: 'Desmembrar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Desmembrar o processo' });
    await expect(dialog.getByRole('group').first()).toBeVisible();
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    expect((await worstContrast(page, dialog, '.pd-modal')).filter((entry) => entry.ratio < 4.5)).toEqual([]);
    await page.screenshot({ path: `/tmp/ligados-${theme}.png` });
  });
}
