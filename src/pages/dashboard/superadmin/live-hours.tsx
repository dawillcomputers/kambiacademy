import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../lib/api';

// Live-class hours per teacher. This is a usage limit set by the super admin,
// not a paid add-on: extra hours given to a teacher cost nothing.

const formatHours = (value: number) => `${Math.round(Number(value || 0) * 10) / 10}h`;

const SuperAdminLiveHours: React.FC = () => {
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [limitInput, setLimitInput] = useState('2');
  const [limitedMode, setLimitedMode] = useState(true);
  const [extraInputs, setExtraInputs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getBillingOverview();
      setOverview(response);
      const policy = response?.system?.liveHoursPolicy;
      if (policy) {
        setLimitInput(String(policy.limitHours ?? 2));
        setLimitedMode(policy.mode === 'limited' || Boolean(policy.allocationOnlyEnabled));
      }
      const inputs: Record<string, string> = {};
      for (const entry of response?.system?.teachers || []) {
        inputs[String(entry.teacher.id)] = String(entry.liveHours?.allocationHours ?? 0);
      }
      setExtraInputs(inputs);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load live-class hours.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savePolicy = async () => {
    const hours = Number(limitInput);
    if (limitedMode && (!Number.isFinite(hours) || hours <= 0)) {
      setError('Monthly hours must be a positive number.');
      return;
    }
    setSaving('policy');
    setError('');
    setMessage('');
    try {
      await api.adminUpdateSetting('teacher_live_hours_default_mode', limitedMode ? 'limited' : 'open');
      await api.adminUpdateSetting('teacher_live_hours_allocation_only_enabled', limitedMode ? 'true' : 'false');
      if (limitedMode) {
        await api.adminUpdateSetting('teacher_live_hours_default_limit', String(Math.round(hours * 10) / 10));
      }
      setMessage(limitedMode ? `Each teacher now gets ${formatHours(hours)} of live classes a month.` : 'Live-class hours are now unlimited for every teacher.');
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
    } finally {
      setSaving(null);
    }
  };

  const saveExtra = async (teacherId: number) => {
    const hours = Number(extraInputs[String(teacherId)] ?? '0');
    if (!Number.isFinite(hours) || hours < 0) {
      setError('Extra hours must be zero or more.');
      return;
    }
    setSaving(`teacher-${teacherId}`);
    setError('');
    setMessage('');
    try {
      await api.adminUpdateSetting(`system_live_hours_allocation:${teacherId}`, String(Math.round(hours * 10) / 10));
      setMessage('Extra hours saved.');
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
    } finally {
      setSaving(null);
    }
  };

  const teachers: any[] = overview?.system?.teachers || [];

  return (
    <div className="space-y-8 p-6 lg:p-8">
      <section className="rounded-[32px] border border-white/10 bg-[linear-gradient(135deg,#111b2e,#0b1220_60%,#111827)] px-6 py-8 shadow-2xl shadow-black/30">
        <p className="text-xs font-semibold uppercase tracking-[0.32em] text-[#A9B4CC]">Live classes</p>
        <h1 className="mt-3 text-4xl font-bold text-[#EAF0FF]">Live-class hours</h1>
        <p className="mt-3 max-w-3xl text-sm leading-7 text-[#A9B4CC]">
          Live classes are included for every teacher. Set how many hours each teacher can teach live each month, or make it unlimited.
        </p>
      </section>

      {message && <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-100">{message}</div>}
      {error && <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-200">{error}</div>}

      {loading ? (
        <div className="rounded-[28px] border border-white/10 bg-[#111B2E] px-6 py-10 text-sm text-[#A9B4CC] shadow-lg">Loading…</div>
      ) : (
        <>
          <section className="rounded-[28px] border border-white/10 bg-[#111B2E] px-6 py-6 shadow-lg">
            <h2 className="text-xl font-bold text-[#EAF0FF]">Monthly limit for every teacher</h2>
            <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-[#EAF0FF]">
              <label className="flex items-center gap-2">
                <input type="radio" checked={limitedMode} onChange={() => setLimitedMode(true)} /> Limited
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={!limitedMode} onChange={() => setLimitedMode(false)} /> Unlimited
              </label>
              {limitedMode && (
                <label className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={limitInput}
                    onChange={(event) => setLimitInput(event.target.value)}
                    className="w-24 rounded-xl border border-white/15 bg-[#16233A] px-3 py-2 text-[#EAF0FF]"
                  />
                  hours a month
                </label>
              )}
              <button
                type="button"
                onClick={() => { void savePolicy(); }}
                disabled={saving === 'policy'}
                className="rounded-full bg-indigo-500 px-5 py-2 font-semibold text-white hover:bg-indigo-400 disabled:opacity-60"
              >
                {saving === 'policy' ? 'Saving…' : 'Save'}
              </button>
            </div>
          </section>

          <section className="rounded-[28px] border border-white/10 bg-[#111B2E] px-6 py-6 shadow-lg">
            <h2 className="text-xl font-bold text-[#EAF0FF]">Extra hours for a teacher</h2>
            {teachers.length === 0 ? (
              <p className="mt-3 text-sm text-[#A9B4CC]">No teachers yet.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {teachers.map((entry) => (
                  <div key={entry.teacher.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#16233A] px-4 py-3 text-sm">
                    <div>
                      <p className="font-semibold text-[#EAF0FF]">{entry.teacher.name}</p>
                      <p className="text-xs text-[#A9B4CC]">
                        Used {formatHours(entry.liveHours?.hoursUsedThisMonth)} this month
                        {entry.liveHours?.monthlyLimitHours != null ? ` of ${formatHours(entry.liveHours.monthlyLimitHours)}` : ' (no limit)'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={extraInputs[String(entry.teacher.id)] ?? '0'}
                        onChange={(event) => setExtraInputs((current) => ({ ...current, [String(entry.teacher.id)]: event.target.value }))}
                        className="w-20 rounded-xl border border-white/15 bg-[#111B2E] px-3 py-2 text-[#EAF0FF]"
                      />
                      <span className="text-xs text-[#A9B4CC]">extra hours</span>
                      <button
                        type="button"
                        onClick={() => { void saveExtra(entry.teacher.id); }}
                        disabled={saving === `teacher-${entry.teacher.id}`}
                        className="rounded-full border border-white/15 px-4 py-2 font-semibold text-[#EAF0FF] hover:bg-white/10 disabled:opacity-60"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

export default SuperAdminLiveHours;
