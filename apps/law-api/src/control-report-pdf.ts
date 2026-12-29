import PDFDocument from 'pdfkit';
import { PARTY_BREAK } from './control-report-parties.js';
import { drawLetterhead } from './pdf-letterhead.js';

/** O que a relação mostra. Só o que a lista escolheu entra em `columns` e `rows`; o resto não chega ao arquivo. */
export type ControlReportDocument = {
  unitName: string; letterhead: readonly string[]; listName: string; recipient: string; from: string; to: string; monthly: boolean; version: number; rectifies: number | null;
  preparedAt: Date; timeZone: string; columns: readonly { key: string; label: string }[]; rows: readonly (readonly string[])[];
};

export const MARGIN = 48;
export const FOOTER = 28;
const PADDING = 5;
export const INK = '#1d1b20';
const SOFT = '#55525c';
export const LINE = '#c9c6cf';
/** Processo e datas não quebram; os textos dividem o que sobra. */
const FIXED_WIDTH: Record<string, number> = { cnj: 128, entered: 62, day: 62, days: 40, level: 104 };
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

/** Quebra o texto em linhas que cabem em `width`, sem perder nenhuma letra. */
export function wrapped(value: string, width: number, measure: (text: string) => number): string {
  return value.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of printable(paragraph).split(' ')) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) { line = joined; continue; }
      if (line) lines.push(line);
      line = '';
      // Palavra maior que a coluna: parte onde couber.
      for (const char of word) {
        if (line && measure(line + char) > width) { lines.push(line); line = ''; }
        line += char;
      }
    }
    return [...lines, line];
  }).join('\n');
}
/** Colunas com nome, documento e contatos: pedem a folha deitada. */
const WIDE = ['accused', 'victim'];

/** Um texto não cabe numa página com as colunas escolhidas. */
export class ControlReportLayoutError extends Error {}

/**
 * As linhas da tabela, com o número do registro. O registro com pessoas demais para uma página continua na linha seguinte, que repete o processo.
 * `fits` diz se o texto cabe na coluna.
 */
export function tableRows(columns: ControlReportDocument['columns'], rows: ControlReportDocument['rows'], fits: (text: string, column: number) => boolean): string[][] {
  return rows.flatMap((row, index) => {
    const cells = row.map((cell, column) => {
      if (!WIDE.includes(columns[column]!.key)) return [cell];
      const parts: string[] = [];
      for (const person of cell.split(PARTY_BREAK)) {
        const joined = parts.length ? `${parts.at(-1)!}${PARTY_BREAK}${person}` : person;
        if (parts.length && fits(joined, column)) parts[parts.length - 1] = joined;
        else parts.push(person);
      }
      return parts;
    });
    if (cells.some((parts, column) => parts.some((part) => !fits(part, column)))) throw new ControlReportLayoutError();
    return Array.from({ length: Math.max(1, ...cells.map((parts) => parts.length)) }, (_, part) => [part ? `${index + 1} (cont.)` : String(index + 1),
      ...cells.map((parts, column) => parts[part] ?? (columns[column]!.key === 'cnj' ? parts[0]! : ''))]);
  });
}

/** Título do documento, também usado pela tela e pelo nome do arquivo. */
export const reportTitle = (document: Pick<ControlReportDocument, 'monthly' | 'rectifies'>): string =>
  `Relação ${document.rectifies === null ? '' : 'retificadora '}${document.monthly ? 'mensal' : 'do período'}`;

const wholeMonth = (from: string, to: string) => from.endsWith('-01') && new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 0)).toISOString().slice(0, 10) === to;
/** Só letras sem acento no nome do arquivo; o nome da lista fica de fora, porque pode dizer do que se trata. */
export function reportFileName({ from, to, version, rectifies }: Pick<ControlReportDocument, 'from' | 'to' | 'version' | 'rectifies'>): string {
  const monthly = wholeMonth(from, to);
  const name = reportTitle({ monthly, rectifies }).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ /g, '-');
  return `${name}-${monthly ? from.slice(0, 7) : `${from}-a-${to}`}-v${version}.pdf`;
}

export type Doc = InstanceType<typeof PDFDocument>;

