import type { LawHeinousness, LawPenaltyKind, LawPenalProvision } from '@fokus/contracts';

/**
 * Catálogo de crimes para o cálculo da prescrição e a Guia (Jorge, 28/12/2026). Cada dispositivo guarda as redações da pena com o início
 * de vigência, porque vale a pena da data do fato, salvo lei posterior mais benéfica (Código Penal, art. 2º, parágrafo único).
 *
 * As penas foram conferidas em 28/12/2026 no texto do Planalto, inclusive as redações anteriores, riscadas nas páginas não compiladas.
 * Só entra redação conferida: fato anterior à primeira redação cadastrada não recebe pena do catálogo, e a pessoa informa a da época.
 * Quando a lei muda, a redação nova é acrescentada e a antiga fica. Dispositivo com causa de aumento própria (como o roubo majorado) já
 * traz a pena com o maior aumento, que é a que rege a prescrição.
 */
export const PENAL_CATALOG_CHECKED_ON = '2026-12-28';

/** Pena em dias, com o ano de 360 e o mês de 30, só para comparar com as faixas do art. 109. */
export const years = (count: number) => Math.round(count * 360);
const months = (count: number) => Math.round(count * 30);
const y = years;
const m = months;

type Version = { from: string; min: number; max: number; kind: LawPenaltyKind; by: string };
export type PenalProvision = {
  code: string; law: PenalLawCode; device: string; name: string; versions: readonly Version[];
  /** Desde quando a lei trata o dispositivo como hediondo ou equiparado. É sugestão: quem registra confirma. */
  heinous?: { from: string; level: Exclude<LawHeinousness, 'none'> };
  /** Prazo próprio, que não vem do art. 109 (Lei de Drogas, art. 30). */
  fixedTermYears?: number;
  note?: string;
};

