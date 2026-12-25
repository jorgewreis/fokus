export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'secondary';
export type Label = readonly [text: string, tone: Tone];

const DEFAULT_ZONE = 'America/Bahia';

export const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const count = (value: number, one: string, many: string) => `${value.toLocaleString('pt-BR')} ${value === 1 ? one : many}`;
export const day = (value: string) => new Date(value).toLocaleDateString('pt-BR', { timeZone: DEFAULT_ZONE });
/** Dia civil AAAA-MM-DD, sem conta de fuso. */
export const civilDay = (value: string) => value.split('-').reverse().join('/');
export const moment = (value: string, timeZone = DEFAULT_ZONE) =>
    new Date(value).toLocaleString('pt-BR', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "Hoje, 11:15" no próprio dia; nos demais, a data completa. */
export const recent = (value: string) =>
    day(value) === day(new Date().toISOString()) ? `Hoje, ${new Date(value).toLocaleTimeString('pt-BR', { timeZone: DEFAULT_ZONE, hour: '2-digit', minute: '2-digit' })}` : moment(value);

/** Situação de um serviço ou rotina. */
export type State = 'normal' | 'atencao' | 'inativo' | 'sem_registro' | 'parado';
export const STATES: Record<State, Label> = {
    normal: ['Normal', 'success'], atencao: ['Atenção', 'warning'], parado: ['Parado', 'danger'], inativo: ['Sem uso', 'secondary'], sem_registro: ['Sem registro', 'secondary'],
};

/** Código sem texto próprio aparece legível, em vez de sumir. */
export const readable = (code: string) => {
    const text = code.replaceAll('_', ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
};

const BROWSERS: [RegExp, string][] = [[/Edg/, 'Edge'], [/OPR\//, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
const SYSTEMS: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'Mac'], [/Linux/, 'Linux']];
const find = (list: [RegExp, string][], text: string) => list.find(([pattern]) => pattern.test(text))?.[1];

/** "Edge no Windows": o bastante para a pessoa reconhecer o aparelho. */
export const device = (userAgent: string | null) => {
    const [browser, system] = [find(BROWSERS, userAgent ?? ''), find(SYSTEMS, userAgent ?? '')];
    if (!browser && !system) return 'Aparelho não identificado';
    return [browser ?? 'Navegador não identificado', system && `no ${system}`].filter(Boolean).join(' ');
};
