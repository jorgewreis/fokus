import PDFDocument from 'pdfkit';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { LAW_IDLE_PAUSE_LABELS, LAW_IDLE_PAUSES, type LawAlertLimits, type LawIdleFilter, type LawIdlePause, type LawProcessListItem } from '@fokus/contracts';
import { readAlertLimits } from './alert-limits.js';
import { recordAudit } from './audit-log.js';
import { hasLawPermission } from './authorization.js';
import { drawFooters, drawTable, FOOTER, INK, LINE, MARGIN, printable } from './control-report-pdf.js';
import { drawLetterhead, readLetterhead } from './pdf-letterhead.js';
import { lawContext } from './permission-gate.js';
import type { ProcessListService } from './processes.js';
import { unitToday } from './unit-calendar.js';
import { unitTimeZones } from './unit-time-zone.js';

/**
 * Relatório de processos parados em PDF (Jorge, 28/12/2026), para a reunião da unidade e para a correição. Traz as contagens e a fila, do que
 * espera há mais tempo. Não leva nome de parte. Só entram os processos que o perfil de quem gera pode ver, e a geração fica na auditoria.
 */
export type IdleReportDocument = {
  unitName: string; letterhead: readonly string[]; today: string; limits: LawAlertLimits; counts: Record<LawIdleFilter, number>; pauses: Record<LawIdlePause, number>;
  /** Parados com expedição em espera; ausente quando quem gera não lê expedições. */
  waiting?: number;
  rows: ReadonlyArray<Pick<LawProcessListItem, 'cnj' | 'className' | 'sector' | 'idle'>>; truncated: boolean; preparedAt: Date; timeZone: string;
};

/** Teto de linhas: acima disso o arquivo deixa de servir à leitura, e o Acervo mostra a fila inteira. */
export const IDLE_REPORT_ROWS = 2000;
const day = (value: string | null) => (value ? value.split('-').reverse().join('/') : '—');
const COLUMNS = [{ key: 'cnj', label: 'Processo' }, { key: 'class', label: 'Classe' }, { key: 'sector', label: 'Setor' }, { key: 'act', label: 'Último ato do juiz' }, { key: 'day', label: 'Data do ato' },
  { key: 'days', label: 'Dias' }, { key: 'level', label: 'Faixa' }, { key: 'entered', label: 'Último andamento' }, { key: 'expedition', label: 'Expedição em espera' }] as const;

export function idleLevelText(idle: NonNullable<LawProcessListItem['idle']>): string {
  if (idle.level === null || idle.mark === null) return '—';
  return idle.level === 'near' ? `Perto de ${idle.mark} dias` : `Mais de ${idle.mark} dias`;
}

/** Só a data em que foi aberta: o título da expedição pode trazer nome de parte, e o relatório não leva nenhum. */
export function idleExpeditionText(idle: NonNullable<LawProcessListItem['idle']>): string {
  if (idle.expedition === undefined) return '—';
  if (idle.expedition === null) return 'Não há';
  return `Desde ${day(idle.expedition.since)}${idle.expedition.overdue ? ', com prazo vencido' : ''}`;
}

/** As frases do alto do relatório, também conferidas em teste. */
export function idleReportSummary({ counts, limits, pauses, waiting }: Pick<IdleReportDocument, 'counts' | 'limits' | 'pauses' | 'waiting'>): string[] {
  const paused = LAW_IDLE_PAUSES.map((pause) => `${LAW_IDLE_PAUSE_LABELS[pause].toLowerCase()}: ${pauses[pause]}`).join('; ');
  return [
    `Mais de ${limits.idle_attention} dias: ${counts.attention}. Perto de ${limits.idle_over} dias: ${counts.near}. Mais de ${limits.idle_over} dias: ${counts.over}. Mais de ${limits.idle_official} dias: ${counts.official}.`,
    `Cada contagem de "mais de" inclui as faixas seguintes. Fora da contagem, por estarem pausados, ${paused}. Sem informação de andamento: ${counts.unknown}.`,
    ...(waiting === undefined ? [] : [`Dos ${counts.attention} acima de ${limits.idle_attention} dias, ${waiting} com expedição em espera e ${counts.attention - waiting} sem nenhuma.`]),
  ];
}

