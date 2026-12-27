import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { showAreaTabs } from './support/backoffice-navigation.mjs';

const me = { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador', permissions: ['platform.companies.manage', 'platform.companies.view', 'platform.security.manage', 'platform.law_support'] };
const comarca = { id: 'CMP_COMARCA', name: 'Comarca Modelo' };
const vara = { id: 'LUN_VARA', name: '2ª Vara Modelo', linked: true };
const ticket = (id, subject, changes = {}) => ({ id, code: `CH-${String(id).padStart(4, '0')}`, subject, status: 'aberto', company: comarca, unit: vara, opened_at: '2026-12-24T12:00:00Z', resolved_at: null, law_entries: 1, ...changes });
const tickets = () => [
    ticket(142, 'Expedições não aparece no menu'),
    ticket(139, 'Dúvida sobre numeração', { law_entries: 5 }),
    ticket(138, 'Nota fiscal com nome errado', { unit: null, law_entries: null }),
    ticket(120, 'Convite não chegou', { status: 'resolvido', resolved_at: '2026-12-20T12:00:00Z', law_entries: null }),
];
const recovery = { id: 7, person: { name: 'Servidor de exemplo', email: 'servidor@exemplo.test' }, company: comarca, requested_at: '2026-12-24T12:40:00Z', deadline_at: '2026-12-31T12:40:00Z' };

/** Backend sintético: guarda o que foi enviado e deixa cada teste trocar uma resposta. */
const open = async (page, path = 'suporte', { width = 1440, admin = me, replies = {}, law = { account: true, limit: 5 } } = {}) => {
    const sent = [];
    const state = { tickets: tickets(), recoveries: [recovery], sent };
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/**', (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const target = url.pathname.replace('/api/backoffice', '');
        const key = `${request.method()} ${target}`;
        if (request.method() !== 'GET') sent.push({ key, body: request.postDataJSON() });
        if (replies[key]) return replies[key](route, state);
        if (target === '/auth/me') return route.fulfill({ json: { admin } });
        if (key === 'GET /support/tickets') {
            const data = state.tickets.filter(({ status }) => status === (url.searchParams.get('status') ?? 'aberto'));
            return route.fulfill({ json: { data, meta: { current_page: 1, per_page: 20, total: data.length, last_page: 1 }, law } });
        }
        if (key === 'GET /support/companies') return route.fulfill({ json: { data: [{ ...comarca, units: [vara, { id: 'LUN_NOVA', name: 'Vara nova', linked: false }] }, { id: 'CMP_ALVES', name: 'Alves Advocacia', units: [] }] } });
        if (key === 'GET /mfa-recuperacao') return route.fulfill({ json: { data: state.recoveries } });
        const one = key.match(/^GET \/support\/tickets\/(\d+)$/);
        if (one) {
            const found = state.tickets.find(({ id }) => id === Number(one[1]));
            return found ? route.fulfill({ json: {
                ticket: { ...found, details: 'O item sumiu depois da troca de plano.', resolution: found.status === 'resolvido' ? 'Convite reenviado.' : null, opened_by: 'Bia Lima', resolved_by: null },
                history: [
                    { id: 'EVT_2', action: 'backoffice.support_ticket_law_entry', actor_name: 'Ana Souza', reason: 'Conferir o menu da unidade', created_at: '2026-12-24T13:00:00Z' },
                    { id: 'EVT_1', action: 'backoffice.support_ticket_opened', actor_name: 'Bia Lima', reason: null, created_at: '2026-12-24T12:00:00Z' },
                ],
            } }) : route.fulfill({ status: 404, json: { message: 'Chamado não encontrado.' } });
        }
        return request.method() === 'GET' ? route.fallback() : route.fulfill({ json: {} });
    });
    await page.goto(`/backoffice/${path}`);
    return state;
};
const row = (page, name) => page.getByRole('row').filter({ hasText: name });
const panel = (page, name) => page.getByRole('region', { name, exact: true });

test('suporte abre a área e lista os chamados com as entradas usadas no Law', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Suporte');
    await showAreaTabs(page);
    await expect(page.getByRole('navigation', { name: 'Seções de Equipe e acessos' }).getByRole('link')).toHaveText(['Suporte', 'Administradores', 'Papéis', 'Sessões']);
    await expect(row(page, 'CH-0142')).toContainText('Expedições não aparece no menu');
    await expect(row(page, 'CH-0142')).toContainText('2ª Vara Modelo');
    await expect(row(page, 'CH-0142')).toContainText('Comarca Modelo');
    await expect(row(page, 'CH-0142')).toContainText('1 de 5');
    await expect(row(page, 'CH-0138')).toContainText('Sem unidade');
    await expect(page.getByText('CH-0120')).toHaveCount(0);
    await page.getByLabel('Situação').selectOption('resolvido');
    await expect(row(page, 'CH-0120')).toContainText('20/12/2026');
    await expect(page.getByText('CH-0142')).toHaveCount(0);
});

test('abrir um chamado pede empresa e unidade dela e mostra o chamado criado', async ({ page }) => {
    const { sent } = await open(page, 'suporte', { replies: { 'POST /support/tickets': (route, state) => {
        state.tickets.unshift(ticket(143, 'Etiqueta sai cortada'));
        return route.fulfill({ status: 201, json: { message: 'Chamado CH-0143 aberto.', ticket: state.tickets[0] } });
    } } });
    await page.getByRole('button', { name: 'Abrir chamado' }).click();
    const form = page.getByRole('form', { name: 'Abrir chamado' });
    await expect(form.getByLabel('Empresa')).toBeFocused();
    await form.getByLabel('Empresa').selectOption({ label: 'Alves Advocacia' });
    await expect(form.getByLabel('Unidade')).toBeDisabled();
    await form.getByLabel('Empresa').selectOption({ label: 'Comarca Modelo' });
    await expect(form.getByLabel('Unidade').getByRole('option')).toHaveText(['Nenhuma unidade específica', '2ª Vara Modelo', 'Vara nova (sem ligação com o Law)']);
    await form.getByLabel('Unidade').selectOption('LUN_VARA');
    await form.getByLabel('Assunto').fill('Etiqueta sai cortada');
    await form.getByRole('button', { name: 'Abrir chamado' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Chamado CH-0143 aberto.' })).toBeVisible();
    await expect(form).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'CH-0143' })).toBeFocused();
    await expect(page).toHaveURL(/suporte\?chamado=143$/);
    expect(sent).toEqual([{ key: 'POST /support/tickets', body: { company_id: 'CMP_COMARCA', law_unit_id: 'LUN_VARA', subject: 'Etiqueta sai cortada', details: null } }]);
});

test('a ficha da empresa abre o formulário já com a empresa escolhida', async ({ page }) => {
    await open(page, 'suporte?empresa=CMP_COMARCA');
    await expect(page.getByRole('form', { name: 'Abrir chamado' }).getByLabel('Empresa')).toHaveValue('CMP_COMARCA');
});

test('abrir no Law por um chamado já mostra o pedido do motivo', async ({ page }) => {
    await open(page, 'suporte?chamado=142&entrar=1');
    await expect(page.getByRole('form', { name: 'Entrar no Law pelo CH-0142' }).getByLabel('Motivo')).toBeFocused();
});

test('abrir no Law sem chamado registra um para a unidade e segue para a entrada', async ({ page }) => {
    const { sent } = await open(page, 'suporte?empresa=CMP_COMARCA&unidade=LUN_VARA&entrar=1', { replies: { 'POST /support/tickets': (route, state) => {
        state.tickets.unshift(ticket(143, 'Conferir modelos'));
        return route.fulfill({ status: 201, json: { message: 'Chamado CH-0143 aberto.', ticket: state.tickets[0] } });
    } } });
    const form = page.getByRole('form', { name: 'Abrir chamado' });
    await expect(page.getByText('O Law só abre com um chamado')).toBeVisible();
    await expect(form.getByLabel('Empresa')).toHaveValue('CMP_COMARCA');
    await expect(form.getByLabel('Unidade')).toHaveValue('LUN_VARA');
    await expect(form.getByLabel('Assunto')).toBeFocused();
    await form.getByLabel('Assunto').fill('Conferir modelos');
    await form.getByRole('button', { name: 'Abrir chamado e continuar' }).click();
    await expect(page.getByRole('form', { name: 'Entrar no Law pelo CH-0143' }).getByLabel('Motivo')).toBeFocused();
    await expect(page).toHaveURL(/suporte\?chamado=143$/);
    expect(sent[0].body.law_unit_id).toBe('LUN_VARA');
});

test('entrar no Law registra o motivo e abre a entrada em outra aba', async ({ page, context }) => {
    await context.route('https://law.example.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Law</title>' }));
    const { sent } = await open(page, 'suporte', { replies: { 'POST /support/tickets/142/law-entry': (route) => route.fulfill({ json: { url: 'https://law.example.test/auth/support#ticket=CH-0142' } }) } });
    await row(page, 'CH-0142').getByRole('button', { name: 'Entrar no Law pelo CH-0142' }).click();
    const form = page.getByRole('form', { name: 'Entrar no Law pelo CH-0142' });
    await expect(form).toContainText('30 minutos');
    await form.getByLabel('Motivo').fill('Conferir o menu da unidade');
    const popup = page.waitForEvent('popup');
    await form.getByRole('button', { name: 'Confirmar e entrar' }).click();
    const law = await popup;
    await law.waitForURL('https://law.example.test/auth/support#ticket=CH-0142');
    expect(await law.evaluate(() => window.opener)).toBeNull();
    await expect(form).toHaveCount(0);
    expect(sent).toEqual([{ key: 'POST /support/tickets/142/law-entry', body: { reason: 'Conferir o menu da unidade' } }]);
});

test('a recusa da entrada fecha a aba aberta e mostra o motivo', async ({ page, context }) => {
    await open(page, 'suporte?chamado=142', { replies: { 'POST /support/tickets/142/law-entry': (route) => route.fulfill({ status: 422, json: { message: 'Este chamado não tem uma unidade ligada ao Fokus Law.' } }) } });
    await panel(page, 'CH-0142').getByRole('button', { name: 'Entrar no Law' }).click();
    const form = page.getByRole('form', { name: 'Entrar no Law pelo CH-0142' });
    await form.getByLabel('Motivo').fill('Conferir o menu da unidade');
    await form.getByRole('button', { name: 'Confirmar e entrar' }).click();
    await expect(page.getByRole('alert')).toContainText('Este chamado não tem uma unidade ligada ao Fokus Law.');
    await expect(form.getByLabel('Motivo')).toHaveValue('Conferir o menu da unidade');
    await expect.poll(() => context.pages().length).toBe(1);
});

test('a entrada no Law só é oferecida quando pode acontecer', async ({ page }) => {
    await open(page);
    await expect(row(page, 'CH-0139')).toContainText('5 de 5');
    await expect(row(page, 'CH-0139').getByRole('button', { name: /Entrar no Law/ })).toHaveCount(0);
    await expect(row(page, 'CH-0138').getByRole('button', { name: /Entrar no Law/ })).toHaveCount(0);
});

test('sem conta de suporte, a página explica e leva a Administradores', async ({ page }) => {
    await open(page, 'suporte', { law: { account: false, limit: null } });
    await expect(page.getByRole('button', { name: /Entrar no Law/ })).toHaveCount(0);
    const notice = page.getByText('Sua conta não tem uma conta de suporte no Law');
    await expect(notice).toBeVisible();
    await page.getByRole('link', { name: 'Vincular em Administradores' }).click();
    await expect(page).toHaveURL(/administradores\?conta=PAD_ANA$/);
});

test('sem resposta do Law, a lista abre e ainda permite tentar a entrada', async ({ page }) => {
    await open(page, 'suporte', { law: { account: true, limit: null }, replies: {} });
    await expect(row(page, 'CH-0142')).toContainText('O Law não informou');
    await expect(row(page, 'CH-0142').getByRole('button', { name: /Entrar no Law/ })).toBeVisible();
});

test('o chamado mostra a descrição e o histórico e pode ser resolvido', async ({ page }) => {
    const { sent } = await open(page, 'suporte', { replies: { 'POST /support/tickets/142/resolve': (route, state) => {
        state.tickets[0].status = 'resolvido';
        return route.fulfill({ json: { message: 'Chamado CH-0142 resolvido.', ticket: state.tickets[0] } });
    } } });
    await page.getByRole('button', { name: 'CH-0142', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'CH-0142' })).toBeFocused();
    await expect(panel(page, 'CH-0142')).toContainText('O item sumiu depois da troca de plano.');
    const history = panel(page, 'Histórico do chamado').getByRole('listitem');
    await expect(history.nth(0)).toContainText('Abriu a entrada no Law');
    await expect(history.nth(0)).toContainText('Conferir o menu da unidade');
    await expect(history.nth(1)).toContainText('Chamado aberto');
    await panel(page, 'CH-0142').getByRole('button', { name: 'Resolver' }).click();
    const form = page.getByRole('form', { name: 'Resolver' });
    await form.getByLabel('O que resolveu').fill('Módulo incluído no plano.');
    await form.getByRole('button', { name: 'Resolver chamado' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Chamado CH-0142 resolvido.' })).toBeVisible();
    await expect(panel(page, 'CH-0142').getByRole('button', { name: 'Reabrir' })).toBeVisible();
    await expect(panel(page, 'CH-0142').getByRole('button', { name: 'Entrar no Law' })).toHaveCount(0);
    expect(sent).toEqual([{ key: 'POST /support/tickets/142/resolve', body: { resolution: 'Módulo incluído no plano.' } }]);
});

test('aprovar a recuperação exige dizer como a identidade foi conferida', async ({ page }) => {
    const { sent } = await open(page, 'suporte', { replies: { 'POST /mfa-recuperacao/7/aprovar': (route, state) => {
        state.recoveries = [];
        return route.fulfill({ json: { message: 'Recuperação aprovada. O usuário deverá cadastrar um novo fator no próximo acesso.' } });
    } } });
    await expect(row(page, 'Servidor de exemplo')).toContainText('31/12/2026');
    await row(page, 'Servidor de exemplo').getByRole('button', { name: 'Avaliar o pedido de Servidor de exemplo' }).click();
    const form = page.getByRole('form', { name: 'Avaliar o pedido de Servidor de exemplo' });
    await expect(form).toContainText('perde o autenticador atual');
    await form.getByRole('button', { name: 'Aprovar' }).click();
    expect(sent).toEqual([]);
    await form.getByLabel('Como a identidade foi conferida, ou por que recusar').fill('Ligação para o ramal da unidade.');
    await form.getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Recuperação aprovada' })).toBeVisible();
    await expect(page.getByText('Nenhum pedido aguarda avaliação.')).toBeVisible();
    expect(sent).toEqual([{ key: 'POST /mfa-recuperacao/7/aprovar', body: { identity_check: 'Ligação para o ramal da unidade.' } }]);
});

test('recusar a recuperação envia o motivo', async ({ page }) => {
    const { sent } = await open(page);
    await page.getByRole('button', { name: 'Avaliar o pedido de Servidor de exemplo' }).click();
    const form = page.getByRole('form', { name: 'Avaliar o pedido de Servidor de exemplo' });
    await form.getByLabel('Como a identidade foi conferida, ou por que recusar').fill('A pessoa não fez este pedido.');
    await form.getByRole('button', { name: 'Recusar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Pedido recusado.' })).toBeVisible();
    expect(sent).toEqual([{ key: 'POST /mfa-recuperacao/7/recusar', body: { reason: 'A pessoa não fez este pedido.' } }]);
});

test('uma falha nos pedidos de recuperação não esconde os chamados', async ({ page }) => {
    await open(page, 'suporte', { replies: { 'GET /mfa-recuperacao': (route) => route.fulfill({ status: 500, json: { message: 'Falhou.' } }) } });
    await expect(row(page, 'CH-0142')).toBeVisible();
    await expect(panel(page, 'Pedidos de recuperação do segundo fator').getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
});

for (const width of [1440, 390]) {
    test(`suporte passa no exame de acessibilidade e cabe na tela em ${width}px`, async ({ page }) => {
        await open(page, 'suporte?chamado=142', { width });
        await expect(panel(page, 'Histórico do chamado').getByRole('listitem')).toHaveCount(2);
        await panel(page, 'CH-0142').getByRole('button', { name: 'Entrar no Law' }).click();
        const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))])).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
}
