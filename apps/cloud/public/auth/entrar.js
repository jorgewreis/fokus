(() => {
  const form = document.querySelector('#login-form');
  const cpfInput = document.querySelector('#login-cpf');
  const message = document.querySelector('#message');
  const card = document.querySelector('.law-login-glass');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // A abertura dura cerca de 3 s. Os keyframes dela usam fill-mode "both" e seguram o fundo em "left center";
  // se a classe ficasse, a troca Law/Lead reiniciaria o fundo a partir do centro e ele daria um pulo de
  // dezenas de pixels. Ao fim da abertura (ou na primeira troca) a classe sai e vale o estado estático,
  // idêntico ao último quadro da abertura.
  // O cartão congela no último quadro (is-trocando = animation:none) antes de a classe sair; sem isso, no Lead o
  // nome da animação de entrada mudaria e o cartão já visível reapareceria.
  const endOpening = () => {
    card?.classList.add('is-trocando');
    document.documentElement.classList.remove('entrada--abertura');
  };
  if (document.documentElement.classList.contains('entrada--abertura')) setTimeout(endOpening, 3300);
  // Nome grande do sistema na foto: aparece depois que o cartão entra e some ao clicar em Entrar ou na alternância.
  let nameTimer = null;
  const hideName = () => { clearTimeout(nameTimer); document.documentElement.classList.remove('nome-visivel'); };
  const showName = (delay) => { clearTimeout(nameTimer); nameTimer = setTimeout(() => document.documentElement.classList.add('nome-visivel'), delay); };
  showName(document.documentElement.classList.contains('entrada--abertura') ? 2900 : 200);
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
  // Cookie com o sistema em que a pessoa entrou por último (law ou lead). É gravado só quando o login
  // termina num sistema (aqui ou pelo OIDC do Law), nunca por um clique na alternância, e define o lado
  // em que a página abre na próxima visita.
  const SYSTEM_COOKIE = 'fokus_sistema';
  const readSystemCookie = () => (document.cookie.match(/(?:^|;\s*)fokus_sistema=(law|lead)(?:;|$)/) || [])[1] || null;
  const saveSystemCookie = (code) => {
    if (code !== 'law' && code !== 'lead') return;
    document.cookie = `${SYSTEM_COOKIE}=${code}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  };
  // Alternância Fokus Law / Fokus Lead no topo do cartão (10/12/2026). O Law usa o lado esquerdo da foto
  // com o cartão à direita; o Lead usa o lado direito da foto com o cartão à esquerda. A escolha vale
  // para depois do login: se a conta tiver o sistema escolhido, vai direto para ele.
  const root = document.documentElement;
  const switches = [...document.querySelectorAll('.law-login-sistemas [data-sistema]')];
  const chosenSystem = () => (root.classList.contains('sistema-lead') ? 'lead' : 'law');
  const paintSwitches = () => {
    switches.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sistema === chosenSystem())));
    syncUnitField();
  };
  const choose = (code) => {
    if (code === chosenSystem()) return;
    const before = card?.getBoundingClientRect();
    hideName();
    showName(reducedMotion.matches ? 0 : 1000);
    endOpening();
    card?.classList.add('is-trocando');
    root.classList.toggle('sistema-lead', code === 'lead');
    paintSwitches();
    if (!card || !before || reducedMotion.matches) return;
    // O cartão desliza da posição antiga até a nova, junto com o fundo.
    const after = card.getBoundingClientRect();
    card.animate([{ transform: `translateX(${before.left - after.left}px)` }, { transform: 'none' }],
      { duration: 900, easing: 'cubic-bezier(.65,0,.25,1)' });
  };
  switches.forEach((b) => b.addEventListener('click', () => choose(b.dataset.sistema)));
  switches.forEach((b) => b.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const next = b.dataset.sistema === 'law' ? 'lead' : 'law';
    choose(next);
    switches.find((x) => x.dataset.sistema === next)?.focus();
  }));
  const choice = document.querySelector('#system-choice');
  const lastSystem = readSystemCookie;
  const goTo = (system) => {
    saveSystemCookie(system.code);
    location.assign(system.url);
  };
  const hints = { law: 'Varas, processos, pessoas e expedições', lead: 'Relacionamento e oportunidades' };
  // Quando a conta não tem o sistema escolhido na tela, a pessoa decide entre os que ela tem.
  // A unidade é escolhida depois, dentro do sistema, que conhece os vínculos de cada unidade.
  const showSystems = (systems) => {
    document.querySelector('#login-kicker').textContent = 'ACESSO CONFIRMADO';
    document.querySelector('#login-title').textContent = 'ESCOLHA O SISTEMA.';
    document.querySelector('#login-description').textContent = systems.length
      ? `Sua conta não tem acesso ao ${chosenSystem() === 'lead' ? 'Fokus Lead' : 'Fokus Law'}. Escolha abaixo onde quer entrar.`
      : 'Sua conta ainda não tem acesso a nenhum sistema. Fale com o responsável pela sua unidade.';
    form.hidden = true;
    studentBox.hidden = true;
    message.textContent = '';
    const last = lastSystem();
    const ordered = [...systems].sort((a, b) => (b.code === last) - (a.code === last));
    choice.replaceChildren(...ordered.map((system) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'law-system-option';
      const badge = document.createElement('span');
      badge.className = 'law-system-badge';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = { law: 'LW', lead: 'LD' }[system.code] || system.name.slice(0, 1).toUpperCase();
      const text = document.createElement('span');
      text.className = 'law-system-text';
      const name = document.createElement('span');
      name.className = 'law-system-name';
      name.textContent = system.name;
      text.append(name);
      if (hints[system.code]) {
        const hint = document.createElement('span');
        hint.className = 'law-system-hint';
        hint.textContent = hints[system.code];
        text.append(hint);
      }
      if (system.code === last) {
        const tag = document.createElement('span');
        tag.className = 'law-system-last';
        tag.textContent = 'Último acesso';
        text.append(tag);
      }
      const arrow = document.createElement('img');
      arrow.src = '/assets/icons/Keyboard-Arrow-Right--Streamline-Ultimate.png';
      arrow.alt = ''; arrow.width = 18; arrow.height = 18;
      arrow.setAttribute('aria-hidden', 'true');
      option.append(badge, text, arrow);
      option.addEventListener('click', async () => { await slide('out'); goTo(system); });
      return option;
    }));
    choice.hidden = false;
  };
  // Select de empresa: mostra as empresas do sistema escolhido (24/12/2026). O botão de cadastro de estudantes só aparece
  // depois de escolher uma unidade com o módulo de audiências (14/12/2026).
  const unitSelect = document.querySelector('#login-unit');
  const unitField = unitSelect?.closest('.form-field');
  const fixedUnits = [...(unitSelect?.options || [])].filter((option) => option.value)
    .map((option) => ({ name: option.textContent.trim(), modulos: option.dataset.modulos, estudantesUrl: option.dataset.estudantesUrl }));
  const units = { law: fixedUnits, lead: [] };
  const studentBox = document.querySelector('#student-signup');
  const studentLink = document.querySelector('#student-signup-link');
  const syncStudentSignup = () => {
    const option = unitSelect?.selectedOptions?.[0];
    const url = option && option.value ? window.FokusLoginUnit.studentSignupUrl(option.dataset) : '';
    if (url) studentLink.href = url; else studentLink.removeAttribute('href');
    studentBox.hidden = !url;
  };
  unitSelect?.addEventListener('change', syncStudentSignup);
  // Cada sistema mostra só as empresas dele. Sem nenhuma, o campo some. Trocar de sistema desfaz a escolha; a chegada da
  // lista mantém a que já foi feita. O valor é o identificador, porque duas empresas podem ter o mesmo nome.
  let shownSystem = null;
  function syncUnitField() {
    if (!unitSelect) return;
    const list = units[chosenSystem()];
    const current = shownSystem === chosenSystem() ? unitSelect.selectedOptions[0] : null;
    shownSystem = chosenSystem();
    const options = list.map((unit) => {
      const option = new Option(unit.name, unit.companyId || unit.name);
      if (unit.companyId) option.dataset.empresa = unit.companyId;
      if (unit.modulos) option.dataset.modulos = unit.modulos;
      if (unit.estudantesUrl) option.dataset.estudantesUrl = unit.estudantesUrl;
      return option;
    });
    unitSelect.replaceChildren(unitSelect.options[0], ...options);
    unitSelect.value = window.FokusLoginUnit.keptValue(options, current);
    unitField.hidden = !list.length;
    syncStudentSignup();
  }
  paintSwitches();
  // Se o servidor não responder, a tela segue com a unidade fixa: a lista não pode impedir o login.
  FokusApi.request('/auth/login-companies').then((listed) => {
    units.law = window.FokusLoginUnit.mergeUnits(fixedUnits, listed.law);
    units.lead = window.FokusLoginUnit.mergeUnits([], listed.lead);
    syncUnitField();
  }).catch(() => {});
  window.FokusDocuments.bind(cpfInput, 'cpf');
  const passwordInput = form.querySelector('#login-password');
  const cpfError = document.querySelector('#login-cpf-error');
  const passwordError = document.querySelector('#login-password-error');
  const validation = window.FokusLoginValidation;
  // Mostra (ou limpa) a mensagem logo abaixo do campo e marca o campo para leitores de tela.
  const setFieldError = (input, holder, text) => {
    holder.textContent = text;
    holder.hidden = !text;
    if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    return !text;
  };
  const checkCpf = () => setFieldError(cpfInput, cpfError, validation.cpfMessage(window.FokusDocuments, cpfInput.value));
  const checkPassword = () => setFieldError(passwordInput, passwordError, validation.passwordMessage(passwordInput.value));
  // Só avisa depois que a pessoa sai do campo; a mensagem some assim que o valor passa a ser aceito.
  cpfInput.addEventListener('blur', () => { if (cpfInput.value) checkCpf(); });
  passwordInput.addEventListener('blur', () => { if (passwordInput.value) checkPassword(); });
  cpfInput.addEventListener('input', () => { message.textContent = ''; if (!cpfError.hidden) checkCpf(); });
  passwordInput.addEventListener('input', () => { message.textContent = ''; if (!passwordError.hidden) checkPassword(); });

  // Olho dentro do campo: mostra ou oculta a senha sem perder o texto nem a posição do cursor.
  const passwordToggle = form.querySelector('#login-password-toggle');
  const showPassword = (visible) => {
    const { selectionStart, selectionEnd } = passwordInput;
    passwordInput.type = visible ? 'text' : 'password';
    passwordInput.setSelectionRange(selectionStart, selectionEnd);
    const label = visible ? 'Ocultar senha' : 'Mostrar senha';
    passwordToggle.setAttribute('aria-pressed', String(visible));
    passwordToggle.setAttribute('aria-label', label);
    passwordToggle.title = label;
  };
  // O campo mantém o foco no clique: no celular o teclado não fecha, e a validação ao sair não dispara.
  passwordToggle.addEventListener('pointerdown', (event) => event.preventDefault());
  passwordToggle.addEventListener('mousedown', (event) => event.preventDefault());
  passwordToggle.addEventListener('click', () => showPassword(passwordInput.type === 'password'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const cpf = window.FokusDocuments.normalize(cpfInput.value, 'cpf');
    // CPF inválido ou senha curta nunca chegam ao servidor; o servidor segue conferindo tudo por conta própria.
    const cpfOk = checkCpf();
    const passwordOk = checkPassword();
    if (!cpfOk || !passwordOk) {
      message.dataset.state = '';
      message.textContent = '';
      (cpfOk ? passwordInput : cpfInput).focus();
      return;
    }
    // A senha não segue à vista enquanto o acesso é conferido.
    showPassword(false);
    submit.disabled = true;
    message.dataset.state = '';
    message.textContent = 'Entrando…';
    hideName();
    const leaving = slide('out');
    try {
      const result = await FokusApi.request('/auth/login', { method: 'POST', body: { cpf, password: form.password.value, company_id: unitSelect?.selectedOptions?.[0]?.dataset.empresa || null } });
      await leaving;
      if (!result.user.email_verified) return location.assign('/verificar-email');
      // A autorização OIDC pendente fica na sessão; o Cloud a retoma e pede o segundo fator.
      if (result.oidc_pending) return location.assign('/oauth/authorize');
      const systems = Array.isArray(result.systems) ? result.systems : [];
      const chosen = window.FokusLoginUnit.systemToOpen(systems, chosenSystem());
      if (chosen) return goTo(chosen);
      showSystems(systems);
      await slide('in');
    } catch (error) {
      await leaving;
      message.dataset.state = 'error';
      message.textContent = error.message || 'Não foi possível entrar.';
      submit.disabled = false;
      await slide('in');
      showName(200);
    }
  });
})();