export const PENAL_LAWS = {
  cp: { name: 'Código Penal', reference: 'Decreto-Lei nº 2.848/1940', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848.htm' },
  drogas: { name: 'Lei de Drogas', reference: 'Lei nº 11.343/2006', url: 'https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2006/lei/l11343.htm' },
  armas: { name: 'Estatuto do Desarmamento', reference: 'Lei nº 10.826/2003', url: 'https://www.planalto.gov.br/ccivil_03/leis/2003/l10.826.htm' },
  mpenha: { name: 'Lei Maria da Penha', reference: 'Lei nº 11.340/2006', url: 'https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2006/lei/l11340.htm' },
  ctb: { name: 'Código de Trânsito', reference: 'Lei nº 9.503/1997', url: 'https://www.planalto.gov.br/ccivil_03/leis/l9503.htm' },
  eca: { name: 'Estatuto da Criança e do Adolescente', reference: 'Lei nº 8.069/1990', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8069.htm' },
  lcp: { name: 'Lei das Contravenções Penais', reference: 'Decreto-Lei nº 3.688/1941', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del3688.htm' },
  tortura: { name: 'Lei de Tortura', reference: 'Lei nº 9.455/1997', url: 'https://www.planalto.gov.br/ccivil_03/leis/l9455.htm' },
  orcrim: { name: 'Lei das Organizações Criminosas', reference: 'Lei nº 12.850/2013', url: 'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/lei/l12850.htm' },
} as const;
export type PenalLawCode = keyof typeof PENAL_LAWS;

const R = 'reclusion'; const D = 'detention'; const S = 'simple_prison';
const v = (from: string, kind: LawPenaltyKind, min: number, max: number, by: string): Version => ({ from, kind, min, max, by });
const heinous = (from: string) => ({ from, level: 'heinous' as const });
const equivalent = (from: string) => ({ from, level: 'equivalent' as const });

// Início de vigência de cada lei: a data de publicação, ou a que resulta do prazo que ela própria fixou.
const CP = '1942-01-01'; const L8072 = '1990-07-26'; const L8930 = '1994-09-07'; const L9426 = '1996-12-26'; const L10763 = '2003-11-13'; const L10886 = '2004-06-18';
const L11340 = '2006-09-22'; const L11829 = '2008-11-26'; const L12012 = '2009-08-07'; const L12015 = '2009-08-10'; const L12850 = '2013-09-19'; const L12978 = '2014-05-22';
const L13008 = '2014-06-27'; const L12971 = '2014-11-01'; const L13106 = '2015-03-18'; const L13330 = '2016-08-03'; const L13641 = '2018-04-04'; const L13546 = '2018-04-19';
const L13654 = '2018-04-24'; const L13718 = '2018-09-25'; const L13772 = '2018-12-20'; const L13968 = '2019-12-27'; const L13964 = '2020-01-23'; const L14132 = '2021-04-01';
const L14155 = '2021-05-28'; const L14188 = '2021-07-29'; const L14562 = '2023-04-27'; const L14811 = '2024-01-15'; const L14994 = '2024-10-10'; const L15163 = '2025-07-04';
const L15280 = '2025-12-08'; const L15358 = '2026-03-25'; const L15384 = '2026-04-10'; const L15397 = '2026-05-04'; const L15487 = '2026-08-07';
const DROGAS = '2006-10-08'; const ARMAS = '2003-12-23'; const CTB = '1998-01-22'; const ECA = '1990-10-14'; const LCP = '1942-01-01'; const TORTURA = '1997-04-08';

const original = 'Redação original';
const law = (number: string) => `Lei nº ${number}`;

const cp = (device: string, name: string, versions: readonly Version[], more: Partial<PenalProvision> = {}) => entry('cp', device, name, versions, more);
function entry(lawCode: PenalLawCode, device: string, name: string, versions: readonly Version[], more: Partial<PenalProvision> = {}): PenalProvision {
  const slug = device.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/art\.|caput|[ºª°]/g, '').replace(/§/g, 'p').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return { code: `${lawCode}-${slug}`, law: lawCode, device, name, versions, ...more };
}

export const PENAL_CATALOG: readonly PenalProvision[] = [
  // Crimes contra a vida
  cp('art. 121, caput', 'Homicídio simples', [v(CP, R, y(6), y(20), original)]),
  cp('art. 121, § 2º', 'Homicídio qualificado', [v(CP, R, y(12), y(30), original)], { heinous: heinous(L8930) }),
  cp('art. 121, § 2º-D', 'Homicídio por organização criminosa ultraviolenta ou milícia', [v(L15358, R, y(20), y(40), law('15.358/2026'))], { heinous: heinous(L15358) }),
  cp('art. 121, § 3º', 'Homicídio culposo', [v(CP, D, y(1), y(3), original)]),
  cp('art. 121-A', 'Feminicídio', [v(L14994, R, y(20), y(40), law('14.994/2024'))], { heinous: heinous(L14994), note: 'Antes de 10/10/2024, o feminicídio era homicídio qualificado (art. 121, § 2º, VI).' }),
  cp('art. 121-B', 'Vicaricídio', [v(L15384, R, y(20), y(40), law('15.384/2026'))], { heinous: heinous(L15384) }),
  cp('art. 122, caput', 'Induzimento, instigação ou auxílio a suicídio ou a automutilação', [v(L13968, R, m(6), y(2), law('13.968/2019'))]),
  cp('art. 122, § 1º', 'Induzimento a suicídio ou a automutilação, com lesão grave', [v(L13968, R, y(1), y(3), law('13.968/2019'))]),
  cp('art. 122, § 2º', 'Induzimento a suicídio ou a automutilação, com morte', [v(L13968, R, y(2), y(6), law('13.968/2019'))]),
  cp('art. 123', 'Infanticídio', [v(CP, D, y(2), y(6), original)]),
  cp('art. 124', 'Aborto provocado pela gestante ou com seu consentimento', [v(CP, D, y(1), y(3), original)]),
  cp('art. 125', 'Aborto provocado sem o consentimento da gestante', [v(CP, R, y(3), y(10), original)]),
  cp('art. 126', 'Aborto provocado com o consentimento da gestante', [v(CP, R, y(1), y(4), original)]),
  // Lesões, perigo, honra e liberdade
  cp('art. 129, caput', 'Lesão corporal leve', [v(CP, D, m(3), y(1), original)]),
  cp('art. 129, § 1º', 'Lesão corporal grave', [v(CP, R, y(1), y(5), original)]),
  cp('art. 129, § 2º', 'Lesão corporal gravíssima', [v(CP, R, y(2), y(8), original)]),
  cp('art. 129, § 3º', 'Lesão corporal seguida de morte', [v(CP, R, y(4), y(12), original)]),
  cp('art. 129, § 6º', 'Lesão corporal culposa', [v(CP, D, m(2), y(1), original)]),
  cp('art. 129, § 9º', 'Lesão corporal em violência doméstica', [v(L10886, D, m(6), y(1), law('10.886/2004')), v(L11340, D, m(3), y(3), law('11.340/2006')), v(L14994, R, y(2), y(5), law('14.994/2024'))]),
  cp('art. 129, § 13', 'Lesão corporal contra a mulher por razões da condição do sexo feminino', [v(L14188, R, y(1), y(4), law('14.188/2021')), v(L14994, R, y(2), y(5), law('14.994/2024'))]),
  cp('art. 132', 'Perigo para a vida ou a saúde de outrem', [v(CP, D, m(3), y(1), original)]),
  cp('art. 133, caput', 'Abandono de incapaz', [v(CP, D, m(6), y(3), original), v(L15163, R, y(2), y(5), law('15.163/2025'))]),
  cp('art. 135', 'Omissão de socorro', [v(CP, D, m(1), m(6), original)]),
  cp('art. 136, caput', 'Maus-tratos', [v(CP, D, m(2), y(1), original), v(L15163, R, y(2), y(5), law('15.163/2025'))]),
  cp('art. 136, § 1º', 'Maus-tratos com lesão grave', [v(CP, R, y(1), y(4), original), v(L15163, R, y(3), y(7), law('15.163/2025'))]),
  cp('art. 136, § 2º', 'Maus-tratos com morte', [v(CP, R, y(4), y(12), original), v(L15163, R, y(8), y(14), law('15.163/2025'))]),
  cp('art. 137', 'Rixa', [v(CP, D, 15, m(2), original)]),
  cp('art. 138', 'Calúnia', [v(CP, D, m(6), y(2), original)]),
  cp('art. 139', 'Difamação', [v(CP, D, m(3), y(1), original)]),
  cp('art. 140, caput', 'Injúria', [v(CP, D, m(1), m(6), original)]),
  cp('art. 146', 'Constrangimento ilegal', [v(CP, D, m(3), y(1), original)]),
  cp('art. 147, caput', 'Ameaça', [v(CP, D, m(1), m(6), original)]),
  cp('art. 147, § 1º', 'Ameaça contra a mulher por razões da condição do sexo feminino', [v(L14994, D, m(2), y(1), law('14.994/2024'))]),
  cp('art. 147-A, caput', 'Perseguição', [v(L14132, R, m(6), y(2), law('14.132/2021'))]),
  cp('art. 147-A, § 1º', 'Perseguição majorada (criança, adolescente, idoso ou mulher; concurso; arma)', [v(L14132, R, m(9), y(3), law('14.132/2021'))]),
  cp('art. 147-B', 'Violência psicológica contra a mulher', [v(L14188, R, m(6), y(2), law('14.188/2021'))]),
  cp('art. 148, caput', 'Sequestro e cárcere privado', [v(CP, R, y(1), y(3), original)]),
  cp('art. 148, § 1º', 'Sequestro e cárcere privado qualificado', [v(CP, R, y(2), y(5), original)], { note: 'Contra menor de 18 anos (inciso IV), é hediondo desde 15/01/2024.' }),
  cp('art. 148, § 2º', 'Sequestro e cárcere privado com grave sofrimento', [v(CP, R, y(2), y(8), original)]),
  cp('art. 149', 'Redução a condição análoga à de escravo', [v(CP, R, y(2), y(8), original)]),
  cp('art. 150, caput', 'Violação de domicílio', [v(CP, D, m(1), m(3), original)]),
  cp('art. 150, § 1º', 'Violação de domicílio qualificada', [v(CP, D, m(6), y(2), original)]),
  // Patrimônio
  cp('art. 155, caput', 'Furto simples', [v(CP, R, y(1), y(4), original), v(L15397, R, y(1), y(6), law('15.397/2026'))]),
  cp('art. 155, § 1º', 'Furto durante o repouso noturno', [v(CP, R, m(16), m(64), original), v(L15397, R, m(18), y(9), law('15.397/2026'))]),
  cp('art. 155, § 4º', 'Furto qualificado', [v(CP, R, y(2), y(8), original)]),
  cp('art. 155, § 4º-A', 'Furto com explosivo', [v(L13654, R, y(4), y(10), law('13.654/2018'))], { heinous: heinous(L13964) }),
  cp('art. 155, § 4º-B', 'Furto mediante fraude eletrônica', [v(L14155, R, y(4), y(8), law('14.155/2021')), v(L15397, R, y(4), y(10), law('15.397/2026'))]),
  cp('art. 155, § 5º', 'Furto de veículo levado a outro Estado ou ao exterior', [v(L9426, R, y(3), y(8), law('9.426/1996')), v(L15397, R, y(4), y(10), law('15.397/2026'))]),
  cp('art. 157, caput', 'Roubo simples', [v(CP, R, y(4), y(10), original), v(L15397, R, y(6), y(10), law('15.397/2026'))]),
  cp('art. 157, § 2º', 'Roubo majorado (concurso de pessoas, restrição da liberdade, arma branca e outros)', [v(CP, R, m(64), y(15), original), v(L15397, R, y(8), y(15), law('15.397/2026'))],
    { note: 'Com restrição da liberdade da vítima (inciso V), é hediondo desde 23/01/2020.' }),
  cp('art. 157, § 2º-A', 'Roubo com arma de fogo ou explosivo', [v(L13654, R, m(80), m(200), law('13.654/2018')), v(L15397, R, y(10), m(200), law('15.397/2026'))], { heinous: heinous(L13964) }),
  cp('art. 157, § 2º-B', 'Roubo com arma de fogo de uso restrito ou proibido', [v(L13964, R, y(8), y(20), law('13.964/2019')), v(L15397, R, y(12), y(20), law('15.397/2026'))], { heinous: heinous(L13964) }),
  cp('art. 157, § 3º, I', 'Roubo com lesão corporal grave', [v(L8072, R, y(5), y(15), law('8.072/1990')), v(L9426, R, y(7), y(15), law('9.426/1996')), v(L13654, R, y(7), y(18), law('13.654/2018'))], { heinous: heinous(L13964) }),
  cp('art. 157, § 3º, II', 'Latrocínio', [v(L8072, R, y(20), y(30), law('8.072/1990')), v(L15397, R, y(24), y(30), law('15.397/2026'))], { heinous: heinous(L8072) }),
  cp('art. 158, caput', 'Extorsão', [v(CP, R, y(4), y(10), original)]),
  cp('art. 158, § 1º', 'Extorsão majorada (concurso ou arma)', [v(CP, R, m(64), y(15), original)]),
  cp('art. 159, caput', 'Extorsão mediante sequestro', [v(L8072, R, y(8), y(15), law('8.072/1990'))], { heinous: heinous(L8072) }),
  cp('art. 159, § 1º', 'Extorsão mediante sequestro qualificada', [v(L8072, R, y(12), y(20), law('8.072/1990'))], { heinous: heinous(L8072) }),
  cp('art. 163, caput', 'Dano simples', [v(CP, D, m(1), m(6), original)]),
  cp('art. 163, parágrafo único', 'Dano qualificado', [v(CP, D, m(6), y(3), original)]),
  cp('art. 168, caput', 'Apropriação indébita', [v(CP, R, y(1), y(4), original)]),
  cp('art. 168, § 1º', 'Apropriação indébita majorada', [v(CP, R, m(16), m(64), original)]),
  cp('art. 171, caput', 'Estelionato', [v(CP, R, y(1), y(5), original)]),
  cp('art. 171, § 2º-A', 'Fraude eletrônica', [v(L14155, R, y(4), y(8), law('14.155/2021'))]),
  cp('art. 171, § 4º', 'Estelionato contra idoso ou vulnerável', [v(L14155, R, m(16), y(10), law('14.155/2021'))]),
  cp('art. 180, caput', 'Receptação', [v(L9426, R, y(1), y(4), law('9.426/1996')), v(L15397, R, y(2), y(6), law('15.397/2026'))]),
  cp('art. 180, § 1º', 'Receptação qualificada', [v(L9426, R, y(3), y(8), law('9.426/1996'))]),
  cp('art. 180, § 3º', 'Receptação culposa', [v(L9426, D, m(1), y(1), law('9.426/1996'))]),
  cp('art. 180-A', 'Receptação de animal', [v(L13330, R, y(2), y(5), law('13.330/2016')), v(L15397, R, y(3), y(8), law('15.397/2026'))]),
  cp('art. 211', 'Destruição, subtração ou ocultação de cadáver', [v(CP, R, y(1), y(3), original)]),
  cp('art. 212', 'Vilipêndio a cadáver', [v(CP, D, y(1), y(3), original)]),
  // Dignidade sexual
  cp('art. 213, caput', 'Estupro', [v(L8072, R, y(6), y(10), law('8.072/1990')), v(L12015, R, y(6), y(10), law('12.015/2009'))], { heinous: heinous(L8072) }),
  cp('art. 213, § 1º', 'Estupro com lesão grave ou contra maior de 14 e menor de 18 anos', [v(L12015, R, y(8), y(12), law('12.015/2009'))], { heinous: heinous(L12015) }),
  cp('art. 213, § 2º', 'Estupro com morte', [v(L12015, R, y(12), y(30), law('12.015/2009'))], { heinous: heinous(L12015) }),
  cp('art. 215', 'Violação sexual mediante fraude', [v(L12015, R, y(2), y(6), law('12.015/2009'))]),
  cp('art. 215-A', 'Importunação sexual', [v(L13718, R, y(1), y(5), law('13.718/2018'))]),
  cp('art. 216-A', 'Assédio sexual', [v('2001-05-16', D, y(1), y(2), law('10.224/2001'))]),
  cp('art. 216-B', 'Registro não autorizado da intimidade sexual', [v(L13772, D, m(6), y(1), law('13.772/2018'))]),
  cp('art. 217-A, caput', 'Estupro de vulnerável', [v(L12015, R, y(8), y(15), law('12.015/2009')), v(L15280, R, y(10), y(18), law('15.280/2025'))], { heinous: heinous(L12015) }),
  cp('art. 217-A, § 3º', 'Estupro de vulnerável com lesão grave', [v(L12015, R, y(10), y(20), law('12.015/2009')), v(L15280, R, y(12), y(24), law('15.280/2025'))], { heinous: heinous(L12015) }),
  cp('art. 217-A, § 4º', 'Estupro de vulnerável com morte', [v(L12015, R, y(12), y(30), law('12.015/2009')), v(L15280, R, y(20), y(40), law('15.280/2025'))], { heinous: heinous(L12015) }),
  cp('art. 218', 'Corrupção de menores (lascívia de outrem)', [v(L12015, R, y(2), y(5), law('12.015/2009')), v(L15280, R, y(6), y(14), law('15.280/2025'))]),
  cp('art. 218-A', 'Satisfação de lascívia na presença de criança ou adolescente', [v(L12015, R, y(2), y(4), law('12.015/2009')), v(L15280, R, y(5), y(12), law('15.280/2025'))]),
  cp('art. 218-B', 'Favorecimento da exploração sexual de criança, adolescente ou vulnerável', [v(L12015, R, y(4), y(10), law('12.015/2009')), v(L15280, R, y(7), y(16), law('15.280/2025'))], { heinous: heinous(L12978) }),
  cp('art. 218-C', 'Divulgação de cena de estupro, sexo ou pornografia', [v(L13718, R, y(1), y(5), law('13.718/2018')), v(L15280, R, y(4), y(10), law('15.280/2025'))]),
  // Incolumidade, paz e fé públicas
  cp('art. 250, caput', 'Incêndio', [v(CP, R, y(3), y(6), original)]),
  cp('art. 250, § 2º', 'Incêndio culposo', [v(CP, D, m(6), y(2), original)]),
  cp('art. 286', 'Incitação ao crime', [v(CP, D, m(3), m(6), original)]),
  cp('art. 288, caput', 'Associação criminosa', [v(CP, R, y(1), y(3), original), v(L12850, R, y(1), y(3), law('12.850/2013'))], { note: 'Até 18/09/2013, quadrilha ou bando.' }),
  cp('art. 288, associação armada', 'Associação criminosa armada ou com criança ou adolescente', [v(CP, R, y(2), y(6), original), v(L12850, R, y(1), m(54), law('12.850/2013'))]),
  cp('art. 288-A', 'Constituição de milícia privada', [v('2012-09-28', R, y(4), y(8), law('12.720/2012'))]),
  cp('art. 289', 'Moeda falsa', [v(CP, R, y(3), y(12), original)]),
  cp('art. 297', 'Falsificação de documento público', [v(CP, R, y(2), y(6), original)]),
  cp('art. 298', 'Falsificação de documento particular', [v(CP, R, y(1), y(5), original)]),
  cp('art. 299', 'Falsidade ideológica em documento público', [v(CP, R, y(1), y(5), original)], { note: 'Em documento particular, a pena máxima é de 3 anos: informe a pena à mão.' }),
  cp('art. 307', 'Falsa identidade', [v(CP, D, m(3), y(1), original)]),
  cp('art. 308', 'Uso de documento de identidade alheio', [v(CP, D, m(4), y(2), original)]),
  cp('art. 311, caput', 'Adulteração de sinal identificador de veículo', [v(L9426, R, y(3), y(6), law('9.426/1996'))]),
  cp('art. 311, § 3º', 'Adulteração de sinal identificador em atividade comercial ou industrial', [v(L14562, R, y(4), y(8), law('14.562/2023'))]),
  // Administração pública e da justiça
  cp('art. 312, caput', 'Peculato', [v(CP, R, y(2), y(12), original)]),
  cp('art. 312, § 2º', 'Peculato culposo', [v(CP, D, m(3), y(1), original)]),
  cp('art. 316, caput', 'Concussão', [v(CP, R, y(2), y(8), original), v(L13964, R, y(2), y(12), law('13.964/2019'))]),
  cp('art. 317, caput', 'Corrupção passiva', [v(CP, R, y(1), y(8), original), v(L10763, R, y(2), y(12), law('10.763/2003'))]),
  cp('art. 319', 'Prevaricação', [v(CP, D, m(3), y(1), original)]),
  cp('art. 329, caput', 'Resistência', [v(CP, D, m(2), y(2), original)]),
  cp('art. 329, § 1º', 'Resistência que impede o ato', [v(CP, R, y(1), y(3), original)]),
  cp('art. 330', 'Desobediência', [v(CP, D, 15, m(6), original)]),
  cp('art. 331', 'Desacato', [v(CP, D, m(6), y(2), original)]),
  cp('art. 333', 'Corrupção ativa', [v(CP, R, y(1), y(8), original), v(L10763, R, y(2), y(12), law('10.763/2003'))]),
  cp('art. 334', 'Descaminho', [v(L13008, R, y(1), y(4), law('13.008/2014'))]),
  cp('art. 334-A', 'Contrabando', [v(L13008, R, y(2), y(5), law('13.008/2014'))]),
  cp('art. 339', 'Denunciação caluniosa', [v(CP, R, y(2), y(8), original)]),
  cp('art. 340', 'Comunicação falsa de crime ou de contravenção', [v(CP, D, m(1), m(6), original)]),
  cp('art. 341', 'Autoacusação falsa', [v(CP, D, m(3), y(2), original)]),
  cp('art. 342', 'Falso testemunho ou falsa perícia', [v(CP, R, y(1), y(3), original), v(L12850, R, y(2), y(4), law('12.850/2013'))]),
  cp('art. 344', 'Coação no curso do processo', [v(CP, R, y(1), y(4), original)]),
  cp('art. 347, caput', 'Fraude processual', [v(CP, D, m(3), y(2), original)]),
  cp('art. 347, parágrafo único', 'Fraude processual em processo penal', [v(CP, D, m(6), y(4), original)]),
  cp('art. 348', 'Favorecimento pessoal', [v(CP, D, m(1), m(6), original)]),
  cp('art. 349', 'Favorecimento real', [v(CP, D, m(1), m(6), original)]),
  cp('art. 349-A', 'Entrada de aparelho de comunicação em presídio', [v(L12012, D, m(3), y(1), law('12.012/2009'))]),
  cp('art. 351, caput', 'Fuga de pessoa presa', [v(CP, D, m(6), y(2), original)]),
  cp('art. 351, § 1º', 'Fuga de pessoa presa, qualificada', [v(CP, R, y(2), y(6), original)]),
  // Lei de Drogas
  entry('drogas', 'art. 28', 'Posse de drogas para consumo pessoal', [v(DROGAS, 'other', 0, 0, original)], { fixedTermYears: 2, note: 'Prescreve em dois anos (Lei nº 11.343/2006, art. 30).' }),
  entry('drogas', 'art. 33, caput', 'Tráfico de drogas', [v(DROGAS, R, y(5), y(15), original)], { heinous: equivalent(DROGAS) }),
  entry('drogas', 'art. 33, § 1º', 'Tráfico de drogas: matéria-prima, cultivo ou uso de local', [v(DROGAS, R, y(5), y(15), original)], { heinous: equivalent(DROGAS) }),
  entry('drogas', 'art. 33, § 2º', 'Induzimento ao uso de droga', [v(DROGAS, D, y(1), y(3), original)]),
  entry('drogas', 'art. 33, § 3º', 'Oferecimento de droga para consumo compartilhado', [v(DROGAS, D, m(6), y(1), original)]),
  entry('drogas', 'art. 33, § 4º', 'Tráfico privilegiado', [v(DROGAS, R, m(20), m(150), original)], { note: 'Pena máxima com a menor redução, de um sexto. Não é equiparado a hediondo.' }),
  entry('drogas', 'art. 34', 'Maquinário para produção de drogas', [v(DROGAS, R, y(3), y(10), original)], { heinous: equivalent(DROGAS) }),
  entry('drogas', 'art. 35', 'Associação para o tráfico', [v(DROGAS, R, y(3), y(10), original)]),
  entry('drogas', 'art. 36', 'Financiamento do tráfico', [v(DROGAS, R, y(8), y(20), original)], { heinous: equivalent(DROGAS) }),
  entry('drogas', 'art. 37', 'Colaboração como informante do tráfico', [v(DROGAS, R, y(2), y(6), original)]),
  // Estatuto do Desarmamento
  entry('armas', 'art. 12', 'Posse irregular de arma de fogo de uso permitido', [v(ARMAS, D, y(1), y(3), original)]),
  entry('armas', 'art. 13', 'Omissão de cautela', [v(ARMAS, D, y(1), y(2), original)]),
  entry('armas', 'art. 14', 'Porte ilegal de arma de fogo de uso permitido', [v(ARMAS, R, y(2), y(4), original)]),
  entry('armas', 'art. 15', 'Disparo de arma de fogo', [v(ARMAS, R, y(2), y(4), original)]),
  entry('armas', 'art. 16, caput', 'Posse ou porte de arma de fogo de uso restrito', [v(ARMAS, R, y(3), y(6), original)]),
  entry('armas', 'art. 16, § 1º', 'Arma com numeração raspada, artefato explosivo e condutas equiparadas', [v(ARMAS, R, y(3), y(6), original)]),
  entry('armas', 'art. 16, § 2º', 'Posse ou porte de arma de fogo de uso proibido', [v(L13964, R, y(4), y(12), law('13.964/2019'))], { heinous: heinous(L13964) }),
  entry('armas', 'art. 17', 'Comércio ilegal de arma de fogo', [v(ARMAS, R, y(4), y(8), original), v(L13964, R, y(6), y(12), law('13.964/2019'))], { heinous: heinous(L13964) }),
  entry('armas', 'art. 18', 'Tráfico internacional de arma de fogo', [v(ARMAS, R, y(4), y(8), original), v(L13964, R, y(8), y(16), law('13.964/2019'))], { heinous: heinous(L13964) }),
  // Lei Maria da Penha
  entry('mpenha', 'art. 24-A', 'Descumprimento de medida protetiva de urgência', [v(L13641, D, m(3), y(2), law('13.641/2018')), v(L14994, R, y(2), y(5), law('14.994/2024'))]),
  // Trânsito
  entry('ctb', 'art. 302, caput', 'Homicídio culposo na direção de veículo', [v(CTB, D, y(2), y(4), original)]),
  entry('ctb', 'art. 302, § 1º', 'Homicídio culposo na direção de veículo, majorado', [v(CTB, D, m(32), y(6), original)]),
  entry('ctb', 'art. 302, § 3º', 'Homicídio culposo na direção sob influência de álcool ou droga', [v(L13546, R, y(5), y(8), law('13.546/2017'))]),
  entry('ctb', 'art. 303, caput', 'Lesão corporal culposa na direção de veículo', [v(CTB, D, m(6), y(2), original)]),
  entry('ctb', 'art. 303, § 1º', 'Lesão corporal culposa na direção de veículo, majorada', [v(CTB, D, m(8), y(3), original)]),
  entry('ctb', 'art. 303, § 2º', 'Lesão grave na direção sob influência de álcool ou droga', [v(L13546, R, y(2), y(5), law('13.546/2017'))]),
  entry('ctb', 'art. 304', 'Omissão de socorro no trânsito', [v(CTB, D, m(6), y(1), original)]),
  entry('ctb', 'art. 305', 'Fuga do local do sinistro', [v(CTB, D, m(6), y(1), original)]),
  entry('ctb', 'art. 306', 'Embriaguez ao volante', [v(CTB, D, m(6), y(3), original)]),
  entry('ctb', 'art. 307', 'Violação da suspensão ou da proibição de dirigir', [v(CTB, D, m(6), y(1), original)]),
  entry('ctb', 'art. 308, caput', 'Corrida ou exibição não autorizada em via pública', [v(CTB, D, m(6), y(2), original), v(L12971, D, m(6), y(3), law('12.971/2014'))]),
  entry('ctb', 'art. 309', 'Direção sem habilitação, com perigo de dano', [v(CTB, D, m(6), y(1), original)]),
  entry('ctb', 'art. 310', 'Entrega de veículo a pessoa não habilitada', [v(CTB, D, m(6), y(1), original)]),
  entry('ctb', 'art. 311', 'Velocidade incompatível em local de risco', [v(CTB, D, m(6), y(1), original)]),
  // Criança e adolescente
  entry('eca', 'art. 232', 'Vexame ou constrangimento de criança ou adolescente', [v(ECA, D, m(6), y(2), original)]),
  entry('eca', 'art. 240, caput', 'Produção de cena de violência sexual com criança ou adolescente', [v(L11829, R, y(4), y(8), law('11.829/2008')), v(L15487, R, y(4), y(10), law('15.487/2026'))], { heinous: heinous(L15487) }),
  entry('eca', 'art. 241', 'Venda de registro de violência sexual contra criança ou adolescente', [v(L11829, R, y(4), y(8), law('11.829/2008')), v(L15487, R, y(4), y(10), law('15.487/2026'))], { heinous: heinous(L15487) }),
  entry('eca', 'art. 241-A', 'Divulgação de registro de violência sexual contra criança ou adolescente', [v(L11829, R, y(3), y(6), law('11.829/2008')), v(L15487, R, y(4), y(10), law('15.487/2026'))], { heinous: heinous(L15487) }),
  entry('eca', 'art. 241-B', 'Armazenamento de registro de violência sexual contra criança ou adolescente', [v(L11829, R, y(1), y(4), law('11.829/2008')), v(L15487, R, y(3), y(6), law('15.487/2026'))], { heinous: heinous(L14811) }),
  entry('eca', 'art. 241-D', 'Aliciamento de criança ou adolescente', [v(L11829, R, y(1), y(3), law('11.829/2008')), v(L15487, R, y(3), y(5), law('15.487/2026'))], { heinous: heinous(L15487) }),
  entry('eca', 'art. 242', 'Venda ou entrega de arma a criança ou adolescente', [v(ECA, D, m(6), y(2), original), v(L10763, R, y(3), y(6), law('10.764/2003'))]),
  entry('eca', 'art. 243', 'Venda ou entrega de bebida alcoólica ou produto nocivo a criança ou adolescente', [v(L13106, D, y(2), y(4), law('13.106/2015'))]),
  entry('eca', 'art. 244-B', 'Corrupção de menores', [v(L12015, R, y(1), y(4), law('12.015/2009'))]),
  // Contravenções
  entry('lcp', 'art. 19', 'Porte de arma branca', [v(LCP, S, 15, m(6), original)]),
  entry('lcp', 'art. 21, caput', 'Vias de fato', [v(LCP, S, 15, m(3), original)]),
  entry('lcp', 'art. 21, § 2º', 'Vias de fato contra a mulher por razões da condição do sexo feminino', [v(L14994, S, 45, m(9), law('14.994/2024'))]),
  entry('lcp', 'art. 42', 'Perturbação do trabalho ou do sossego alheios', [v(LCP, S, 15, m(3), original)]),
  entry('lcp', 'art. 50', 'Jogo de azar', [v(LCP, S, m(3), y(1), original)]),
  // Tortura e organização criminosa
  entry('tortura', 'art. 1º, caput', 'Tortura', [v(TORTURA, R, y(2), y(8), original)], { heinous: equivalent(TORTURA) }),
  entry('tortura', 'art. 1º, § 2º', 'Omissão diante de tortura', [v(TORTURA, D, y(1), y(4), original)]),
  entry('tortura', 'art. 1º, § 3º, lesão', 'Tortura com lesão grave ou gravíssima', [v(TORTURA, R, y(4), y(10), original)], { heinous: equivalent(TORTURA) }),
  entry('tortura', 'art. 1º, § 3º, morte', 'Tortura com morte', [v(TORTURA, R, y(8), y(16), original)], { heinous: equivalent(TORTURA) }),
  entry('orcrim', 'art. 2º', 'Organização criminosa', [v(L12850, R, y(3), y(8), original)], { note: 'É hediondo quando direcionada à prática de crime hediondo ou equiparado, desde 23/01/2020.' }),
];

const byCode = new Map(PENAL_CATALOG.map((provision) => [provision.code, provision]));
export type FindProvision = (code: string | null | undefined) => PenalProvision | null;
export const findProvision: FindProvision = (code: string | null | undefined): PenalProvision | null => (code ? byCode.get(code) ?? null : null);

/** A redação em vigor no dia; nula quando o fato é anterior à primeira redação cadastrada. */
export function versionOn(provision: PenalProvision, day: string): Version | null {
  return provision.versions.reduce<Version | null>((found, version) => (version.from <= day ? version : found), null);
}

/**
 * A pena que rege o fato: a da data dele ou, se alguma redação posterior for mais benéfica, a mais benéfica. O critério é a pena máxima,
 * que é a que rege a prescrição.
 */
export function applicableVersion(provision: PenalProvision, factOn: string): { version: Version; retroactive: boolean } | null {
  const atFact = versionOn(provision, factOn);
  if (!atFact) return null;
  const best = provision.versions.filter((version) => version.from >= atFact.from).reduce((kept, version) => (version.max < kept.max ? version : kept), atFact);
  return { version: best, retroactive: best !== atFact };
}

export function heinousnessOn(provision: PenalProvision, factOn: string): LawHeinousness {
  return provision.heinous && factOn >= provision.heinous.from ? provision.heinous.level : 'none';
}

const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ºª°.,;:()§/]/g, ' ').replace(/\s+/g, ' ').trim();
const haystackOf = (provision: PenalProvision) => {
  const { name, reference } = PENAL_LAWS[provision.law];
  return ` ${plain(`${provision.name} ${provision.device} ${name} ${reference} ${reference.replace(/\./g, '')} ${provision.law === 'cp' ? 'cp' : ''}`)} `;
};
const haystack = new Map(PENAL_CATALOG.map((provision) => [provision.code, haystackOf(provision)]));

