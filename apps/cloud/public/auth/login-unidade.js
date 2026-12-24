// Unidade escolhida na tela /entrar (decisão do Jorge, 14/12/2026): o select de unidade fica na tela inicial e o
// botão de cadastro de estudantes só aparece depois de escolher uma unidade que tenha o módulo de audiências.
// As empresas vêm do servidor, separadas por sistema (24/12/2026). A <option> fixa da página guarda o módulo e o endereço do
// cadastro de estudantes da Vara, e segura a lista se o servidor não responder; aqui só ficam as regras.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FokusLoginUnit = api;
}(typeof window !== 'undefined' ? window : globalThis, () => {
  const HEARING_MODULE = 'audiencias';

  /**
   * @param {{ modulos?: string, estudantesUrl?: string } | null | undefined} unit  data-* da <option> escolhida
   * @returns {string} endereço do cadastro de estudantes, ou '' quando o botão não deve aparecer
   */
  const studentSignupUrl = (unit) => {
    if (!unit) return '';
    const modules = String(unit.modulos ?? '').split(/[\s,]+/).filter(Boolean);
    if (!modules.includes(HEARING_MODULE)) return '';
    const url = String(unit.estudantesUrl ?? '').trim();
    // Só endereços https do próprio cadastro ou caminhos do mesmo site; nada de javascript: ou dados.
    return /^(https:\/\/|\/(?!\/))/.test(url) ? url : '';
  };

  /**
   * Sistema em que a pessoa entra direto depois do login: só o que ela escolheu na tela, e só se a conta tiver acesso.
   * Nunca outro no lugar dele: com o escolhido fora da lista, a tela avisa e a pessoa decide (24/12/2026).
   * @param {Array<{ code: string, name: string, url: string }>} systems  sistemas da conta, conferidos pelo servidor
   * @param {string} chosen  'law' ou 'lead'
   */
  const systemToOpen = (systems, chosen) => systems.find((system) => system.code === chosen) || null;

  const key = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  /**
   * Junta as unidades fixas da página com as empresas do servidor. A de mesmo nome vira uma só: fica com o identificador da
   * empresa e com o cadastro de estudantes da unidade.
   * @param {Array<{ name: string, modulos?: string, estudantesUrl?: string }>} fixed
   * @param {Array<{ id: string, name: string }>} listed
   */
  const mergeUnits = (fixed, listed) => {
    const extras = new Map(fixed.map((unit) => [key(unit.name), unit]));
    const companies = listed.map((company) => ({ ...extras.get(key(company.name)), name: company.name, companyId: company.id }));
    const names = new Set(companies.map((company) => key(company.name)));
    return [...fixed.filter((unit) => !names.has(key(unit.name))), ...companies].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };

  /**
   * Valor que continua escolhido quando a lista é refeita no mesmo sistema. A unidade fixa, ainda sem empresa, é reconhecida
   * pelo nome; as demais, só pelo identificador.
   * @param {Array<{ value: string, text: string }>} options
   * @param {{ value: string, text: string, dataset?: { empresa?: string } } | null | undefined} current
   */
  const keptValue = (options, current) => {
    if (!current?.value) return '';
    const same = options.find((option) => option.value === current.value)
      || (current.dataset?.empresa ? null : options.find((option) => key(option.text) === key(current.text)));
    return same ? same.value : '';
  };

  return { HEARING_MODULE, studentSignupUrl, systemToOpen, mergeUnits, keptValue };
}));
