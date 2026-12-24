// Validação do formulário /entrar no navegador: CPF com dígitos verificadores e senha com 7 caracteres ou mais.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const load = (file, context) => vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public', file), 'utf8'), context);
const window = {};
const context = vm.createContext({ window, globalThis: window, console });
load('assets/js/brazilian-documents.js', context);
load('auth/login-validation.js', context);
const { FokusDocuments: documents, FokusLoginValidation: validation } = window;

assert.equal(validation.cpfMessage(documents, '529.982.247-25'), '');
assert.equal(validation.cpfMessage(documents, '52998224725'), '');
for (const bad of ['', '529.982.247-26', '111.111.111-11', '529.982.247-2', '000.000.000-00', 'abc']) {
  assert.equal(validation.cpfMessage(documents, bad), validation.CPF_MESSAGE, `CPF recusado: "${bad}"`);
}
assert.equal(validation.passwordMessage('1234567'), '');
assert.equal(validation.passwordMessage('a'.repeat(40)), '');
for (const bad of ['', '123456', '      ', null, undefined]) {
  assert.equal(validation.passwordMessage(bad), validation.PASSWORD_MESSAGE, `senha recusada: ${JSON.stringify(bad)}`);
}
// As mensagens falam só do formato digitado: nada sobre a conta existir.
assert.doesNotMatch(`${validation.CPF_MESSAGE} ${validation.PASSWORD_MESSAGE}`, /cadastrad|existe|encontrad|conta/i);

// A página liga os dois campos às mensagens e o script só deixa o envio seguir com os dois válidos.
const html = fs.readFileSync(path.join(__dirname, '../../public/auth/entrar.html'), 'utf8');
assert.match(html, /id="login-cpf-error"/);
assert.match(html, /id="login-password-error"/);
assert.match(html, /minlength="7"/);
assert.ok(html.indexOf('login-validation.js') < html.indexOf('entrar.js'), 'a validação carrega antes do entrar.js');
const entrar = fs.readFileSync(path.join(__dirname, '../../public/auth/entrar.js'), 'utf8');
assert.match(entrar, /if \(!cpfOk \|\| !passwordOk\) \{[\s\S]*?return;/);

// Unidade na tela inicial: o botão de estudantes só vale para unidade com o módulo de audiências.
load('auth/login-unidade.js', context);
const unit = window.FokusLoginUnit;
const signup = 'https://ios1vcrime.com.br/cadastro_estudantes.php';
assert.equal(unit.studentSignupUrl({ modulos: 'audiencias', estudantesUrl: signup }), signup);
assert.equal(unit.studentSignupUrl({ modulos: 'processos audiencias', estudantesUrl: signup }), signup);
for (const bad of [null, undefined, {}, { modulos: 'processos', estudantesUrl: signup }, { modulos: 'audiencias' },
  { modulos: 'audiencias', estudantesUrl: 'javascript:alert(1)' }, { modulos: 'audiencias', estudantesUrl: '//evil.example/x' },
  { modulos: 'audiencias', estudantesUrl: 'http://ios1vcrime.com.br/x' }]) {
  assert.equal(unit.studentSignupUrl(bad), '', `sem botão: ${JSON.stringify(bad)}`);
}
assert.match(html, /<select[^>]*id="login-unit"[\s\S]*?<option value="" selected>/, 'o select abre sem unidade escolhida');
assert.match(html, /id="student-signup"[^>]*hidden/, 'o botão de estudantes começa escondido');
assert.ok(html.indexOf('login-unidade.js') < html.indexOf('entrar.js'), 'a regra da unidade carrega antes do entrar.js');
console.log('login-validation: ok');

// Mostrar ou ocultar a senha (24/12/2026): botão com nome, dentro do campo, que nunca envia o formulário.
assert.match(html, /<label class="fs-form-label" for="login-password">Senha<\/label>/);
assert.match(html, /<button type="button" class="law-login-olho" id="login-password-toggle" aria-label="Mostrar senha" aria-pressed="false"/);
assert.match(entrar, /showPassword\(false\);\s*submit\.disabled = true;/, 'a senha volta a ficar oculta ao enviar');

// Sistema escolhido (24/12/2026): a tela entra só nele, nunca em outro porque era o único da lista.
const law = { code: 'law', name: 'Fokus Law', url: '/portal/fokus-law' };
const lead = { code: 'lead', name: 'Fokus Lead', url: '/portal/fokus-lead' };
assert.equal(unit.systemToOpen([law, lead], 'law'), law);
assert.equal(unit.systemToOpen([law, lead], 'lead'), lead);
assert.equal(unit.systemToOpen([lead], 'law'), null, 'escolheu o Law e só tem o Lead: a tela avisa, não abre o Lead');
assert.equal(unit.systemToOpen([], 'law'), null);
assert.doesNotMatch(entrar, /goTo\(systems\[0\]\)/);
// Empresas por sistema (24/12/2026): a Vara fixa da página e a empresa de mesmo nome viram uma só opção.
const merged = (fixed, listed) => JSON.parse(JSON.stringify(unit.mergeUnits(fixed, listed)));
const vara = { name: 'Primeira Vara Crime de Ilhéus', modulos: 'audiencias', estudantesUrl: signup };
assert.deepEqual(merged([vara], [{ id: 'E2', name: 'Escritório Fictício' }, { id: 'E1', name: 'primeira vara  crime de ilheus' }]), [
  { name: 'Escritório Fictício', companyId: 'E2' },
  { name: 'primeira vara  crime de ilheus', modulos: 'audiencias', estudantesUrl: signup, companyId: 'E1' },
]);
assert.deepEqual(merged([vara], []), [vara], 'sem a empresa no servidor, a Vara continua na lista');
assert.deepEqual(merged([], []), [], 'sistema sem empresa: o campo some');
const opcoes = [{ value: 'E1', text: 'Nome Igual' }, { value: 'E2', text: 'Nome Igual' }];
assert.equal(unit.keptValue(opcoes, { value: 'E2', text: 'Nome Igual', dataset: { empresa: 'E2' } }), 'E2', 'homônimas não se confundem');
assert.equal(unit.keptValue(opcoes, { value: 'E9', text: 'Nome Igual', dataset: { empresa: 'E9' } }), '', 'outra empresa de mesmo nome não assume a escolha');
assert.equal(unit.keptValue([{ value: 'E1', text: vara.name }], { value: vara.name, text: vara.name, dataset: {} }), 'E1', 'a Vara escolhida antes da lista ganha a empresa');
assert.equal(unit.keptValue(opcoes, null), '');
const css = fs.readFileSync(path.join(__dirname, '../../public/auth/entrar.css'), 'utf8');
assert.match(html, /<label class="form-field law-login-unidade" for="login-unit">/);
assert.match(css, /\.law-login-unidade\[hidden\]\{display:none\}/);
