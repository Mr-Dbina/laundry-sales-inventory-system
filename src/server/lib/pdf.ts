// API-30/31/39/40: report exports as an A4 landscape table; the header repeats on every page.
import PDFDocument from 'pdfkit';

export type PdfColumn = { header: string; width: number; align?: 'right' };
type Cell = string | number | null;

const PAD = 5;
// shortcut: the built-in PDF font has no peso sign or emoji (shown as "?"), embed a font if needed.
const printable = (v: Cell) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d]/gu, '?');

/** Column widths are relative; they are scaled to fill the page. */
export function tablePdf(
  title: string,
  subtitle: string,
  columns: PdfColumn[],
  rows: Cell[][],
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - left * 2;
  const bottom = doc.page.height - 56; // room for the page number
  const units = columns.reduce((n, c) => n + c.width, 0);
  const widths = columns.map((c) => (c.width / units) * width);

  const drawRow = (cells: Cell[], y: number, head: boolean) => {
    doc.font(head ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const text = cells.map(printable);
    const height =
      Math.max(
        ...text.map((s, i) => doc.heightOfString(s || ' ', { width: widths[i]! - PAD * 2 })),
      ) +
      PAD * 2;
    if (!head && y + height > bottom) {
      doc.addPage();
      y = drawRow(
        columns.map((c) => c.header),
        doc.page.margins.top,
        true,
      );
      doc.font('Helvetica');
    }
    let x = left;
    text.forEach((s, i) => {
      const w = widths[i]!;
      doc.rect(x, y, w, height).lineWidth(0.5);
      if (head) doc.fillAndStroke('#26354f', '#26354f');
      else doc.stroke('#c5ccd9');
      doc
        .fillColor(head ? '#ffffff' : '#16203a')
        .text(s, x + PAD, y + PAD, { width: w - PAD * 2, align: columns[i]!.align ?? 'left' });
      x += w;
    });
    return y + height;
  };

  doc.info.Title = title;
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#16203a').text(title, left, 36);
  doc.font('Helvetica').fontSize(10).fillColor('#5d6985').text(printable(subtitle));
  let y = drawRow(
    columns.map((c) => c.header),
    doc.y + 10,
    true,
  );
  for (const r of rows) y = drawRow(r, y, false);
  if (!rows.length)
    doc
      .fontSize(10)
      .fillColor('#5d6985')
      .text('No records.', left, y + 10);

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // or text this low would start a new page
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#5d6985')
      .text(`Page ${i + 1} of ${count}`, left, doc.page.height - 36, { width, align: 'right' });
  }
  doc.end();
  return done;
}

/** Integer minor units to a fixed decimal string without float math: 88200, 2 -> "882.00". */
export function fixed(n: number, decimals: number): string {
  const scale = 10 ** decimals;
  const abs = Math.abs(n);
  const frac = String(abs % scale).padStart(decimals, '0');
  return `${n < 0 ? '-' : ''}${Math.floor(abs / scale)}.${frac}`;
}

/** UTC ISO instant to "YYYY-MM-DD HH:mm" Manila time. */
export const manilaStamp = (iso: string | null) =>
  iso === null
    ? null
    : new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
