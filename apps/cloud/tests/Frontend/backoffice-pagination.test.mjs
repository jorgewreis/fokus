// Contrato da paginação única do backoffice (REI-793). Funções puras: roda sem
// jsdom, dentro de `npm run backoffice:contract:check`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { bounds, compact, numbered } from '../../public/backoffice/assets/js/backoffice-pagination.js';

const count = (html, pattern) => (html.match(pattern) || []).length;
const buttons = (html) => [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)].map(([, attributes, content]) => ({ attributes, content }));

test('bounds limita a página atual ao intervalo e trata entradas inválidas', () => {
    assert.deepEqual(bounds(5, 2), { current: 2, last: 2 });
    assert.deepEqual(bounds(1, 0), { current: 1, last: 1 });
    assert.deepEqual(bounds('abc', null), { current: 1, last: 1 });
    assert.deepEqual(bounds(-3, '4'), { current: 1, last: 4 });
    assert.deepEqual(bounds(2.9, 3), { current: 2, last: 3 });
});

test('compact: anterior desabilitada na primeira página e próxima na última', () => {
    const first = buttons(compact({ attribute: 'data-company-page', current: 1, last: 3 }));
    assert.equal(first.length, 3);
    assert.match(first[0].attributes, /aria-label="Página anterior"/);
    assert.match(first[0].attributes, / disabled/);
    assert.doesNotMatch(first[2].attributes, / disabled/);
    assert.match(first[2].attributes, /data-company-page="2"/);

    const last = buttons(compact({ attribute: 'data-company-page', current: 3, last: 3 }));
    assert.doesNotMatch(last[0].attributes, / disabled/);
    assert.match(last[0].attributes, /data-company-page="2"/);
    assert.match(last[2].attributes, /aria-label="Próxima página"/);
    assert.match(last[2].attributes, / disabled/);

    const single = buttons(compact({ attribute: 'data-company-page', current: 1, last: 1 }));
    assert.match(single[0].attributes, / disabled/);
    assert.match(single[2].attributes, / disabled/);
});

test('compact: um só aria-current, no botão da página atual, sem atributo de navegação', () => {
    const html = compact({ attribute: 'data-voucher-page', current: 2, last: 5 });
    assert.equal(count(html, /aria-current="page"/g), 1);
    const current = buttons(html)[1];
    assert.match(current.attributes, /aria-current="page"/);
    assert.match(current.attributes, /aria-label="Página 2 de 5"/);
    assert.equal(current.content, '2');
    assert.doesNotMatch(current.attributes, /data-voucher-page/);
    assert.equal(count(html, /data-voucher-page="/g), 2);
});

test('compact: setas são PNG do Streamline com alt vazio, nunca caracteres (AGENTS.md)', () => {
    const html = compact({ attribute: 'data-users-page', current: 2, last: 3 });
    assert.equal(count(html, /<img src="\/assets\/icons\/Keyboard-Arrow-Left--Streamline-Ultimate\.png" alt="" width="16" height="16">/g), 1);
    assert.equal(count(html, /<img src="\/assets\/icons\/Keyboard-Arrow-Right--Streamline-Ultimate\.png" alt="" width="16" height="16">/g), 1);
    assert.doesNotMatch(html, /[‹›«»←→]/u);
});

test('compact: value formata o atributo e o resultado é escapado', () => {
    const billing = compact({ attribute: 'data-billing-page', current: 2, last: 3, value: (page) => `refunds:${page}` });
    assert.match(billing, /data-billing-page="refunds:1"/);
    assert.match(billing, /data-billing-page="refunds:3"/);

    const hostile = compact({ attribute: 'data-x-page', current: 1, last: 2, value: () => '"><img src=x onerror=alert(1)>' });
    assert.doesNotMatch(hostile, /<img src=x/);
    assert.match(hostile, /data-x-page="&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;"/);
});

test('o nome do atributo precisa ser data-* em minúsculas', () => {
    for (const attribute of ['', 'onclick', 'data-', 'data-X-page', 'data-page" onclick="x', 'aria-label']) {
        assert.throws(() => compact({ attribute, current: 1, last: 2 }), TypeError, attribute);
        assert.throws(() => numbered({ attribute, current: 1, last: 2 }), TypeError, attribute);
    }
});

test('numbered: janela de cinco páginas com primeira e última nas pontas', () => {
    const start = buttons(numbered({ attribute: 'data-interest-page', current: 1, last: 10 }));
    assert.deepEqual(start.map((button) => button.content), ['1', '2', '3', '4', '5', '10', 'Próxima']);

    const middle = buttons(numbered({ attribute: 'data-interest-page', current: 6, last: 10 }));
    assert.deepEqual(middle.map((button) => button.content), ['Anterior', '1', '4', '5', '6', '7', '8', '10', 'Próxima']);

    // A spec de interessados espera 7 botões na última de 100000 páginas.
    const end = buttons(numbered({ attribute: 'data-interest-page', current: 100000, last: 100000 }));
    assert.deepEqual(end.map((button) => button.content), ['Anterior', '1', '99996', '99997', '99998', '99999', '100000']);

    const short = buttons(numbered({ attribute: 'data-interest-page', current: 2, last: 3 }));
    assert.deepEqual(short.map((button) => button.content), ['Anterior', '1', '2', '3', 'Próxima']);
});

test('numbered: a página atual mantém o atributo para receber o foco de volta', () => {
    const html = numbered({ attribute: 'data-interest-page', current: 3, last: 9 });
    assert.equal(count(html, /aria-current="page"/g), 1);
    const current = buttons(html).find((button) => button.attributes.includes('aria-current'));
    assert.match(current.attributes, /data-interest-page="3"/);
    assert.match(current.attributes, /aria-label="Página 3 de 9"/);
    assert.equal(current.content, '3');
});

test('nenhuma página do backoffice monta a paginação à mão', async () => {
    const directory = new URL('../../public/backoffice/assets/js/', import.meta.url);
    // As páginas em React usam a paginação pelo arquivo que têm em comum, react-shared-<hash>.js.
    const pages = (await readdir(directory)).filter((file) => file.endsWith('-page.js') || file.startsWith('react-shared-'));
    assert.ok(pages.length >= 10);
    const users = [];
    for (const page of pages) {
        const source = await readFile(new URL(page, directory), 'utf8');
        assert.doesNotMatch(source, /fs-pagination/, page);
        if (/BackofficePagination|from "\.\/backoffice-pagination\.js"/.test(source)) users.push(page.replace(/^react-shared-.+/, 'react-shared'));
    }
    assert.deepEqual(users.sort(), [
        'audit-page.js', 'companies-page.js', 'modules-page.js', 'payments-page.js', 'product-interests-page.js',
        'products-page.js', 'react-shared', 'subscription-plans-page.js', 'subscriptions-page.js', 'users-page.js', 'vouchers-page.js',
    ]);
});
