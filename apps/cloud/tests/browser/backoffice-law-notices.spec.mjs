import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const me = { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador', permissions: ['platform.audit.view_all', 'platform.audit.view_commercial', 'platform.notices.manage'] };
const comarca = { id: 'CMP_COMARCA', name: 'Comarca Modelo' };
const notice = (id, message, changes = {}) => ({
    id, kind: 'manutencao', message, company: null, starts_at: '2026-12-25T12:00:00+00:00', ends_at: '2026-12-26T02:00:00+00:00', state: 'no_ar', awaiting_law: false, created_by: 'Ana Souza', ended_by: null, ...changes,
});
const list = () => [
    notice('LNT_3', 'O sistema para no domingo, das 6h às 8h.', { state: 'agendado', starts_at: '2026-12-27T09:00:00+00:00', ends_at: '2026-12-27T11:00:00+00:00' }),
    notice('LNT_2', 'A consulta aos tribunais está lenta desde as 9h.', { kind: 'instabilidade', company: comarca, awaiting_law: true }),
    notice('LNT_1', 'A pauta ganhou a visão por semana.', { kind: 'comunicado', state: 'encerrado', ended_by: 'Bia Lima' }),
];
const page1 = (data) => ({ data, meta: { current_page: 1, per_page: 20, total: data.length, last_page: 1 } });

const open = async (page, { width = 1440, colorScheme = 'light', admin = me, replies = {} } = {}) => {
    const state = { asked: [], sent: [] };
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/**', (route) => {
        const url = new URL(route.request().url());
        const key = `${route.request().method()} ${url.pathname.replace('/api/backoffice', '')}`;
        state[key.startsWith('GET') ? 'asked' : 'sent'].push(key.startsWith('GET') ? key : [key, route.request().postDataJSON()]);
        const reply = replies[key] ?? {
            'GET /auth/me': { admin }, 'GET /law-notices': page1(list()), 'GET /law-notices/companies': { data: [{ ...comarca, units: 2 }] },
            'POST /law-notices': { notice: notice('LNT_4', 'Novo') }, 'POST /law-notices/LNT_2/end': { notice: notice('LNT_2', 'Fim', { state: 'encerrado' }) },
            'POST /law-notices/LNT_3/end': { notice: notice('LNT_3', 'Fim', { state: 'encerrado', awaiting_law: true }) },
        }[key];
        if (typeof reply === 'function') return reply(route);
        return reply ? route.fulfill({ json: reply }) : route.fallback();
    });
    await page.goto('/backoffice/avisos-no-law');
    return state;
};
const row = (page, name) => page.getByRole('row').filter({ hasText: name });
const form = (page) => page.getByRole('form', { name: 'Novo aviso' });
const answer = (page, name) => page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click();
const fill = async (page, { message = 'O sistema para hoje, das 22h às 23h.', end = '2026-12-25T23:00' } = {}) => {
    await page.getByRole('button', { name: 'Novo aviso' }).click();
    await form(page).getByLabel('Texto').fill(message);
    await form(page).getByLabel('Fim').fill(end);
};

test('a lista mostra texto, destino, período, situação e o que o Law ainda não confirmou', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Avisos no Law');
    await expect(row(page, 'O sistema para no domingo').getByRole('cell')).toHaveText(['Todas as empresas', '27/12/2026, 06:00Por Ana Souza', '27/12/2026, 08:00', 'Agendado', 'Cancelar']);
    await expect(row(page, 'A consulta aos tribunais')).toContainText('No arAguardando o Law');
    await expect(row(page, 'A consulta aos tribunais')).toContainText('Comarca Modelo');
    await expect(row(page, 'A pauta ganhou')).toContainText('Encerrado por Bia Lima');
    await expect(row(page, 'A pauta ganhou').getByRole('button')).toHaveCount(0);
});

test('publicar mostra a faixa antes, pede confirmação e envia o que foi escrito', async ({ page }) => {
    const { sent, asked } = await open(page);
    await page.getByRole('button', { name: 'Novo aviso' }).click();
    await expect(form(page).getByLabel('Tipo')).toBeFocused();
    await form(page).getByLabel('Tipo').selectOption('Instabilidade');
    await form(page).getByLabel('Destino').selectOption('Comarca Modelo (2 unidades)');
    await form(page).getByLabel('Texto').fill('A consulta aos tribunais está lenta.');
    await expect(form(page)).toContainText('36 de 240 caracteres');
    await expect(form(page).locator('.health-band')).toHaveText('Instabilidade. A consulta aos tribunais está lenta.');
    await form(page).getByLabel('Início').fill('2026-12-26T08:00');
    await form(page).getByLabel('Fim').fill('2026-12-26T10:30');
    await form(page).getByRole('button', { name: 'Publicar aviso' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Quem usa o Law em Comarca Modelo verá o aviso de 26/12/2026, 08:00 até 26/12/2026, 10:30.');
    await answer(page, 'Publicar aviso');

    await expect(page.getByRole('status').filter({ hasText: 'Aviso publicado. Aparece no Law em até um minuto.' })).toBeVisible();
    expect(sent).toEqual([['POST /law-notices', { kind: 'instabilidade', message: 'A consulta aos tribunais está lenta.', company_id: 'CMP_COMARCA', starts_at: '2026-12-26T08:00', ends_at: '2026-12-26T10:30' }]]);
    await expect(form(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Novo aviso' })).toBeFocused();
    expect(asked.filter((call) => call === 'GET /law-notices')).toHaveLength(2);
});

test('desistir da confirmação não envia nada e mantém o texto', async ({ page }) => {
    const { sent } = await open(page);
    await fill(page);
    await form(page).getByRole('button', { name: 'Publicar aviso' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Quem usa o Law em todas as empresas verá o aviso a partir de agora até 25/12/2026, 23:00.');
    await answer(page, 'Cancelar');
    await expect(form(page).getByLabel('Texto')).toHaveValue('O sistema para hoje, das 22h às 23h.');
    expect(sent).toEqual([]);
});

test('a recusa do servidor aparece e o formulário continua preenchido', async ({ page }) => {
    await open(page, { replies: { 'POST /law-notices': (route) => route.fulfill({ status: 409, json: { message: 'Já há três avisos neste período.' } }) } });
    await fill(page);
    await form(page).getByRole('button', { name: 'Publicar aviso' }).click();
    await answer(page, 'Publicar aviso');
    await expect(page.getByRole('alert')).toContainText('Já há três avisos neste período.');
    await expect(form(page).getByLabel('Texto')).toHaveValue('O sistema para hoje, das 22h às 23h.');
});

test('encerrar e cancelar pedem confirmação e dizem se o Law já sabe', async ({ page }) => {
    const { sent } = await open(page);
    await row(page, 'A consulta aos tribunais').getByRole('button').click();
    await expect(page.getByRole('alertdialog')).toContainText('Ele sai do topo do Law para Comarca Modelo.');
    await answer(page, 'Encerrar aviso');
    await expect(page.getByRole('status').filter({ hasText: 'Aviso encerrado.' })).toBeVisible();
    await row(page, 'O sistema para no domingo').getByRole('button').click();
    await answer(page, 'Cancelar aviso');
    await expect(page.getByRole('status').filter({ hasText: 'O Law ainda não confirmou; o envio se repete a cada 5 minutos.' })).toBeVisible();
    expect(sent.map(([key]) => key)).toEqual(['POST /law-notices/LNT_2/end', 'POST /law-notices/LNT_3/end']);
});

test('lista vazia explica o próximo passo, e a falha oferece nova tentativa', async ({ page }) => {
    let failures = 1;
    await open(page, { replies: { 'GET /law-notices': (route) => failures-- > 0 ? route.fulfill({ status: 503, json: { message: 'Serviço indisponível.' } }) : route.fulfill({ json: page1([]) }) } });
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByText('Nenhum aviso publicado ainda.')).toBeVisible();
});

test('sem a permissão, a página não abre nem aparece no menu', async ({ page }) => {
    const { asked } = await open(page, { admin: { ...me, permissions: ['platform.audit.view_all', 'platform.audit.view_commercial'] } });
    await expect(page.locator('#page-content')).not.toContainText('Novo aviso');
    await expect(page.locator('[data-sidebar-item="health-notices"]')).toHaveCount(0);
    expect(asked).not.toContain('GET /law-notices');
});

for (const [width, colorScheme] of [[1440, 'dark'], [768, 'light'], [360, 'dark'], [360, 'light']]) {
    test(`avisos no Law: acessível e sem rolagem lateral em ${width}px, tema ${colorScheme}`, async ({ page }) => {
        await open(page, { width, colorScheme });
        await fill(page);
        for (const kind of ['manutencao', 'instabilidade', 'comunicado']) {
            await form(page).getByLabel('Tipo').selectOption(kind);
            const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
            expect(violations.map(({ id, nodes }) => [kind, id, nodes.map(({ target }) => target.join(' '))])).toEqual([]);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
}
