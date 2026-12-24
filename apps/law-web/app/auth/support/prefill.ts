const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const RULES = {
  organizationId: (value: string) => ID.test(value),
  unitId: (value: string) => ID.test(value),
  ticket: (value: string) => /^[A-Za-z0-9_.:-]{3,40}$/.test(value),
  reason: (value: string) => value.length >= 10 && value.length <= 500,
};

export type SupportPrefill = Partial<Record<keyof typeof RULES, string>>;

/**
 * Unidade, chamado e motivo que o Fokus Cloud manda ao abrir a entrada a partir de um chamado.
 * Vêm no fragmento do endereço, que o navegador não envia ao servidor, para o motivo não parar em registro de acesso.
 */
export function supportPrefill(hash: string): SupportPrefill {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  return Object.fromEntries(Object.entries(RULES).flatMap(([name, accepts]) => {
    const value = values.get(name)?.trim();
    return value && accepts(value) ? [[name, value]] : [];
  }));
}
