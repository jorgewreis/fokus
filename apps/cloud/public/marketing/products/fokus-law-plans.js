(() => {
  if (!document.querySelector('#lp-form') || !window.FokusLawOffers) return;
  const $ = (selector) => document.querySelector(selector);
  const money = (value) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
  const state = { catalog: null, cycle: window.FokusLawOffers.cycle, plan: '', selected: new Set(), quoteTimer: 0, quote: null, selectionMessage: '' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  const moduleByCode = (code) => state.catalog?.modules?.find((module) => module.code === code);
  const currentPlan = () => state.catalog?.plans?.find((plan) => plan.code === state.plan);
  const planCodes = () => currentPlan()?.module_codes || [];
  const relatedCodes = (module, relation) => (module?.[relation] || []).map((item) => item.code);
  const dependencyClosure = (codes) => {
    const result = new Set();
    const visit = (code) => {
      if (result.has(code)) return;
      result.add(code);
      relatedCodes(moduleByCode(code), 'dependencies').forEach(visit);
    };
    codes.forEach(visit);
    return result;
  };
  const incompatibilityBetween = (firstCode, secondCode) => {
    const first = moduleByCode(firstCode);
    const second = moduleByCode(secondCode);
    return relatedCodes(first, 'incompatibilities').includes(secondCode)
      || relatedCodes(second, 'incompatibilities').includes(firstCode);
  };
  const conflictIn = (codes) => {
    const list = [...codes];
    for (let index = 0; index < list.length; index += 1) {
      for (let other = index + 1; other < list.length; other += 1) {
        if (incompatibilityBetween(list[index], list[other])) return [list[index], list[other]];
      }
    }
    return null;
  };
  const expandedSelection = (extraCode = null) => dependencyClosure([...planCodes(), ...state.selected, ...(extraCode ? [extraCode] : [])]);
  const segmentNames = { advocacia: 'ADVOCACIA', setor_publico: 'SETOR PÚBLICO' };
  const hasStandalone = () => (state.catalog?.modules || []).some((module) => module.available_standalone);

  const renderBuilder = () => {
    const planSelect = $('#lp-plan');
    const plans = state.catalog.plans || [];
    const standalone = hasStandalone();
    planSelect.innerHTML = `<option value="">${standalone ? 'Módulos avulsos · escolha os módulos' : 'Selecione um plano'}</option>` + plans.map((plan) => `<option value="${esc(plan.code)}">${esc(plan.name)}</option>`).join('');
    planSelect.value = state.plan;
    const required = new Set(planCodes());
    const selected = expandedSelection();
    const autoSelected = new Set([...selected].filter((code) => !required.has(code) && !state.selected.has(code)));
    const avail = (state.catalog.modules || []).filter((module) => (!state.plan && standalone) || required.has(module.code) || module.available_standalone || selected.has(module.code));
    $('#lp-modules').innerHTML = avail.length ? avail.map((module) => {
      const isRequired = required.has(module.code);
      const isAutoSelected = autoSelected.has(module.code);
      const checked = selected.has(module.code);
      const conflictingCode = !checked ? [...selected].find((code) => incompatibilityBetween(module.code, code)) : null;
      const candidate = !checked ? dependencyClosure([...selected, module.code]) : selected;
      const internalConflict = !checked && !conflictingCode ? conflictIn(candidate) : null;
      const missingDependency = !checked && !conflictingCode && !internalConflict
        ? [...candidate].find((code) => !moduleByCode(code)) : null;
      const blockedBy = conflictingCode ? moduleByCode(conflictingCode) : null;
      const impossibleConflict = internalConflict ? moduleByCode(internalConflict.find((code) => code !== module.code)) : null;
      const blockedReason = blockedBy ? `Incompatível com ${blockedBy.name}`
        : impossibleConflict ? `A dependência conflita com ${impossibleConflict.name}`
          : missingDependency ? 'Uma dependência não está disponível no catálogo' : '';
      const locked = isRequired || isAutoSelected || Boolean(blockedReason);
      const note = isRequired ? 'Incluído no plano'
        : isAutoSelected ? 'Selecionado automaticamente como dependência necessária'
          : blockedReason;
      return `<label class="lp-module-choice fs-check${locked && blockedReason ? ' is-unavailable' : ''}"><input class="fs-check-input" type="checkbox" value="${esc(module.code)}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}><span class="fs-check-label"><strong>${esc(module.name)}${isRequired ? ' · incluído' : isAutoSelected ? ' · dependência necessária' : ''}</strong><small>${esc(module.description || '')}${!isRequired ? `${module.description ? ' · ' : ''}${money(module.monthly_amount)}/mês por módulo` : ''}${note ? ` · ${esc(note)}` : ''}</small></span></label>`;
    }).join('') : `<p class="lp-standalone-unavailable">${state.plan ? 'Este plano não possui módulos adicionais liberados para contratação.' : 'Escolha um plano para ver os módulos incluídos e as capacidades.'}</p>`;
    const feedback = document.createElement('p');
    feedback.className = 'lp-selection-feedback';
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    feedback.textContent = state.selectionMessage;
    $('#lp-modules').append(feedback);
    $('#lp-modules').querySelectorAll('input[type=checkbox]:not(:disabled)').forEach((input) => input.addEventListener('change', () => {
      state.selectionMessage = '';
      if (input.checked) {
        const next = dependencyClosure([...planCodes(), ...state.selected, input.value]);
        const conflict = conflictIn(next);
        const missing = [...next].find((code) => !moduleByCode(code));
        if (conflict || missing) {
          input.checked = false;
          const pair = conflict?.map(moduleByCode).filter(Boolean).map((module) => module.name);
          state.selectionMessage = conflict
            ? `Não foi possível selecionar: ${pair.join(' é incompatível com ')}.`
            : 'Não foi possível selecionar: uma dependência não está disponível no catálogo.';
        } else state.selected.add(input.value);
      } else state.selected.delete(input.value);
      renderBuilder();
      refreshCapacities();
      quote();
    }));
    refreshCapacities();
  };

  const selectedCodes = () => [...expandedSelection()];
  const refreshCapacities = () => {
    const node = $('#lp-capacities');
    const modules = selectedCodes().map(moduleByCode).filter(Boolean);
    node.innerHTML = modules.flatMap((module) => (module.personalizations || []).filter((personalization) => personalization.active && personalization.tiers?.some((tier) => tier.active)).map((personalization) => {
      const tiers = personalization.tiers.filter((tier) => tier.active).sort((a, b) => Number(a.value) - Number(b.value));
      const planDefault = currentPlan()?.personalization_defaults?.find((item) => item.personalization_id === personalization.id);
      const baseTier = planDefault ? tiers.find((tier) => tier.id === planDefault.tier_id) : (personalization.required ? tiers[0] : null);
      const type = personalization.type_code;
      return `<div class="lp-personalization"><label>${esc(module.name)} · ${esc(personalization.name || personalization.type_label || type)}<select class="fs-form-select" data-fs="select" data-module="${esc(module.code)}" data-type="${esc(type)}" data-max-tier="${Number(tiers.at(-1)?.value || 0)}">${!personalization.required && !baseTier ? '<option value="">Sem limite adicional</option>' : ''}${tiers.map((tier) => `<option value="${Number(tier.value)}" ${(baseTier?.id === tier.id) ? 'selected' : ''}>${Number(tier.value).toLocaleString('pt-BR')} · ${money(tier.additional_monthly_amount)}/mês</option>`).join('')}<option value="over_limit">Acima de ${Number(tiers.at(-1)?.value || 0).toLocaleString('pt-BR')} · solicitar proposta</option></select></label></div>`;
    })).join('');
    node.querySelectorAll('select').forEach((select) => select.addEventListener('change', quote));
  };

  const quote = () => {
    clearTimeout(state.quoteTimer);
    state.quoteTimer = setTimeout(async () => {
      const codes = selectedCodes();
      const title = $('#lp-summary-title');
      const status = $('#lp-summary-status');
      const buy = $('#lp-buy');
      if (!codes.length) { title.textContent = hasStandalone() ? 'Módulos avulsos' : 'Nenhum plano selecionado'; $('#lp-total').textContent = '—'; buy.textContent = 'Continuar para contratação'; buy.setAttribute('aria-disabled', 'true'); state.quote = null; return; }
      const overLimit = [...document.querySelectorAll('.lp-personalization select')].find((select) => select.value === 'over_limit');
      if (overLimit) {
        const module = moduleByCode(overLimit.dataset.module);
        const segments = module?.segments || [];
        proposal.hidden = false;
        form.elements['modules[]'].value = module.code;
        form.elements.catalog_max_capacity.value = overLimit.dataset.maxTier;
        form.elements.desired_capacity.min = String(Number(overLimit.dataset.maxTier) + 1);
        form.elements.desired_capacity.value = '';
        const segmentField = form.elements['profiles[]'];
        segmentField.innerHTML = '<option value="">Selecione</option>' + segments.map((code) => `<option value="${esc(segmentNames[code] || code)}">${esc(segmentNames[code] || code)}</option>`).join('');
        $('#lp-proposal').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
        title.textContent = 'Capacidade acima das faixas publicadas'; $('#lp-total').textContent = 'Sob consulta'; $('#lp-summary-items').textContent = 'A maior faixa publicada não atende ao limite desejado.'; status.textContent = 'Envie o pedido de proposta para a equipe comercial.'; buy.setAttribute('aria-disabled', 'true'); state.quote = null; return;
      }
      proposal.hidden = true;
      title.textContent = currentPlan()?.name || 'Módulos avulsos';
      buy.textContent = currentPlan()?.segment === 'setor_publico' ? 'Assinar' : 'Continuar para contratação';
      status.textContent = 'Atualizando cotação pelo servidor…'; buy.setAttribute('aria-disabled', 'true');
      const items = codes.map((code) => ({ module_code: code, quantity: 1, personalizations: [...document.querySelectorAll(`[data-module="${CSS.escape(code)}"]`)].filter((select) => select.value).map((select) => ({ type_code: select.dataset.type, tier_value: Number(select.value) })) }));
      try {
        const result = await window.FokusApi.request('/catalog/fokus-law/quote', { method: 'POST', body: { product_code: 'fokus-law', selection_mode: state.plan ? 'plan' : 'custom', ...(state.plan ? { plan_code: state.plan } : {}), cycle: state.cycle, items } });
        state.quote = result;
        $('#lp-total').textContent = money(result.amount);
        $('#lp-cycle-label').textContent = state.cycle === 'annual' ? 'Total anual' : 'Total mensal';
        $('#lp-summary-items').innerHTML = `<p>${state.plan ? 'Plano-base' : 'Plano-base (sem plano)'}: ${money(result.breakdown.plan_base)}</p><p>${state.plan ? 'Módulos extras' : 'Módulos selecionados pelo preço integral'}: ${money(result.breakdown.extra_modules)}</p><p>Ajuste de capacidade: ${money(result.breakdown.capacity_adjustments)}</p>`;
        status.textContent = `Cotação baseada na versão ${result.publication_versions.product_catalog_release_version || result.publication_versions.product_catalog_version} do catálogo.`;
        buy.setAttribute('aria-disabled', 'false');
        localStorage.setItem('fokus-law-offer-v1', JSON.stringify({ selection_mode: state.plan ? 'plan' : 'custom', plan_code: state.plan || null, cycle: state.cycle, items, quote_version: result.publication_versions.product_catalog_release_version || result.publication_versions.product_catalog_version }));
      } catch (error) { state.quote = null; status.textContent = error.message || 'Não foi possível calcular esta composição.'; $('#lp-total').textContent = '—'; }
    }, 180);
  };

  const scrollToBuilder = () => $('#composicao').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  const choosePlan = (code) => { state.plan = code; state.selected.clear(); state.selectionMessage = ''; renderBuilder(); scrollToBuilder(); quote(); };
  // Sem o catálogo carregado, o link segue para esta mesma página com o plano no endereço.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('[data-choose-plan]');
    if (!link || !state.catalog || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    choosePlan(link.dataset.choosePlan);
  });
  $('#lp-plan').addEventListener('change', () => { state.plan = $('#lp-plan').value; state.selected.clear(); state.selectionMessage = ''; renderBuilder(); quote(); });
  document.addEventListener('fokus-law:cycle', (event) => { state.cycle = event.detail; quote(); });
  $('#lp-buy').href = '/contratar/fokus-law';
  $('#lp-buy').addEventListener('click', (event) => { if (!state.quote) { event.preventDefault(); return; } });

  const proposal = $('#lp-proposal');
  const form = $('#lp-interest-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = $('#lp-interest-status'); status.textContent = 'Enviando solicitação…';
    const button = form.querySelector('button'); button.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    data.products = ['law']; data.profiles = [form.elements['profiles[]'].value]; data.modules = [form.elements['modules[]'].value]; data.privacy_accepted = form.elements.privacy_accepted.checked; data.catalog_max_capacity = Number(form.elements.catalog_max_capacity.value); data.desired_capacity = Number(form.elements.desired_capacity.value); data.source_url = location.href;
    try { await window.FokusApi.request('/product-interests', { method: 'POST', body: data }); status.textContent = 'Pedido registrado. A equipe comercial poderá analisar a capacidade solicitada.'; form.reset(); }
    catch (error) { status.textContent = error.message || 'Não foi possível enviar o pedido.'; }
    finally { button.disabled = false; }
  });

  window.FokusLawOffers.catalog.then((catalog) => {
    state.catalog = catalog;
    const requested = new URLSearchParams(location.search).get('plano');
    if (catalog.plans?.some((plan) => plan.code === requested)) choosePlan(requested);
    else { renderBuilder(); quote(); }
    const profiles = form.elements['profiles[]'];
    profiles.innerHTML = '<option value="">Selecione uma faixa acima de catálogo primeiro</option>';
  }).catch(() => { $('#lp-modules').innerHTML = '<p class="lp-state">A composição será exibida assim que as ofertas estiverem disponíveis.</p>'; $('#lp-summary-status').textContent = 'A cotação usa os valores do catálogo publicado.'; });
})();
