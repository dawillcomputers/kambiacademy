import React, { useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import DashboardShell, { SidebarItem } from '../../../../components/layout/DashboardShell';
import { api } from '../../../../lib/api';
import SuperAdminDashboard from '../../../../components/SuperAdminDashboard';
import SuperAdminUsers from './users';
import SuperAdminCourses from './courses';
import SuperAdminBootcamps from './bootcamps';
import SuperAdminHomepage from './homepage';
import SuperAdminAnalytics from './analytics';
import SuperAdminFinance from './finance';
import SuperAdminSettings from './settings';
import SuperAdminAudit from './audit';
import SuperAdminBilling from './billing';
import { OverdueBillPopup, PaymentUnavailableNotice, formatCharge, formatLagosDate, overduePopupKey, usePayHosting } from './hostingBill';
import SuperAdminLiveHours from './live-hours';
import SuperAdminCampaigns from './campaigns';
import SuperAdminMessages from './messages';
import SuperAdminLibrary from './library';

// Shown on every super admin page while the hosting bill has a balance.
const HostingBillBanner: React.FC<{ billing: any }> = ({ billing }) => {
  const bill = billing?.bill;
  return (
    <section className="mx-6 mt-6 flex flex-col gap-4 rounded-[28px] border border-amber-400/20 bg-[linear-gradient(135deg,rgba(245,158,11,0.14),rgba(17,27,46,0.94))] px-6 py-5 shadow-xl shadow-black/20 lg:mx-8 md:flex-row md:items-center md:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#A9B4CC]">Academy subscription · paid to {bill?.payee || 'Ndovera Hosting'}</p>
        <p className="mt-2 text-sm leading-7 text-amber-100">{billing?.message}</p>
        <p className="text-xs text-[#A9B4CC]">Dashboard locks on {formatLagosDate(bill?.lockAt)} if unpaid.</p>
      </div>
      <Link
        to="/superadmin/billing"
        className="inline-flex shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 px-5 py-3 text-sm font-semibold text-[#EAF0FF] transition hover:bg-white/15"
      >
        Pay now
      </Link>
    </section>
  );
};

// The whole dashboard is replaced by this screen once it is locked.
const HostingLockScreen: React.FC<{ billing: any }> = ({ billing }) => {
  const { pay, paying, noticeOpen, closeNotice } = usePayHosting();
  const bill = billing?.bill;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B1220] px-6">
      <div className="w-full max-w-lg rounded-[32px] border border-rose-400/20 bg-[#111B2E] px-8 py-10 text-center shadow-2xl shadow-black/40">
        <div className="text-5xl">🔒</div>
        <h1 className="mt-4 text-2xl font-bold text-[#EAF0FF]">This dashboard is locked</h1>
        <p className="mt-4 text-sm leading-7 text-[#A9B4CC]">{billing?.message}</p>
        <button
          type="button"
          onClick={() => { void pay('balance'); }}
          disabled={Boolean(paying)}
          className="mt-8 w-full rounded-full bg-indigo-500 px-6 py-3.5 text-base font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {paying ? 'Opening payment…' : `Pay ${bill ? formatCharge(bill.amountOwedCharge, bill.chargeCurrency) : ''} now`}
        </button>
      </div>
      <PaymentUnavailableNotice open={noticeOpen} onClose={closeNotice} />
    </div>
  );
};

