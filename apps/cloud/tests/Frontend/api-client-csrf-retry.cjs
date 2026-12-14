// Cliente da API (FokusApi): ao receber 419, busca um token CSRF novo e repete a requisição uma única vez.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, '../../public/assets/js/api-client.js'), 'utf8');

function client(responses) {
  const calls = [];
  let tokenSerial = 0;
  const reply = (status, payload) => ({ status, ok: status >= 200 && status < 300, text: async () => JSON.stringify(payload), json: async () => payload });
  const fetch = async (url, init = {}) => {
    if (url === '/api/csrf-token') {
      tokenSerial += 1;
      calls.push({ url, token: null });
      return reply(200, { token: `token-${tokenSerial}` });
    }
    calls.push({ url, method: init.method, token: init.headers['X-CSRF-TOKEN'] || null, body: init.body });
    const [status, payload] = responses.shift();
    return reply(status, payload);
  };
  const window = {};
  vm.runInContext(source, vm.createContext({ window, fetch, FormData: class {}, JSON }));
  return { api: window.FokusApi, calls };
}

(async () => {
  // Token antigo recusado: busca um novo e reenvia a mesma requisição, com o mesmo corpo.
  {
    const { api, calls } = client([[419, { message: 'CSRF token mismatch.' }], [200, { ok: true }]]);
    assert.deepEqual(await api.request('/backoffice/vouchers', { method: 'POST', body: { code: 'A1' } }), { ok: true });
    const actions = calls.filter((call) => call.url !== '/api/csrf-token');
    assert.equal(actions.length, 2);
    assert.deepEqual(actions.map((call) => call.token), ['token-1', 'token-2']);
    assert.equal(actions[0].body, actions[1].body);
    assert.equal(calls.filter((call) => call.url === '/api/csrf-token').length, 2);
  }

  // Segundo 419 não entra em laço: o erro chega a quem chamou.
  {
    const { api, calls } = client([[419, { message: 'CSRF token mismatch.' }], [419, { message: 'CSRF token mismatch.' }]]);
    await assert.rejects(api.request('/auth/logout', { method: 'POST' }), (error) => error.status === 419);
    assert.equal(calls.filter((call) => call.url !== '/api/csrf-token').length, 2);
  }

  // Leitura não carrega token nem é repetida.
  {
    const { api, calls } = client([[419, { message: 'Page expired.' }]]);
    await assert.rejects(api.request('/auth/me'), (error) => error.status === 419);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].token, null);
  }

  // Outros erros não disparam nova tentativa, e o token continua em cache.
  {
    const { api, calls } = client([[422, { message: 'Dados inválidos.' }], [200, {}]]);
    await assert.rejects(api.request('/backoffice/plans', { method: 'POST', body: {} }), (error) => error.status === 422);
    await api.request('/backoffice/plans', { method: 'POST', body: {} });
    assert.equal(calls.filter((call) => call.url === '/api/csrf-token').length, 1);
  }

  console.log('api-client-csrf-retry: ok');
})().catch((error) => { console.error(error); process.exit(1); });
