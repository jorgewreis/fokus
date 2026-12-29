import { PENAL_CATALOG, years, type PenalLawCode, type PenalProvision } from './penal-catalog.js';

/**
 * Leitura das páginas de lei do Planalto (Jorge, 28/12/2026): do HTML ao texto em vigor de cada artigo e à pena de cada dispositivo do
 * catálogo. Funções puras. A página risca a redação revogada (`strike` ou `line-through`), e o que está riscado não entra.
 */
export type LawText = ReadonlyMap<string, string>;
export type TextPenalty = { min: number; max: number };

const LATIN = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest '
  + 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig '
  + 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml').split(' ');
const ENTITIES = new Map<string, string>([...LATIN.map((name, index) => [name, String.fromCharCode(160 + index)] as const),
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['ndash', '–'], ['mdash', '—'], ['lsquo', '‘'], ['rsquo', '’'], ['ldquo', '“'], ['rdquo', '”'], ['hellip', '…'], ['bull', '•']]);
const decoded = (value: string) => value.replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
  if (name[0] !== '#') return ENTITIES.get(name) ?? whole;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});

/**
 * As páginas vêm em Windows-1252, e algumas em UTF-8 ou UTF-16. A Lei Maria da Penha é servida em UTF-16 sem a marca de ordem dos bytes
 * (conferido em 28/12/2026): lida como Windows-1252, viraria texto com bytes nulos e nenhum artigo seria reconhecido.
 */
export function decodePage(bytes: Uint8Array, contentType: string | null): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const declared = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1]?.toLowerCase() ?? '';
  if ((bytes[0] === 0xef && bytes[1] === 0xbb) || declared === 'utf-8') return new TextDecoder('utf-8').decode(bytes);
  // Em UTF-16, o texto em português tem um byte nulo a cada dois; em qualquer outra codificação, quase nenhum.
  const sample = bytes.subarray(0, 4000); let odd = 0; let even = 0;
  sample.forEach((byte, index) => { if (byte === 0) { if (index % 2) odd += 1; else even += 1; } });
  if (odd > sample.length * 0.2 && even * 10 < odd) return new TextDecoder('utf-16le').decode(bytes);
  if (even > sample.length * 0.2 && odd * 10 < even) return new TextDecoder('utf-16be').decode(bytes);
  if (declared.startsWith('utf-16')) return new TextDecoder(declared === 'utf-16be' ? 'utf-16be' : 'utf-16le').decode(bytes);
  const latin = new TextDecoder('windows-1252').decode(bytes);
  return /<meta[^>]+charset=["']?utf-8/i.test(latin.slice(0, 4000)) ? new TextDecoder('utf-8').decode(bytes) : latin;
}

