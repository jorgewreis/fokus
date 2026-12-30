import { expect, test } from '@playwright/test';
import { expectModalKeyboard } from './modal';
import { mockApi, signedIn, type Replies } from './support';

// REI-716: Agenda da unidade. A data do navegador fica fixa para o mês exibido não depender do dia da execução.
const reader = { role: 'server' as const, moduleEnabled: true, substitute: false, permissions: ['work.read'], policies: {} };
const manager = { role: 'lead' as const, moduleEnabled: true, substitute: false, permissions: ['work.read', 'profiles.read', 'agenda.manage', 'absences.manage'], policies: {} };

const holiday = { id: 'e1', kind: 'municipal_holiday', startsOn: '2026-12-08', endsOn: '2026-12-08', description: 'Feriado sintético', coverage: 'full' };
const anonymous = { id: 'a1', subject: 'maria', displayName: 'Maria Sintética', startsOn: '2026-12-10', endsOn: '2026-12-14' };
const detailed = { ...anonymous, kind: 'medical_leave', reason: 'Motivo sintético', note: null };

function replies(authorization: object, items: { events?: object[]; absences?: object[] } = {}): Replies {
  const events = [...(items.events ?? [])];
  return {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: authorization },
    'GET /agenda/events': () => ({ status: 200, body: events }),
    'GET /agenda/absences': { status: 200, body: items.absences ?? [] },
    'GET /agenda/absent': { status: 200, body: (items.absences ?? []).filter((item) => (item as { startsOn: string }).startsOn <= '2026-12-11') },
    'GET /authorization/members': { status: 200, body: [{ subject: 'maria', displayName: 'Maria Sintética', userIdentifier: 'maria', status: 'active', role: 'server', profileCode: 'server', profileName: 'Servidor', cpfLinked: true, updatedAt: '2026-12-01T00:00:00.000Z', profiles: [] }] },
    'POST /agenda/events': (_url, body) => { events.push({ id: `e${events.length + 1}`, ...(body as object) }); return { status: 201, body: {} }; },
  };
}

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-12-11T12:00:00-03:00')); });

