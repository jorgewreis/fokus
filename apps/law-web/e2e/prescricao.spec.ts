import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Imputações e prescrição (28/12/2026): etiqueta dupla com data e risco, aba da ficha, busca do crime, sentença com multa e suspensão. Dados fictícios.
const cnj = (n: number) => `000000${n}-00.2026.8.05.0001`;
const prescription = (more: object) => ({ state: 'running', limitOn: '2028-08-04', risk: 'low', suspendedOn: null, crime: 'Furto simples', charges: 1, ...more });
const item = (n: number, of: object | null) => ({
  id: `p${n}`, cnj: cnj(n), className: 'Ação Penal - Procedimento Ordinário', confidentialityLevel: 0, lastConsultedAt: null, lastConsultedSource: null, hasNews: false, situationEditable: true,
  situation: { text: 'Em andamento', movement: null, date: null, origin: 'manual' }, subjects: ['Assunto sintético'], createdAt: '2026-12-01T12:00:00.000Z', sector: null, prescription: of && prescription(of),
});
const items = [item(1, {}), item(2, { risk: 'medium', limitOn: '2027-10-01' }), item(3, { risk: 'high', limitOn: '2027-03-01', charges: 2 }), item(4, { state: 'expired', risk: null, limitOn: '2026-12-01' }),
  item(5, { state: 'suspended', limitOn: null, risk: null, suspendedOn: '2026-08-05' }), item(6, { state: 'incomplete', limitOn: null, risk: null }), item(7, null)];
const theft = {
  code: 'cp-155', law: 'Código Penal', lawReference: 'Decreto-Lei nº 2.848/1940', device: 'art. 155, caput', name: 'Furto simples', sourceUrl: 'https://www.planalto.gov.br/', checkedOn: '2026-12-28', note: null, fixedTermYears: null,
  versions: [{ from: '1942-01-01', minDays: 360, maxDays: 1440, kind: 'reclusion', by: 'Redação original' }, { from: '2026-05-04', minDays: 360, maxDays: 2160, kind: 'reclusion', by: 'Lei nº 15.397/2026' }], heinous: null,
};
const input = {
  provisionCode: 'cp-155', crime: null, device: null, manualMaxDays: null, factOn: '2020-03-10', termOn: null, termReason: null, attempted: false, increase: null, decrease: null, heinous: null, sexualViolenceAgainstWoman: false,
  imprescriptible: false, receivedOn: '2020-08-05', pronouncedOn: null, pronouncementConfirmedOn: null, stage: 'instruction', expectedSentenceOn: null, sentenceKind: null, sentenceOn: null, sentencePublishedOn: null, appealDecisionOn: null, fineOnly: false, appliedDays: null,
  regime: null, fineDays: null, fineNumerator: null, fineDenominator: null, finalForProsecutionOn: null, finalOn: null, closeReason: null,
};
const charge = {
  id: 'c1', ...input, title: 'Furto simples', reference: 'Código Penal, art. 155, caput', heinousSuggested: 'none', review: 'none', reviewedOn: null, version: '1', fingerprint: 'f1', fine: null,
  prescription: { state: 'running', limitOn: '2028-08-04', risk: 'low', reasons: ['Faltam 585 dias'], missing: [], warnings: [], suspendedOn: null, remainingDays: 585,
    steps: [{ label: 'Prazo', value: '8 anos (Código Penal, art. 109, IV)' }, { label: 'Contagem desde', value: '05/08/2020 (recebimento da denúncia)' }] },
};
const defendant = (more: object = {}) => ({ personId: 'a1', fullName: 'Ana Fictícia', hasBirthDate: false, charges: [charge], suspensions: [], ...more });
const path = (n: number) => `/processes/${cnj(n)}`;
const replies = (permissions: string[] = ['process.create', 'person.read', 'process.prescription.review']): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', ...permissions] } },
  'GET /processes': (url) => {
    const q = url.searchParams.get('q');
    const found = q ? items.filter((entry) => entry.cnj === q) : url.searchParams.get('prescription') === 'high' ? [items[2]!] : items;
    return { status: 200, body: { processes: found, total: found.length, page: 1, pageSize: 50 } };
  },
  'GET /process-sectors': { status: 200, body: { sectors: [] } },
  'GET /processes/summary': { status: 200, body: { total: 7, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations: [{ label: 'Em andamento', value: 7 }], classes: [{ label: 'Ação Penal', value: 7 }],
    prescription: { expired: 1, high: 1, medium: 1, low: 1, suspended: 1, incomplete: 1 }, generatedAt: '2026-12-28T12:00:00.000Z' } },
  'GET /processes/consultation-health': { status: 200, body: { available: true, pending: 0, running: 0, failed: 0, oldestPendingAt: null } },
  'GET /penal-provisions': (url) => ({ status: 200, body: { laws: [{ code: 'cp', name: 'Código Penal', reference: 'Decreto-Lei nº 2.848/1940' }], provisions: url.searchParams.get('q') || url.searchParams.get('law') ? [theft] : [], custom: [] } }),
  [`GET ${path(1)}`]: { status: 200, body: { id: 'p1', cnj: cnj(1), className: null, confidentialityLevel: 0, legalPriorities: [], lockedLegalPriorities: [], subjects: [], subjectCodes: [] } },
  [`GET ${path(1)}/charges`]: { status: 200, body: { defendants: [defendant()] } },
});
async function open(page: Page, to: string, width = 1280, answers: Replies = replies()) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, answers);
  await page.goto(to);
  return calls;
}
const tag = (page: Page, text: string) => page.locator('.double-tag', { hasText: text });
const block = (page: Page) => page.getByRole('region', { name: 'Imputações de Ana Fictícia' });

