// GET /api/system-billing/receipt?number=NHR-...  -> the facts for one payment
// receipt. The browser draws the receipt and saves it as JPG or PDF.
// Open to the super admin.

import { getAuthUser } from '../../_shared/auth';
import { describeReceipt, getInvoiceByReceipt } from '../../_shared/systemBilling';

interface Env {
  DB: D1Database;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (user?.role !== 'super_admin') return Response.json({ error: 'Not allowed' }, { status: 403 });

  const number = new URL(request.url).searchParams.get('number') || '';
  if (!/^[A-Z0-9-]{6,40}$/.test(number)) return Response.json({ error: 'Receipt number is missing' }, { status: 400 });

  const row = await getInvoiceByReceipt(env.DB, number);
  if (!row || row.status !== 'paid') return Response.json({ error: 'Receipt not found' }, { status: 404 });

  return Response.json({ receipt: describeReceipt(row) }, { headers: { 'Cache-Control': 'private, no-store' } });
};
