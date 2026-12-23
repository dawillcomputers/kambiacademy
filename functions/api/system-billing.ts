// Super admin hosting bill, paid to Ndovera Hosting through Flutterwave.
//
// GET  /api/system-billing                         -> bill state + payment history
// POST /api/system-billing { action: 'checkout', plan }  plan: monthly | quarterly | yearly | balance
// POST /api/system-billing { action: 'verify', transactionRef, flutterwaveTransactionId? }
//
// Only super admins can use it. It stays reachable while the dashboard is
// locked, so the bill can always be paid.

import { getAuthUser } from '../_shared/auth';
import { getBillingCurrencyConfig, toChargeAmount } from '../_shared/billingConfig';
import {
  BILLING_PAYEE_NAME,
  addMonths,
  countOwedMonths,
  getHostingFlutterwaveSecret,
  getPlanTerms,
  getSystemBillState,
  getSystemPaidThrough,
  type SystemBillingEnv,
  type SystemBillingPlan,
} from '../_shared/systemBilling';

type Env = SystemBillingEnv;

const PRODUCTION_SITE_ORIGIN = 'https://kambiacademy.com';
const GATEWAY = 'flutterwave_ndovera_hosting';
const PLANS: SystemBillingPlan[] = ['monthly', 'quarterly', 'yearly', 'balance'];

const isSuccessfulStatus = (status?: string | null) => ['success', 'successful', 'completed'].includes(String(status || '').toLowerCase());

function resolveOrigin(request: Request) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return (request.headers.get('origin') || url.origin).replace(/\/$/, '');
  }
  return PRODUCTION_SITE_ORIGIN;
}

async function audit(db: D1Database, userId: number, action: string, description: string) {
  try {
    await db.prepare(`INSERT INTO audit_logs (user_id, action, description, timestamp) VALUES (?, ?, ?, datetime('now'))`)
      .bind(userId, action, description).run();
  } catch (error) {
    console.error('system billing audit failed', error);
  }
}

