import { getAuthUser, getSuperAdminBillingStatus } from './_shared/auth';
import { SYSTEM_BILLING_LOCK_AT } from './_shared/systemBilling';

const PRIMARY_SITE_ORIGIN = 'https://kambiacademy.com';

interface Env {
  DB: D1Database;
}

const shouldRedirectToPrimaryDomain = (hostname: string) => {
  const normalized = hostname.toLowerCase();
  return normalized === 'www.kambiacademy.com'
    || normalized === 'kambiacademy.pages.dev'
    || normalized.endsWith('.kambiacademy.pages.dev');
};

// While the super admin dashboard is locked for an unpaid hosting bill, a super
// admin can still sign in, read their profile and pay the bill. Everything else
// they call is refused.
const LOCK_ALLOWED_PREFIXES = [
  '/api/auth/',
  '/api/system-billing',
  '/api/subscriptions',
  '/api/site',
];

const isAllowedWhileLocked = (pathname: string) => LOCK_ALLOWED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));

export const onRequest: PagesFunction<Env> = async ({ request, next, env }) => {
  const url = new URL(request.url);

  if (shouldRedirectToPrimaryDomain(url.hostname)) {
    const redirectUrl = new URL(request.url);
    redirectUrl.protocol = 'https:';
    redirectUrl.hostname = 'kambiacademy.com';
    redirectUrl.port = '';
    return Response.redirect(redirectUrl.toString(), 308);
  }

  // The lock can only apply from the deadline on, so nothing extra runs before it.
  if (
    Date.now() >= new Date(SYSTEM_BILLING_LOCK_AT).getTime()
    && url.pathname.startsWith('/api/')
    && !isAllowedWhileLocked(url.pathname)
    && request.headers.get('Authorization')?.startsWith('Bearer ')
    && env.DB
  ) {
    const user = await getAuthUser(request, env.DB);
    if (user?.role === 'super_admin') {
      const billing = await getSuperAdminBillingStatus(user, env.DB);
      if (billing.isLocked) {
        return Response.json({
          error: 'Academy subscription unpaid',
          message: billing.message,
          superAdminBilling: billing,
        }, { status: 402 });
      }
    }
  }

  return next();
};