test('a lista mostra data e risco, e o filtro fica no endereço', async ({ page }) => {
  await open(page, '/processos/acervo');
  await expect(tag(page, '04/08/2028')).toContainText('risco baixo');
  await expect(tag(page, '01/03/2027')).toContainText('risco alto');
  await expect(tag(page, 'venceu em 01/12/2026')).toContainText('conferir');
  await expect(tag(page, 'suspensa')).toContainText('desde 05/08/2026');
  await expect(tag(page, 'sem conta')).toContainText('falta dado');
  await expect(page.locator('.double-tag')).toHaveCount(6);
  await page.getByRole('combobox', { name: 'Filtrar por prescrição' }).selectOption({ label: 'Risco alto' });
  await expect(page).toHaveURL(/prescricao=high/);
  await expect(page.locator('.processes-table tbody tr')).toHaveCount(1);
});

test('o painel conta por risco e abre a mesma lista', async ({ page }) => {
  await open(page, '/processos');
  const card = page.getByRole('region', { name: 'Prescrição' });
  await expect(card.getByRole('link', { name: 'Prazo vencido, conferir: 1. Abrir no acervo' })).toHaveAttribute('href', '/processos/acervo?prescricao=expired');
  await expect(card).toContainText('Processo sem imputação cadastrada não entra na conta');
});

test('o aviso abre a aba com a conta aberta, e quem tem a permissão a confere', async ({ page }) => {
  const reviewed = { ...charge, review: 'current', reviewedOn: '2026-12-28' };
  let current: object = charge;
  const calls = await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(), [`GET ${path(1)}/charges`]: () => ({ status: 200, body: { defendants: [defendant({ charges: [current] })] } }),
    [`POST ${path(1)}/charges/c1/review`]: () => { current = reviewed; return { status: 200, body: { defendants: [defendant({ charges: [reviewed] })] } }; } });
  await expect(page.getByRole('tab', { name: 'Imputações' })).toHaveAttribute('aria-selected', 'true');
  await expect(block(page)).toContainText('Faltam 585 dias.');
  await expect(block(page)).toContainText('Sem data de nascimento no cadastro');
  await block(page).getByText('Como o prazo foi calculado').click();
  await expect(block(page)).toContainText('8 anos (Código Penal, art. 109, IV)');
  await expect(page.getByText(/prescrit[oa]\b/i)).toHaveCount(0);
  await block(page).getByRole('button', { name: 'Conferi a conta' }).click();
  await expect(block(page)).toContainText('Conta conferida em 28/12/2026.');
  expect(calls.find((call) => call.key === `POST ${path(1)}/charges/c1/review`)?.body).toEqual({ fingerprint: 'f1' });
});

test('quem só lê vê a conta, sem alterar nem conferir', async ({ page }) => {
  await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, replies(['person.read']));
  await expect(block(page)).toContainText('Furto simples');
  await expect(block(page).getByRole('button')).toHaveCount(0);
});