async function requireSuperAdmin(request: Request, env: Env) {
  const user = await getAuthUser(request, env.DB);
  if (!user) return { error: Response.json({ error: 'Not authenticated' }, { status: 401 }) };
  if (user.role !== 'super_admin') return { error: Response.json({ error: 'Only the super admin can view or pay the hosting bill.' }, { status: 403 }) };
  return { user };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const { user, error } = await requireSuperAdmin(request, env);
  if (error) return error;

  const bill = await getSystemBillState(env.DB);
  let payments: unknown[] = [];
  try {
    const result = await env.DB.prepare(
      `SELECT invoice_number AS invoiceNumber, amount_usd AS amountUsd, months, period_start AS periodStart,
              period_end AS periodEnd, charged_currency AS chargedCurrency, charged_amount AS chargedAmount,
              status, created_at AS createdAt, paid_at AS paidAt
       FROM system_billing_invoices
       WHERE status = 'paid' OR created_by_user_id = ?
       ORDER BY created_at DESC
       LIMIT 24`,
    ).bind(user!.id).all();
    payments = result.results || [];
  } catch {
    payments = [];
  }

  return Response.json({
    bill,
    payments,
    gatewayReady: Boolean(getHostingFlutterwaveSecret(env)),
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const { user, error } = await requireSuperAdmin(request, env);
  if (error) return error;

  const body = await request.json<any>().catch(() => null);
  if (!body) return Response.json({ error: 'Invalid request body' }, { status: 400 });

  const secret = getHostingFlutterwaveSecret(env);
  if (!secret) {
    return Response.json({ error: 'Online payment will be restored soon. Contact your developer for assistance or for other ways to pay.', code: 'payment_unavailable' }, { status: 503 });
  }

  if (body.action === 'checkout') {
    const plan = body.plan as SystemBillingPlan;
    if (!PLANS.includes(plan)) {
      return Response.json({ error: 'Choose monthly, quarterly, yearly or the full balance.' }, { status: 400 });
    }

    const currencyConfig = await getBillingCurrencyConfig(env.DB);
    const paidThrough = await getSystemPaidThrough(env.DB);
    const owedMonths = countOwedMonths(paidThrough, new Date());
    const terms = getPlanTerms(plan, owedMonths);
    const chargeAmount = toChargeAmount(terms.priceUsd, currencyConfig);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const invoiceNumber = `NH-KA-${now.slice(0, 7).replace('-', '')}-${id.slice(0, 8).toUpperCase()}`;
    const transactionRef = `ndovera-hosting-kambi-${id}`;
    const periodStart = paidThrough.toISOString();
    const periodEnd = addMonths(paidThrough, terms.months).toISOString();

    const response = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tx_ref: transactionRef,
        amount: chargeAmount,
        currency: currencyConfig.currency,
        payment_options: 'card,ussd,banktransfer',
        redirect_url: `${resolveOrigin(request)}/payment-callback?${new URLSearchParams({ type: 'system_billing', tx_ref: transactionRef }).toString()}`,
        customer: { email: user!.email, name: user!.name },
        customizations: {
          title: BILLING_PAYEE_NAME,
          description: `Kambi Academy hosting: ${terms.months} month${terms.months === 1 ? '' : 's'} (${invoiceNumber})`,
        },
        meta: { site: 'kambiacademy.com', invoice: invoiceNumber, months: terms.months },
      }),
    });
    const data = await response.json().catch(() => null) as any;
    const paymentUrl = data?.data?.link;
    if (!response.ok || !paymentUrl) {
      return Response.json({ error: data?.message || 'Could not start the Ndovera Hosting payment.' }, { status: 503 });
    }

    await env.DB.prepare(
      `INSERT INTO system_billing_invoices
         (id, invoice_number, billing_user_id, created_by_user_id, amount_usd, months, period_start, period_end,
          charged_currency, charged_amount, fx_rate, status, transaction_ref, payment_url, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, 'pending', ?,?,?)`,
    ).bind(
      id, invoiceNumber, user!.id, user!.id, terms.priceUsd, terms.months, periodStart, periodEnd,
      currencyConfig.currency, chargeAmount, currencyConfig.currency === 'NGN' ? currencyConfig.rate : null,
      transactionRef, paymentUrl, now,
    ).run();

    await audit(env.DB, user!.id, 'system_billing_checkout_started',
      `${user!.email} started a ${terms.label.toLowerCase()} hosting payment (${terms.months} month${terms.months === 1 ? '' : 's'}, $${terms.priceUsd.toFixed(2)}) to ${BILLING_PAYEE_NAME}, invoice ${invoiceNumber}.`);

    return Response.json({ invoiceNumber, transactionRef, payment_url: paymentUrl, months: terms.months, amountUsd: terms.priceUsd, chargeAmount, chargeCurrency: currencyConfig.currency }, { status: 201 });
  }

  if (body.action === 'verify') {
    const transactionRef = String(body.transactionRef || '');
    const transactionId = body.flutterwaveTransactionId ? String(body.flutterwaveTransactionId) : '';
    if (!transactionRef) return Response.json({ error: 'transactionRef is required' }, { status: 400 });

    const invoice = await env.DB.prepare(
      `SELECT id, invoice_number, months, amount_usd, charged_amount, charged_currency, status
       FROM system_billing_invoices WHERE transaction_ref = ?`,
    ).bind(transactionRef).first<{ id: string; invoice_number: string; months: number; amount_usd: number; charged_amount: number; charged_currency: string; status: string }>();
    if (!invoice) return Response.json({ error: 'Payment not found' }, { status: 404 });

    if (invoice.status === 'paid') {
      return Response.json({ status: 'success', message: 'This hosting payment was already confirmed.', bill: await getSystemBillState(env.DB) });
    }

    const verifyUrl = transactionId
      ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`
      : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(transactionRef)}`;
    const verifyResponse = await fetch(verifyUrl, { headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' } });
    const payload = await verifyResponse.json().catch(() => null) as any;
    const transaction = Array.isArray(payload?.data) ? payload.data[0] : payload?.data;
    const verified = verifyResponse.ok
      && payload?.status === 'success'
      && isSuccessfulStatus(transaction?.status)
      && transaction?.tx_ref === transactionRef
      && String(transaction?.currency || '').toUpperCase() === String(invoice.charged_currency || '').toUpperCase()
      && Number(transaction?.amount ?? 0) + 0.01 >= Number(invoice.charged_amount);

    if (!verified) {
      if (verifyResponse.ok && transaction && !isSuccessfulStatus(transaction?.status) && String(transaction?.status || '').toLowerCase() !== 'pending') {
        await env.DB.prepare(`UPDATE system_billing_invoices SET status = 'failed' WHERE id = ? AND status = 'pending'`).bind(invoice.id).run();
      }
      return Response.json({ status: 'failed', message: 'The payment could not be confirmed with Flutterwave yet.' });
    }

    // The months paid for start from wherever coverage stands now, so two
    // payments never cover the same months.
    const paidThrough = await getSystemPaidThrough(env.DB);
    const periodStart = paidThrough.toISOString();
    const periodEnd = addMonths(paidThrough, invoice.months).toISOString();
    const paidAt = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE system_billing_invoices
       SET status = 'paid', paid_at = ?, period_start = ?, period_end = ?, gateway_transaction_id = ?
       WHERE id = ? AND status <> 'paid'`,
    ).bind(paidAt, periodStart, periodEnd, transaction?.id ? String(transaction.id) : transactionId || null, invoice.id).run();

    await audit(env.DB, user!.id, 'system_billing_paid',
      `${user!.email} paid hosting invoice ${invoice.invoice_number} to ${BILLING_PAYEE_NAME}: ${invoice.months} month${invoice.months === 1 ? '' : 's'}, now paid through ${periodEnd}.`);

    return Response.json({
      status: 'success',
      message: `Payment confirmed. Hosting is paid through ${new Date(periodEnd).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })}.`,
      bill: await getSystemBillState(env.DB),
    });
  }

  return Response.json({ error: 'Unknown action' }, { status: 400 });
};
