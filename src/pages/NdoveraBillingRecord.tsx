import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';

// Ndovera Hosting's page for recording academy subscription payments received
// outside the site (bank transfer, cash). Not linked anywhere; it works only
// with Ndovera Hosting's record token.

const TOKEN_KEY = 'ndovera_billing_record_token';
const METHODS = ['Bank transfer', 'Cash', 'POS', 'Other'];

const naira = (amount: number, currency = 'NGN') =>
  currency === 'NGN' ? `₦${Math.round(Number(amount || 0)).toLocaleString()}` : `$${Number(amount || 0).toFixed(2)}`;

const lagosDate = (value?: string | null) => (value
  ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' })
  : '');

const todayInLagos = () => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);

const NdoveraBillingRecord: React.FC = () => {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '');
  const [state, setState] = useState<any>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ amount: '', currency: 'NGN' as 'NGN' | 'USD', method: METHODS[0], reference: '', paidAt: todayInLagos() });

  const load = useCallback(async (value: string) => {
    if (!value) return;
    setError('');
    try {
      setState(await api.getManualBillingState(value));
      sessionStorage.setItem(TOKEN_KEY, value);
    } catch (loadError) {
      setState(null);
      setError(loadError instanceof Error ? loadError.message : 'Could not load.');
    }
  }, []);

  useEffect(() => {
    void load(token);
    // load once on open with a saved token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await api.recordManualBillingPayment(token, {
        amount: Number(form.amount),
        currency: form.currency,
        method: form.method,
        reference: form.reference || undefined,
        paidAt: form.paidAt || undefined,
      });
      setMessage(`Recorded. Receipt ${result.receiptNumber}. Balance now ${naira(result.bill?.amountOwedCharge, result.bill?.chargeCurrency)}.`);
      setForm((current) => ({ ...current, amount: '', reference: '' }));
      await load(token);
      if (result.receiptNumber) await api.downloadSystemBillingReceipt(result.receiptNumber, token);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not record the payment.');
    } finally {
      setSaving(false);
    }
  };

  const bill = state?.bill;
  const input = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';

  return (
    <section className="mx-auto max-w-xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-bold text-slate-950">Record a Kambi Academy payment</h1>

      {!state && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <input type="password" className={input} placeholder="Record token" value={token} onChange={(event) => setToken(event.target.value)} />
          <button type="button" onClick={() => { void load(token); }} className="rounded-full bg-slate-900 px-5 py-2 text-sm font-semibold text-white">Open</button>
        </div>
      )}

      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {message && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</p>}

      {bill && (
        <>
          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm">
            <div><p className="text-slate-500">Owed now</p><p className="text-xl font-bold text-slate-950">{naira(bill.amountOwedCharge, bill.chargeCurrency)}</p></div>
            <div><p className="text-slate-500">Paid through</p><p className="text-xl font-bold text-slate-950">{lagosDate(bill.paidThrough)}</p></div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex gap-2">
              <input type="number" min="0" step="0.01" className={input} placeholder="Amount" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
              <select className="rounded-xl border border-slate-300 bg-white px-3 text-sm" value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value as 'NGN' | 'USD' })}>
                <option value="NGN">NGN</option>
                <option value="USD">USD</option>
              </select>
            </div>
            <select className={input} value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>
              {METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
            </select>
            <input className={input} placeholder="Reference (optional)" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
            <input type="date" className={input} value={form.paidAt} onChange={(event) => setForm({ ...form, paidAt: event.target.value })} />
            <button
              type="button"
              disabled={saving || !(Number(form.amount) > 0)}
              onClick={() => { void save(); }}
              className="w-full rounded-full bg-indigo-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Recording…' : 'Record payment and issue receipt'}
            </button>
          </div>

          <div className="space-y-2">
            {(state.payments || []).map((payment: any) => (
              <div key={payment.receiptNumber || payment.paidAt} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                <span>{naira(payment.amount, payment.currency)} · {payment.method || 'Online'} · {lagosDate(payment.paidAt)}</span>
                {payment.receiptNumber && (
                  <button type="button" className="text-xs font-semibold text-indigo-700" onClick={() => { void api.downloadSystemBillingReceipt(payment.receiptNumber, token); }}>
                    Receipt
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
};

export default NdoveraBillingRecord;