test('conferir é do perfil: quem só define os prazos dos alertas não confere', async ({ page }) => {
  await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, replies(['process.create', 'person.read', 'process.alerts.manage']));
  await expect(block(page).getByRole('button', { name: 'Alterar a imputação de Furto simples' })).toBeVisible();
  await expect(block(page).getByRole('button', { name: 'Conferi a conta' })).toHaveCount(0);
});

test('dados para a Guia: o que a sentença trouxe, o que falta e a cópia', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const convicted = { ...charge, sentenceKind: 'conviction', sentenceOn: '2026-11-03', sentencePublishedOn: '2026-11-05', appliedDays: 720, regime: 'open', fineDays: 10, fineNumerator: 1, fineDenominator: 30,
    fine: { amountCents: 34_833, wageCents: 104_500, wageFrom: '2020-02-01', wageBy: null, missing: [] } };
  await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(['person.read']), [`GET ${path(1)}/charges`]: { status: 200, body: { defendants: [defendant({ charges: [convicted] })] } } });
  const guide = block(page).locator('.pd-guide');
  await guide.getByText('Dados para a Guia').click();
  await expect(guide).toContainText('O Law não emite a Guia.');
  await expect(guide).toContainText('Faltam 2 dados');
  for (const [label, value] of [['Data do fato', '10/03/2020'], ['Hediondo', 'Não'], ['Sentença', 'Condenatória, de 03/11/2026'], ['Pena aplicada', '2 anos'], ['Regime inicial', 'Aberto'], ['Dias-multa', '10'], ['Trânsito em julgado', 'Não informado']] as const) {
    await expect(guide.locator('dl > div', { has: page.getByText(label, { exact: true }) }).locator('dd')).toContainText(value);
  }
  await guide.getByRole('button', { name: 'Copiar os dados' }).click();
  await expect(guide.getByRole('status')).toHaveText('Dados copiados.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Réu: Ana Fictícia');
});

test('sem acesso a pessoas, a aba não aparece', async ({ page }) => {
  await open(page, `/processos/${cnj(1)}`, 1280, replies([]));
  await expect(page.getByRole('tab', { name: 'Dados' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Imputações' })).toHaveCount(0);
});

test('nova imputação: busca pelo artigo, mostra a pena da data do fato e grava a sentença com a multa', async ({ page }) => {
  const calls = await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(), [`POST ${path(1)}/charges`]: { status: 200, body: { defendants: [defendant()] } } });
  await block(page).getByRole('button', { name: 'Nova imputação' }).click();
  const form = page.getByRole('form', { name: 'Imputação' });
  await expect(form.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await form.getByLabel('Buscar crime').fill('155');
  await form.getByRole('button', { name: /Furto simples/ }).click();
  await expect(form).toContainText('a 6 anos (Lei nº 15.397/2026, em vigor)');
  await form.getByRole('textbox', { name: 'Data do fato' }).fill('2020-03-10');
  await expect(form).toContainText('a 4 anos (Redação original, na data do fato)');
  await form.getByLabel('Recebimento da denúncia').fill('2020-08-05');
  await form.getByText('Sentença', { exact: true }).click();
  await form.getByLabel('Tipo').selectOption({ label: 'Condenatória' });
  await form.getByRole('textbox', { name: 'Data da sentença' }).fill('2024-01-10');
  await form.getByLabel('Dias-multa').fill('10');
  await form.getByLabel('Valor do dia-multa').selectOption('1/30');
  await form.getByRole('group', { name: 'Pena aplicada, sem o acréscimo da continuidade' }).getByLabel('Anos').fill('1');
  await form.getByRole('group', { name: 'Pena aplicada, sem o acréscimo da continuidade' }).getByLabel('Meses').fill('2');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form).toBeHidden();
  expect(calls.find((call) => call.key === `POST ${path(1)}/charges`)?.body).toEqual({ personId: 'a1',
    charge: { ...input, stage: null, sentenceKind: 'conviction', sentenceOn: '2024-01-10', appliedDays: 420, fineDays: 10, fineNumerator: 1, fineDenominator: 30 } });
});

test('dado recusado: a tela diz o campo e guarda o que foi digitado', async ({ page }) => {
  await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(), [`PUT ${path(1)}/charges/c1`]: { status: 422, body: { error: 'invalid_charge', fields: ['receivedOn'] } } });
  await block(page).getByRole('button', { name: 'Alterar a imputação de Furto simples' }).click();
  const form = page.getByRole('form', { name: 'Imputação' });
  await expect(form).toContainText('Furto simples');
  await form.getByLabel('Recebimento da denúncia').fill('2020-01-01');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form.getByRole('alert')).toContainText('o recebimento da denúncia');
  await expect(form.getByLabel('Recebimento da denúncia')).toHaveValue('2020-01-01');
});

