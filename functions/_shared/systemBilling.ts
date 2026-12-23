// Super admin hosting bill, paid to Ndovera Hosting.
//
// There is one bill for the whole site. It starts from the date the last
// payment covered ("paid through") and grows by one month at a time until it is
// paid. It never locks the dashboard before the lock deadline. From the lock
// deadline on, any unpaid balance locks the super admin dashboard completely
// until it is paid.
//
// Storage, live-class and other add-on subscriptions no longer exist.

import { getBillingCurrencyConfig, toChargeAmount, type BillingCurrencyConfig } from './billingConfig';

export const BILLING_PAYEE_NAME = 'Ndovera Hosting';

// Billing began on May 1, 2026. Nothing before that date is ever owed.
export const SYSTEM_BILLING_START = '2026-05-01T00:00:00.000Z';

// 31 December 2027, end of day in Lagos (UTC+1). The dashboard locks from this
// moment if anything is still owed.
export const SYSTEM_BILLING_LOCK_AT = '2027-12-31T23:00:00.000Z';

export const MONTHLY_RATE_USD = 9;

export type SystemBillingPlan = 'monthly' | 'quarterly' | 'yearly' | 'balance';

export const SYSTEM_BILLING_PLANS: Record<Exclude<SystemBillingPlan, 'balance'>, { months: number; priceUsd: number; label: string }> = {
  monthly: { months: 1, priceUsd: 9, label: 'Monthly' },
  quarterly: { months: 3, priceUsd: 27, label: 'Quarterly' },
  yearly: { months: 12, priceUsd: 100, label: 'Yearly' },
};

export interface SystemBillingEnv {
  DB: D1Database;
  // Ndovera Hosting's Flutterwave secret key (the same key Ndovera uses).
  NDOVERA_HOSTING_FLUTTERWAVE_SECRET_KEY?: string;
}

export function getHostingFlutterwaveSecret(env: SystemBillingEnv) {
  return env.NDOVERA_HOSTING_FLUTTERWAVE_SECRET_KEY || '';
}

export function addMonths(iso: string | Date, months: number) {
  const date = new Date(iso);
  const day = date.getUTCDate();
  const result = new Date(date);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

// Number of monthly periods that have started between paidThrough and now.
export function countOwedMonths(paidThrough: Date, now: Date) {
  if (now.getTime() < paidThrough.getTime()) return 0;
  let months = 0;
  let cursor = new Date(paidThrough);
  while (cursor.getTime() <= now.getTime() && months < 600) {
    months += 1;
    cursor = addMonths(paidThrough, months);
  }
  return months;
}

const maxIso = (values: Array<string | null | undefined>) => {
  let best = 0;
  for (const value of values) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isFinite(time) && time > best) best = time;
  }
  return best;
};

async function safeFirst<T>(db: D1Database, query: string, binds: unknown[] = []): Promise<T | null> {
  try {
    return (await db.prepare(query).bind(...binds).first<T>()) ?? null;
  } catch {
    return null;
  }
}

// Money paid that doesn't make up a whole month (for example a part payment
// made directly to Ndovera Hosting) is kept as a credit in US dollars and taken
// off the balance.
export const CREDIT_SETTING_KEY = 'system_billing_credit_usd';

export async function getSystemCreditUsd(db: D1Database): Promise<number> {
  const row = await safeFirst<{ value: string }>(db, "SELECT value FROM platform_settings WHERE key = ?", [CREDIT_SETTING_KEY]);
  const value = Number(row?.value ?? 0);
  return Number.isFinite(value) && value > 0 ? roundExact(value) : 0;
}

// Dollar amounts are kept to 6 decimals so a naira part payment converts back to
// the exact naira figure; screens round them for display.
const roundExact = (value: number) => Math.round(value * 1e6) / 1e6;

