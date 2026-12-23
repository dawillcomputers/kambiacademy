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
  chargeCurrency: string;
  nextIncreaseAt: string;
  lockAt: string;
  isLocked: boolean;
  options: SystemBillingOption[];
}

export function getPlanTerms(plan: SystemBillingPlan, owedMonths: number) {
  if (plan === 'balance') {
    const months = Math.max(1, owedMonths);
    return { months, priceUsd: months * MONTHLY_RATE_USD, label: 'Full balance' };
  }
  return SYSTEM_BILLING_PLANS[plan];
}

export async function getSystemBillState(db: D1Database, now = new Date(), currencyConfig?: BillingCurrencyConfig): Promise<SystemBillState> {
  const config = currencyConfig ?? (await getBillingCurrencyConfig(db));
  const paidThrough = await getSystemPaidThrough(db);
  const owedMonths = countOwedMonths(paidThrough, now);
  const amountOwedUsd = owedMonths * MONTHLY_RATE_USD;
  const lockAt = new Date(SYSTEM_BILLING_LOCK_AT);
  const isLocked = now.getTime() >= lockAt.getTime() && paidThrough.getTime() <= now.getTime();

  const planKeys: SystemBillingPlan[] = owedMonths > 0
    ? ['balance', 'monthly', 'quarterly', 'yearly']
    : ['monthly', 'quarterly', 'yearly'];

  const options = planKeys.map((plan) => {
    const terms = getPlanTerms(plan, owedMonths);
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
    chargeCurrency: config.currency,
    nextIncreaseAt: addMonths(paidThrough, owedMonths).toISOString(),
    lockAt: lockAt.toISOString(),
    isLocked,
    options,
  };
}
