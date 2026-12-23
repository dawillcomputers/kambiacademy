// Layout of the Ndovera Hosting payment receipt, as a list of drawing steps.
// Pure data (no browser APIs), so the same layout is drawn on a canvas in the
// browser and can be previewed elsewhere.

export interface ReceiptFacts {
  receiptNumber: string;
  payee: string;
  customerName: string;
  website: string;
  paymentDate: string;
  plan: string;
  monthsPaid: string;
  covers: string;
  paidThrough: string;
  method: string;
  reference: string | null;
  totalPaid: string;
  totalPaidUsd: string | null;
  balanceAfter: string;
  creditAfter: string | null;
}

export type ReceiptOp =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; lineWidth?: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { kind: 'circle'; cx: number; cy: number; r: number; fill: string }
  | { kind: 'check'; points: Array<[number, number]>; color: string; width: number }
  | { kind: 'text'; x: number; y: number; text: string; size: number; weight: 400 | 500 | 600 | 700; color: string; align?: 'left' | 'center' | 'right'; italic?: boolean; spacing?: number; maxWidth?: number }
  | { kind: 'image'; src: 'logo'; x: number; y: number; w: number; h: number }
  | { kind: 'wave'; points: Array<[number, number]>; fill: string };

export const RECEIPT_WIDTH = 1536;
export const RECEIPT_HEIGHT = 1340;
export const LOGO_SRC = '/ndovera-hosting-logo.png';
export const LOGO_ASPECT = 667 / 177;

const DARK = '#0B3D1C';
const GREEN = '#2E9E35';
const BRIGHT = '#3CB54A';
const INK = '#141414';
const LABEL = '#4A4A4A';
const RULE = '#D3D6D3';

