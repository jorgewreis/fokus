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

  return { HEARING_MODULE, studentSignupUrl };
}));
