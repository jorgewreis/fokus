'use strict';

// Contrato estático dos diálogos do backoffice (REI-792 etapa 5a). Roda em
// `npm run backoffice:contract:check`. Todo role="dialog" das páginas precisa
// estar na lista abaixo, com título e descrição que existam no mesmo arquivo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const pagesDir = path.join(root, 'public/backoffice/pages');

// REI-792 etapa 4b: o encerramento imediato de Assinaturas não tem campos e passou
// para window.BackofficeDialog.confirm; o fs-modal subscription-confirm-dialog saiu da página.
const dialogs = [
    ['modules.html', 'module-destructive-dialog', 'module-dialog-title', null],
    ['pagamentos.html', 'billing-action-modal', 'billing-action-title', 'billing-action-description'],
    ['products.html', 'product-action-dialog', 'product-action-title', null],
    ['subscription-plans.html', 'plan-destructive-dialog', 'plan-dialog-title', null],
    ['ui-components.html', 'component-modal', 'component-modal-title', 'component-modal-description'],
    ['users.html', 'user-action-dialog', 'user-action-title', null],
    ['vouchers.html', 'voucher-action-dialog', 'voucher-action-title', 'voucher-action-description'],
];

const openingTag = (html, id) => {
    const match = html.match(new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\bid="${id}"[^>]*>`));
    assert.ok(match, `${id} não foi encontrado.`);
    return match[0];
};

// REI-792 etapa 5b: alertdialog e <dialog> nativo também contam como diálogo.
const found = [];
for (const file of fs.readdirSync(pagesDir).filter((name) => name.endsWith('.html')).sort()) {
    const html = fs.readFileSync(path.join(pagesDir, file), 'utf8');
    for (const tag of html.match(/<(?:dialog\b[^>]*|[a-z][a-z0-9]*\b[^>]*\brole="(?:alert)?dialog"[^>]*)>/g) || []) {
        found.push(`${file}#${tag.match(/\bid="([^"]+)"/)?.[1] ?? '(sem id)'}`);
    }
}
assert.deepEqual(found.sort(), dialogs.map(([file, id]) => `${file}#${id}`).sort(), 'Todo diálogo do backoffice precisa estar no contrato.');

for (const [file, id, titleId, descriptionId] of dialogs) {
    const html = fs.readFileSync(path.join(pagesDir, file), 'utf8');
    const tag = openingTag(html, id);
    assert.match(tag, /\brole="dialog"/, `${id} deve expor role="dialog".`);
    assert.match(tag, /\baria-modal="true"/, `${id} deve declarar modalidade.`);
    assert.match(tag, /\btabindex="-1"/, `${id} deve aceitar foco programático.`);
    assert.match(tag, new RegExp(`\\baria-labelledby="${titleId}"`), `${id} deve referenciar seu título.`);
    assert.match(openingTag(html, titleId), /^<h[1-6]\b/, `${titleId} deve ser um título.`);
    if (descriptionId) {
        assert.match(tag, new RegExp(`\\baria-describedby="${descriptionId}"`), `${id} deve referenciar sua descrição.`);
        openingTag(html, descriptionId);
    } else {
        assert.doesNotMatch(tag, /\baria-describedby=/, `${id}: atualize o contrato com a descrição.`);
    }
}

// REI-792 etapa 5b: diálogos fora dos fragmentos. O shell tem um único <dialog>
// (menu do celular, etapa 4a) e só a primitiva backoffice-dialog.js cria diálogos
// por script; toda confirmação passa por ela.
const shellHtml = fs.readFileSync(path.join(root, 'public/backoffice/index.html'), 'utf8');
const shellDialogs = [['backoffice-mobile-navigation', 'backoffice-mobile-navigation-title']];
const shellFound = (shellHtml.match(/<(?:dialog\b[^>]*|[a-z][a-z0-9]*\b[^>]*\brole="(?:alert)?dialog"[^>]*)>/g) || [])
    .map((tag) => tag.match(/\bid="([^"]+)"/)?.[1] ?? '(sem id)');
