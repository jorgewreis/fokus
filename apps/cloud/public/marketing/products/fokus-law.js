(() => {
  const showToast = (message) => window.FokusToast?.show(message, 'danger');

  // O login de clientes acontece no acesso único (/entrar), por CPF ou CNPJ e senha. Esta página não consulta
  // e-mail, empresa nem perfil antes da autenticação. Só o superadministrador já autenticado no Backoffice
  // vê a opção de acesso de suporte.
  const loginActions = document.querySelector('[data-law-login-actions]');
  if (loginActions && window.FokusApi) {
    const support = document.createElement('section');
    support.hidden = true;
    support.className = 'law-support-access';
    support.setAttribute('aria-labelledby', 'law-support-title');
    support.innerHTML = '<h2 id="law-support-title">Acesso de suporte</h2><p data-support-email></p><p>Escolha uma assinatura e um usuário real da empresa. O acesso será registrado em auditoria.</p><label for="law-support-subscription">Assinatura</label><select class="fs-form-select" data-fs="select" id="law-support-subscription" required></select><label for="law-support-user">Usuário e perfil</label><select class="fs-form-select" data-fs="select" id="law-support-user" required></select><label for="law-support-reason">Motivo do acesso</label><textarea class="fs-form-control" id="law-support-reason" minlength="10" maxlength="1000" required></textarea><button class="fs-btn fs-btn-primary law-submit" type="button" id="law-support-start">Acessar em modo de suporte</button><p role="status" aria-live="polite" id="law-support-status"></p>';
    loginActions.after(support);
    const hero = loginActions.closest('.law-hero');
    const subscriptionSelect = support.querySelector('#law-support-subscription');
    const userSelect = support.querySelector('#law-support-user');
    const supportStatus = support.querySelector('#law-support-status');
    let supportSubscriptions = [];
    let supportSubscriptionsLoaded = false;
    let supportSubscriptionsLoading = false;
    const loadSupportSubscriptions = async () => {
      if (supportSubscriptionsLoaded || supportSubscriptionsLoading) return;
      supportSubscriptionsLoading = true;
      try {
        const payload = await window.FokusApi.request('/backoffice/support/law-context');
        supportSubscriptions = payload.subscriptions || [];
        subscriptionSelect.replaceChildren(new Option('Selecione a assinatura', ''));
        supportSubscriptions.forEach((item) => subscriptionSelect.add(new Option(item.label, item.id)));
        subscriptionSelect.disabled = !supportSubscriptions.length;
        supportStatus.textContent = supportSubscriptions.length ? 'MFA validado. Acesso de suporte auditado.' : 'Nenhuma assinatura disponível.';
        supportSubscriptionsLoaded = true;
      } catch (error) {
        supportStatus.textContent = 'Falha ao carregar assinaturas.';
        showToast(supportStatus.textContent);
      } finally {
        supportSubscriptionsLoading = false;
      }
    };
    const renderSupportUsers = () => {
      const selected = supportSubscriptions.find((item) => item.id === subscriptionSelect.value);
      userSelect.replaceChildren(new Option('Selecione o usuário', ''));
      (selected?.users || []).forEach((user) => userSelect.add(new Option(user.label, user.membership_id)));
      userSelect.disabled = !selected?.users?.length;
      if (selected && !selected.users.length) supportStatus.textContent = 'Nenhum usuário ativo nesta assinatura.';
    };
    subscriptionSelect.addEventListener('change', renderSupportUsers);
    support.querySelector('#law-support-start').addEventListener('click', async () => {
      const reason = support.querySelector('#law-support-reason').value.trim();
      if (!subscriptionSelect.value || !userSelect.value || reason.length < 10) {
        supportStatus.textContent = 'Selecione a assinatura e o usuário. Motivo: mínimo de 10 caracteres.';
        return;
      }
      supportStatus.textContent = 'Iniciando acesso…';
      try {
        await window.FokusApi.request('/backoffice/support/access', { method: 'POST', body: { subscription_id: subscriptionSelect.value, membership_id: userSelect.value, reason } });
        location.assign('/portal');
      } catch (error) {
        supportStatus.textContent = 'Falha ao iniciar o acesso.';
        showToast(supportStatus.textContent);
      }
    });
    window.FokusApi.request('/backoffice/auth/me').then(({ admin }) => {
      if (admin?.role !== 'superadministrador' || !admin?.email) return;
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'fs-btn law-support-toggle';
      toggle.textContent = 'Acesso de suporte';
      toggle.setAttribute('aria-expanded', 'false');
      loginActions.append(toggle);
      toggle.addEventListener('click', () => {
        const opening = support.hidden;
        support.hidden = !opening;
        toggle.setAttribute('aria-expanded', String(opening));
        hero?.classList.toggle('law-support-mode', opening);
        if (!opening) return;
        support.querySelector('[data-support-email]').textContent = `${admin.name} — ${admin.email}`;
        supportStatus.textContent = 'Carregando assinaturas…';
        loadSupportSubscriptions();
      });
    }).catch(() => {});
  }

  const interestForm = document.querySelector('[data-law-interest-form]');
  if (interestForm && window.FokusApi) {
    const interestStatus = interestForm.querySelector('[data-law-interest-status]');
    const interestButton = interestForm.querySelector('button[type="submit"]');
    interestForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!interestForm.reportValidity()) return;
      const data = new FormData(interestForm);
      interestStatus.textContent = 'Enviando suas informações…';
      interestButton.disabled = true;
      const payload = {
        name: String(data.get('name') || '').trim(),
        email: String(data.get('email') || '').trim(),
        organization: String(data.get('organization') || '').trim() || undefined,
        feedback: [
          String(data.get('main_difficulties') || '').trim(),
          String(data.get('beta_feedback') || '').trim()
        ].filter(Boolean).join('\n\n'),
        privacy_accepted: Boolean(data.get('privacy_accepted')),
        beta_terms_accepted: Boolean(data.get('beta_acknowledged')),
        privacy_version: '2.0',
        beta_program_version: '1.0',
        source_url: location.href,
        website: String(data.get('website') || '')
      };
      try {
        await window.FokusApi.request('/law/beta-applications', { method: 'POST', body: payload });
        interestStatus.textContent = 'Recebemos seu interesse. A equipe avaliará sua candidatura e apresentará as condições antes de qualquer ativação.';
        interestForm.reset();
      } catch (error) {
        interestStatus.textContent = error.message || 'Não foi possível registrar seu interesse agora. Tente novamente em instantes.';
      } finally {
        interestButton.disabled = false;
      }
    });
  }

  const livePlans = document.querySelector('[data-law-live-plans]');
  const grid = document.querySelector('[data-law-live-plan-grid]');
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[character]));
  const money = (value) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
  const planRank = (plan) => {
    const name = `${plan.name || ''} ${plan.base_name || ''}`;
    if (plan.segment === 'advocacia') return 0;
    if (/geral|órgão|orgao/i.test(name)) return 1;
    if (/judicial|judici/i.test(name)) return 2;
    if (plan.segment === 'setor_publico') return 3;
    return 4;
  };
  if (livePlans && grid && window.FokusApi) {
    window.FokusApi.request('/catalog/fokus-law').then((catalog) => {
      const plans = [...(catalog.plans || [])].sort((left, right) => planRank(left) - planRank(right) || Number(left.display_order || 0) - Number(right.display_order || 0));
      grid.innerHTML = plans.length ? plans.map((plan) => {
        const annual = plan.annual_amount == null ? '' : ` ou ${money(plan.annual_amount)} / ano`;
        return `<article class="law-live-plan"><strong>${escapeHtml(plan.name)}</strong><span>${money(plan.monthly_amount)} / mês${annual}</span></article>`;
      }).join('') : '<p>Não há planos publicados no catálogo.</p>';
    }).catch(() => {
      grid.innerHTML = '<p>Não foi possível carregar os preços do catálogo agora.</p>';
    });
  }
})();