test('lets a reader consult the month without the type or the reason of an absence', async ({ page }) => {
  const calls = await mockApi(page, replies(reader, { events: [holiday], absences: [anonymous] }));
  await page.goto('/sistema/agenda');

  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'dezembro de 2026' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Aviso de afastamentos' })).toContainText('Maria Sintética');
  await expect(page.getByRole('button', { name: 'Feriado sintético' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Escala de afastamentos' })).toBeVisible();
  for (const name of ['Novo evento', 'Novo afastamento', 'Carregar feriados nacionais']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  // Quem não gerencia pode pedir o próprio afastamento.
  await expect(page.getByRole('button', { name: 'Solicitar afastamento' })).toBeVisible();

  await page.getByRole('gridcell', { name: '10/12/2026' }).getByRole('button', { name: 'Maria Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Maria Sintética' });
  await expect(dialog).toContainText('10/12/2026 a 14/12/2026');
  await expect(dialog).not.toContainText(/Licença|Motivo|Observação/);
  expect(calls.filter((call) => !call.key.startsWith('GET '))).toEqual([]);
});

test('tells a reader when a closed day does not suspend the deadlines, and when a working one does', async ({ page }) => {
  await mockApi(page, replies(reader, { events: [{ ...holiday, suspendsDeadlines: false },
    { ...holiday, id: 'e2', kind: 'recess', startsOn: '2026-12-15', endsOn: '2026-12-15', description: 'Suspensão sintética', coverage: 'half', suspendsDeadlines: true }] }));
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Feriado sintético (não suspende prazos)' }).click();
  await expect(page.getByRole('dialog', { name: 'Feriado sintético' })).toContainText('sem expediente, mas não suspende os prazos');
  await page.getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'Suspensão sintética (com expediente)' }).click();
  await expect(page.getByRole('dialog', { name: 'Suspensão sintética' })).toContainText('com expediente, prazos suspensos');
});

test('marks the days without office hours and moves between months and views', async ({ page }) => {
  await mockApi(page, replies(reader, { events: [holiday] }));
  await page.goto('/sistema/agenda');

  await expect(page.getByRole('gridcell', { name: '08/12/2026' })).toHaveClass(/is-closed/);
  await expect(page.getByRole('gridcell', { name: '12/12/2026' })).toHaveClass(/is-closed/);
  await expect(page.getByRole('gridcell', { name: '11/12/2026' })).toHaveClass(/is-today/);
  await expect(page.getByRole('gridcell', { name: '09/12/2026' })).not.toHaveClass(/is-closed/);

  await page.getByRole('button', { name: 'Lista' }).click();
  await expect(page.getByRole('row', { name: /08\/12\/2026.*Feriado sintético.*Feriado municipal/ })).toBeVisible();
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.getByRole('heading', { name: 'janeiro de 2027' })).toBeVisible();
});

test('announces an absence that starts within the next 15 days', async ({ page }) => {
  const soon = { ...anonymous, startsOn: '2026-12-20', endsOn: '2026-12-22' };
  await mockApi(page, replies(reader, { absences: [soon] }));
  await page.goto('/sistema/agenda');
  const banner = page.getByRole('region', { name: 'Aviso de afastamentos' });
  await expect(banner).toContainText('Próximos 15 dias');
  await expect(banner).toContainText('Maria Sintética');
  await expect(banner).not.toContainText('Afastados hoje');
});

test('shows the week view, moves week by week and keeps the buttons in place', async ({ page }) => {
  await mockApi(page, replies(reader, { events: [holiday], absences: [anonymous] }));
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Semana' }).click();
  // 11/12/2026 é sexta: a semana vai de domingo 06/12 a sábado 12/12.
  await expect(page.getByRole('heading', { name: '06/12 – 12/12/2026' })).toBeVisible();
  await expect(page.getByRole('gridcell')).toHaveCount(7);
  await expect(page.getByRole('button', { name: 'Feriado sintético' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Maria Sintética' }).first()).toBeVisible();
  const next = page.getByRole('button', { name: 'Próxima semana' });
  // A entrada da página ainda pode estar deslizando: mede só depois de duas leituras iguais.
  let before = await next.boundingBox();
  await expect.poll(async () => {
    const last = before;
    before = await next.boundingBox();
    return JSON.stringify(before) === JSON.stringify(last);
  }, { intervals: [150] }).toBe(true);
  await next.click();
  await expect(page.getByRole('heading', { name: '13/12 – 19/12/2026' })).toBeVisible();
  expect(await next.boundingBox()).toEqual(before);
  await page.getByRole('button', { name: 'Hoje' }).click();
  await expect(page.getByRole('heading', { name: '06/12 – 12/12/2026' })).toBeVisible();
  await page.getByRole('button', { name: 'Mês', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'dezembro de 2026' })).toBeVisible();
});

test('shows the empty and the failure states', async ({ page }) => {
  await mockApi(page, replies(reader));
  await page.goto('/sistema/agenda');
  // Sem ninguém afastado nem prestes a se afastar, o aviso não aparece.
  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Aviso de afastamentos' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Lista' }).click();
  await expect(page.getByText('Nada na agenda neste mês.')).toBeVisible();

  const failing = await page.context().newPage();
  await mockApi(failing, { ...replies(reader), 'GET /agenda/events': { status: 500, body: { error: 'boom' } } });
  await failing.goto('/sistema/agenda');
  // A leitura e as duas repetições automáticas falham (1 s e 2 s de espera) antes da tela de falha (Etapa 3b).
  await expect(failing.getByRole('alert').filter({ hasText: 'agenda' })).toContainText('Não foi possível carregar a agenda', { timeout: 10_000 });
  await expect(failing.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
});

test('lets the lead register an event and an absence with its reason', async ({ page }) => {
  const sent: Array<{ key: string; body: unknown }> = [];
  const base = replies(manager, { absences: [detailed] });
  const calls = await mockApi(page, {
    ...base,
    'POST /agenda/absences': (_url, body) => { sent.push({ key: 'POST /agenda/absences', body }); return { status: 201, body: { id: 'a2' } }; },
    'GET /agenda/absences/a2/follow-up': { status: 200, body: {
      absence: { id: 'a2', subject: 'maria', displayName: 'Maria Sintética', startsOn: '2026-12-22', endsOn: '2026-12-30' },
      openTaskCount: 2, moreTasks: false, tasks: [{ id: 't1', title: 'Minutar decisão sintética', dueAt: '2026-12-23T15:00:00.000Z' }, { id: 't2', title: 'Certificar trânsito', dueAt: null }],
      isLead: true, canAssignSubstitute: true, candidates: [{ subject: 'jose', displayName: 'José Sintético' }], substituteSubject: null,
    } },
    'POST /authorization/substitutes': () => ({ status: 204 }),
  });
  await page.goto('/sistema/agenda');

  await page.getByRole('button', { name: 'Novo evento' }).click();
  const eventDialog = page.getByRole('dialog', { name: 'Novo evento' });
  await eventDialog.getByLabel('Tipo').selectOption('state_holiday');
  await eventDialog.getByLabel('Descrição').fill('Dois de Julho');
  await eventDialog.getByLabel('Início').fill('2026-12-21');
  await eventDialog.getByRole('button', { name: 'Salvar evento' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Evento criado e auditado' })).toContainText('Evento criado e auditado');
  await expect(page.getByRole('button', { name: 'Dois de Julho' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /agenda/events')?.body)
    .toEqual({ kind: 'state_holiday', startsOn: '2026-12-21', endsOn: '2026-12-21', description: 'Dois de Julho', coverage: 'full', suspendsDeadlines: null });
  expect(calls.find((call) => call.key === 'POST /agenda/events')?.csrf).toBeTruthy();

  await page.getByRole('button', { name: 'Novo afastamento' }).click();
  const absenceDialog = page.getByRole('dialog', { name: 'Novo afastamento' });
  await absenceDialog.getByLabel('Pessoa').selectOption('maria');
  await absenceDialog.getByLabel('Tipo').selectOption('vacation');
  await absenceDialog.getByLabel('Início').fill('2026-12-22');
  await absenceDialog.getByLabel('Fim').fill('2026-12-30');
  await absenceDialog.getByLabel(/Motivo/).fill('Férias regulamentares');
  await absenceDialog.getByRole('button', { name: 'Salvar afastamento' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Afastamento registrado' })).toContainText('Afastamento registrado e auditado');
  expect(sent[0]?.body).toEqual({ subject: 'maria', kind: 'vacation', startsOn: '2026-12-22', endsOn: '2026-12-30', reason: 'Férias regulamentares', note: null });

  // REI-718: logo depois, a chefia vê as tarefas abertas da pessoa e indica o substituto para o mesmo período.
  const followUp = page.getByRole('dialog', { name: 'Efeitos do afastamento' });
  await expect(followUp).toContainText('2 tarefas abertas');
  await expect(followUp).toContainText('Minutar decisão sintética · vence em 23/12/2026');
  await followUp.getByLabel('Substituto no mesmo período').selectOption('jose');
  await followUp.getByRole('button', { name: 'Indicar substituto' }).click();
  await expect(followUp).toContainText('Substituição indicada para o mesmo período');
  expect(calls.find((call) => call.key === 'POST /authorization/substitutes')?.body).toEqual({
    leadSubject: 'maria', substituteSubject: 'jose', absenceId: 'a2',
    validFrom: '2026-12-22T00:00:00-03:00', validUntil: '2026-12-31T00:00:00-03:00',
  });
  await followUp.getByRole('button', { name: 'Concluir' }).click();
  await expect(followUp).toHaveCount(0);

  await page.getByRole('gridcell', { name: '10/12/2026' }).getByRole('button', { name: 'Maria Sintética' }).click();
  await expect(page.getByRole('dialog', { name: 'Editar afastamento' }).getByLabel(/Motivo/)).toHaveValue('Motivo sintético');
});

test('loads the national holidays of the year for review, with the recess unchecked', async ({ page }) => {
  const calls = await mockApi(page, replies(manager, { events: [{ ...holiday, startsOn: '2026-12-25', endsOn: '2026-12-25', description: 'Natal' }] }));
  await page.goto('/sistema/agenda');

  await page.getByRole('button', { name: 'Carregar feriados nacionais' }).click();
  const dialog = page.getByRole('dialog', { name: 'Carregar feriados nacionais' });
  await expect(dialog.getByRole('checkbox', { name: /Natal/ })).toBeDisabled();
  await expect(dialog.getByRole('checkbox', { name: /Natal/ })).not.toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Sexta-feira Santa.*03\/04\/2026/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Recesso forense/ })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: /Tiradentes/ }).uncheck();
  await dialog.getByRole('button', { name: /^Salvar \d+ feriados$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'feriados salvos e auditados' })).toContainText('feriados salvos e auditados');
  const posts = calls.filter((call) => call.key === 'POST /agenda/events');
  expect(posts).toHaveLength(12);
  expect(posts.map((call) => (call.body as { description: string }).description)).not.toContain('Tiradentes');
  expect(posts.map((call) => (call.body as { description: string }).description)).not.toContain('Recesso forense');
});

test('loads the recess and the days with office hours and suspended deadlines, and says what each one does', async ({ page }) => {
  const calls = await mockApi(page, replies(manager));
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Carregar feriados nacionais' }).click();
  const dialog = page.getByRole('dialog', { name: 'Carregar feriados nacionais' });
  await dialog.getByRole('checkbox', { name: /Recesso forense/ }).check();
  await dialog.getByRole('checkbox', { name: /Prazos suspensos, com expediente.*com expediente/ }).check();
  await dialog.getByRole('button', { name: /^Salvar \d+ feriados$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'feriados salvos e auditados' })).toBeVisible();
  const recesses = calls.filter((call) => call.key === 'POST /agenda/events').map((call) => call.body as { kind: string }).filter((body) => body.kind === 'recess');
  expect(recesses).toEqual([
    { startsOn: '2026-12-20', endsOn: '2027-01-06', kind: 'recess', description: 'Recesso forense', coverage: 'full' },
    { startsOn: '2027-01-07', endsOn: '2027-01-20', kind: 'recess', description: 'Prazos suspensos, com expediente', coverage: 'half', suspendsDeadlines: true },
  ]);

  await page.getByRole('button', { name: 'Novo evento' }).click();
  const form = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(form.getByText('só o Recesso interrompe a contagem')).toBeVisible();
  await form.getByLabel('Tipo').selectOption('recess');
  await expect(form.getByText('interrompe a contagem, também em dias corridos')).toBeVisible();
});

const pending = { id: 'r1', subject: 'maria', displayName: 'Maria Sintética', startsOn: '2026-12-21', endsOn: '2026-12-23', kind: 'vacation', reason: 'Motivo do pedido', note: null, status: 'pending', absenceId: null, createdAt: '2026-12-10T12:00:00.000Z' };

test('lets a reader request their own absence and follow the answer', async ({ page }) => {
  let requests: object[] = [];
  const calls = await mockApi(page, {
    ...replies(reader),
    'GET /agenda/absence-requests': () => ({ status: 200, body: requests }),
    'POST /agenda/absence-requests': (_url, body) => { requests = [{ ...pending, ...(body as object), id: 'r2' }]; return { status: 201, body: requests[0] }; },
    'DELETE /agenda/absence-requests/r2': () => { requests = []; return { status: 204 }; },
  });
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Solicitar afastamento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Solicitar afastamento' });
  await dialog.getByLabel('Tipo').selectOption('license');
  await dialog.getByLabel('Início').fill('2026-12-21');
  await dialog.getByLabel('Fim').fill('2026-12-23');
  await dialog.getByLabel(/Motivo/).fill('Motivo do pedido');
  await dialog.getByRole('button', { name: 'Enviar pedido' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Pedido enviado à chefia' })).toBeVisible();
  const mine = page.getByRole('region', { name: 'Meus pedidos de afastamento' });
  await expect(mine).toContainText('21/12/2026 a 23/12/2026');
  await expect(mine).toContainText('Aguardando a chefia');
  expect(calls.find((call) => call.key === 'POST /agenda/absence-requests')?.body)
    .toEqual({ kind: 'license', startsOn: '2026-12-21', endsOn: '2026-12-23', reason: 'Motivo do pedido', note: null });
  // O pedido não vira afastamento na agenda e o motivo não é exibido a quem não gerencia.
  await expect(mine).not.toContainText('Motivo do pedido');
  await mine.getByRole('button', { name: 'Cancelar o pedido' }).click();
  await expect(page.getByRole('region', { name: 'Meus pedidos de afastamento' })).toHaveCount(0);
});

test('lets the lead approve a request, which becomes an absence, and refuse another', async ({ page }) => {
  let requests: object[] = [pending, { ...pending, id: 'r3', subject: 'jose', displayName: 'José Sintético' }];
  const calls = await mockApi(page, {
    ...replies(manager),
    'GET /agenda/absence-requests': () => ({ status: 200, body: requests }),
    'POST /agenda/absence-requests/r1/approve': () => { requests = requests.filter((item) => (item as { id: string }).id !== 'r1'); return { status: 200, body: { request: { ...pending, status: 'approved' }, absence: { id: 'a9' } } }; },
    'POST /agenda/absence-requests/r3/reject': () => { requests = []; return { status: 200, body: { request: { ...pending, id: 'r3', status: 'rejected' }, absence: null } }; },
    'GET /agenda/absences/a9/follow-up': { status: 200, body: {
      absence: { id: 'a9', subject: 'maria', displayName: 'Maria Sintética', startsOn: '2026-12-21', endsOn: '2026-12-23' },
      openTaskCount: 0, moreTasks: false, tasks: [], isLead: false, canAssignSubstitute: false, candidates: [], substituteSubject: null,
    } },
  });
  await page.goto('/sistema/agenda');
  await expect(page.getByRole('button', { name: 'Solicitar afastamento' })).toHaveCount(0);
  const section = page.getByRole('region', { name: 'Pedidos de afastamento' });
  await expect(section).toContainText('Maria Sintética');
  await expect(section).toContainText('Motivo: Motivo do pedido');

  await section.getByRole('button', { name: 'Aprovar o pedido de Maria Sintética' }).click();
  await expect(page.getByRole('dialog', { name: 'Efeitos do afastamento' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Efeitos do afastamento' }).getByRole('button', { name: 'Concluir' }).click();
  await section.getByRole('button', { name: 'Recusar o pedido de José Sintético' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'recusado' })).toBeVisible();
  expect(calls.filter((call) => call.key.includes('absence-requests/') && call.key.startsWith('POST')).map((call) => call.key))
    .toEqual(['POST /agenda/absence-requests/r1/approve', 'POST /agenda/absence-requests/r3/reject']);
});

test('restricts the date inputs to today onward and explains a retroactive refusal from the server', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies(manager),
    'POST /agenda/events': { status: 422, body: { error: 'invalid_agenda', reason: 'retroactive' } },
  });
  await page.goto('/sistema/agenda');

  await page.getByRole('button', { name: 'Novo evento' }).click();
  const eventDialog = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(eventDialog.getByLabel('Início')).toHaveAttribute('min', '2026-12-11');
  await expect(eventDialog.getByLabel('Fim')).toHaveAttribute('min', '2026-12-11');
  await eventDialog.getByLabel('Descrição').fill('Evento sintético');
  await eventDialog.getByLabel('Início').fill('2026-12-21');
  await expect(eventDialog.getByLabel('Fim')).toHaveAttribute('min', '2026-12-21');
  await eventDialog.getByRole('button', { name: 'Salvar evento' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Não é possível cadastrar data anterior a hoje' })).toContainText('Não é possível cadastrar data anterior a hoje');
  expect(calls.filter((call) => call.key === 'POST /agenda/events')).toHaveLength(1);

  await eventDialog.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Novo afastamento' }).click();
  const absenceDialog = page.getByRole('dialog', { name: 'Novo afastamento' });
  await expect(absenceDialog.getByLabel('Início')).toHaveAttribute('min', '2026-12-11');
  await expect(absenceDialog.getByLabel('Fim')).toHaveAttribute('min', '2026-12-11');
});

// O seletor de data do iPhone ignora o limite do campo: o erro precisa aparecer no formulário, e nada é enviado.
test('says at once when the end comes before the start or the start before today, and sends nothing', async ({ page }) => {
  const calls = await mockApi(page, replies(manager));
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Novo evento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Novo evento' });
  // Sem a validação do navegador, como em quem não a aplica.
  await dialog.locator('form').evaluate((form: HTMLFormElement) => { form.noValidate = true; });
  await dialog.getByLabel('Descrição').fill('Evento sintético');
  await dialog.getByLabel('Início').fill('2026-12-10');
  await expect(dialog.getByRole('alert')).toHaveText('O início não pode ser anterior a hoje.');
  await dialog.getByRole('button', { name: 'Salvar evento' }).click();
  await dialog.getByLabel('Início').fill('2026-12-21');
  await dialog.getByLabel('Fim').fill('2026-12-20');
  await expect(dialog.getByRole('alert')).toHaveText('O fim não pode ser anterior ao início.');
  await expect(dialog.getByLabel('Fim')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByRole('button', { name: 'Salvar evento' }).click();
  await expect(dialog).toBeVisible();
  expect(calls.filter((call) => call.key.startsWith('POST'))).toEqual([]);
  await dialog.getByLabel('Fim').fill('2026-12-22');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Salvar evento' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /agenda/events')?.body).toMatchObject({ startsOn: '2026-12-21', endsOn: '2026-12-22' });
});

test.describe('em tela de toque', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });

  test('opens a calendar where the refused days cannot be tapped', async ({ page }) => {
    const calls = await mockApi(page, replies(manager));
    await page.goto('/sistema/agenda');
    await page.getByRole('button', { name: 'Novo evento' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo evento' });
    await dialog.getByLabel('Descrição').fill('Evento sintético');
    await dialog.getByRole('button', { name: 'Salvar evento' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Escolha a data de início.');

    const field = (name: string) => dialog.getByRole('textbox', { name });
    const day = (name: string) => page.getByRole('button', { name, exact: false });
    await field('Início').tap();
    const start = page.getByRole('dialog', { name: 'Escolher o início' });
    await expect(start.getByRole('button', { name: 'Mês anterior' })).toBeDisabled();
    await expect(day('10 de dezembro de 2026')).toBeDisabled();
    await expect(day('11 de dezembro de 2026')).toBeEnabled();
    await day('21 de dezembro de 2026').tap();
    await expect(start).toHaveCount(0);
    await expect(field('Início')).toHaveValue('2026-12-21');

    // Esc fecha só o calendário, e o formulário continua como estava.
    await field('Fim').tap();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Escolher o fim' })).toHaveCount(0);
    await expect(field('Início')).toHaveValue('2026-12-21');
    await field('Fim').tap();
    await expect(day('20 de dezembro de 2026')).toBeDisabled();
    await day('22 de dezembro de 2026').tap();
    await expect(field('Fim')).toHaveValue('2026-12-22');

    // O início passa do fim: o fim vai junto, e nunca sobra um período invertido.
    await field('Início').tap();
    await day('30 de dezembro de 2026').tap();
    await expect(field('Fim')).toHaveValue('2026-12-30');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Salvar evento' }).click();
    await expect.poll(() => calls.find((call) => call.key === 'POST /agenda/events')?.body).toMatchObject({ startsOn: '2026-12-30', endsOn: '2026-12-30' });
  });
});

test('limits the own-absence request to today onward', async ({ page }) => {
  await mockApi(page, { ...replies(reader), 'GET /agenda/absence-requests': { status: 200, body: [] } });
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Solicitar afastamento' }).click();
  await expect(page.getByRole('dialog', { name: 'Solicitar afastamento' }).getByLabel('Início')).toHaveAttribute('min', '2026-12-11');
});

test('keeps the national holiday load working, flagged as a holiday load', async ({ page }) => {
  const calls = await mockApi(page, replies(manager));
  await page.goto('/sistema/agenda');
  await page.getByRole('button', { name: 'Carregar feriados nacionais' }).click();
  await page.getByRole('dialog', { name: 'Carregar feriados nacionais' }).getByRole('button', { name: /^Salvar \d+ feriados$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'feriados salvos e auditados' })).toContainText('feriados salvos e auditados');
  const posts = calls.filter((call) => call.key === 'POST /agenda/events');
  expect(posts.length).toBeGreaterThan(0);
  expect(posts.every((call) => call.query === '?holidayLoad=true')).toBe(true);
});

test('lets the lead correct the reason of an absence that already ended, keeping its period', async ({ page }) => {
  const ended = { ...detailed, startsOn: '2026-12-01', endsOn: '2026-12-04' };
  const calls = await mockApi(page, {
    ...replies(manager, { absences: [ended] }),
    'PUT /agenda/absences/a1': () => ({ status: 200, body: ended }),
    'GET /agenda/absences/a1/follow-up': { status: 200, body: { absence: ended, openTaskCount: 0, moreTasks: false, tasks: [] } },
  });
  await page.goto('/sistema/agenda');
  await page.getByRole('gridcell', { name: '02/12/2026' }).getByRole('button', { name: 'Maria Sintética' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar afastamento' });
  await expect(dialog.getByLabel('Início')).toHaveAttribute('min', '2026-12-01');
  await expect(dialog.getByLabel('Fim')).toHaveAttribute('min', '2026-12-04');
  await dialog.getByLabel(/Motivo/).fill('Motivo corrigido');
  await dialog.getByRole('button', { name: /Salvar/ }).click();
  await expect.poll(() => calls.some((call) => call.key === 'PUT /agenda/absences/a1')).toBe(true);
});

test('the Agenda windows close with Escape, keep the focus inside and give it back (REI-770)', async ({ page }) => {
  await mockApi(page, replies(manager, { events: [holiday] }));
  await page.goto('/sistema/agenda');
  for (const name of ['Novo evento', 'Novo afastamento']) {
    const trigger = page.getByRole('button', { name, exact: true });
    await expectModalKeyboard(page, { open: () => trigger.click(), dialog: page.getByRole('dialog', { name }), returnTo: trigger });
  }
});

// REI-931: no iPhone o select saía mais baixo que o input, e as datas passavam uma por cima da outra.
test('keeps every field of the Agenda windows with one height, inside the window on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies(manager));
  await page.goto('/sistema/agenda');
  for (const name of ['Novo evento', 'Novo afastamento']) {
    await page.getByRole('button', { name }).click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();
    // Tudo no mesmo quadro: a janela ainda pode estar deslizando para dentro da tela.
    const { fields, edge } = await dialog.locator('form').evaluate((form) => ({ edge: form.getBoundingClientRect().right, fields: [...form.querySelectorAll('input, select')].map((element) => {
      const { left, right, height } = element.getBoundingClientRect();
      const { appearance, borderTopLeftRadius: radius } = getComputedStyle(element);
      return { date: element.matches('[type="date"]'), native: element.matches('select, [type="date"]') && appearance !== 'none', left, right, height, radius };
    }) }));
    expect(new Set(fields.map((field) => `${field.height} ${field.radius}`)), name).toEqual(new Set(['36 8px']));
    // Com o desenho nativo, o Safari do iPhone ignora a altura e a largura declaradas.
    expect(fields.filter((field) => field.native), name).toEqual([]);
    const [start, end] = fields.filter((field) => field.date);
    expect(start!.right, name).toBeLessThan(end!.left);
    for (const field of fields) expect(field.right, name).toBeLessThanOrEqual(edge + 0.5);
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
  }
});
