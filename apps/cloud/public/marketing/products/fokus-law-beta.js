// Candidatura ao beta do Fokus Law, usada nas páginas do produto e de planos.
(() => {
  const form = document.querySelector('[data-law-beta-form]');
  if (!form || !window.FokusApi) return;
  const find = (selector) => form.querySelector(selector);
  const status = find('[data-law-beta-status]');
  const button = find('button[type="submit"]');
  const profiles = {
    advocacia: { organization: 'Escritório', contacts: 'Clientes, empresas e vínculos profissionais.', processes: 'Processos do escritório, com DataJud e DJEN.' },
    judicial: { organization: 'Unidade judicial e comarca', contacts: 'Partes, advogados e o papel de cada um.', processes: 'Acervo, sigilo, réus presos e processos parados.', expeditions: true, publicNote: true },
    orgao_publico: { organization: 'Órgão e unidade', contacts: 'Órgãos, departamentos, pessoas e empresas.', processes: 'Processos administrativos com campos próprios.', publicNote: true }
  };

  const applyProfile = () => {
    const profile = profiles[form.elements.profile.value];
    if (!profile) return;
    find('[data-law-beta-organization]').textContent = profile.organization;
    find('[data-law-beta-contacts]').textContent = profile.contacts;
    find('[data-law-beta-processes]').textContent = profile.processes;
    find('[data-law-beta-expeditions]').hidden = !profile.expeditions;
    find('[data-law-beta-public-note]').hidden = !profile.publicNote;
  };
  const choose = (code) => {
    if (!Object.hasOwn(profiles, code)) return;
    form.elements.profile.value = code;
    applyProfile();
  };
  form.addEventListener('change', (event) => { if (event.target.name === 'profile') applyProfile(); });
  document.querySelectorAll('[data-law-beta-profile]').forEach((link) => link.addEventListener('click', () => choose(link.dataset.lawBetaProfile)));

  // O anúncio pode trazer o perfil: /planos?perfil=judicial#beta
  const query = new URLSearchParams(location.search);
  choose({ advocacia: 'advocacia', judicial: 'judicial', 'orgao-publico': 'orgao_publico' }[query.get('perfil')] || '');

  // Guarda a página e a campanha (UTM). Identificadores de rastreio, como fbclid, ficam de fora.
  const sourceUrl = () => {
    const page = `${location.origin}${location.pathname}`;
    const campaign = new URLSearchParams([...query].filter(([name]) => name.startsWith('utm_')).map(([name, value]) => [name, value.slice(0, 80)]));
    const full = campaign.toString() ? `${page}?${campaign}` : page;
    return full.length <= 500 ? full : page;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const value = (name) => String(new FormData(form).get(name) || '').trim();
    status.textContent = 'Enviando sua candidatura…';
    button.disabled = true;
    try {
      await window.FokusApi.request('/law/beta-applications', { method: 'POST', body: {
        profile: value('profile'),
        name: value('name'),
        email: value('email'),
        organization: value('organization') || undefined,
        feedback: value('feedback'),
        privacy_accepted: form.elements.privacy_accepted.checked,
        beta_terms_accepted: form.elements.beta_acknowledged.checked,
        privacy_version: '2.0',
        beta_program_version: '1.1',
        source_url: sourceUrl(),
        website: value('website')
      } });
      form.reset();
      status.textContent = 'Candidatura recebida. A equipe responderá por e-mail, com os critérios e as condições, antes de qualquer ativação.';
    } catch (error) {
      status.textContent = error.message || 'Não foi possível registrar sua candidatura agora. Tente novamente em instantes.';
    } finally {
      button.disabled = false;
    }
  });
})();
