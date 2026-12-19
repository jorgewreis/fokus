import { randomInt } from 'node:crypto';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { unitZoneOf } from './unit-calendar.js';
import { DEFAULT_UNIT_TIME_ZONE, safeTimeZone } from './unit-time-zone.js';

export const TASK_CODE_PREFIX = 'TAR';
/** Código no começo do título: prefixo de 3 letras, 12 dígitos de data e hora e 4 aleatórios (TAR26120920521234). */
export const TASK_CODE_PATTERN = /^[A-Z]{3}\d{16}(?= - )/;

const stampFormats = new Map<string, Intl.DateTimeFormat>();
function stampFormat(zone: string): Intl.DateTimeFormat {
  let format = stampFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    stampFormats.set(zone, format);
  }
  return format;
}

/** AAMMDDHHmmss no relógio da unidade (ano com 2 dígitos); sem fuso, o padrão das unidades (REI-836). */
export function unitStamp(date: Date, zone: string = DEFAULT_UNIT_TIME_ZONE): string {
  const parts = Object.fromEntries(stampFormat(safeTimeZone(zone)).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}${parts.second}`;
}

/**
 * Próximo código da unidade, na transação de quem cria a tarefa: prefixo, data e hora e 4 dígitos aleatórios. Todo código emitido fica em
 * law_task_codes com índice único; na colisão (rara, 1 em 10.000 no mesmo segundo) sorteia outro, e esgotadas as tentativas usa o segundo seguinte.
 */
export async function nextTaskCode(connection: PoolConnection, organizationId: string, unitId: string, now = new Date(),
  random: () => number = () => randomInt(0, 10_000)): Promise<string> {
  const zone = await unitZoneOf(connection, { organizationId, unitId });
  for (let offset = 0; offset < 5; offset += 1) {
    const stamp = unitStamp(new Date(now.getTime() + offset * 1000), zone);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = `${TASK_CODE_PREFIX}${stamp}${String(random()).padStart(4, '0')}`;
      const [result] = await connection.execute<ResultSetHeader>(
        'INSERT IGNORE INTO law_task_codes (organization_id, unit_id, task_code) VALUES (?, ?, ?)', [organizationId, unitId, code]);
      if (result.affectedRows === 1) return code;
    }
  }
  throw new Error('Task code could not be issued.');
}

/** Mantém o código do título atual quando o nome da tarefa muda por migração do modelo. */
export function withTaskCode(currentTitle: string, nextName: string): string {
  const code = TASK_CODE_PATTERN.exec(currentTitle)?.[0];
  return code ? `${code} - ${nextName}` : nextName;
}

/** A tela mostra TAR- e os 6 últimos dígitos; o título guarda o código inteiro. Devolve o padrão LIKE que acha a tarefa por essa forma curta. */
export function shortTaskCodePattern(search: string): string | null {
  const match = /^TAR-?(\d{1,16})$/i.exec(search.trim());
  return match ? `%${match[1]} - %` : null;
}
