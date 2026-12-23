// GET /api/system-billing/receipt?number=NHR-...  -> the PDF receipt for a payment.
// Open to the super admin, and to Ndovera Hosting with its record token.

import { getAuthUser } from '../../_shared/auth';
import { hasValidRecordToken, type RecordTokenEnv } from '../../_shared/billingRecordToken';
import { buildReceiptPdf } from '../../_shared/receiptPdf';
import { describeReceipt, getInvoiceByReceipt } from '../../_shared/systemBilling';

interface Env extends RecordTokenEnv {
  DB: D1Database;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const allowed = hasValidRecordToken(request, env) || (await getAuthUser(request, env.DB))?.role === 'super_admin';
  if (!allowed) return Response.json({ error: 'Not allowed' }, { status: 403 });

  const number = new URL(request.url).searchParams.get('number') || '';
  if (!/^[A-Z0-9-]{6,40}$/.test(number)) return Response.json({ error: 'Receipt number is missing' }, { status: 400 });

  const row = await getInvoiceByReceipt(env.DB, number);
  if (!row || row.status !== 'paid') return Response.json({ error: 'Receipt not found' }, { status: 404 });

  const pdf = buildReceiptPdf(describeReceipt(row));
  const body = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${number}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
};
