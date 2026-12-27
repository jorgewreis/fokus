import PDFDocument from 'pdfkit';

/** O que a relação mostra. Só o que a lista escolheu entra em `columns` e `rows`; o resto não chega ao arquivo. */
export type ControlReportDocument = {
  unitName: string; listName: string; recipient: string; from: string; to: string; monthly: boolean; version: number; rectifies: number | null;
  preparedAt: Date; timeZone: string; columns: readonly { key: string; label: string }[]; rows: readonly (readonly string[])[];
};

const MARGIN = 48;
const FOOTER = 28;
const INK = '#1d1b20';
const SOFT = '#55525c';
const LINE = '#c9c6cf';
/** Processo e datas não quebram; os textos dividem o que sobra. */
const FIXED_WIDTH: Record<string, number> = { cnj: 128, entered: 62 };
const day = (value: string) => value.split('-').reverse().join('/');

/**
 * As fontes padrão do PDF só têm os caracteres do Windows-1252, que cobre o português. Um caractere fora dela perde o acento, ou vira "?",
 * em vez de sair trocado em silêncio.
 */
export function printable(value: string): string {
  const known = (text: string) => /^[\u0020-\u007e\u00a0-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]*$/.test(text);
  return [...value.normalize('NFC').replace(/\s+/g, ' ')].map((char) => {
    if (known(char)) return char;
    const plain = char.normalize('NFD').replace(/\p{M}/gu, '');
    return plain && known(plain) ? plain : '?';
  }).join('');
}

/** Título do documento, também usado pela tela e pelo nome do arquivo. */
export const reportTitle = (document: Pick<ControlReportDocument, 'monthly' | 'rectifies'>): string =>
  `Relação ${document.rectifies === null ? '' : 'retificadora '}${document.monthly ? 'mensal' : 'do período'}`;

/** Monta o arquivo inteiro na memória. Uma relação tem no máximo algumas dezenas de páginas. */
export function renderControlReport(document: ControlReportDocument): Promise<Buffer> {
  const title = `${reportTitle(document)}: ${document.listName}`;
  const doc = new PDFDocument({
    size: 'A4', layout: document.columns.length > 4 ? 'landscape' : 'portrait', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: MARGIN + FOOTER }, bufferPages: true,
    pdfVersion: '1.7', tagged: true, displayTitle: true, lang: 'pt-BR', info: { Title: printable(title), Author: printable(document.unitName), CreationDate: document.preparedAt, ModDate: document.preparedAt },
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
  const write = (tag: 'H1' | 'P', text: string, size: number, color = INK, font = 'Helvetica') => root.add(doc.struct(tag, {}, () => {
    doc.font(font).fontSize(size).fillColor(color).text(`${printable(text)} `, MARGIN, doc.y, { width });
  }));
  write('P', document.unitName, 10, SOFT);
  write('H1', title, 16, INK, 'Helvetica-Bold');
  doc.moveDown(0.5);
  write('P', `Destinatário: ${document.recipient}`, 10.5);
  write('P', `Período: ${day(document.from)} a ${day(document.to)}, pela data-base de cada registro.`, 10.5);
  write('P', `Total: ${document.rows.length} ${document.rows.length === 1 ? 'registro' : 'registros'}. Versão ${document.version}${document.rectifies === null ? '' : `, que retifica a versão ${document.rectifies}`}.`, 10.5);
  doc.moveDown(1);
  if (document.rows.length === 0) write('P', 'Nenhum registro no período.', 11, INK, 'Helvetica-Bold');
  else {
    const table = doc.struct('Table');
    root.add(table);
    const widths: (number | '*')[] = [28, ...document.columns.map((column) => FIXED_WIDTH[column.key] ?? '*')];
    // Só colunas de largura fixa: a última ocupa o que sobra, para a tabela ir de margem a margem.
    if (!widths.includes('*')) widths[widths.length - 1] = '*';
    const cell = { padding: 5, border: [0, 0, 0.5, 0], borderColor: LINE, align: { x: 'left', y: 'top' } } as const;
    doc.font('Helvetica').fontSize(9).fillColor(INK);
    doc.table({
      position: { x: MARGIN, y: doc.y }, maxWidth: width, columnStyles: widths, headerRows: 1, defaultStyle: cell, structParent: table,
      rowStyles: (row: number) => (row === 0 ? { ...cell, font: { src: 'Helvetica-Bold', size: 9 }, border: [0, 0, 1, 0], borderColor: SOFT } : cell),
      data: [['Nº', ...document.columns.map((column) => printable(column.label))].map((text) => ({ text, type: 'TH' as const })), ...document.rows.map((row, index) => [String(index + 1), ...row.map(printable)])],
    } as unknown as Parameters<typeof doc.table>[0]);
  }
  root.end();
  const prepared = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: document.timeZone }).format(document.preparedAt);
  const { start, count } = doc.bufferedPageRange();
  for (let index = start; index < start + count; index += 1) {
    doc.switchToPage(index);
    // O rodapé fica dentro da margem de baixo: sem zerá-la, o PDFKit abriria outra página.
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN;
    doc.markContent('Artifact', { type: 'Pagination' });
    doc.font('Helvetica').fontSize(8).fillColor(SOFT);
    doc.text('Contém dados pessoais. Uso restrito ao destinatário.', MARGIN, y, { width: width * 0.6, lineBreak: false });
    doc.text(printable(`Preparada em ${prepared}. Página ${index + 1} de ${count}`), MARGIN, y, { width, align: 'right', lineBreak: false });
    doc.endMarkedContent();
  }
  doc.end();
  return done;
}