export async function renderIdleReport(document: IdleReportDocument): Promise<Buffer> {
  const title = 'Processos parados';
  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: MARGIN + FOOTER }, bufferPages: true, pdfVersion: '1.7', tagged: true, displayTitle: true, lang: 'pt-BR',
    info: { Title: printable(title), Author: printable(document.unitName), CreationDate: document.preparedAt, ModDate: document.preparedAt },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const width = doc.page.width - 2 * MARGIN;
  const root = doc.struct('Document');
  doc.addStructure(root);
  const write = (tag: 'H1' | 'P', text: string, size: number, font = 'Helvetica') => root.add(doc.struct(tag, {}, () => {
    doc.font(font).fontSize(size).fillColor(INK).text(`${printable(text)} `, MARGIN, doc.y, { width });
  }));
  drawLetterhead(doc, root, { lines: [...document.letterhead] }, { ink: INK, line: LINE, printable });
  write('H1', title, 16, 'Helvetica-Bold');
  doc.moveDown(0.5);
  write('P', `Dias corridos sem despacho, decisão ou sentença, contados até ${day(document.today)}.`, 10.5);
  for (const line of idleReportSummary(document)) write('P', line, 10.5);
  if (document.truncated) write('P', `A relação abaixo traz os ${IDLE_REPORT_ROWS} processos que esperam há mais tempo. Os demais estão no Acervo.`, 10.5);
  doc.moveDown(1);
  if (document.rows.length === 0) write('P', `Nenhum processo acima de ${document.limits.idle_attention} dias entre os que este perfil pode ver.`, 11, 'Helvetica-Bold');
  else {
    drawTable(doc, { columns: COLUMNS, rows: document.rows.map(({ cnj, className, sector, idle }) => [cnj, className ?? '—', sector?.name ?? '—',
      idle?.act ?? (idle?.basis === 'first_movement' ? 'Nenhum; contado do primeiro andamento' : '—'), day(idle?.since ?? null), String(idle?.days ?? '—'), idle ? idleLevelText(idle) : '—', day(idle?.movementOn ?? null), idle ? idleExpeditionText(idle) : '—']) }, root);
  }
  root.end();
  drawFooters(doc, 'Uso interno da unidade. Sem nomes de partes.', 'Preparado', document);
  doc.end();
  return done;
}

export function registerIdleReportRoute(app: FastifyInstance, pool: Pool, lists: ProcessListService): void {
  app.get('/processes/idle-report', { config: { permission: 'process.read' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const readsExpeditions = hasLawPermission(authorization, 'work.read');
    const [letterhead, limits, today, timeZone, summary, queue] = await Promise.all([readLetterhead(pool, session.tenant), readAlertLimits(pool, session.tenant), unitToday(pool, session.tenant),
      unitTimeZones(pool).zoneOf(session.tenant), lists.summary(session, authorization.role, new Date(), {}, readsExpeditions),
      lists.list(session, authorization.role, { idle: 'attention', limit: IDLE_REPORT_ROWS, readsExpeditions })]);
    const pdf = await renderIdleReport({ unitName: letterhead.lines[1] ?? letterhead.lines[0] ?? 'Fokus Law', letterhead: letterhead.lines, today, limits, counts: summary.idle!, pauses: summary.idlePauses!, ...(summary.idleExpeditions === undefined ? {} : { waiting: summary.idleExpeditions }),
      rows: queue.processes, truncated: queue.total > queue.processes.length, preparedAt: new Date(), timeZone });
    await recordAudit(pool, session, { action: 'process.idle_report.exported', resourceType: 'unit_policy', resourceId: 'idle_report', data: { processes: queue.processes.length } });
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="processos-parados-${today}.pdf"`).header('Cache-Control', 'no-store').send(pdf);
  });
}
