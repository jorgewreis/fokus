import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { showAreaTabs } from './support/backoffice-navigation.mjs';
import { openFilters } from './support/list-filters.mjs';

const me = { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador', permissions: ['platform.audit.view_all', 'platform.audit.view_commercial', 'platform.companies.manage', 'platform.companies.view'] };
const commercial = { id: 'PAD_BIA', name: 'Bia Lima', role: 'administrador_comercial', permissions: ['platform.audit.view_commercial', 'platform.companies.view'] };
const comarca = { id: 'CMP_COMARCA', name: 'Comarca Modelo' };
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const page1 = (data, meta = {}) => ({ data, meta: { current_page: 1, per_page: 20, total: data.length, last_page: 1, ...meta } });

const service = (code, state, failures = 0, units) => ({ code, state, last_success_at: ago(5), failures, ...(units && { units }) });
const routine = (code, name, state = 'normal', changes = {}) => ({ code, name, schedule: 'Uma vez por dia', state, last_success_at: ago(60), last_failure_at: null, failures: 0, ...changes });
const health = (changes = {}) => ({
    checked_at: ago(0), scheduler: { state: 'normal', last_run_at: ago(1) }, can_resend: true,
    services: [
        service('law_resumo', 'atencao', 3, { total: 1, first: [{ id: 'LUN_2', name: '2ª Vara Modelo', company_id: comarca.id }] }),
        service('law_lotacao', 'normal', 0, { total: 0, first: [] }), service('mercado_pago', 'normal'), service('email', 'normal', 1), service('lead_uso', 'inativo'),
    ],
    routines: [
        routine('law:access-reviews', 'Revisão periódica de acessos'),
        routine('fokus:reconcile-mercado-pago', 'Conciliação com o Mercado Pago', 'atencao', { failures: 2, last_failure_at: ago(30) }),
        routine('fokus:prune-expired-data', 'Exclusão de dados com prazo vencido', 'sem_registro', { last_success_at: null }),
    ],
    ...changes,
});
const law = (changes = {}) => ({
    state: 'normal', worker_enabled: true, total: 2,
    units: [
        { id: 'LUN_2', name: '2ª Vara Modelo', company_id: comarca.id, company_name: comarca.name, waiting: 64, failed: 9, oldest_waiting_at: ago(190) },
        { id: 'LUN_1', name: '1ª Vara Modelo', company_id: comarca.id, company_name: comarca.name, waiting: 0, failed: 0, oldest_waiting_at: null },
    ],
    ...changes,
});
const action = (id, title, changes = {}) => ({
    id, kind: 'acao', title, actor: 'Ana Souza', actor_type: 'admin', company: null, entity_type: null, entity_id: null, reason: null, ticket: null, changes: [], failed: null,
    email: null, ip_address: null, user_agent: null, created_at: '2026-12-24T14:15:00Z', ...changes,
});
const trail = () => [
    action('PAD_1', 'Entrada no Law por um chamado', { company: comarca, reason: 'Conferir o menu da unidade', ticket: 'CH-0142' }),
    action('PAD_2', 'Plano alterado', {
        entity_type: 'plan', entity_id: 'PLA_MODELO',
        changes: [{ field: 'monthly_amount', before: '1990.00', after: '2400.00' }, { field: 'featured', before: 'false', after: 'true' }, { field: 'segment', before: null, after: null }],
    }),
    action('ACE_1', 'Senha recusada no backoffice', { kind: 'acesso', actor: null, actor_type: 'anonymous', failed: true, email: 'pessoa@exemplo.test', ip_address: '203.0.113.10', user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 Edg/130' }),
];
const systemEvents = () => [
    { id: 'PAE_1', title: 'Situação do pagamento atualizada', action: 'billing.payment_status_updated', actor_type: 'gateway', entity_type: 'payment', entity_id: 'PAY_1', company_id: comarca.id, company_name: comarca.name, reason: 'Estado confirmado pelo Mercado Pago.', origin_channel: 'webhook', origin_context: null, correlation_id: 'REQ-1', created_at: '2026-12-24T14:15:00Z' },
    { id: 'PAE_2', title: 'Mudança de contrato aplicada', action: 'subscription_change_applied', actor_type: 'system', entity_type: 'subscription', entity_id: 'SUB_1', company_id: null, company_name: null, reason: null, origin_channel: 'scheduler', origin_context: 'fokus:apply-subscription-changes', correlation_id: null, created_at: '2026-12-24T13:15:00Z' },
];

/** Servidor sintético: guarda as consultas e os envios, e deixa cada teste trocar uma resposta. */
const open = async (page, path = 'saude', { width = 1440, colorScheme = 'light', admin = me, replies = {} } = {}) => {
    const state = { asked: [], sent: [] };
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/**', (route) => {
        const url = new URL(route.request().url());
        const target = url.pathname.replace('/api/backoffice', '');
        const key = `${route.request().method()} ${target}`;
        if (key.startsWith('GET')) state.asked.push(`${target}${decodeURIComponent(url.search)}`);
        else state.sent.push(key);
        const reply = replies[key] ?? {
            'GET /auth/me': { admin }, 'GET /health': health(), 'GET /health/law': law(), 'GET /audit': page1(trail()), 'GET /audit/system-events': page1(systemEvents()),
        }[key];
        if (typeof reply === 'function') return reply(route, state);
        if (reply) return route.fulfill({ json: reply });
        return key.startsWith('GET') ? route.fallback() : route.fulfill({ json: {} });
    });
    await page.goto(`/backoffice/${path}`);
    return state;
};
const fail = (route) => route.fulfill({ status: 503, json: { message: 'Serviço indisponível.' } });
const panel = (page, name) => page.getByRole('region', { name, exact: true });
const row = (scope, name) => scope.getByRole('row').filter({ hasText: name });
const trailCalls = ({ asked }) => asked.filter((call) => call.startsWith('/audit?'));

test('saúde mostra o que parou, por serviço, unidade e rotina', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Saúde');
    await showAreaTabs(page);
    await expect(page.getByRole('navigation', { name: 'Seções de Auditoria e saúde' }).getByRole('link')).toHaveText(['Saúde', 'Trilha de auditoria', 'Eventos do sistema']);

    const services = panel(page, 'Serviços');
    await expect(services).toContainText('1 pede atenção.');
    await expect(row(services, 'Fokus Law: sistema')).toContainText('Normal');
    await expect(row(services, 'Fokus Law: plano e módulos')).toContainText('Atenção');
    await expect(row(services, 'Fokus Law: plano e módulos').getByRole('link', { name: 'Ver unidade 2ª Vara Modelo' })).toHaveAttribute('href', '/backoffice/empresa?id=CMP_COMARCA&aba=unidades&unidade=LUN_2');
    await expect(row(services, 'Fokus Lead: uso')).toContainText('Sem uso');

    const queue = panel(page, 'Consultas aos tribunais, por unidade');
    await expect(row(queue, '2ª Vara Modelo').getByRole('cell')).toHaveText(['64', '9', '3 h']);
    await expect(row(queue, '1ª Vara Modelo').getByRole('cell')).toHaveText(['0', '0', 'Nenhuma']);

    // A rotina que pede atenção vem primeiro.
    const routines = panel(page, 'Rotinas agendadas');
    await expect(routines.getByRole('rowheader').locator('strong')).toHaveText(['Conciliação com o Mercado Pago', 'Revisão periódica de acessos', 'Exclusão de dados com prazo vencido']);
    await expect(row(routines, 'Exclusão de dados')).toContainText('Sem registro');
    await expect(panel(page, 'Trilha recente').getByRole('listitem')).toHaveCount(3);
});

test('o agendador parado aparece no alto da página', async ({ page }) => {
    await open(page, 'saude', { replies: { 'GET /health': health({ scheduler: { state: 'parado', last_run_at: '2026-12-20T14:15:00Z' } }) } });
    await expect(page.getByRole('alert')).toContainText('O agendador do servidor parou: nenhuma rotina roda desde 20/12/2026, 11:15.');
});

for (const [state, text] of [['sem_resposta', 'O Law não respondeu.'], ['recusado', 'O Law recusou a consulta.'], ['sem_configuracao', 'não está configurada neste ambiente'], ['sem_unidade', 'Nenhuma unidade está ligada ao Law.']]) {
    test(`consulta ao Law: ${state} é explicado sem esconder o resto`, async ({ page }) => {
        await open(page, 'saude', { replies: { 'GET /health/law': law({ state, units: [], total: 0, worker_enabled: null }) } });
        await expect(panel(page, 'Consultas aos tribunais, por unidade')).toContainText(text);
        await expect(row(panel(page, 'Serviços'), 'Fokus Law: sistema')).not.toContainText('Normal');
        await expect(row(panel(page, 'Serviços'), 'Mercado Pago')).toContainText('Normal');
    });
}

test('consultas desligadas no Law são avisadas acima da fila', async ({ page }) => {
    await open(page, 'saude', { replies: { 'GET /health/law': law({ worker_enabled: false }) } });
    await expect(panel(page, 'Consultas aos tribunais, por unidade')).toContainText('As consultas aos tribunais estão desligadas no Law');
});

test('a falha de um quadro não derruba os outros, e tentar de novo recupera', async ({ page }) => {
    let failures = 1;
    await open(page, 'saude', { replies: { 'GET /health': (route) => failures-- > 0 ? fail(route) : route.fulfill({ json: health() }) } });
    const services = panel(page, 'Serviços');
    await expect(row(panel(page, 'Consultas aos tribunais, por unidade'), '2ª Vara Modelo')).toBeVisible();
    await services.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(row(services, 'Mercado Pago')).toBeVisible();
});

test('verificar agora consulta tudo de novo', async ({ page }) => {
    const { asked } = await open(page);
    await expect(panel(page, 'Trilha recente').getByRole('listitem')).toHaveCount(3);
    const calls = () => ['/health', '/health/law', '/audit?per_page=5'].map((path) => asked.filter((call) => call === path).length);
    expect(calls()).toEqual([1, 1, 1]);
    await page.getByRole('button', { name: 'Verificar agora' }).click();
    await expect.poll(calls).toEqual([2, 2, 2]);
});

test('reenviar tudo ao Law pede confirmação e conta o que ficou', async ({ page }) => {
    const { sent } = await open(page, 'saude', { replies: { 'POST /health/law-units/resend': { accepted: 5, refused: 1, remaining: 2 } } });
    const button = page.getByRole('button', { name: 'Reenviar tudo ao Law' });
    await button.click();
    const dialog = page.getByRole('alertdialog', { name: 'Reenviar tudo ao Law?' });
    await expect(dialog).toContainText('sem duplicar nada');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(sent).toEqual([]);
    await button.click();
    await dialog.getByRole('button', { name: 'Reenviar tudo' }).click();
    await expect(page.locator('.health-page > .fs-alert')).toHaveText('5 unidades atualizadas no Law. 1 não foi aceita: veja quais na tabela abaixo. 2 ficaram para a próxima vez, porque o Law demorou a responder.');
    expect(sent).toEqual(['POST /health/law-units/resend']);
});

test('sem a permissão de reenviar, o botão não aparece', async ({ page }) => {
    await open(page, 'saude', { replies: { 'GET /health': health({ can_resend: false }) } });
    await expect(row(panel(page, 'Serviços'), 'Mercado Pago')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reenviar tudo ao Law' })).toHaveCount(0);
});

test('a trilha abre os detalhes na linha, com valores legíveis', async ({ page }) => {
    await open(page, 'auditoria');
    const plan = page.getByRole('button', { name: 'Detalhes de Plano alterado' });
    await plan.press('Enter');
    await expect(page.getByRole('button', { name: 'Fechar os detalhes de Plano alterado' })).toBeFocused();
    const detail = page.locator('.health-detail');
    await expect(detail).toContainText('Valor mensalR$ 2.400,00Antes: R$ 1.990,00');
    await expect(detail).toContainText('DestaqueSimAntes: Não');
    await expect(detail).toContainText('PlanoPLA_MODELO');

    // Uma linha aberta por vez; o chamado do Cloud leva ao Suporte.
    await page.getByRole('button', { name: 'Detalhes de Entrada no Law por um chamado' }).click();
    await expect(detail).toHaveCount(1);
    await expect(detail.getByRole('link', { name: 'CH-0142' })).toHaveAttribute('href', '/backoffice/suporte?chamado=142');
    await page.getByRole('button', { name: 'Fechar os detalhes de Entrada no Law por um chamado' }).click();
    await expect(detail).toHaveCount(0);

    await page.getByRole('button', { name: 'Detalhes de Senha recusada no backoffice' }).click();
    await expect(detail).toContainText('pessoa@exemplo.test');
    await expect(detail).toContainText('Edge no Windows');
});

test('os filtros da trilha vão ao servidor, ao endereço e à exportação', async ({ page }) => {
    const state = await open(page, 'auditoria');
    await expect(page.getByRole('link', { name: 'Exportar' })).toHaveAttribute('href', '/api/backoffice/audit/export');
    const form = page.getByRole('search', { name: 'Filtrar a trilha' });
    await expect(form.getByLabel('Resultado')).toHaveCount(0);
    await form.getByLabel('Busca').fill('Ana');
    await openFilters(form);
    await form.getByLabel('Tipo').selectOption('acessos');
    await form.getByLabel('Resultado').selectOption('falha');
    await form.getByLabel('De', { exact: true }).fill('2026-12-01');
    await form.getByLabel('Até').fill('2026-12-24');
    await form.getByText('Mostrar consultas').click();
    await form.getByLabel('Busca').press('Enter');
    const query = 'q=Ana&kind=acessos&result=falha&from=2026-12-01&to=2026-12-24&views=1';
    await expect.poll(() => trailCalls(state).at(-1)).toBe(`/audit?${query}&page=1`);
    await expect(page).toHaveURL(/\/auditoria\?q=Ana&tipo=acessos&resultado=falha&de=2026-12-01&ate=2026-12-24&consultas=1$/);
    await expect(page.getByRole('link', { name: 'Exportar' })).toHaveAttribute('href', `/api/backoffice/audit/export?${query}`);

    await page.reload();
    await expect(form.getByLabel('Resultado')).toHaveValue('falha');
    await form.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(form.getByLabel('Busca')).toHaveValue('');
    await expect.poll(() => trailCalls(state).at(-1)).toBe('/audit?page=1');
    await expect(page).toHaveURL(/\/auditoria$/);
});

test('a paginação da trilha mantém os filtros', async ({ page }) => {
    const state = await open(page, 'auditoria?q=Ana', { replies: { 'GET /audit': (route) => route.fulfill({ json: page1(trail(), { total: 60, last_page: 3, current_page: Number(new URL(route.request().url()).searchParams.get('page')) }) }) } });
    await page.getByRole('navigation', { name: 'Páginas da trilha' }).locator('[data-list-page="2"]').first().click();
    await expect.poll(() => trailCalls(state).at(-1)).toBe('/audit?q=Ana&page=2');
    await expect(page).toHaveURL(/\/auditoria\?q=Ana&page=2$/);
});

test('uma resposta antiga da trilha não cobre a consulta mais nova', async ({ page }) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await open(page, 'auditoria', { replies: { 'GET /audit': async (route) => {
        const q = new URL(route.request().url()).searchParams.get('q');
        if (q === 'lenta') await held;
        return route.fulfill({ json: page1([action('PAD_9', q ? `Resultado de ${q}` : 'Primeira carga')]) }).catch(() => {});
    } } });
    const search = page.getByRole('search', { name: 'Filtrar a trilha' }).getByLabel('Busca');
    await expect(page.getByRole('rowheader')).toHaveText('Primeira carga');
    await search.fill('lenta');
    await search.press('Enter');
    await expect(page).toHaveURL(/q=lenta/);
    await search.fill('nova');
    await search.press('Enter');
    await expect(page.getByRole('rowheader')).toHaveText('Resultado de nova');
    release();
    await page.waitForTimeout(200);
    await expect(page.getByRole('rowheader')).toHaveText('Resultado de nova');
});

test('a trilha explica o vazio e se recupera do erro', async ({ page }) => {
    let failures = 1;
    await open(page, 'auditoria?q=nada', { replies: { 'GET /audit': (route) => failures-- > 0 ? fail(route) : route.fulfill({ json: page1([]) }) } });
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByText('Nenhum registro encontrado com estes filtros.')).toBeVisible();
});

test('o administrador comercial vê só a trilha, sem acessos', async ({ page }) => {
    const state = await open(page, 'auditoria?tipo=acessos&resultado=falha', { admin: commercial });
    await expect(page.getByRole('navigation', { name: 'Seções de Auditoria e saúde' })).toHaveCount(0);
    await expect(page.getByRole('search', { name: 'Filtrar a trilha' }).getByLabel('Tipo')).toHaveCount(0);
    await expect(page.getByRole('rowheader')).toHaveCount(3);
    // Um link com o filtro de acessos não o leva ao servidor.
    expect(trailCalls(state)).toEqual(['/audit?page=1']);
    // O chamado aparece como texto, porque o perfil não abre o Suporte.
    await page.getByRole('button', { name: 'Detalhes de Entrada no Law por um chamado' }).click();
    await expect(page.locator('.health-detail')).toContainText('CH-0142');
    await expect(page.locator('.health-detail').getByRole('link', { name: 'CH-0142' })).toHaveCount(0);
    await page.goto('/backoffice/saude');
    await expect(page.locator('[data-backoffice-route-state="denied"]')).toBeVisible();
});

test('os endereços antigos abrem a trilha', async ({ page }) => {
    for (const path of ['atividade-recente', 'controle-de-acessos']) {
        await open(page, path);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trilha de auditoria');
    }
});

test('eventos do sistema filtra por origem e mostra de onde veio', async ({ page }) => {
    const { asked } = await open(page, 'eventos-do-sistema?origem=gateway');
    await expect(row(page, 'Situação do pagamento atualizada')).toContainText('Mercado Pago');
    expect(asked).toContain('/audit/system-events?actor_type=gateway&page=1');
    await page.getByRole('button', { name: 'Detalhes de Situação do pagamento atualizada' }).click();
    const detail = page.locator('.health-detail');
    await expect(detail).toContainText('CanalAviso do Mercado Pago');
    await expect(detail.getByRole('link', { name: 'Comarca Modelo' })).toHaveAttribute('href', '/backoffice/empresa?id=CMP_COMARCA');
    await page.getByRole('search', { name: 'Filtrar os eventos' }).getByRole('button', { name: 'Limpar filtros' }).click();
    await expect.poll(() => asked.at(-1)).toBe('/audit/system-events?page=1');
});

for (const [width, colorScheme] of [[1440, 'dark'], [768, 'light'], [360, 'dark'], [360, 'light']]) {
    test(`auditoria e saúde: acessível e sem rolagem lateral em ${width}px, tema ${colorScheme}`, async ({ page }) => {
        for (const path of ['saude', 'auditoria', 'eventos-do-sistema']) {
            await open(page, path, { width, colorScheme });
            await expect(page.locator('.health-page tbody tr').first()).toBeVisible();
            if (path !== 'saude') await page.getByRole('button', { name: /^Detalhes de/ }).first().click();
            const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
            expect(violations.map(({ id, nodes }) => [path, id, nodes.map(({ target }) => target.join(' '))])).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
        }
    });
}