test('alteração de outra pessoa não é apagada, e campo recusado em seção fechada aparece', async ({ page }) => {
  const calls = await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(), [`PUT ${path(1)}/charges/c1`]: { status: 409, body: { error: 'charge_changed' } } });
  await block(page).getByRole('button', { name: 'Alterar a imputação de Furto simples' }).click();
  const form = page.getByRole('form', { name: 'Imputação' });
  const section = form.getByText('Ajustes da pena e do prazo');
  await section.click();
  await form.getByLabel('Contar de outra data, porque').selectOption('permanent');
  await section.click();
  await expect(form.getByLabel('Termo inicial')).toBeHidden();
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form.getByLabel('Termo inicial')).toBeVisible();
  expect(calls.some((call) => call.key.startsWith('PUT'))).toBe(false);
  await form.getByLabel('Termo inicial').fill('2020-04-01');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form.getByRole('alert')).toContainText('Outra pessoa alterou esta imputação');
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toMatchObject({ version: '1', charge: { termReason: 'permanent', termOn: '2020-04-01' } });
});

test('crime fora do catálogo: a unidade informa o crime e a pena', async ({ page }) => {
  const calls = await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(), [`POST ${path(1)}/charges`]: { status: 200, body: { defendants: [defendant()] } } });
  await block(page).getByRole('button', { name: 'Nova imputação' }).click();
  const form = page.getByRole('form', { name: 'Imputação' });
  await form.getByRole('button', { name: 'Informar outro crime' }).click();
  await form.getByLabel('Crime', { exact: true }).fill('Crime ambiental');
  await form.getByLabel('Lei e artigo').fill('Lei nº 9.605/1998, art. 54');
  await form.getByRole('spinbutton', { name: 'Anos' }).fill('4');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => (calls.find((call) => call.key === `POST ${path(1)}/charges`)?.body as { charge: object } | undefined)?.charge).toMatchObject({ provisionCode: null, crime: 'Crime ambiental', manualMaxDays: 1440 });
});

test('suspensão: registra, explica a Súmula 415 e só apaga depois de confirmar', async ({ page }) => {
  const suspension = { id: 's1', startedOn: '2024-01-01', endedOn: null, reason: 'absent_defendant' };
  let kept: object[] = [suspension];
  const calls = await open(page, `/processos/${cnj(1)}?aba=imputacoes`, 1280, { ...replies(), [`GET ${path(1)}/charges`]: () => ({ status: 200, body: { defendants: [defendant({ suspensions: kept })] } }),
    [`DELETE ${path(1)}/charge-suspensions/s1`]: () => { kept = []; return { status: 200, body: { defendants: [defendant()] } }; } });
  await expect(block(page)).toContainText('Prazo suspenso de 01/01/2024 em diante');
  await block(page).getByRole('list', { name: 'Suspensões do prazo' }).getByRole('button', { name: 'Alterar' }).click();
  const form = page.getByRole('form', { name: 'Suspensão do prazo' });
  await expect(form).toContainText('Súmula 415');
  await form.getByRole('button', { name: 'Apagar' }).click();
  expect(calls.some((call) => call.key.startsWith('DELETE'))).toBe(false);
  await form.getByRole('button', { name: 'Confirmar e apagar' }).click();
  await expect(block(page)).not.toContainText('Prazo suspenso de');
});

