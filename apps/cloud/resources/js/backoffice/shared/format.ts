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

/** Código sem texto próprio aparece legível, em vez de sumir. */
export const readable = (code: string) => {
    const text = code.replaceAll('_', ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
};
