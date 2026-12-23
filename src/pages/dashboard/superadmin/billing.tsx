import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../lib/api';

type Plan = 'monthly' | 'quarterly' | 'yearly' | 'balance';

const formatDate = (value?: string | null) => {
  if (!value) return 'Not set';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
};

export const formatCharge = (amount: number, currency: string) => {
  if (currency === 'NGN') return `₦${Math.round(amount).toLocaleString()}`;
  return `$${Number(amount || 0).toFixed(2)}`;
};

// Starts a Flutterwave checkout for the hosting bill and sends the browser there.
export async function startHostingPayment(plan: Plan) {
  const response = await api.startSystemBillingCheckout(plan);
  if (!response?.payment_url) {
    throw new Error('Ndovera Hosting did not return a payment page.');
  }
  window.location.href = response.payment_url;
}

const SuperAdminBilling: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<Plan | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api.getSystemBilling());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the hosting bill.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pay = async (plan: Plan) => {
    setPaying(plan);
    setError('');
    try {
      await startHostingPayment(plan);
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : 'Could not start the payment.');
      setPaying(null);
    }
  };

  const bill = data?.bill;
  const payments: any[] = data?.payments || [];
  const owing = Number(bill?.owedMonths || 0) > 0;

  return (
    <div className="space-y-8 p-6 lg:p-8">
      <section className="rounded-[32px] border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(99,102,241,0.24),transparent_28%),linear-gradient(135deg,#111b2e,#0b1220_60%,#111827)] px-6 py-8 shadow-2xl shadow-black/30">
        <p className="text-xs font-semibold uppercase tracking-[0.32em] text-[#A9B4CC]">Hosting bill · {bill?.payee || 'Ndovera Hosting'}</p>
        <h1 className="mt-3 text-4xl font-bold text-[#EAF0FF]">
          {loading ? 'Loading…' : owing ? `${formatCharge(bill.amountOwedCharge, bill.chargeCurrency)} owed` : 'Paid up'}
        </h1>
        {bill && (
          <p className="mt-3 max-w-3xl text-sm leading-7 text-[#A9B4CC]">
            {owing
              ? `${bill.owedMonths} month${bill.owedMonths === 1 ? '' : 's'} at $${Number(bill.monthlyRateUsd).toFixed(2)} a month since ${formatDate(bill.paidThrough)}. The bill grows by one month on ${formatDate(bill.nextIncreaseAt)}.`
              : `Hosting is paid through ${formatDate(bill.paidThrough)}.`}
          </p>
        )}
        {bill && (
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#A9B4CC]">Paid through</p>
              <p className="mt-2 text-lg font-bold text-[#EAF0FF]">{formatDate(bill.paidThrough)}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#A9B4CC]">Owed so far</p>
              <p className="mt-2 text-lg font-bold text-[#EAF0FF]">${Number(bill.amountOwedUsd).toFixed(2)}</p>
            </div>
            <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-100">Dashboard locks if unpaid</p>
              <p className="mt-2 text-lg font-bold text-rose-50">{formatDate(bill.lockAt)}</p>
            </div>
          </div>
        )}
      </section>

      {error && <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-200">{error}</div>}
      {data && !data.gatewayReady && (
        <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-100">
          Online payment to Ndovera Hosting is not switched on yet. Please contact Ndovera Hosting.
        </div>
      )}

      {bill && (
        <section className="rounded-[28px] border border-white/10 bg-[#111B2E] px-6 py-6 shadow-lg">
          <h2 className="text-xl font-bold text-[#EAF0FF]">Pay {bill.payee}</h2>
          <p className="mt-1 text-sm text-[#A9B4CC]">Each payment adds months from the date you're paid through.</p>
          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {(bill.options || []).map((option: any) => (
              <div key={option.plan} className={`flex flex-col rounded-2xl border px-5 py-5 ${option.plan === 'balance' ? 'border-indigo-400/40 bg-indigo-500/10' : 'border-white/10 bg-[#16233A]'}`}>
                <p className="text-sm font-semibold text-[#EAF0FF]">{option.label}</p>
                <p className="mt-2 text-2xl font-bold text-[#EAF0FF]">{formatCharge(option.chargeAmount, option.chargeCurrency)}</p>
                <p className="mt-1 text-xs text-[#A9B4CC]">
                  {option.months} month{option.months === 1 ? '' : 's'} · ${Number(option.priceUsd).toFixed(2)}
                </p>
                <p className="mt-3 text-xs leading-5 text-[#A9B4CC]">
                  Paid through {formatDate(option.paidThroughAfter)}{owing && !option.coversBalance ? ' (some of the balance stays owed)' : ''}
                </p>
                <button
                  type="button"
                  disabled={Boolean(paying) || !data.gatewayReady}
                  onClick={() => { void pay(option.plan); }}
                  className="mt-4 rounded-full bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {paying === option.plan ? 'Opening payment…' : 'Pay now'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-[28px] border border-white/10 bg-[#111B2E] px-6 py-6 shadow-lg">
        <h2 className="text-xl font-bold text-[#EAF0FF]">Payments</h2>
        {payments.length === 0 ? (
          <p className="mt-3 text-sm text-[#A9B4CC]">No hosting payments yet.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {payments.map((payment) => (
              <div key={payment.invoiceNumber} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#16233A] px-4 py-3 text-sm">
                <div>
                  <p className="font-semibold text-[#EAF0FF]">{payment.invoiceNumber}</p>
                  <p className="text-xs text-[#A9B4CC]">
                    {payment.months} month{payment.months === 1 ? '' : 's'} · {formatDate(payment.periodStart)} to {formatDate(payment.periodEnd)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-[#EAF0FF]">{formatCharge(payment.chargedAmount, payment.chargedCurrency)}</p>
                  <p className="text-xs capitalize text-[#A9B4CC]">{payment.status}{payment.paidAt ? ` · ${formatDate(payment.paidAt)}` : ''}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default SuperAdminBilling;