for (const width of [360, 768]) {
  test(`lista, aba e formulário cabem em ${width} px`, async ({ page }) => {
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await open(page, '/processos/acervo', width);
    await expect(tag(page, 'venceu em 01/12/2026')).toBeVisible();
    await fits();
    await page.goto(`/processos/${cnj(1)}?aba=imputacoes`);
    await expect(block(page)).toContainText('Furto simples');
    await fits();
    await block(page).getByRole('button', { name: 'Alterar a imputação de Furto simples' }).click();
    const dialog = page.getByRole('dialog', { name: 'Alterar imputação' });
    await expect(dialog).toContainText('Furto simples');
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`contraste da aba e das etiquetas no tema ${theme}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, '/processos/acervo');
    await expect(page.locator('.double-tag')).toHaveCount(6);
    await expect.poll(async () => (await worstContrast(page, page.locator('.processes-table tbody'), '.processes-table tbody')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
    await page.goto(`/processos/${cnj(1)}?aba=imputacoes`);
    await expect(block(page)).toContainText('Furto simples');
    await expect.poll(async () => (await worstContrast(page, block(page), '.pd-charges')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });
}

// Competências (29/12/2026): sem a competência criminal, só o processo que já tem imputação mostra a prescrição.
const use = (prescription: 'kept' | 'none'): Replies => ({ 'GET /unit/competences': { status: 200, body: { competences: [], canManage: false, prescription } } });
test('sem a competência, quem tem imputação segue com ela, e quem não tem não recebe a oferta', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, { ...replies(), ...use('kept') });
  await page.goto(`/processos/${cnj(1)}?aba=imputacoes`);
  await expect(page.getByRole('tabpanel').getByText('Furto simples').first()).toBeVisible();
  await mockApi(page, { ...replies(), ...use('kept'), [`GET ${path(1)}/charges`]: { status: 200, body: { defendants: [defendant({ charges: [] })] } } });
  await page.goto(`/processos/${cnj(1)}?aba=imputacoes`);
  await expect(page.getByText('não usa mais uma competência com controle de prescrição')).toBeVisible();
  await mockApi(page, { ...replies(), ...use('none') });
  await page.goto(`/processos/${cnj(1)}`);
  await expect(page.getByRole('tab', { name: /Pessoas/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Imputações/ })).toHaveCount(0);
});

// Competência do processo (29/12/2026): só aparece quando a unidade usa mais de uma.
test('com duas competências, a ficha mostra a do processo e a unidade a corrige; a prescrição e as prioridades seguem a escolha', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const entry = (code: string, label: string) => ({ code, label, stage: 'available', status: 'active', since: null });
  const unit = (competences: object[]) => ({ 'GET /unit/competences': { status: 200, body: { competences, canManage: false, prescription: 'offered' } } });
  let competence: string | null = null;
  const body = () => ({ id: 'p7', cnj: cnj(7), className: null, confidentialityLevel: 0, legalPriorities: [], subjects: [], subjectCodes: [], competence });
  const answers: Replies = { ...replies(), ...unit([entry('criminal', 'Vara Criminal'), entry('civel', 'Vara Cível')]),
    'GET /processes': () => ({ status: 200, body: { processes: [{ ...items[6], competence }], total: 1, page: 1, pageSize: 50 } }),
    [`GET ${path(7)}`]: () => ({ status: 200, body: body() }), [`GET ${path(7)}/charges`]: { status: 200, body: { defendants: [] } },
    [`PATCH ${path(7)}`]: () => { competence = 'civel'; return { status: 200, body: body() }; } };
  const calls = await mockApi(page, answers);
  await page.goto(`/processos/${cnj(7)}`);
  const row = page.locator('.pd-row', { hasText: 'Competência' });
  await expect(row).toContainText('A definir');
  await expect(page.getByRole('tab', { name: /Imputações/ })).toBeVisible();
  await row.getByRole('button', { name: 'Editar competência' }).click();
  await expect(row.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await row.getByLabel('Competência do processo').selectOption('civel');
  await expect(row).toContainText('não altera as expedições');
  await row.getByRole('button', { name: 'Salvar' }).click();
  await expect(row).toContainText('Vara Cível');
  expect(calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ competence: 'civel' });
  await page.reload();
  await expect(row).toContainText('Vara Cível');
  await expect(page.getByRole('tab', { name: /Imputações/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Editar prioridades' }).click();
  const options = await page.getByLabel('Prioridade legal').locator('option').allTextContents();
  expect(options).toContain('Idoso');
  expect(options).not.toContain('Violência doméstica');
  competence = 'criminal';
  await mockApi(page, { ...answers, ...unit([entry('criminal', 'Vara Criminal')]) });
  await page.reload();
  await expect(page.locator('.pd-row', { hasText: 'Classe' })).toBeVisible();
  await expect(row).toHaveCount(0);
});