const fullSidebarItems: SidebarItem[] = [
  { name: 'Dashboard', icon: '📊', path: '/superadmin' },
  { name: 'Homepage', icon: '🎨', path: '/superadmin/homepage' },
  { name: 'Users', icon: '👥', path: '/superadmin/users' },
  { name: 'Courses', icon: '📚', path: '/superadmin/courses' },
  { name: 'Bootcamps', icon: '🚀', path: '/superadmin/bootcamps' },
  { name: 'Library', icon: '📚', path: '/superadmin/library' },
  { name: 'Campaigns', icon: '📢', path: '/superadmin/campaigns' },
  { name: 'Messages', icon: '✉️', path: '/superadmin/messages' },
  { name: 'Live hours', icon: '🎥', path: '/superadmin/live-hours' },
  { name: 'Billing', icon: '💳', path: '/superadmin/billing' },
  { name: 'Finance', icon: '💰', path: '/superadmin/finance' },
  { name: 'Analytics', icon: '📈', path: '/superadmin/analytics' },
  { name: 'Settings', icon: '⚙️', path: '/superadmin/settings' },
  { name: 'Audit Log', icon: '📋', path: '/superadmin/audit' },
];

const SuperAdminRoutes: React.FC = () => {
  const [subscriptionState, setSubscriptionState] = useState<any>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [subscriptionError, setSubscriptionError] = useState('');
  const [showOverduePopup, setShowOverduePopup] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadSubscriptionState = async () => {
      setSubscriptionLoading(true);
      setSubscriptionError('');
      try {
        const response = await api.get('/api/subscriptions?action=current');
        if (!cancelled) {
          setSubscriptionState(response);
          // Once per sign-in, a full-screen reminder while anything is owed.
          if (response?.superAdminBilling?.status === 'owing' && !localStorage.getItem(overduePopupKey())) {
            setShowOverduePopup(true);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setSubscriptionError(error instanceof Error ? error.message : 'Failed to check superadmin billing status.');
        }
      } finally {
        if (!cancelled) {
          setSubscriptionLoading(false);
        }
      }
    };

    void loadSubscriptionState();

    return () => {
      cancelled = true;
    };
  }, []);

  const superAdminBilling = subscriptionState?.superAdminBilling;

  if (superAdminBilling?.isLocked) {
    return <HostingLockScreen billing={superAdminBilling} />;
  }

  const shouldShowBanner = Boolean(superAdminBilling?.applies && superAdminBilling?.status === 'owing');

  return (
    <DashboardShell
      sidebarItems={fullSidebarItems}
      title="KAMBI"
      subtitle="Super Admin"
      variant="superadmin"
    >
      <div className="space-y-6 pb-6">
        {shouldShowBanner && <HostingBillBanner billing={superAdminBilling} />}
        {showOverduePopup && (
          <OverdueBillPopup
            billing={superAdminBilling}
            onClose={() => {
              localStorage.setItem(overduePopupKey(), '1');
              setShowOverduePopup(false);
            }}
          />
        )}

        {subscriptionError && (
          <div className="mx-6 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-200 lg:mx-8">
            {subscriptionError}
          </div>
        )}

        {subscriptionLoading ? (
          <div className="mx-6 rounded-[28px] border border-white/10 bg-[#111B2E] px-6 py-10 text-sm text-[#A9B4CC] shadow-lg lg:mx-8">
            Checking the academy subscription...
          </div>
        ) : (
          <Routes>
            <Route path="/" element={<SuperAdminDashboard />} />
            <Route path="/homepage" element={<SuperAdminHomepage />} />
            <Route path="/users" element={<SuperAdminUsers />} />
            <Route path="/courses" element={<SuperAdminCourses />} />
            <Route path="/bootcamps" element={<SuperAdminBootcamps />} />
            <Route path="/campaigns" element={<SuperAdminCampaigns />} />
            <Route path="/library" element={<SuperAdminLibrary />} />
            <Route path="/messages" element={<SuperAdminMessages />} />
            <Route path="/billing" element={<SuperAdminBilling />} />
            <Route path="/live-hours" element={<SuperAdminLiveHours />} />
            <Route path="/analytics" element={<SuperAdminAnalytics />} />
            <Route path="/finance" element={<SuperAdminFinance />} />
            <Route path="/settings" element={<SuperAdminSettings />} />
            <Route path="/audit" element={<SuperAdminAudit />} />
          </Routes>
        )}
      </div>
    </DashboardShell>
  );
};

export default SuperAdminRoutes;