import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { showAreaTabs } from './support/backoffice-navigation.mjs';

const me = { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador', permissions: ['platform.security.manage', 'platform.users.view'] };
const base = { status: 'ativo', last_login_at: '2026-12-23T12:00:00Z', locked_until: null, is_self: false, mfa_enabled: true, law_support: false, awaiting_activation: false, invitation_expires_at: null };
const admins = () => [
    { ...base, id: 'PAD_ANA', name: 'Ana Souza', email: 'an***@equipe.test', role: 'superadministrador', is_self: true, law_support: true },
    { ...base, id: 'PAD_BIA', name: 'Bia Lima', email: 'bi***@equipe.test', role: 'administrador_comercial' },
    { ...base, id: 'PAD_CAIO', name: 'Caio Reis', email: 'ca***@equipe.test', role: 'administrador_comercial', status: 'suspenso', last_login_at: null, mfa_enabled: false, awaiting_activation: true, invitation_expires_at: '2020-01-01T00:00:00Z' },
    { ...base, id: 'PAD_DAVI', name: 'Davi Melo', email: 'da***@equipe.test', role: 'administrador_comercial', status: 'bloqueado' },
];
const sessions = () => [
    { id: 'PAS_1', admin: { id: 'PAD_ANA', name: 'Ana Souza', role: 'superadministrador' }, ip_address: '203.0.113.10', user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0', started_at: '2026-12-24T12:00:00Z', last_seen_at: '2026-12-24T14:00:00Z', current: true },
    { id: 'PAS_2', admin: { id: 'PAD_BIA', name: 'Bia Lima', role: 'administrador_comercial' }, ip_address: '203.0.113.20', user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1', started_at: '2026-12-24T10:00:00Z', last_seen_at: '2026-12-24T13:00:00Z', current: false },
];
const roles = {
    roles: [{ code: 'administrador_comercial', name: 'Administrador comercial', admins: 3 }, { code: 'superadministrador', name: 'Superadministrador', admins: 1 }],
    permissions: [
        { code: 'platform.catalog.manage', name: 'Gerir catalogo', roles: ['administrador_comercial', 'superadministrador'] },
        { code: 'platform.nova.permissao', name: 'Permissao sem texto proprio', roles: ['superadministrador'] },
        { code: 'platform.security.manage', name: 'Gerir seguranca e administradores', roles: ['superadministrador'] },
    ],
};

/** Backend sintético: guarda o que foi enviado e deixa cada teste trocar uma resposta. */
const open = async (page, path, { width = 1440, admin = me, replies = {} } = {}) => {
    const sent = [];
    const state = { admins: admins(), sessions: sessions(), support: { linked: false, account: null }, sent };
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
        if (key === 'GET /admins') return route.fulfill({ json: { admins: state.admins } });
        if (key === 'GET /admins/roles') return route.fulfill({ json: roles });
        if (key === 'GET /admins/sessions') return route.fulfill({ json: { data: state.sessions } });
        if (target.endsWith('/security-events')) return route.fulfill({ json: { events: [
            { id: 'EVT_2', action: 'backoffice.admin_role_changed', created_at: '2026-12-20 13:00:00', actor_name: 'Ana Souza', reason: 'Saiu da administração geral.' },
            { id: 'EVT_1', action: 'backoffice.algo_novo', created_at: '2026-12-19 13:00:00', actor_name: null, reason: null },
        ] } });
        const detail = target.match(/^\/directory\/users\/plataforma\/(\w+)$/);
        if (detail) {
            const found = state.admins.find(({ id }) => id === detail[1]);
            return route.fulfill({ json: { ...found, email: `${found.name.split(' ')[0].toLowerCase()}@equipe.test`, pending_email: null, law_support: state.support } });
        }
        if (target.endsWith('/law-support/candidates')) return route.fulfill({ json: { data: [{ id: 'USR_LAW', name: 'Bia Lima', email: 'bia.law@equipe.test', totp_enabled_at: '2026-12-01T00:00:00Z' }] } });
        return request.method() === 'GET' ? route.fallback() : route.fulfill({ json: {} });
    });
    await page.goto(`/backoffice/${path}`);
    return state;
};
const row = (page, name) => page.getByRole('row').filter({ hasText: name });
const detail = (page, name) => page.getByRole('region', { name, exact: true });

test('administradores mostra papel, proteções e situação de cada conta', async ({ page }) => {
    await open(page, 'administradores');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Administradores');
    await showAreaTabs(page);
    await expect(page.getByRole('navigation', { name: 'Seções de Equipe e acessos' }).getByRole('link')).toHaveText(['Administradores', 'Papéis', 'Sessões']);
    await expect(row(page, 'Ana Souza')).toContainText('Superadministrador');
    await expect(row(page, 'Ana Souza')).toContainText('Você');
    await expect(row(page, 'Ana Souza')).toContainText('Vinculada');
    await expect(row(page, 'Bia Lima')).toContainText('23/12/2026');
    await expect(row(page, 'Caio Reis')).toContainText('Convite vencido');
    await expect(row(page, 'Caio Reis')).toContainText('Nunca entrou');
    await expect(row(page, 'Davi Melo')).toContainText('Bloqueado');
});

test('abrir uma conta mostra o e-mail completo, os eventos e fica no endereço', async ({ page }) => {
    await open(page, 'administradores');
    await page.getByRole('button', { name: 'Bia Lima' }).click();
    await expect(page).toHaveURL(/administradores\?conta=PAD_BIA$/);
    await expect(detail(page, 'Bia Lima')).toContainText('bia@equipe.test');
    await expect(page.getByRole('heading', { name: 'Bia Lima' })).toBeFocused();
    const events = detail(page, 'Eventos de segurança').getByRole('listitem');
    await expect(events.nth(0)).toContainText('Papel alterado');
    await expect(events.nth(0)).toContainText('Ana Souza');
    await expect(events.nth(0)).toContainText('Saiu da administração geral.');
    await expect(events.nth(1)).toContainText('Algo novo');
    await page.reload();
    await expect(detail(page, 'Bia Lima')).toContainText('bia@equipe.test');
});

test('alterar o papel exige motivo e envia a mudança', async ({ page }) => {
    const { sent } = await open(page, 'administradores?conta=PAD_BIA');
    await detail(page, 'Bia Lima').getByRole('button', { name: 'Alterar papel' }).click();
    const form = page.getByRole('form', { name: 'Alterar papel' });
    await expect(form.getByLabel('Papel')).toBeFocused();
    await form.getByLabel('Papel').selectOption('superadministrador');
    await form.getByRole('button', { name: 'Alterar papel' }).click();
    expect(sent).toEqual([]);
    await form.getByLabel('Motivo').fill('Passa a administrar a equipe.');
    await form.getByRole('button', { name: 'Alterar papel' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Papel alterado' })).toBeVisible();
    await expect(form).toHaveCount(0);
    expect(sent).toEqual([{ key: 'PATCH /admins/PAD_BIA/role', body: { role: 'superadministrador', reason: 'Passa a administrar a equipe.' } }]);
});

test('bloquear explica o efeito, atualiza a lista e troca a ação por desbloquear', async ({ page }) => {
    await open(page, 'administradores?conta=PAD_BIA', { replies: { 'POST /admins/PAD_BIA/block': (route, state) => {
        state.admins[1].status = 'bloqueado';
        return route.fulfill({ json: { message: 'Conta interna bloqueada.' } });
    } } });
    const panel = detail(page, 'Bia Lima');
    await panel.getByRole('button', { name: 'Bloquear' }).click();
    await expect(panel).toContainText('sai de todas as sessões');
    await panel.getByLabel('Motivo').fill('Notebook perdido.');
    await panel.getByRole('button', { name: 'Bloquear conta' }).click();
    await expect(row(page, 'Bia Lima')).toContainText('Bloqueado');
    await expect(panel.getByRole('button', { name: 'Desbloquear' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Bloquear', exact: true })).toHaveCount(0);
});

test('cancelar devolve o foco ao botão da ação', async ({ page }) => {
    await open(page, 'administradores?conta=PAD_BIA');
    const action = detail(page, 'Bia Lima').getByRole('button', { name: 'Desativar', exact: true });
    await action.click();
    await detail(page, 'Bia Lima').getByRole('button', { name: 'Cancelar' }).click();
    await expect(action).toBeFocused();
});

test('campo corrigido depois do aviso é enviado no primeiro clique', async ({ page }) => {
    const { sent } = await open(page, 'administradores?conta=PAD_BIA');
    const panel = detail(page, 'Bia Lima');
    await panel.getByRole('button', { name: 'Desativar', exact: true }).click();
    await panel.getByLabel('Motivo').evaluate((field) => field.blur());
    await expect(panel.getByText('Este campo é obrigatório.')).toBeVisible();
    await panel.getByLabel('Motivo').fill('Desligamento.');
    await expect(panel.getByText('Este campo é obrigatório.')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Desativar conta' }).click();
    await expect.poll(() => sent.length).toBe(1);
});

test('na própria conta, papel, bloqueio e desativação ficam para outra pessoa', async ({ page }) => {
    await open(page, 'administradores?conta=PAD_ANA');
    const panel = detail(page, 'Ana Souza');
    await expect(panel.getByRole('button')).toHaveText(['Editar dados']);
    await expect(panel).toContainText('outro superadministrador');
});

test('recusa do servidor mantém o formulário; falha sem resposta pede conferência', async ({ page }) => {
    let status = 422;
    await open(page, 'administradores?conta=PAD_BIA', { replies: { 'POST /admins/PAD_BIA/deactivate': (route) => status ? route.fulfill({ status, json: { message: 'A última conta ativa de superadministrador não pode ser desativada.' } }) : route.abort('failed') } });
    const panel = detail(page, 'Bia Lima');
    await panel.getByRole('button', { name: 'Desativar' }).click();
    await panel.getByLabel('Motivo').fill('Desligamento.');
    await panel.getByRole('button', { name: 'Desativar conta' }).click();
    await expect(page.getByRole('alert')).toContainText('A última conta ativa');
    await expect(panel.getByLabel('Motivo')).toHaveValue('Desligamento.');
    status = 0;
    await panel.getByRole('button', { name: 'Desativar conta' }).click();
    await expect(page.getByRole('alert')).toContainText('confira a situação da conta');
});

test('convite enviado aparece na lista, e o vencido pode ser enviado de novo', async ({ page }) => {
    const { sent } = await open(page, 'administradores', { replies: { 'POST /admins/invitations': (route, state) => {
        state.admins.push({ ...state.admins[2], id: 'PAD_EVA', name: 'Eva Dias', invitation_expires_at: '2099-01-01T00:00:00Z' });
        return route.fulfill({ status: 201, json: { id: 'PAD_EVA', message: 'Convite enviado.' } });
    } } });
    await page.getByRole('button', { name: 'Convidar administrador' }).click();
    const form = page.getByRole('form', { name: 'Convidar administrador' });
    await expect(form.getByLabel('Nome')).toBeFocused();
    await form.getByLabel('Nome').fill('Eva Dias');
    await form.getByLabel('E-mail').fill('eva@equipe.test');
    await form.getByRole('button', { name: 'Enviar convite' }).click();
    await expect(row(page, 'Eva Dias')).toContainText('Convite enviado');
    await expect(form).toHaveCount(0);

    await page.getByRole('button', { name: 'Caio Reis' }).click();
    await detail(page, 'Caio Reis').getByRole('button', { name: 'Reenviar convite' }).click();
    await expect.poll(() => sent.map(({ key }) => key)).toEqual(['POST /admins/invitations', 'POST /admins/PAD_CAIO/invitation']);
    expect(sent[0].body).toEqual({ name: 'Eva Dias', email: 'eva@equipe.test', role: 'administrador_comercial' });
});

test('a conta do Law é vinculada pela busca e desvinculada com confirmação', async ({ page }) => {
    const { sent } = await open(page, 'administradores?conta=PAD_BIA', { replies: {
        'PUT /directory/platform-admins/PAD_BIA/law-support': (route, state) => { state.support = { linked: true, account: { name: 'Bia Lima', email: 'bia.law@equipe.test', totp_enabled_at: '2026-12-01T00:00:00Z' } }; return route.fulfill({ json: { message: 'Conta de acesso vinculada.' } }); },
        'DELETE /directory/platform-admins/PAD_BIA/law-support': (route, state) => { state.support = { linked: false, account: null }; return route.fulfill({ json: { message: 'Vínculo removido.' } }); },
    } });
    const panel = detail(page, 'Suporte no Fokus Law');
    await panel.getByRole('button', { name: 'Vincular uma conta' }).click();
    await panel.getByLabel('Nome ou e-mail').fill('bia');
    await panel.getByRole('button', { name: 'Vincular Bia Lima' }).click();
    await expect(panel).toContainText('bia.law@equipe.test');
    await panel.getByRole('button', { name: 'Desvincular' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Desvincular' }).click();
    await expect(panel.getByRole('button', { name: 'Vincular uma conta' })).toBeVisible();
    expect(sent.map(({ key }) => key.split(' ')[0])).toEqual(['PUT', 'DELETE']);
    expect(sent[0].body).toEqual({ user_id: 'USR_LAW' });
});

test('papéis compara o que cada um pode fazer, em português correto', async ({ page }) => {
    await open(page, 'papeis');
    await expect(page.getByRole('columnheader', { name: /Administrador comercial\s*3 contas/ })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Superadministrador\s*1 conta/ })).toBeVisible();
    await expect(row(page, 'Gerir o catálogo').getByRole('cell')).toHaveText(['Sim', 'Sim']);
    await expect(row(page, 'Gerir a segurança e os administradores').getByRole('cell')).toHaveText(['Não', 'Sim']);
    // Permissão que ainda não tem texto na tela aparece com o nome do servidor.
    await expect(row(page, 'Permissao sem texto proprio').getByRole('cell')).toHaveText(['Não', 'Sim']);
});

test('sessões mostra onde cada pessoa está conectada e encerra uma delas', async ({ page }) => {
    const { sent } = await open(page, 'sessoes', { replies: { 'POST /admins/sessions/PAS_2/end': (route, state) => { state.sessions.pop(); return route.fulfill({ json: { message: 'Sessão encerrada.' } }); } } });
    await expect(row(page, 'Ana Souza')).toContainText('Edge no Windows');
    await expect(row(page, 'Ana Souza')).toContainText('Esta sessão');
    await expect(row(page, 'Ana Souza').getByRole('button')).toHaveCount(0);
    await expect(row(page, 'Bia Lima')).toContainText('Safari no iPhone');
    await expect(row(page, 'Bia Lima')).toContainText('203.0.113.20');

    const end = page.getByRole('button', { name: 'Encerrar a sessão de Bia Lima' });
    await end.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
    expect(sent).toEqual([]);
    await end.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Encerrar sessão' }).click();
    await expect(row(page, 'Bia Lima')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Sessão encerrada.' })).toBeVisible();
});

test('falha ao carregar oferece nova tentativa', async ({ page }) => {
    let failed = false;
    await open(page, 'sessoes', { replies: { 'GET /admins/sessions': (route) => { if (failed) return route.fulfill({ json: { data: sessions() } }); failed = true; return route.fulfill({ status: 500, json: { message: 'Servidor indisponível.' } }); } } });
    await expect(page.getByRole('alert')).toContainText('Servidor indisponível.');
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(row(page, 'Bia Lima')).toBeVisible();
});

test('quem não gere a segurança não vê a área', async ({ page }) => {
    await open(page, 'usuarios', { admin: { ...me, role: 'administrador_comercial', permissions: ['platform.users.view'] } });
    await expect(page.getByRole('link', { name: 'Equipe e acessos' })).toHaveCount(0);
    await page.goto('/backoffice/sessoes');
    await expect(page.locator('main[data-team]')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
    test(`as três páginas não têm violação de acessibilidade nem rolagem lateral no celular (${theme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await open(page, 'administradores?conta=PAD_BIA', { width: 390 });
        for (const path of ['administradores?conta=PAD_BIA', 'papeis', 'sessoes']) {
            await page.goto(`/backoffice/${path}`);
            await expect(page.locator('[data-team] .fs-table')).toBeVisible();
            if (path.includes('conta')) {
                await page.getByRole('button', { name: 'Bloquear' }).click();
                // Os painéis de baixo ocupam a mesma largura da lista.
                const widths = await page.locator('[data-team] .backoffice-list-panel').evaluateAll((panels) => panels.map((panel) => panel.offsetWidth));
                expect(widths.length).toBe(4);
                expect(new Set(widths).size).toBe(1);
            }
            expect((await new AxeBuilder({ page }).include('[data-team]').analyze()).violations).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
    });
}
