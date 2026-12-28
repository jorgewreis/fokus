import { BAHIA_ORIGINS } from './cnj-origin-bahia';

/** Segmento, tribunal e comarca de origem lidos do próprio número único (Resolução CNJ 65/2008): NNNNNNN-DD.AAAA.J.TR.OOOO. */
export type CnjOrigin = { segment: string; court: string; origin: string };

const SEGMENTS: Record<string, string> = {
  1: 'Supremo Tribunal Federal', 2: 'Conselho Nacional de Justiça', 3: 'Superior Tribunal de Justiça', 4: 'Justiça Federal',
  5: 'Justiça do Trabalho', 6: 'Justiça Eleitoral', 7: 'Justiça Militar da União', 8: 'Justiça Estadual', 9: 'Justiça Militar Estadual',
};
/** Estados na ordem do código do tribunal (01 a 27), já com a preposição. */
const STATES = ['do Acre', 'de Alagoas', 'do Amapá', 'do Amazonas', 'da Bahia', 'do Ceará', 'do Distrito Federal e dos Territórios', 'do Espírito Santo',
  'de Goiás', 'do Maranhão', 'de Mato Grosso', 'de Mato Grosso do Sul', 'de Minas Gerais', 'do Pará', 'da Paraíba', 'do Paraná', 'de Pernambuco', 'do Piauí',
  'do Rio de Janeiro', 'do Rio Grande do Norte', 'do Rio Grande do Sul', 'de Rondônia', 'de Roraima', 'de Santa Catarina', 'de Sergipe', 'de São Paulo', 'do Tocantins'];
const SUPERIOR: Record<string, string> = { 5: 'Tribunal Superior do Trabalho', 6: 'Tribunal Superior Eleitoral', 7: 'Superior Tribunal Militar' };

function courtOf(segment: string, code: string): string {
  if ('123'.includes(segment)) return SEGMENTS[segment]!;
  if (code === '00' && SUPERIOR[segment]) return SUPERIOR[segment];
  const number = Number(code);
  const state = STATES[number - 1];
  if (segment === '4' && number >= 1 && number <= 6) return `Tribunal Regional Federal da ${number}ª Região`;
  if (segment === '5' && number >= 1 && number <= 24) return `Tribunal Regional do Trabalho da ${number}ª Região`;
  if (segment === '6' && state) return `Tribunal Regional Eleitoral ${state}`;
  if (segment === '7' && number >= 1 && number <= 12) return `${number}ª Circunscrição Judiciária Militar`;
  if (segment === '8' && state) return `Tribunal de Justiça ${state}`;
  if (segment === '9' && state) return `Tribunal de Justiça Militar ${state}`;
  return `Código ${code}`;
}

function originOf(segment: string, court: string, code: string): string {
  if (code === '0000') return `${code} - Competência originária do tribunal`;
  if (code === '9000') return `${code} - Turmas recursais`;
  const name = segment === '8' && court === '05' ? BAHIA_ORIGINS[Number(code) - 1] : undefined;
  // Fora da Bahia, só o código: melhor sem nome do que com o nome errado.
  return name ? `${code} - ${name}` : code;
}

export function cnjOrigin(cnj: string): CnjOrigin | null {
  const digits = cnj.replace(/\D/g, '');
  const segment = SEGMENTS[digits.charAt(13)];
  if (digits.length !== 20 || !segment) return null;
  const [branch, court, origin] = [digits.charAt(13), digits.slice(14, 16), digits.slice(16)];
  return { segment, court: courtOf(branch, court), origin: originOf(branch, court, origin) };
}