export function buildReceiptOps(facts: ReceiptFacts): ReceiptOp[] {
  const W = RECEIPT_WIDTH;
  const H = RECEIPT_HEIGHT;
  const ops: ReceiptOp[] = [];

  ops.push({ kind: 'rect', x: 0, y: 0, w: W, h: H, fill: '#FFFFFF' });

  // Header: logo and title
  const logoH = 166;
  ops.push({ kind: 'image', src: 'logo', x: 66, y: 44, w: Math.round(logoH * LOGO_ASPECT), h: logoH });
  ops.push({ kind: 'text', x: W - 52, y: 150, text: 'Payment Receipt', size: 66, weight: 700, color: DARK, align: 'right' });
  ops.push({ kind: 'rect', x: W - 334, y: 176, w: 282, h: 9, r: 4.5, fill: GREEN });

  // Success mark
  ops.push({ kind: 'circle', cx: W / 2, cy: 292, r: 60, fill: GREEN });
  ops.push({ kind: 'check', points: [[W / 2 - 28, 294], [W / 2 - 7, 315], [W / 2 + 30, 274]], color: '#FFFFFF', width: 13 });
  ops.push({ kind: 'text', x: W / 2, y: 420, text: 'Payment Successful!', size: 64, weight: 700, color: DARK, align: 'center' });
  ops.push({ kind: 'text', x: W / 2, y: 474, text: `Thank you for choosing ${facts.payee}.`, size: 38, weight: 400, color: '#3A3A3A', align: 'center' });

  ops.push({ kind: 'line', x1: 60, y1: 512, x2: W - 56, y2: 512, color: RULE, width: 2 });

  // Details, two columns
  const rowsLeft: Array<[string, string]> = [
    ['Customer Name:', facts.customerName],
    ['Website:', facts.website],
    ['Receipt No:', facts.receiptNumber],
    ['Payment Method:', facts.method],
  ];
  if (facts.reference) rowsLeft.push(['Reference:', facts.reference]);
  const rowsRight: Array<[string, string]> = [
    ['Payment Date:', facts.paymentDate],
    ['Plan:', facts.plan],
    ['Months Paid:', facts.monthsPaid],
    ['Covers:', facts.covers],
    ['Paid Through:', facts.paidThrough],
  ];

  const top = 570;
  const step = 52;
  rowsLeft.forEach(([label, value], i) => {
    ops.push({ kind: 'text', x: 62, y: top + i * step, text: label, size: 31, weight: 400, color: LABEL });
    ops.push({ kind: 'text', x: 330, y: top + i * step, text: value, size: 31, weight: 500, color: INK, maxWidth: 400 });
  });
  ops.push({ kind: 'line', x1: 760, y1: 538, x2: 760, y2: top + (Math.max(rowsLeft.length, rowsRight.length) - 1) * step + 14, color: '#BDBDBD', width: 2 });
  rowsRight.forEach(([label, value], i) => {
    ops.push({ kind: 'text', x: 800, y: top + i * step, text: label, size: 31, weight: 400, color: LABEL });
    ops.push({ kind: 'text', x: 1030, y: top + i * step, text: value, size: 31, weight: 500, color: INK, maxWidth: 456 });
  });

  const afterRows = top + (Math.max(rowsLeft.length, rowsRight.length) - 1) * step + 42;
  ops.push({ kind: 'line', x1: 60, y1: afterRows, x2: W - 56, y2: afterRows, color: RULE, width: 2 });

  // Total paid band
  const bandY = afterRows + 18;
  ops.push({ kind: 'rect', x: 54, y: bandY, w: W - 108, h: 100, r: 26, fill: '#E2F8DC' });
  ops.push({ kind: 'text', x: 100, y: bandY + 68, text: 'Total Paid:', size: 54, weight: 700, color: '#0E2A16' });
  ops.push({ kind: 'text', x: W - 84, y: bandY + 70, text: facts.totalPaid, size: 62, weight: 700, color: '#0E2A16', align: 'right' });
  let y = bandY + 136;
  if (facts.totalPaidUsd) {
    ops.push({ kind: 'text', x: W - 84, y, text: facts.totalPaidUsd, size: 26, weight: 400, color: LABEL, align: 'right' });
  }

  // Balance and credit after this payment
  y += 26;
  const boxH = 92;
  ops.push({ kind: 'rect', x: 54, y, w: W - 108, h: boxH, r: 20, stroke: '#BFE6B8', lineWidth: 2 });
  ops.push({ kind: 'text', x: 92, y: y + 38, text: 'Balance still owed', size: 26, weight: 400, color: LABEL });
  ops.push({ kind: 'text', x: 92, y: y + 74, text: facts.balanceAfter, size: 34, weight: 700, color: DARK });
  if (facts.creditAfter) {
    ops.push({ kind: 'text', x: W - 92, y: y + 38, text: 'Credit kept towards next month', size: 26, weight: 400, color: LABEL, align: 'right' });
    ops.push({ kind: 'text', x: W - 92, y: y + 74, text: facts.creditAfter, size: 34, weight: 700, color: DARK, align: 'right' });
  }
  y += boxH + 64;

  // Footer
  ops.push({ kind: 'text', x: 62, y, text: 'Thank you for your payment.', size: 32, weight: 400, color: '#333333' });
  ops.push({ kind: 'text', x: 62, y: y + 42, text: `Your academy subscription is paid through ${facts.paidThrough}.`, size: 32, weight: 400, color: '#333333' });
  ops.push({ kind: 'line', x1: 962, y1: y - 12, x2: 1066, y2: y - 12, color: GREEN, width: 5 });
  ops.push({ kind: 'text', x: W - 70, y: y + 4, text: facts.payee, size: 46, weight: 500, color: GREEN, align: 'right', italic: true });
  ops.push({ kind: 'text', x: W - 70, y: y + 46, text: 'Host  \u2022  Deploy  \u2022  Scale', size: 22, weight: 500, color: '#1F3A24', align: 'right', spacing: 3 });

  // Bottom waves
  ops.push({ kind: 'wave', fill: BRIGHT, points: [[0, H - 64], [W * 0.3, H - 96], [W * 0.62, H - 70], [W, H - 30], [W, H], [0, H]] });
  ops.push({ kind: 'wave', fill: DARK, points: [[0, H - 40], [W * 0.28, H - 68], [W * 0.58, H - 44], [W * 0.72, H - 2], [W, H], [0, H]] });

  return ops;
}