/** A tabela é desenhada linha a linha: a do PDFKit corta o fim do texto de algumas células e não avisa. O cabeçalho se repete em cada página. */
export function drawTable(doc: Doc, { columns, rows }: Pick<ControlReportDocument, 'columns' | 'rows'>, root: PDFKit.PDFStructureElement): void {
  const keys = columns.map((column) => column.key);
  const width = doc.page.width - 2 * MARGIN;
  // Processo e datas têm largura fixa; o resto divide a sobra, com o dobro para réu e vítima. Sem coluna de texto, a última ocupa a sobra.
  const share = (key: string) => (FIXED_WIDTH[key] ? 0 : WIDE.includes(key) ? 2 : 1);
  const number = keys.some((key) => WIDE.includes(key)) ? 40 : 28;
  const free = width - number - keys.reduce((total, key) => total + (FIXED_WIDTH[key] ?? 0), 0);
  const shares = keys.reduce((total, key) => total + share(key), 0);
  const widths = [number, ...keys.map((key, index) => (FIXED_WIDTH[key] ?? (free * share(key)) / shares) + (shares === 0 && index === keys.length - 1 ? free : 0))];
  const bold = (header: boolean) => doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
  const linesOf = (text: string, column: number, header = false) => { bold(header); return wrapped(text, widths[column]! - 2 * PADDING, (part) => doc.widthOfString(part)).split('\n'); };
  const lineHeight = Math.max(bold(true).currentLineHeight(true), bold(false).currentLineHeight(true));
  const heightOf = (cells: readonly string[][]) => Math.max(...cells.map((lines) => lines.length)) * lineHeight + 2 * PADDING;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const header = ['Nº', ...columns.map((column) => column.label)].map((label, column) => linesOf(label, column, true));
  const room = bottom - MARGIN - heightOf(header);
  const body = tableRows(columns, rows, (text, column) => heightOf([linesOf(text, column + 1)]) <= room);

  const table = doc.struct('Table');
  root.add(table);
  let y = doc.y;
  const draw = (cells: readonly string[][], head: boolean) => {
    const height = heightOf(cells);
    const line = doc.struct('TR');
    table.add(line);
    let x = MARGIN;
    cells.forEach((lines, column) => {
      const left = x + PADDING;
      line.add(doc.struct(head ? 'TH' : 'TD', {}, () => {
        bold(head).fillColor(INK);
        // O espaço no fim separa as linhas na leitura em voz alta e na cópia.
        lines.forEach((text, index) => { doc.text(`${text} `, left, y + PADDING + index * lineHeight, { lineBreak: false }); });
      }));
      x += widths[column]!;
    });
    line.end();
    y += height;
    doc.markContent('Artifact', { type: 'Layout' });
    doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(head ? 1 : 0.5).strokeColor(head ? SOFT : LINE).stroke();
    doc.endMarkedContent();
  };
  // Relação que começa no fim da página: o cabeçalho nunca fica sozinho.
  body.forEach((row, index) => {
    const cells = row.map((text, column) => linesOf(text, column));
    if (y + heightOf(cells) + (index === 0 ? heightOf(header) : 0) > bottom) { doc.addPage(); y = MARGIN; draw(header, true); } else if (index === 0) draw(header, true);
    draw(cells, false);
  });
  table.end();
}

/** Monta o arquivo inteiro na memória. Uma relação tem no máximo algumas dezenas de páginas. */
export async function renderControlReport(document: ControlReportDocument): Promise<Buffer> {
  const title = `${reportTitle(document)}: ${document.listName}`;
  const doc = new PDFDocument({
    size: 'A4', layout: document.columns.length > 4 || document.columns.some((column) => WIDE.includes(column.key)) ? 'landscape' : 'portrait', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: MARGIN + FOOTER }, bufferPages: true,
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
  drawLetterhead(doc, root, { lines: [...document.letterhead] }, { ink: INK, line: LINE, printable });
  write('H1', title, 16, INK, 'Helvetica-Bold');
  doc.moveDown(0.5);
  write('P', `Destinatário: ${document.recipient}`, 10.5);
  write('P', `Período: ${day(document.from)} a ${day(document.to)}, pela data-base de cada registro.`, 10.5);
  write('P', `Total: ${document.rows.length} ${document.rows.length === 1 ? 'registro' : 'registros'}. Versão ${document.version}${document.rectifies === null ? '' : `, que retifica a versão ${document.rectifies}`}.`, 10.5);
  doc.moveDown(1);
  if (document.rows.length === 0) write('P', 'Nenhum registro no período.', 11, INK, 'Helvetica-Bold');
  else drawTable(doc, document, root);
  root.end();
  drawFooters(doc, 'Contém dados pessoais. Uso restrito ao destinatário.', 'Preparada', document);
  doc.end();
  return done;
}

/** Rodapé de todas as páginas: a nota à esquerda e, à direita, quando o arquivo foi preparado e a página. */
export function drawFooters(doc: Doc, note: string, prepared: 'Preparada' | 'Preparado', { preparedAt, timeZone }: Pick<ControlReportDocument, 'preparedAt' | 'timeZone'>): void {
  const width = doc.page.width - 2 * MARGIN;
  const moment = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone }).format(preparedAt);
  const { start, count } = doc.bufferedPageRange();
  for (let index = start; index < start + count; index += 1) {
    doc.switchToPage(index);
    // O rodapé fica dentro da margem de baixo: sem zerá-la, o PDFKit abriria outra página.
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN;
    doc.markContent('Artifact', { type: 'Pagination' });
    doc.font('Helvetica').fontSize(8).fillColor(SOFT);
    doc.text(printable(note), MARGIN, y, { width: width * 0.6, lineBreak: false });
    doc.text(printable(`${prepared} em ${moment}. Página ${index + 1} de ${count}`), MARGIN, y, { width, align: 'right', lineBreak: false });
    doc.endMarkedContent();
  }
}
