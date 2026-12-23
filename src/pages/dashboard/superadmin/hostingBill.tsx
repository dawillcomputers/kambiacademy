import React, { useState } from 'react';
import { api } from '../../../../lib/api';

// Shared pieces for the super admin hosting bill: formatting, the Pay action,
// and the notice shown when online payment can't be taken right now.

export type HostingPlan = 'monthly' | 'quarterly' | 'yearly' | 'balance';

export const PAYMENT_UNAVAILABLE_TITLE = 'Payment will be restored soon';
export const PAYMENT_UNAVAILABLE_MESSAGE = 'Online payment will be restored soon. Contact your developer for assistance or for other ways to pay.';

export const formatCharge = (amount: number, currency: string) => {
  if (currency === 'NGN') return `₦${Math.round(Number(amount || 0)).toLocaleString()}`;
  return `$${Number(amount || 0).toFixed(2)}`;
};

export const formatLagosDate = (value?: string | null) => {
  if (!value) return 'Not set';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
};

// Opens the Flutterwave checkout. Any failure (no payment key yet, gateway
// down) shows the "payment will be restored soon" notice instead.
export function usePayHosting() {
  const [paying, setPaying] = useState<HostingPlan | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);

  const pay = async (plan: HostingPlan) => {
    setPaying(plan);
    try {
      const response = await api.startSystemBillingCheckout(plan);
      if (!response?.payment_url) throw new Error('No payment page');
      window.location.href = response.payment_url;
    } catch {
      setNoticeOpen(true);
      setPaying(null);
    }
  };

  return { pay, paying, noticeOpen, closeNotice: () => setNoticeOpen(false) };
}

export const PaymentUnavailableNotice: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 px-6" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-[28px] border border-white/10 bg-[#111B2E] px-7 py-8 text-center shadow-2xl shadow-black/50">
        <div className="text-4xl">🛠️</div>
        <h2 className="mt-3 text-xl font-bold text-[#EAF0FF]">{PAYMENT_UNAVAILABLE_TITLE}</h2>
        <p className="mt-3 text-sm leading-7 text-[#A9B4CC]">{PAYMENT_UNAVAILABLE_MESSAGE}</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-full border border-white/15 bg-white/10 px-5 py-3 text-sm font-semibold text-[#EAF0FF] transition hover:bg-white/15"
        >
          OK
        </button>
      </div>
    </div>
  );
};

// Full-screen reminder shown once each time a super admin signs in while the
// bill has a balance. They can close it and keep working until the lock date.
export const OverdueBillPopup: React.FC<{ billing: any; onClose: () => void }> = ({ billing, onClose }) => {
  const bill = billing?.bill;
  const { pay, paying, noticeOpen, closeNotice } = usePayHosting();
  if (!bill) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0B1220]/95 px-6 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-[32px] border border-rose-400/25 bg-[#111B2E] px-8 py-10 text-center shadow-2xl shadow-black/50">
        <div className="text-5xl">⚠️</div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.28em] text-rose-200">Academy subscription overdue</p>
        <h1 className="mt-3 text-4xl font-bold text-[#EAF0FF]">{formatCharge(bill.amountOwedCharge, bill.chargeCurrency)}</h1>
        <p className="mt-2 text-sm text-[#A9B4CC]">
          ${Number(bill.amountOwedUsd).toFixed(2)} owed for {bill.owedMonths} month{bill.owedMonths === 1 ? '' : 's'}, unpaid since {formatLagosDate(bill.paidThrough)}
          {Number(bill.creditUsd || 0) > 0 ? `, after ${formatCharge(bill.creditCharge, bill.chargeCurrency)} already paid towards it` : ''}.
        </p>
        <p className="mt-4 text-sm leading-7 text-[#A9B4CC]">
          The bill keeps growing each month. If it is still unpaid on {formatLagosDate(bill.lockAt)}, this dashboard will be locked completely until it is paid.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => { void pay('balance'); }}
            disabled={Boolean(paying)}
            className="flex-1 rounded-full bg-indigo-500 px-6 py-3.5 text-base font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {paying ? 'Opening payment…' : 'Pay now'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-full border border-white/15 bg-white/5 px-6 py-3.5 text-base font-semibold text-[#EAF0FF] transition hover:bg-white/10"
          >
            Close
          </button>
        </div>
      </div>
      <PaymentUnavailableNotice open={noticeOpen} onClose={closeNotice} />
    </div>
  );
};

// One reminder per sign-in: remembered for the current login token only.
export const overduePopupKey = () => `kambi_overdue_popup_seen:${(localStorage.getItem('auth_token') || '').slice(-12)}`;
