'use strict';

// Contrato estático dos diálogos do backoffice (REI-792 etapa 5a). Roda em
// `npm run backoffice:contract:check`. Todo role="dialog" das páginas precisa
// estar na lista abaixo, com título e descrição que existam no mesmo arquivo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const pagesDir = path.join(root, 'public/backoffice/pages');

const dialogs = [
    ['modules.html', 'module-destructive-dialog', 'module-dialog-title', null],
    ['pagamentos.html', 'billing-action-modal', 'billing-action-title', 'billing-action-description'],
    ['products.html', 'product-action-dialog', 'product-action-title', null],
    ['subscription-plans.html', 'plan-destructive-dialog', 'plan-dialog-title', null],
    ['subscriptions.html', 'subscription-confirm-dialog', 'subscription-confirm-title', 'subscription-confirm-description'],
    ['ui-components.html', 'component-modal', 'component-modal-title', 'component-modal-description'],
    ['users.html', 'user-action-dialog', 'user-action-title', null],
    ['vouchers.html', 'voucher-action-dialog', 'voucher-action-title', 'voucher-action-description'],
];

const openingTag = (html, id) => {
    const match = html.match(new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\bid="${id}"[^>]*>`));
    assert.ok(match, `${id} não foi encontrado.`);
    return match[0];
};

const found = [];
for (const file of fs.readdirSync(pagesDir).filter((name) => name.endsWith('.html')).sort()) {
    const html = fs.readFileSync(path.join(pagesDir, file), 'utf8');
    for (const tag of html.match(/<[a-z][a-z0-9]*\b[^>]*\brole="dialog"[^>]*>/g) || []) {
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

console.log(`backoffice-modal-a11y-contract: ${dialogs.length} diálogos com semântica e referências válidas`);
