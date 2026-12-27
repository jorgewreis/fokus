export const MAX_DUE_DAYS = 3650;

/** Calendar days as typed: a whole number, zero or more. */
export function parseDays(value: string): number | null {
  if (!/^\d{1,4}$/.test(value.trim())) return null;
  const days = Number(value.trim());
  return days <= MAX_DUE_DAYS ? days : null;
}

