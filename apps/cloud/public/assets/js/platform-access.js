(() => {
  const opener = document.querySelector("[data-platform-access]");
  const card = document.querySelector("[data-platform-access-card]");
  if (!opener || !card || !window.FokusApi) return;

  const login = card.querySelector("[data-platform-access-login]");
  const mfa = card.querySelector("[data-platform-access-mfa]");
  const message = card.querySelector("[data-platform-access-message]");
  const lost = card.querySelector("[data-platform-access-lost]");
  const closeButton = card.querySelector("[data-platform-access-close]");

  const showMessage = (text, error = false) => {
    message.textContent = text;
    message.classList.toggle("is-error", error);
  };

  const reset = () => {
    login.hidden = false;
    mfa.hidden = true;
    lost.hidden = true;
    lost.disabled = false;
    login.reset();
    mfa.reset();
    window.FokusTotpEnroll?.clear(mfa.querySelector("[data-platform-access-enroll]"));
    showMessage("");
  };

  const open = () => {
    card.hidden = false;
    opener.setAttribute("aria-expanded", "true");
    card.querySelector("input").focus();
  };

  const close = () => {
    card.hidden = true;
    opener.setAttribute("aria-expanded", "false");
    reset();
    opener.focus();
  };

  opener.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !card.hidden) close();
  });

  login.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage("Verificando acesso...");
    try {
      const result = await FokusApi.request("/backoffice/auth/login", {
        method: "POST",
        body: Object.fromEntries(new FormData(login)),
      });
      if (!result?.mfa_required) throw new Error("Não foi possível iniciar a verificação em duas etapas.");
      login.hidden = true;
      mfa.hidden = false;
      const enroll = mfa.querySelector("[data-platform-access-enroll]");
      if (result.mfa_method === "enroll") {
        window.FokusTotpEnroll.mount(enroll, { secret: result.secret, uri: result.otpauth_uri });
      } else {
        window.FokusTotpEnroll.clear(enroll);
      }
      lost.hidden = result.mfa_method !== "totp";
      showMessage(result.message || "Digite o código de 6 dígitos do aplicativo autenticador.");
      mfa.querySelector("input").focus();
    } catch (error) {
      showMessage(error.message || "Não foi possível iniciar o acesso.", true);
    }
  });

  lost.addEventListener("click", async () => {
    lost.disabled = true;
    showMessage("Enviando o link...");
    try {
      const result = await FokusApi.request("/backoffice/auth/mfa-reset/request", { method: "POST" });
      showMessage(`${result.message} Ao abri-lo, o autenticador atual deixa de valer e você cadastra um novo no próximo acesso.`);
    } catch (error) {
      showMessage(error.message || "Não foi possível enviar o link.", true);
      lost.disabled = false;
    }
  });

  mfa.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage("Validando código...");
    try {
      await FokusApi.request("/backoffice/auth/verify-mfa", {
        method: "POST",
        body: Object.fromEntries(new FormData(mfa)),
      });
      window.location.assign("/backoffice");
    } catch (error) {
      showMessage(error.message || "Código inválido.", true);
    }
  });

  if (new URLSearchParams(window.location.search).get("acesso") === "administrativo") {
    const url = new URL(window.location.href);
    // A pessoa acabou de criar a senha pelo link: o servidor já a conferiu e só falta o código.
    const awaitingCode = url.searchParams.get("etapa") === "codigo";
    url.searchParams.delete("acesso");
    url.searchParams.delete("etapa");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    window.requestAnimationFrame(() => {
      open();
      if (!awaitingCode) return;
      login.hidden = true;
      mfa.hidden = false;
      lost.hidden = false;
      showMessage("Digite o código de 6 dígitos do aplicativo autenticador.");
      mfa.querySelector("input").focus();
    });
  }
})();