const BREAKS = new Set(['br', 'p', 'div', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'li']);
const VOID = new Set(['br', 'img', 'meta', 'link', 'input', 'hr']);
/** Comentário, script e estilo saem inteiros, inclusive sem fechamento; depois vêm a marca e o texto. */
const PIECES = /<!--[\s\S]*?(?:--!?>|$)|<(script|style)\b[\s\S]*?(?:<\/\1\b[^>]*>|$)|<[^>]*>|[^<]+/gi;
/** Linhas do texto em vigor. */
export function currentLines(html: string): string[] {
  const out: string[] = []; const open: Array<{ tag: string; struck: boolean }> = []; let struck = 0;
  for (const [piece, hidden] of html.matchAll(PIECES)) {
    if (hidden) continue;
    const tag = /^<(\/?)([a-z][a-z0-9]*)/i.exec(piece);
    if (!tag) { if (!struck && piece[0] !== '<') out.push(piece.replace(/\s+/g, ' ')); continue; }
    const name = tag[2]!.toLowerCase();
    if (BREAKS.has(name)) out.push('\n');
    if (tag[1]) {
      const at = open.map((item) => item.tag).lastIndexOf(name);
      // Fecha também o que ficou aberto dentro: as páginas têm marcação mal aninhada.
      if (at >= 0) for (const item of open.splice(at)) if (item.struck) struck -= 1;
    } else if (!VOID.has(name) && !piece.endsWith('/>')) {
      const strikes = name === 'strike' || name === 's' || name === 'del' || /line-through/i.test(piece);
      if (strikes) struck += 1;
      open.push({ tag: name, struck: strikes });
    }
  }
  return decoded(out.join('')).replace(/\u00a0/g, ' ').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** Texto em vigor de cada artigo, pelo número ("121-A"). Artigo repetido na página junta as partes. */
export function articlesOf(html: string): LawText {
  const articles = new Map<string, string>(); let current: string | null = null;
  for (const line of currentLines(html)) {
    // A letra só faz parte do número depois do traço e colada nele: em "Art. 2º A pena" e "Art. 121 - A pena" ela já é o texto.
    const found = /^[“"]?Art\s?\.?\s?(\d{1,3}(?:\.\d{3})?)\s?[ºo°]?(?:\s?[-–]([A-Z]{1,2}))?(?=[\s.\-–]|$)/.exec(line);
    if (found) current = `${found[1]}${found[2] ? `-${found[2]}` : ''}`;
    else if (/^(CAP[ÍI]TULO|T[ÍI]TULO|SE[ÇC][ÃA]O|PARTE (GERAL|ESPECIAL))\b/i.test(line)) current = null;
    if (current) articles.set(current, articles.has(current) ? `${articles.get(current)}\n${line}` : line);
  }
  return articles;
}

const NUMBERS: Readonly<Record<string, number>> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14,
  quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40 };
const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function numberOf(value: string): number | null {
  const digits = /^\d+$/.exec(value.trim());
  if (digits) return Number(digits[0]);
  const parts = value.trim().split(/ e /).map((word) => NUMBERS[word.trim()]);
  return parts.every((part) => part !== undefined) ? parts.reduce<number>((sum, part) => sum + part!, 0) : null;
}
const UNIT = '(anos?|mes(?:es)?|dias?)';
const COUNT = '(\\d+|[a-z]+(?: e [a-z]+)?)';
const RANGE = new RegExp(`(?:reclusao|detencao|prisao simples|pena(?: e|:)?|pena sera)[^0-9a-z]*(?:de )?${COUNT} ?${UNIT}? (?:a|e|ate) ${COUNT} ${UNIT}\\b`);
const inDays = (count: number, unit: string) => (unit.startsWith('ano') ? years(count) : unit.startsWith('mes') ? count * 30 : count);
/** "reclusão, de um a quatro anos", "detenção, de 6 (seis) meses a 2 (dois) anos". Nula quando a linha não traz mínimo e máximo. */
export function penaltyOf(line: string): TextPenalty | null {
  const found = RANGE.exec(plain(line).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').replace(/ ,/g, ','));
  if (!found) return null;
  const [low, high] = [numberOf(found[1]!), numberOf(found[3]!)];
  if (low === null || high === null) return null;
  const penalty = { min: inDays(low, found[2] ?? found[4]!), max: inDays(high, found[4]!) };
  return penalty.min <= penalty.max ? penalty : null;
}

type Place = { article: string; paragraph: string; item: string };
/** Artigo, parágrafo e inciso do dispositivo; nulo para o recorte que a lei não numera ("art. 288, associação armada"). */
export function placeOf(device: string): Place | null {
  const found = /^art\. (\d+)º?(-[A-Z]{1,2})?(?:, (caput|parágrafo único|§ (\d+)º?(-[A-Z])?))?(?:, ([IVX]+))?$/.exec(device);
  if (!found) return null;
  return { article: `${found[1]}${found[2] ?? ''}`, paragraph: found[3] === 'parágrafo único' ? 'u' : found[4] ? `${found[4]}${found[5] ?? ''}` : '', item: found[6] ?? '' };
}
export const articleOf = (provision: PenalProvision): string => /^art\. (\d+)º?(-[A-Z]{1,2})?/.exec(provision.device)!.slice(1).map((part) => part ?? '').join('');

/** "Nas mesmas penas incorre quem": a pena do parágrafo é a do caput. */
const SAME_PENALTY = /\b(incorre|incorrem|incide|incidem)\b.*\bn?as? mesmas? penas?\b|\bn?as? mesmas? penas?\b.*\b(incorre|incorrem|incide|incidem)\b/;

/** Pena que o texto do artigo traz para o dispositivo. Nula quando ela vem de fração ou recorte, e só uma pessoa a calcula. */
export function penaltyIn(text: string, device: string): TextPenalty | null {
  const place = placeOf(device);
  if (!place) return null;
  let paragraph = ''; let item = ''; let same = false;
  for (const line of text.split('\n')) {
    const mark = /^§\s?(\d+)\s?[ºo°]?\s?(-[A-Z])?(?![a-z])/.exec(line);
    if (mark) { paragraph = `${mark[1]}${mark[2] ?? ''}`; item = ''; }
    else if (/^Par[áa]grafo [úu]nico/i.test(line)) { paragraph = 'u'; item = ''; }
    const inciso = /^([IVX]+)\s?(?:-[A-Z])?\s?[-–—]/.exec(line);
    if (inciso) item = inciso[1]!;
    if (paragraph !== place.paragraph || (place.item && item !== place.item)) continue;
    const penalty = penaltyOf(line);
    if (penalty) return penalty;
    if (place.paragraph && !place.item && SAME_PENALTY.test(plain(line))) same = true;
  }
  return same ? penaltyIn(text, `art. ${place.article}, caput`) : null;
}

/** Os dispositivos do catálogo de uma lei, por artigo. */
export function provisionsByArticle(law: PenalLawCode): Map<string, PenalProvision[]> {
  const found = new Map<string, PenalProvision[]>();
  for (const provision of PENAL_CATALOG) if (provision.law === law) found.set(articleOf(provision), [...(found.get(articleOf(provision)) ?? []), provision]);
  return found;
}