assert.deepEqual(shellFound.sort(), shellDialogs.map(([id]) => id).sort(), 'Todo diálogo do shell precisa estar no contrato.');
for (const [id, titleId] of shellDialogs) {
    assert.match(openingTag(shellHtml, id), /^<dialog\b/, `${id} deve ser um <dialog> nativo.`);
    assert.match(openingTag(shellHtml, id), new RegExp(`\\baria-labelledby="${titleId}"`), `${id} deve referenciar seu título.`);
    openingTag(shellHtml, titleId);
}

const scriptsDir = path.join(root, 'public/backoffice/assets/js');
const primitive = 'backoffice-dialog.js';
const scriptDialogs = [];
for (const file of fs.readdirSync(scriptsDir).filter((name) => name.endsWith('.js')).sort()) {
    // Comentários podem citar a API antiga; só o código conta.
    const js = fs.readFileSync(path.join(scriptsDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
    assert.doesNotMatch(js, /FokusStyles\??\.confirm\b/, `${file}: use window.BackofficeDialog.confirm no lugar do FokusStyles.confirm.`);
    assert.doesNotMatch(js, /\bwindow\.(?:confirm|alert|prompt)\(|(?<![.\w$]|function\s)(?:confirm|alert|prompt)\(/, `${file}: diálogo nativo do navegador.`);
    if (/createElement\(\s*["']dialog["']\s*\)|role["'],\s*["'](?:alert)?dialog["']/.test(js)) scriptDialogs.push(file);
}
assert.deepEqual(scriptDialogs, [primitive], 'Só a primitiva backoffice-dialog.js cria diálogos por script.');

const dialogScript = fs.readFileSync(path.join(scriptsDir, primitive), 'utf8');
for (const [requirement, reason] of [
    ['setAttribute("role", "alertdialog")', 'expor role="alertdialog"'],
    ['setAttribute("aria-modal", "true")', 'declarar modalidade'],
    ['setAttribute("aria-labelledby"', 'referenciar o título'],
    ['setAttribute("aria-describedby"', 'referenciar a mensagem'],
    ['.showModal()', 'abrir com showModal() (foco preso e resto da página inerte)'],
    ['cancel.autofocus = true', 'começar o foco em Cancelar'],
    ['fokus:backoffice-suspend', 'fechar com false quando o backoffice é suspenso (bfcache)'],
]) {
    assert.ok(dialogScript.includes(requirement), `${primitive} deve ${reason}.`);
}
assert.doesNotMatch(dialogScript, /innerHTML/, `${primitive} monta o markup com textContent, nunca com innerHTML.`);
const shellScripts = [...shellHtml.matchAll(/<script\b[^>]*\bsrc="([^"?]+)/g)].map(([, src]) => src);
assert.ok(shellScripts.includes(`/backoffice/assets/js/${primitive}`), `index.html deve carregar ${primitive}.`);
assert.ok(shellScripts.indexOf(`/backoffice/assets/js/${primitive}`) < shellScripts.indexOf('/backoffice/assets/js/backoffice-router.js'), `${primitive} carrega antes do router e das páginas.`);

// Uma região viva educada e uma assertiva no shell, desde o carregamento; o toast não é região própria.
const liveRegions = [...shellHtml.matchAll(/<[a-z][a-z0-9]*\b[^>]*\baria-live="(polite|assertive)"[^>]*>/g)];
const shellRegion = (politeness) => liveRegions.filter(([tag, value]) => value === politeness && /\bdata-backoffice-live=/.test(tag));
assert.equal(shellRegion('polite').length, 1, 'O shell precisa de uma região viva educada (data-backoffice-live="polite").');
assert.equal(shellRegion('assertive').length, 1, 'O shell precisa de uma região viva assertiva (data-backoffice-live="assertive").');
assert.match(openingTag(shellHtml, 'backoffice-live-polite'), /\bdata-backoffice-live="polite"/);
assert.match(openingTag(shellHtml, 'backoffice-live-assertive'), /\bdata-backoffice-live="assertive"/);
assert.doesNotMatch(openingTag(shellHtml, 'backoffice-toast-container'), /\baria-live=/, 'A pilha de toasts é só visual; o anúncio sai das regiões do shell.');

console.log(`backoffice-modal-a11y-contract: ${dialogs.length} diálogos de página, ${shellDialogs.length} do shell e a primitiva ${primitive} com semântica válida`);
