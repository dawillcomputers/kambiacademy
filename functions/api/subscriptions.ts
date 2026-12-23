// Subscriptions were retired. Students, teachers and admins pay no subscription,
// and the storage and live-class add-ons are included for everyone. The only
// bill left is the super admin hosting bill, served by /api/system-billing.
//
// GET /api/subscriptions?action=current  -> nothing required + super admin bill status
// GET /api/subscriptions?action=history  -> past payments, kept for records
// GET /api/subscriptions?action=admin    -> past subscriptions, kept for records

import { getAuthUser, getSuperAdminBillingStatus, isFullAdmin } from '../_shared/auth';

interface Env {
  DB: D1Database;
}

const notRequired = () => ({ hasActiveSubscription: false, requiresSubscription: false, subscription: null });

const retired = () => Response.json({
  error: 'Subscriptions have been removed. Storage and live classes are included for everyone. The super admin hosting bill is on the super admin Billing page.',
}, { status: 410 });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'current';

  if (action === 'current') {
    return Response.json({
      platform: notRequired(),
      storage: notRequired(),
      liveClass: notRequired(),
      superAdminBilling: await getSuperAdminBillingStatus(user, env.DB),
    });
  }

  if (action === 'history') {
    try {
      const payments = await env.DB.prepare(
        `SELECT p.*, s.planType FROM subscription_payments p
         JOIN subscriptions s ON p.subscriptionId = s.id
         WHERE s.userId = ?
         ORDER BY p.createdAt DESC`,
      ).bind(user.id).all();
      return Response.json({ subscriptions: [], payments: payments.results || [] });
    } catch {
      return Response.json({ subscriptions: [], payments: [] });
    }
  }

  if (action === 'admin') {
    if (!isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });
    try {
      const rows = await env.DB.prepare(
        `SELECT s.*, 'platform' AS subscriptionType, u.name, u.email, u.role
         FROM subscriptions s JOIN users u ON CAST(s.userId AS TEXT) = CAST(u.id AS TEXT)
         ORDER BY s.createdAt DESC`,
      ).all();
      const results = rows.results || [];
      return Response.json({
        subscriptions: results,
        stats: {
          totalSubscriptions: results.length,
          activeSubscriptions: results.filter((row: any) => row.status === 'active').length,
          totalRevenue: 0,
        },
      });
    } catch {
      return Response.json({ subscriptions: [], stats: { totalSubscriptions: 0, activeSubscriptions: 0, totalRevenue: 0 } });
    }
  }

  return Response.json({ error: 'Unknown action' }, { status: 400 });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  return retired();
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  return retired();
};
