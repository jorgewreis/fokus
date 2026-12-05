(() => {
  const form = document.querySelector('#login-form');
  const cpfInput = document.querySelector('#login-cpf');
  const message = document.querySelector('#message');
  window.FokusDocuments.bind(cpfInput, 'cpf');
  cpfInput.addEventListener('input', () => { cpfInput.removeAttribute('aria-invalid'); message.textContent = ''; });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const cpf = window.FokusDocuments.normalize(cpfInput.value, 'cpf');
    if (!window.FokusDocuments.cpf(cpf)) {
      message.dataset.state = 'error';
      message.textContent = 'Informe um CPF válido, com os dígitos verificadores corretos.';
      cpfInput.setAttribute('aria-invalid', 'true');
      cpfInput.focus();
      return;
    }
    submit.disabled = true;
    message.dataset.state = '';
    message.textContent = 'Entrando…';
    try {
      const result = await FokusApi.request('/auth/login', { method: 'POST', body: { cpf, password: form.password.value } });
      if (!result.user.email_verified) return location.assign('/verificar-email');
      // A autorização OIDC pendente fica na sessão; o Cloud a retoma e pede o segundo fator.
      location.assign('/oauth/authorize');
    } catch (error) {
      message.dataset.state = 'error';
      message.textContent = error.message || 'Não foi possível entrar.';
      submit.disabled = false;
    }
  });
})();