// The date up to which the site's hosting is paid for.
export async function getSystemPaidThrough(db: D1Database): Promise<Date> {
  const [setting, subscription, invoice] = await Promise.all([
    safeFirst<{ value: string }>(db, "SELECT value FROM platform_settings WHERE key = 'system_billing_cleared_through'"),
    safeFirst<{ endDate: string }>(
      db,
      `SELECT MAX(s.endDate) AS endDate
       FROM subscriptions s
       JOIN users u ON CAST(u.id AS REAL) = CAST(s.userId AS REAL)
       WHERE u.role = 'super_admin'
         AND EXISTS (
           SELECT 1 FROM subscription_payments p
           WHERE p.subscriptionId = s.id AND p.status = 'success'
         )`,
    ),
    safeFirst<{ endDate: string }>(db, "SELECT MAX(period_end) AS endDate FROM system_billing_invoices WHERE status = 'paid'"),
  ]);

  return new Date(maxIso([SYSTEM_BILLING_START, setting?.value, subscription?.endDate, invoice?.endDate]));
}

export interface SystemBillingOption {
  plan: SystemBillingPlan;
  label: string;
  months: number;
  priceUsd: number;
  chargeAmount: number;
  chargeCurrency: string;
  coversBalance: boolean;
  paidThroughAfter: string;
}

export interface SystemBillState {
  payee: string;
  monthlyRateUsd: number;
  billingStart: string;
  paidThrough: string;
  owedMonths: number;
  owedSince: string | null;
  amountOwedUsd: number;
  amountOwedCharge: number;
  creditUsd: number;
  creditCharge: number;
  chargeCurrency: string;
  nextIncreaseAt: string;
  lockAt: string;
  isLocked: boolean;
  options: SystemBillingOption[];
}

// creditUsedUsd is the part of the credit a checkout uses up. Only the full
// balance uses the credit; the fixed plans keep it for later.
export function getPlanTerms(plan: SystemBillingPlan, owedMonths: number, creditUsd = 0) {
  if (plan === 'balance') {
    const months = Math.max(1, owedMonths);
    const fullUsd = months * MONTHLY_RATE_USD;
    const creditUsedUsd = Math.min(creditUsd, fullUsd);
    return { months, priceUsd: roundExact(fullUsd - creditUsedUsd), creditUsedUsd, label: 'Full balance' };
  }
  return { ...SYSTEM_BILLING_PLANS[plan], creditUsedUsd: 0 };
}

export async function getSystemBillState(db: D1Database, now = new Date(), currencyConfig?: BillingCurrencyConfig): Promise<SystemBillState> {
  const config = currencyConfig ?? (await getBillingCurrencyConfig(db));
  const [paidThrough, creditUsd] = await Promise.all([getSystemPaidThrough(db), getSystemCreditUsd(db)]);
  const owedMonths = countOwedMonths(paidThrough, now);
  const amountOwedUsd = roundExact(Math.max(0, owedMonths * MONTHLY_RATE_USD - creditUsd));
  const lockAt = new Date(SYSTEM_BILLING_LOCK_AT);
  const isLocked = now.getTime() >= lockAt.getTime() && amountOwedUsd > 0;

  const planKeys: SystemBillingPlan[] = amountOwedUsd > 0
    ? ['balance', 'monthly', 'quarterly', 'yearly']
    : ['monthly', 'quarterly', 'yearly'];

  const options = planKeys.map((plan) => {
    const terms = getPlanTerms(plan, owedMonths, creditUsd);
    return {
      plan,
      label: terms.label,
      months: terms.months,
      priceUsd: terms.priceUsd,
      chargeAmount: toChargeAmount(terms.priceUsd, config),
      chargeCurrency: config.currency,
      coversBalance: terms.months >= owedMonths,
      paidThroughAfter: addMonths(paidThrough, terms.months).toISOString(),
    };
  });

  return {
    payee: BILLING_PAYEE_NAME,
    monthlyRateUsd: MONTHLY_RATE_USD,
    billingStart: SYSTEM_BILLING_START,
    paidThrough: paidThrough.toISOString(),
    owedMonths,
    owedSince: owedMonths > 0 ? paidThrough.toISOString() : null,
    amountOwedUsd,
    amountOwedCharge: toChargeAmount(amountOwedUsd, config),
    creditUsd,
    creditCharge: toChargeAmount(creditUsd, config),
    chargeCurrency: config.currency,
    nextIncreaseAt: addMonths(paidThrough, owedMonths).toISOString(),
    lockAt: lockAt.toISOString(),
    isLocked,
    options,
  };
}

