(() => {
  const form = document.querySelector('#login-form');
  const cpfInput = document.querySelector('#login-cpf');
  const message = document.querySelector('#message');
  const card = document.querySelector('.law-login-glass');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // O card entra pela direita ao abrir a página e sai pelo mesmo lado ao clicar em Entrar.
  // Se o acesso falhar, ele volta com a mensagem de erro.
  const slide = (state) => new Promise((resolve) => {
    if (!card || reducedMotion.matches) { card?.classList.toggle('is-leaving', state === 'out'); return resolve(); }
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    card.addEventListener('animationend', finish, { once: true });
    setTimeout(finish, 800);
    card.classList.remove('is-leaving', 'is-returning');
    void card.offsetWidth;
    card.classList.add(state === 'out' ? 'is-leaving' : 'is-returning');
  });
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
    const leaving = slide('out');
    try {
      const result = await FokusApi.request('/auth/login', { method: 'POST', body: { cpf, password: form.password.value } });
      await leaving;
      if (!result.user.email_verified) return location.assign('/verificar-email');
      // A autorização OIDC pendente fica na sessão; o Cloud a retoma e pede o segundo fator.
      location.assign('/oauth/authorize');
    } catch (error) {
      await leaving;
      message.dataset.state = 'error';
      message.textContent = error.message || 'Não foi possível entrar.';
      submit.disabled = false;
      await slide('in');
    }
  });
})();
