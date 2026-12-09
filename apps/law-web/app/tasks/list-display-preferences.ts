/** Local (browser) display choices for the task and expedition lists. Filters stay session-only. */

export type ListDensity = 'compact' | 'comfortable';
export type ListWidth = 'standard' | 'wide';

export type ExpeditionDisplayPreferences = {
  columns: Record<string, boolean>;
  density: ListDensity;
  width: ListWidth;
};

export type TaskDisplayPreferences = {
  width: ListWidth;
};

export const EXPEDITION_DISPLAY_STORAGE = 'law.expedition-display';
/** Previous REI-523 key: only column visibility booleans. */
export const EXPEDITION_COLUMNS_LEGACY_STORAGE = 'law.expedition-columns';
export const TASK_DISPLAY_STORAGE = 'law.task-display';

export const defaultExpeditionDisplayPreferences = (): ExpeditionDisplayPreferences => ({
  columns: {},
  density: 'compact',
  width: 'standard',
});

export const defaultTaskDisplayPreferences = (): TaskDisplayPreferences => ({
  width: 'standard',
});

function isDensity(value: unknown): value is ListDensity {
  return value === 'compact' || value === 'comfortable';
}

function isWidth(value: unknown): value is ListWidth {
  return value === 'standard' || value === 'wide';
}

function columnOverrides(value: unknown, allowed: ReadonlySet<string>): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([id, visible]) => allowed.has(id) && typeof visible === 'boolean'),
  );
}

/** Accepts the current shape or the legacy column-only object. */
export function parseExpeditionDisplayPreferences(
  value: unknown,
  allowedColumns: readonly string[],
): ExpeditionDisplayPreferences {
  const allowed = new Set(allowedColumns);
  const base = defaultExpeditionDisplayPreferences();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  const record = value as Record<string, unknown>;
  // Legacy payload was a flat map of column id → visible.
  const legacyOnly = !('columns' in record) && !('density' in record) && !('width' in record);
  return {
    columns: columnOverrides(legacyOnly ? record : record.columns, allowed),
    density: isDensity(record.density) ? record.density : base.density,
    width: isWidth(record.width) ? record.width : base.width,
  };
}

export function parseTaskDisplayPreferences(value: unknown): TaskDisplayPreferences {
  const base = defaultTaskDisplayPreferences();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  const width = (value as { width?: unknown }).width;
  return { width: isWidth(width) ? width : base.width };
}

function readJson(key: string): unknown {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* the choice just is not kept */
  }
}

export function readExpeditionDisplayPreferences(allowedColumns: readonly string[]): ExpeditionDisplayPreferences {
  const stored = readJson(EXPEDITION_DISPLAY_STORAGE);
  if (stored != null) return parseExpeditionDisplayPreferences(stored, allowedColumns);
  return parseExpeditionDisplayPreferences(readJson(EXPEDITION_COLUMNS_LEGACY_STORAGE), allowedColumns);
}

export function writeExpeditionDisplayPreferences(next: ExpeditionDisplayPreferences): void {
  writeJson(EXPEDITION_DISPLAY_STORAGE, next);
}

export function readTaskDisplayPreferences(): TaskDisplayPreferences {
  return parseTaskDisplayPreferences(readJson(TASK_DISPLAY_STORAGE));
}

export function writeTaskDisplayPreferences(next: TaskDisplayPreferences): void {
  writeJson(TASK_DISPLAY_STORAGE, next);
}
