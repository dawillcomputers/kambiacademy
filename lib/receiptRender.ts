// Draws the Ndovera Hosting receipt in the browser and saves it as JPG or PDF.

import { LOGO_SRC, RECEIPT_HEIGHT, RECEIPT_WIDTH, buildReceiptOps, type ReceiptFacts, type ReceiptOp } from './receiptLayout';

const FONT_STACK = "Inter, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Could not load the Ndovera Hosting logo.'));
  image.src = src;
});

function drawText(ctx: CanvasRenderingContext2D, op: Extract<ReceiptOp, { kind: 'text' }>) {
  ctx.font = `${op.italic ? 'italic ' : ''}${op.weight} ${op.size}px ${FONT_STACK}`;
  ctx.fillStyle = op.color;
  ctx.textBaseline = 'alphabetic';
  let text = op.text;
  if (op.maxWidth) {
    while (text.length > 4 && ctx.measureText(text).width > op.maxWidth) text = `${text.slice(0, -2)}…`;
  }
  if (op.spacing) {
    const chars = [...text];
    const width = chars.reduce((sum, ch) => sum + ctx.measureText(ch).width + op.spacing!, -op.spacing);
    let x = op.align === 'right' ? op.x - width : op.align === 'center' ? op.x - width / 2 : op.x;
    ctx.textAlign = 'left';
    for (const ch of chars) {
      ctx.fillText(ch, x, op.y);
      x += ctx.measureText(ch).width + op.spacing;
    }
    return;
  }
  ctx.textAlign = op.align || 'left';
  ctx.fillText(text, op.x, op.y);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderReceiptCanvas(facts: ReceiptFacts) {
  if (document.fonts?.ready) await document.fonts.ready;
  const logo = await loadImage(LOGO_SRC);
  const canvas = document.createElement('canvas');
  canvas.width = RECEIPT_WIDTH;
  canvas.height = RECEIPT_HEIGHT;
  const ctx = canvas.getContext('2d')!;

  for (const op of buildReceiptOps(facts)) {
    if (op.kind === 'rect') {
      roundRect(ctx, op.x, op.y, op.w, op.h, op.r || 0);
      if (op.fill) { ctx.fillStyle = op.fill; ctx.fill(); }
      if (op.stroke) { ctx.strokeStyle = op.stroke; ctx.lineWidth = op.lineWidth || 1; ctx.stroke(); }
    } else if (op.kind === 'line') {
      ctx.beginPath(); ctx.moveTo(op.x1, op.y1); ctx.lineTo(op.x2, op.y2);
      ctx.strokeStyle = op.color; ctx.lineWidth = op.width; ctx.lineCap = 'round'; ctx.stroke();
    } else if (op.kind === 'circle') {
      ctx.beginPath(); ctx.arc(op.cx, op.cy, op.r, 0, Math.PI * 2); ctx.fillStyle = op.fill; ctx.fill();
    } else if (op.kind === 'check') {
      ctx.beginPath();
      op.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.strokeStyle = op.color; ctx.lineWidth = op.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    } else if (op.kind === 'text') {
      drawText(ctx, op);
    } else if (op.kind === 'image') {
      ctx.drawImage(logo, op.x, op.y, op.w, op.h);
    } else if (op.kind === 'wave') {
      const [p0, p1, p2, p3, ...rest] = op.points;
      ctx.beginPath(); ctx.moveTo(...p0); ctx.bezierCurveTo(...p1, ...p2, ...p3);
      rest.forEach((p) => ctx.lineTo(...p));
      ctx.closePath(); ctx.fillStyle = op.fill; ctx.fill();
    }
  }
  return canvas;
}

const canvasToJpeg = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the receipt image.'))), 'image/jpeg', 0.94);
});

// One-page PDF holding the receipt picture.
async function jpegToPdf(jpeg: Blob, width: number, height: number, title: string) {
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  const pageW = 842; // A4 landscape width in points
  const pageH = Math.round((pageW * height) / width);
  const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im1 Do Q`;
  const enc = new TextEncoder();
  const safeTitle = title.replace(/[^A-Za-z0-9 -]/g, '');
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: Uint8Array | string) => {
    const data = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    parts.push(data);
    length += data.length;
  };
  const object = (id: number, body: Array<Uint8Array | string>) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body.forEach(push);
    push('\nendobj\n');
  };

  push('%PDF-1.4\n');
  object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
  object(3, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>`]);
  object(4, [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream']);
  object(5, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
  object(6, [`<< /Title (${safeTitle}) /Producer (Ndovera Hosting) >>`]);
  const xrefAt = length;
  push(`xref\n0 7\n0000000000 65535 f \n${[1, 2, 3, 4, 5, 6].map((id) => `${String(offsets[id]).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

const saveBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
};

export async function saveReceipt(facts: ReceiptFacts, format: 'jpg' | 'pdf') {
  const canvas = await renderReceiptCanvas(facts);
  const jpeg = await canvasToJpeg(canvas);
  if (format === 'jpg') {
    saveBlob(jpeg, `${facts.receiptNumber}.jpg`);
    return;
  }
  saveBlob(await jpegToPdf(jpeg, canvas.width, canvas.height, `Receipt ${facts.receiptNumber}`), `${facts.receiptNumber}.pdf`);
}
