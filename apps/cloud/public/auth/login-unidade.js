// Unidade escolhida na tela /entrar (decisão do Jorge, 14/12/2026): o select de unidade fica na tela inicial e o
// botão de cadastro de estudantes só aparece depois de escolher uma unidade que tenha o módulo de audiências.
// A lista de unidades vem das <option> da página (data-modulos e data-estudantes-url); aqui só fica a regra.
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

  return { HEARING_MODULE, studentSignupUrl, systemToOpen };
}));
