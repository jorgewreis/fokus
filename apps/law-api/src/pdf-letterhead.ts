import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';

/**
 * Cabeçalho de todo PDF gerado pelo Law (Jorge, 27/12/2026): tribunal; vara e comarca; endereço; telefone e e-mail, uma linha para cada, antes do
 * conteúdo. Os dados são os de Sistema, Unidade. Um PDF novo lê com `readLetterhead` e desenha com `drawLetterhead`.
 */
export type Letterhead = { lines: string[]; missing: string[] };
type Unit = { name: string; court: string | null; division: string | null; comarca: string | null; address: string | null; contact: string | null; email: string | null };

const clean = (value: string | null) => value?.replace(/\s+/g, ' ').trim() || null;
export function letterheadOf(unit: Unit): Letterhead {
  const court = clean(unit.court); const comarca = clean(unit.comarca); const address = clean(unit.address); const contact = clean(unit.contact); const email = clean(unit.email);
  const division = clean(unit.division);
  const unitName = division ?? unit.name;
  // A vara que já traz a comarca no próprio nome não a repete.
  const place = comarca && !/\bcomarca\b/i.test(unitName) ? `${unitName} da comarca de ${comarca}` : unitName;
  return {
    lines: [court, place, address, [contact, email].filter(Boolean).join(' | ')].filter((line): line is string => Boolean(line)),
    missing: ([['tribunal', court], ['vara', division], ['comarca', comarca], ['endereço', address], ['telefone', contact], ['e-mail', email]] as const).filter(([, value]) => !value).map(([label]) => label),
  };
}

/** Sem os dados do Cloud, sai só o nome da unidade, e `missing` diz o que falta. */
export async function readLetterhead(db: Pool | PoolConnection, scope: { organizationId: string; unitId: string }): Promise<Letterhead> {
  const [rows] = await db.execute<Array<RowDataPacket & Unit>>(`SELECT u.display_name AS name, p.court_name AS court, p.court_division AS division, p.comarca, p.address, p.contact, p.institutional_email AS email
    FROM law_units AS u LEFT JOIN law_unit_profile AS p ON p.organization_id = u.organization_id AND p.unit_id = u.unit_id WHERE u.organization_id = ? AND u.unit_id = ?`, [scope.organizationId, scope.unitId]);
  if (!rows[0]) throw new Error('Unit not found for the PDF letterhead.');
  return letterheadOf(rows[0]);
}

/** Desenha as linhas centralizadas no alto da página e um traço abaixo delas. */
export function drawLetterhead(doc: PDFKit.PDFDocument, root: PDFKit.PDFStructureElement, { lines }: Pick<Letterhead, 'lines'>, options: { ink: string; line: string; printable: (text: string) => string }): void {
  const { left, right } = doc.page.margins;
  const width = doc.page.width - left - right;
  root.add(doc.struct('Sect', {}, lines.map((text, index) => doc.struct('P', {}, () => {
    doc.font(index < 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(index < 2 ? 11 : 9).fillColor(options.ink).text(`${options.printable(text)} `, left, doc.y, { width, align: 'center' });
  }))));
  const y = doc.y + 6;
  doc.markContent('Artifact', { type: 'Layout' });
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.75).strokeColor(options.line).stroke();
  doc.endMarkedContent();
  doc.y = y + 14;
}
