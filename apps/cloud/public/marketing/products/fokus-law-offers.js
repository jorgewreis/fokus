// Preços do catálogo publicado na comparação de planos do Fokus Law, usada nas páginas do produto e de planos.
// O servidor já entrega os preços mensais (App\Support\PublishedLawOffers); aqui entram o ciclo anual e a atualização.
(() => {
  const cells = [...document.querySelectorAll('[data-law-offer]')];
  if (!cells.length || !window.FokusApi) return;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  const money = (value) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
  const profileOf = (plan) => {
    if (plan.segment === 'advocacia') return 'advocacia';
    return /judici/i.test([plan.name, plan.base_name, ...(plan.module_codes || [])].join(' ')) ? 'judicial' : 'orgao_publico';
  };
  let cycle = new URLSearchParams(location.search).get('ciclo') === 'anual' ? 'annual' : 'monthly';
  let plans = null;
  const more = document.querySelector('[data-law-more]');
  const link = (plan) => `<a class="lw-btn lw-btn-line lw-btn-small" href="/produtos/fokus-law/planos?plano=${encodeURIComponent(plan.code)}${cycle === 'annual' ? '&ciclo=anual' : ''}#composicao" data-choose-plan="${esc(plan.code)}">Assinar<span class="lw-sr"> ${esc(plan.name)}</span></a>`;

  const render = () => {
    if (!plans) return;
    const field = cycle === 'annual' ? 'annual_amount' : 'monthly_amount';
    const period = cycle === 'annual' ? 'por ano' : 'por mês';
    const others = [];
    cells.forEach((cell) => {
      const options = plans.filter((plan) => profileOf(plan) === cell.dataset.lawOffer).sort((left, right) => Number(left[field] || 0) - Number(right[field] || 0));
      const [plan, ...rest] = options;
      others.push(...rest);
      cell.innerHTML = plan
        ? `<strong>${money(plan[field])}</strong><small>${period}</small>${link(plan)}`
        : '<p class="lw-offer-wait">Sem plano publicado no momento.</p>';
    });
    // Mais de um plano no mesmo perfil: a tabela mostra o de menor preço, e os demais ficam nesta lista.
    if (more) more.innerHTML = others.length ? `<h3>Outros planos</h3><ul class="lw-more">${others.map((plan) => `<li><b>${esc(plan.name)}</b><span>${money(plan[field])} ${period}</span>${link(plan)}</li>`).join('')}</ul>` : '';
  };

  const buttons = [...document.querySelectorAll('[data-cycle]')];
  const markCycle = () => buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.cycle === cycle)));
  markCycle();
  buttons.forEach((button) => button.addEventListener('click', () => {
    cycle = button.dataset.cycle;
    markCycle();
    render();
    document.dispatchEvent(new CustomEvent('fokus-law:cycle', { detail: cycle }));
  }));

  const catalog = window.FokusApi.request('/catalog/fokus-law');
  window.FokusLawOffers = { catalog, get cycle() { return cycle; } };
  catalog.then((payload) => { plans = payload.plans || []; render(); }).catch((error) => {
    const message = [404, 422, 503].includes(error.status) ? 'Sem plano publicado no momento.' : 'Não foi possível carregar o preço agora.';
    // Mantém o preço que veio do servidor, se houver.
    cells.forEach((cell) => { if (cell.querySelector('.lw-offer-wait')) cell.innerHTML = `<p class="lw-offer-wait">${message}</p>`; });
  });
})();
