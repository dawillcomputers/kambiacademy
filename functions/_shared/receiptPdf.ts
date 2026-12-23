// A small, dependency-free PDF writer for payment receipts (one A4 page,
// built-in Helvetica fonts). Text must be plain ASCII; amounts use "NGN" and
// "USD" rather than currency symbols the built-in fonts can't show.

export interface ReceiptData {
  receiptNumber: string;
  issuedAt: string; // ISO
  paidAt: string; // ISO
  payee: string;
  payer: string;
  payerSite: string;
  description: string;
  periodLabel: string;
  amountLabel: string;
  amountUsdLabel: string;
  rateLabel: string | null;
  method: string;
  reference: string | null;
  creditLabel: string | null;
  balanceAfterLabel: string;
  paidThroughLabel: string;
}

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;

const ascii = (value: string) => value
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, '-')
  .replace(/\u20A6/g, 'NGN ')
  .replace(/[^\x20-\x7E]/g, '');

const pdfText = (value: string) => ascii(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

// Approximate Helvetica widths for right-aligning amounts.
const textWidth = (value: string, size: number) => ascii(value).length * size * 0.52;

class Canvas {
  private ops: string[] = [];

  text(x: number, y: number, value: string, size = 11, bold = false, color: [number, number, number] = [0.13, 0.16, 0.24]) {
    this.ops.push(`BT ${color.join(' ')} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfText(value)}) Tj ET`);
  }

  textRight(xRight: number, y: number, value: string, size = 11, bold = false, color?: [number, number, number]) {
    this.text(xRight - textWidth(value, size), y, value, size, bold, color);
  }

  rect(x: number, y: number, w: number, h: number, color: [number, number, number]) {
    this.ops.push(`${color.join(' ')} rg ${x} ${y} ${w} ${h} re f`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: [number, number, number] = [0.85, 0.87, 0.91], width = 0.8) {
    this.ops.push(`${color.join(' ')} RG ${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  }

  toString() {
    return this.ops.join('\n');
  }
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });

export function buildReceiptPdf(data: ReceiptData): Uint8Array {
  const c = new Canvas();
  const left = 56;
  const right = PAGE_WIDTH - 56;
  const navy: [number, number, number] = [0.07, 0.11, 0.18];
  const muted: [number, number, number] = [0.42, 0.47, 0.56];
  const green: [number, number, number] = [0.06, 0.55, 0.36];

  // Header band
  c.rect(0, PAGE_HEIGHT - 120, PAGE_WIDTH, 120, navy);
  c.text(left, PAGE_HEIGHT - 62, data.payee, 22, true, [1, 1, 1]);
  c.text(left, PAGE_HEIGHT - 84, 'Payment receipt', 12, false, [0.78, 0.82, 0.9]);
  c.textRight(right, PAGE_HEIGHT - 62, 'PAID', 22, true, [0.45, 0.88, 0.68]);
  c.textRight(right, PAGE_HEIGHT - 84, data.receiptNumber, 11, false, [0.78, 0.82, 0.9]);

  let y = PAGE_HEIGHT - 168;
  const row = (label: string, value: string) => {
    c.text(left, y, label, 10, false, muted);
    c.text(left + 150, y, value, 11, true);
    y -= 24;
  };

  row('Receipt number', data.receiptNumber);
  row('Date paid', formatDate(data.paidAt));
  row('Date issued', formatDate(data.issuedAt));
  row('Received from', data.payer);
  row('Website', data.payerSite);
  row('Payment method', data.method);
  if (data.reference) row('Reference', data.reference);

  y -= 10;
  c.line(left, y, right, y);
  y -= 30;

  // Item table
  c.rect(left, y - 6, right - left, 26, [0.95, 0.96, 0.98]);
  c.text(left + 12, y + 3, 'Description', 10, true, muted);
  c.textRight(right - 12, y + 3, 'Amount', 10, true, muted);
  y -= 34;
  c.text(left + 12, y, data.description, 11, true);
  c.textRight(right - 12, y, data.amountLabel, 11, true);
  y -= 18;
  c.text(left + 12, y, data.periodLabel, 10, false, muted);
  y -= 16;
  if (data.creditLabel) {
    c.text(left + 12, y, data.creditLabel, 10, false, muted);
    y -= 16;
  }
  y -= 10;
  c.line(left, y, right, y);
  y -= 30;

  // Totals
  c.text(left + 12, y, 'Total paid', 13, true);
  c.textRight(right - 12, y, data.amountLabel, 15, true, green);
  y -= 20;
  c.textRight(right - 12, y, data.amountUsdLabel, 10, false, muted);
  if (data.rateLabel) {
    y -= 14;
    c.textRight(right - 12, y, data.rateLabel, 9, false, muted);
  }
  y -= 34;

  c.rect(left, y - 46, right - left, 62, [0.94, 0.98, 0.96]);
  c.text(left + 14, y - 2, 'Balance still owed after this payment', 10, false, muted);
  c.text(left + 14, y - 22, data.balanceAfterLabel, 14, true);
  c.textRight(right - 14, y - 2, 'Paid through', 10, false, muted);
  c.textRight(right - 14, y - 22, data.paidThroughLabel, 12, true);
  y -= 90;

  c.text(left, y, 'Thank you for your payment.', 11, false);
  c.text(left, 60, `${data.payee} - academy subscription for ${data.payerSite}. This receipt was produced automatically.`, 8, false, muted);

  const content = c.toString();
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title (${pdfText(`Receipt ${data.receiptNumber}`)}) /Producer (${pdfText(data.payee)}) >>`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}