// ---------------------------------------------------------------------------
// Payments and receipts
// ---------------------------------------------------------------------------

export const SITE_NAME = 'Kambi Academy';
export const SITE_DOMAIN = 'kambiacademy.com';

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  months: number;
  amount_usd: number;
  period_start: string;
  period_end: string;
  charged_currency: string;
  charged_amount: number;
  fx_rate: number | null;
  status: string;
  transaction_ref: string;
  gateway_transaction_id: string | null;
  created_at: string;
  paid_at: string | null;
  credit_used_usd: number | null;
  credit_added_usd: number | null;
  payment_method: string | null;
  payment_reference: string | null;
  receipt_number: string | null;
  balance_after_usd: number | null;
  paid_through_after: string | null;
}

export async function getInvoiceByReceipt(db: D1Database, receiptNumber: string) {
  return db.prepare('SELECT * FROM system_billing_invoices WHERE receipt_number = ?').bind(receiptNumber).first<InvoiceRow>();
}

const newInvoiceNumber = (id: string, at = new Date()) => `NH-KA-${at.toISOString().slice(0, 7).replace('-', '')}-${id.slice(0, 8).toUpperCase()}`;
const newReceiptNumber = (id: string, at = new Date()) => `NHR-${at.toISOString().slice(0, 10).replace(/-/g, '')}-${id.slice(0, 6).toUpperCase()}`;

