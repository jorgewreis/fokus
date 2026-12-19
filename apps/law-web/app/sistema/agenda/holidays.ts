import { lawEasterSunday, lawNationalHolidays, type LawHolidayKind, type LawSuggestedHoliday } from '@fokus/contracts';

/**
 * Feriados nacionais de um ano (REI-716). O catálogo mora no contrato e é o mesmo do servidor (`GET /agenda/holiday-catalog`,
 * REI-841): fixos e móveis pela Páscoa. É só uma sugestão para a chefia revisar antes de salvar; estaduais e municipais
 * da comarca da unidade são cadastrados à mão.
 */
export type EventKind = LawHolidayKind;
export type Coverage = 'full' | 'half';
export type SuggestedHoliday = LawSuggestedHoliday;

export const easterSunday = lawEasterSunday;
export const nationalHolidays = lawNationalHolidays;
