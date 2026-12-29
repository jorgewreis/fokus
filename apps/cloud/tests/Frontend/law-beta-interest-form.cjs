const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, 'public/marketing/products', file), 'utf8');
const pages = ['fokus-law.html', 'fokus-law-planos.html'].map(read);
const script = read('fokus-law-beta.js');
const section = (page) => page.match(/<section class="law-interest-section[\s\S]*?<\/section>/)[0];

// O mesmo formulário nas duas páginas: quem altera um altera o outro.
assert.equal(section(pages[0]), section(pages[1]));
const sheet = (page) => page.match(/<div class="lw-sheet">[\s\S]*?<\/table>/)[0];
assert.equal(sheet(pages[0]), sheet(pages[1]), 'a comparação de planos é a mesma nas duas páginas');
for (const page of pages) {
  assert.match(page, /id="beta"/);
  assert.match(page, /seis meses de acesso gratuito/i);
  assert.match(page, /name="beta_acknowledged"[^>]*required/);
  assert.match(page, /name="privacy_accepted"[^>]*required/);
  assert.match(page, /Não envie dados pessoais de clientes ou de partes nem informações de processos/);
  for (const profile of ['advocacia', 'judicial', 'orgao_publico']) assert.match(page, new RegExp(`name="profile" value="${profile}"`));
  assert.match(page, /fokus-law-beta\.js/);
  assert.match(page, /fokus-law-offers\.js/);
  assert.doesNotMatch(page, /autorização de quem responde por eles/);
}
assert.match(script, /'\/law\/beta-applications'/);
assert.match(script, /beta_terms_accepted/);
assert.match(script, /startsWith\('utm_'\)/);
assert.doesNotMatch(script, /location\.href/);
assert.doesNotMatch(script, /'\/product-interests'/);

console.log('Law beta interest form contract passed.');