/** Busca por nome, artigo ou lei, em qualquer ordem: "roubo", "157", "11343 33". Número casa inteiro; palavra, pelo começo. */
export function searchProvisions(query: string, list: readonly PenalProvision[] = PENAL_CATALOG, limit = 20): PenalProvision[] {
  const terms = plain(query.replace(/(\d)\.(\d)/g, '$1$2')).split(' ').filter((term) => term && !['art', 'lei', 'n', 'no', 'de', 'do', 'da'].includes(term));
  if (terms.length === 0) return [];
  return list.filter((provision) => terms.every((term) => (haystack.get(provision.code) ?? haystackOf(provision)).includes(/^\d/.test(term) ? ` ${term} ` : ` ${term}`))).slice(0, limit);
}

export function viewProvision(provision: PenalProvision): LawPenalProvision {
  const source = PENAL_LAWS[provision.law];
  return {
    code: provision.code, law: source.name, lawReference: source.reference, device: provision.device, name: provision.name, sourceUrl: source.url, checkedOn: PENAL_CATALOG_CHECKED_ON,
    note: provision.note ?? null, fixedTermYears: provision.fixedTermYears ?? null,
    versions: provision.versions.map(({ from, min, max, kind, by }) => ({ from, minDays: min, maxDays: max, kind, by })),
    heinous: provision.heinous ?? null,
  };
}
