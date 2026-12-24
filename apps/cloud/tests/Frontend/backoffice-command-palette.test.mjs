import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

// Paleta de comandos (Ctrl+K): os comandos saem do registro de páginas do router.
// O perfil só vê o comando da página que pode abrir e da ação que pode executar;
// o servidor continua sendo quem autoriza cada ação.
const source = await readFile(new URL('../../public/backoffice/assets/js/backoffice-router.js', import.meta.url), 'utf8');
const sandbox = { window: {}, DOMException: class extends Error {} };
vm.runInNewContext(source, sandbox);
const { BackofficePageRegistry: registry, BackofficeNavigation: navigation } = sandbox.window;

const commercial = [
    'platform.access', 'platform.dashboard.view', 'platform.catalog.manage', 'platform.companies.view',
    'platform.subscriptions.manage', 'platform.vouchers.manage', 'platform.payments.view',
    'platform.product_interests.manage', 'platform.users.view', 'platform.reconciliation.view', 'platform.refunds.request',
];
const superAdmin = { admin: { role: 'superadministrador' }, permissions: [...commercial, 'platform.audit.view_all', 'platform.security.manage', 'platform.catalog.publish', 'platform.companies.manage'] };
const commercialAdmin = { admin: { role: 'administrador_comercial' }, permissions: commercial };
const minimal = { admin: { role: 'administrador_comercial' }, permissions: ['platform.access'] };

const commandsFor = ({ admin, permissions }) => Array.from(navigation.commands(admin, permissions));
const labels = (commands, kind) => commands.filter((command) => command.kind === kind).map((command) => command.label);
const matched = (profile, query) => Array.from(navigation.matchCommands(commandsFor(profile), query)).map((command) => command.label);

test('cada página do menu do perfil vira um comando "ir para", com endereço e área', () => {
    for (const profile of [superAdmin, commercialAdmin, minimal]) {
        const pages = commandsFor(profile).filter((command) => command.kind === 'page');
        const menu = Array.from(navigation.model(profile.admin, profile.permissions)).flatMap((group) => Array.from(group.pages).map((page) => [page.id, group.label]));
        assert.deepEqual(pages.map((command) => [command.pageId, command.hint]), menu);
        for (const command of pages) {
            assert.equal(command.href, `/backoffice/${registry[command.pageId].route}`);
            assert.equal(command.label, registry[command.pageId].label);
        }
    }
    // Página fora do menu não é destino da paleta.
    assert.ok(!commandsFor(superAdmin).some((command) => ['company-record', 'ui-components'].includes(command.pageId)));
});

test('ações só aparecem para quem pode abrir a página e cumpre a regra da ação', () => {
    assert.deepEqual(labels(commandsFor(superAdmin), 'action'), [
        'Nova empresa', 'Nova assinatura', 'Reembolsos', 'Conciliação', 'Novo voucher', 'Novo produto', 'Novo módulo', 'Novo plano', 'Novo usuário',
    ]);
    // O perfil comercial abre Usuários, mas só o superadministrador com platform.security.manage convida.
    const commercialActions = labels(commandsFor(commercialAdmin), 'action');
    assert.ok(!commercialActions.includes('Novo usuário'));
    assert.ok(commercialActions.includes('Nova assinatura'));
    assert.ok(commercialActions.includes('Reembolsos'));
    // Cadastrar empresa exige platform.companies.manage no servidor: quem só consulta não vê a ação.
    assert.ok(!commercialActions.includes('Nova empresa'));
    // Só platform.access: abre Hoje e Empresas, sem nenhuma ação.
    assert.deepEqual(labels(commandsFor(minimal), 'action'), []);
    // Reembolsos e Conciliação são abas de Pagamentos com permissão própria.
    const payments = (...extra) => labels(commandsFor({ admin: commercialAdmin.admin, permissions: ['platform.payments.view', ...extra] }), 'action');
    assert.deepEqual(payments(), []);
    assert.deepEqual(payments('platform.refunds.request'), ['Reembolsos']);
    assert.deepEqual(payments('platform.reconciliation.view'), ['Conciliação']);
});

test('toda ação aponta para um controle que existe na página dela', async () => {
    const actions = commandsFor(superAdmin).filter((command) => command.kind === 'action');
    assert.ok(actions.length >= 9);
    for (const command of actions) {
        assert.match(command.id, /^[a-z0-9-]+$/);
        assert.match(command.trigger, /^#[a-z0-9-]+$/, command.id);
        assert.equal(command.href, `/backoffice/${registry[command.pageId].route}`);
        assert.equal(command.hint, registry[command.pageId].label);
        const fragment = await readFile(new URL(`../../public/backoffice/pages/${registry[command.pageId].fragment}.html`, import.meta.url), 'utf8');
        assert.ok(fragment.includes(`id="${command.trigger.slice(1)}"`), `${command.trigger} não existe em ${command.pageId}`);
    }
    assert.equal(new Set(commandsFor(superAdmin).map((command) => command.id)).size, commandsFor(superAdmin).length, 'ids únicos');
});

test('a busca ignora acentos e maiúsculas e exige todas as palavras', () => {
    assert.deepEqual(matched(superAdmin, 'MODULO'), ['Módulos', 'Novo módulo']);
    assert.deepEqual(matched(superAdmin, 'nova emp'), ['Nova empresa']);
    assert.deepEqual(matched(superAdmin, 'conciliacao'), ['Conciliação']);
    // A área e as palavras-chave também contam: "cobranca" acha o que está na área Cobrança.
    assert.deepEqual(matched(superAdmin, 'cobranca').sort(), ['Assinaturas', 'Conciliação', 'Nova assinatura', 'Novo voucher', 'Pagamentos', 'Reembolsos', 'Vouchers'].sort());
    assert.deepEqual(matched(superAdmin, 'estorno'), ['Reembolsos']);
    assert.deepEqual(matched(superAdmin, 'abrir reembolsos'), ['Reembolsos']);
    assert.deepEqual(matched(superAdmin, 'ir para vouchers'), ['Vouchers']);
    assert.deepEqual(matched(superAdmin, 'zzz inexistente'), []);
});

test('o nome que começa pelo texto digitado vem antes; sem texto, vêm todos os comandos', () => {
    // "pla" começa "Planos"; "Novo plano" só contém.
    assert.deepEqual(matched(superAdmin, 'pla'), ['Planos', 'Novo plano']);
    assert.deepEqual(matched(superAdmin, 'emp'), ['Empresas', 'Nova empresa']);
    const all = commandsFor(superAdmin);
    assert.deepEqual(matched(superAdmin, '   '), all.map((command) => command.label));
    // Ações vêm antes das páginas quando nada foi digitado.
    assert.equal(all[0].kind, 'action');
    assert.equal(all.at(-1).kind, 'page');
});
