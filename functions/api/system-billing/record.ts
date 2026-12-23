// POST /api/system-billing/record  (header X-Billing-Record-Token)
// Body: { amount, currency: 'NGN' | 'USD', method, reference?, paidAt? (YYYY-MM-DD) }
// Records a payment Ndovera Hosting received outside the site, takes it off the
// academy subscription balance and issues its receipt.
// GET /api/system-billing/record -> current bill and recent payments, for the record page.

import { getPrimarySuperAdminUser } from '../../_shared/auth';
import { hasValidRecordToken, type RecordTokenEnv } from '../../_shared/billingRecordToken';
import { getSystemBillState, recordManualPayment } from '../../_shared/systemBilling';

interface Env extends RecordTokenEnv {
  DB: D1Database;
}

const denied = () => Response.json({ error: 'The record token is missing or wrong.' }, { status: 403 });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!hasValidRecordToken(request, env)) return denied();
  const payments = await env.DB.prepare(
    `SELECT receipt_number AS receiptNumber, charged_currency AS currency, charged_amount AS amount,
            payment_method AS method, paid_at AS paidAt
     FROM system_billing_invoices WHERE status = 'paid' ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 20`,
  ).all().catch(() => ({ results: [] as unknown[] }));
  return Response.json({ bill: await getSystemBillState(env.DB), payments: payments.results || [] });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!hasValidRecordToken(request, env)) return denied();

  const body = await request.json<any>().catch(() => null);
  const amount = Number(body?.amount);
  const currency = body?.currency === 'USD' ? 'USD' : 'NGN';
  const method = String(body?.method || '').trim().slice(0, 60);
  const reference = String(body?.reference || '').trim().slice(0, 80) || null;
  const paidDate = String(body?.paidAt || '').trim();

  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    return Response.json({ error: 'Enter the amount paid.' }, { status: 400 });
  }
  if (!method) return Response.json({ error: 'Enter how it was paid, for example Bank transfer.' }, { status: 400 });
  if (paidDate && !/^\d{4}-\d{2}-\d{2}$/.test(paidDate)) return Response.json({ error: 'Use a date like 2026-12-23.' }, { status: 400 });

  // A date alone is taken as midday in Lagos, so it shows as that day.
  const paidAt = paidDate ? new Date(`${paidDate}T12:00:00+01:00`).toISOString() : new Date().toISOString();
  const owner = await getPrimarySuperAdminUser(env.DB);

  const row = await recordManualPayment(env.DB, {
    amount: Math.round(amount * 100) / 100,
    currency,
    method,
    reference,
    paidAt,
    billingUserId: owner?.id ?? 0,
  });

  try {
    await env.DB.prepare(`INSERT INTO audit_logs (user_id, action, description, timestamp) VALUES (0, 'system_billing_manual_payment', ?, datetime('now'))`)
      .bind(`Ndovera Hosting recorded a ${method} payment of ${currency} ${amount} (receipt ${row?.receipt_number}).`).run();
  } catch {
    // the payment is recorded even if the log line fails
  }

  return Response.json({ receiptNumber: row?.receipt_number, payment: row, bill: await getSystemBillState(env.DB) }, { status: 201 });
};
