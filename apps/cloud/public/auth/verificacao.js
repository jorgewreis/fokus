// Etapas do autenticador (/oauth/authorize): monta o QR code do cadastro e faz o card sair pela direita ao enviar.
(() => {
  const card = document.querySelector('.law-login-glass');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const enroll = document.querySelector('[data-totp-uri]');
  if (enroll && window.FokusTotpEnroll && window.qrcode) {
    window.FokusTotpEnroll.mount(enroll, { secret: enroll.dataset.totpSecret, uri: enroll.dataset.totpUri });
  }
  document.querySelectorAll('form[data-login-leave]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      if (!card || reducedMotion.matches || form.dataset.leaving) return;
      event.preventDefault();
      form.dataset.leaving = 'true';
      form.querySelector('button[type="submit"]')?.setAttribute('disabled', '');
      let sent = false;
      const send = () => { if (!sent) { sent = true; HTMLFormElement.prototype.submit.call(form); } };
      card.addEventListener('animationend', send, { once: true });
      setTimeout(send, 600);
      card.classList.add('is-leaving');
    });
  });
  // Voltar para esta página depois de um erro a restaura do cache do navegador no estado "saindo": o botão ficava
  // desabilitado e o card fora de cena. Ao voltar do cache, o formulário recomeça limpo e pronto para novo envio.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    card?.classList.remove('is-leaving');
    document.querySelectorAll('form[data-login-leave]').forEach((form) => {
      delete form.dataset.leaving;
      form.querySelector('button[type="submit"]')?.removeAttribute('disabled');
    });
  });
})();