async function setCredit(db: D1Database, value: number) {
  await db.prepare(
    "INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).bind(CREDIT_SETTING_KEY, String(Math.max(0, roundExact(value)))).run();
}

// Gives a confirmed payment its receipt number and records what was still owed
// right after it. Called once for every payment, online or recorded by hand.
export async function stampReceipt(db: D1Database, invoiceId: string) {
  const bill = await getSystemBillState(db);
  const now = new Date();
  await db.prepare(
    `UPDATE system_billing_invoices
     SET receipt_number = COALESCE(receipt_number, ?), balance_after_usd = ?, paid_through_after = ?,
         credit_added_usd = ?
     WHERE id = ?`,
  ).bind(newReceiptNumber(invoiceId, now), bill.amountOwedUsd, bill.paidThrough, bill.creditUsd, invoiceId).run();
  return db.prepare('SELECT * FROM system_billing_invoices WHERE id = ?').bind(invoiceId).first<InvoiceRow>();
}

// Confirms an online checkout: the months paid start from wherever coverage
// stands now, any credit the checkout used is taken off, and a receipt is made.
export async function confirmOnlinePayment(db: D1Database, invoice: InvoiceRow, gatewayTransactionId: string | null) {
  const paidThrough = await getSystemPaidThrough(db);
  const periodStart = paidThrough.toISOString();
  const periodEnd = addMonths(paidThrough, invoice.months).toISOString();
  const paidAt = new Date().toISOString();
  const result = await db.prepare(
    `UPDATE system_billing_invoices
     SET status = 'paid', paid_at = ?, period_start = ?, period_end = ?, gateway_transaction_id = ?,
         payment_method = COALESCE(payment_method, 'Flutterwave (online)'), payment_reference = COALESCE(payment_reference, ?)
     WHERE id = ? AND status <> 'paid'`,
  ).bind(paidAt, periodStart, periodEnd, gatewayTransactionId, gatewayTransactionId, invoice.id).run();

  if ((result.meta?.changes ?? 0) > 0) {
    const creditUsed = Number(invoice.credit_used_usd || 0);
    if (creditUsed > 0) {
      await setCredit(db, (await getSystemCreditUsd(db)) - creditUsed);
    }
  }

  return stampReceipt(db, invoice.id);
}

export interface ManualPaymentInput {
  amount: number;
  currency: 'NGN' | 'USD';
  method: string;
  reference?: string | null;
  paidAt: string; // ISO
  billingUserId: number;
}

// Records a payment made outside the site (bank transfer, cash and so on).
// Kambi Academy has no screen for this: Ndovera Hosting records payments from
// its own system once it is connected.
// Whole months it pays for move the paid-through date on; anything short of a
// whole month is kept as credit and taken off the balance.
export async function recordManualPayment(db: D1Database, input: ManualPaymentInput) {
  const config = await getBillingCurrencyConfig(db);
  const rate = input.currency === 'NGN' ? config.rate : null;
  const amountUsd = roundExact(input.currency === 'NGN' ? input.amount / config.rate : input.amount);
  const [paidThrough, creditBefore] = await Promise.all([getSystemPaidThrough(db), getSystemCreditUsd(db)]);
  const total = creditBefore + amountUsd;
  const months = Math.floor(total / MONTHLY_RATE_USD + 1e-9);
  const creditAfter = roundExact(total - months * MONTHLY_RATE_USD);
  const id = crypto.randomUUID();
  const now = new Date();

  await db.prepare(
    `INSERT INTO system_billing_invoices
       (id, invoice_number, billing_user_id, created_by_user_id, amount_usd, months, period_start, period_end,
        charged_currency, charged_amount, fx_rate, status, transaction_ref, payment_url, created_at, paid_at,
        credit_used_usd, credit_added_usd, payment_method, payment_reference)
     VALUES (?,?,?,0,?,?,?,?,?,?,?, 'paid', ?, 'manual', ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, newInvoiceNumber(id, now), input.billingUserId, amountUsd, months,
    paidThrough.toISOString(), addMonths(paidThrough, months).toISOString(),
    input.currency, input.amount, rate, `manual-${id}`, now.toISOString(), input.paidAt,
    Math.min(creditBefore, months * MONTHLY_RATE_USD), creditAfter, input.method, input.reference || null,
  ).run();

  await setCredit(db, creditAfter);
  return stampReceipt(db, id);
}

const money = (amount: number, currency: string) => {
  const value = Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === 'NGN' ? `\u20A6${value}` : `$${value}`;
};

// "Aug 18 - Sep 18, 2026", or with both years when they differ.
const coverRange = (startIso: string, endIso: string) => {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const opts = { month: 'short', day: 'numeric', timeZone: 'Africa/Lagos' } as const;
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const from = start.toLocaleDateString('en-US', sameYear ? opts : { ...opts, year: 'numeric' });
  return `${from} \u2013 ${shortDate(endIso)}`;
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Africa/Lagos' });

// The facts printed on a receipt, all taken from the saved payment record.
// The receipt picture itself is drawn in the browser (JPG or PDF download).
export function describeReceipt(row: InvoiceRow) {
  const rate = Number(row.fx_rate || 0);
  const currency = row.charged_currency || 'USD';
  const toCharge = (usd: number) => (currency === 'NGN' && rate > 0 ? usd * rate : usd);
  const months = Number(row.months || 0);
  const credit = Number(row.credit_added_usd || 0);
  return {
    receiptNumber: row.receipt_number || row.invoice_number,
    payee: BILLING_PAYEE_NAME,
    customerName: SITE_NAME,
    website: SITE_DOMAIN,
    paymentDate: shortDate(row.paid_at || row.created_at),
    plan: 'Academy subscription',
    monthsPaid: months > 0 ? `${months} month${months === 1 ? '' : 's'}` : 'None (credit only)',
    covers: months > 0 ? coverRange(row.period_start, row.period_end) : 'Part payment held as credit',
    paidThrough: shortDate(row.paid_through_after || row.period_end),
    method: row.payment_method || 'Online',
    reference: row.payment_reference || null,
    totalPaid: money(row.charged_amount, currency),
    totalPaidUsd: currency === 'NGN' ? `about $${Number(row.amount_usd || 0).toFixed(2)} at \u20A6${rate.toLocaleString('en-US')} to $1` : null,
    balanceAfter: money(toCharge(Number(row.balance_after_usd || 0)), currency),
    creditAfter: credit > 0 ? money(toCharge(credit), currency) : null,
  };
}

export type ReceiptFacts = ReturnType<typeof describeReceipt>;
