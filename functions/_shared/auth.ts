export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  );
  const saltHex = [...salt].map((b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${saltHex}:${hashHex}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored || typeof stored !== 'string') {
    return false;
  }

  const parts = stored.split(':');
  if (parts.length !== 2) {
    console.warn('verifyPassword: stored hash has invalid format', stored);
    return false;
  }

  const [saltHex, storedHash] = parts;
  const saltMatch = saltHex.match(/.{2}/g);
  if (!saltMatch) {
    console.warn('verifyPassword: invalid salt format', saltHex);
    return false;
  }

  const salt = new Uint8Array(saltMatch.map((b) => parseInt(b, 16)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  );
  const hashHex = [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hashHex === storedHash;
}

export function generateToken(): string {
  return crypto.randomUUID();
}

// Readable per-user temporary password, e.g. "Kambi-7f3k9q". Meets the login
// path (any string works) and is easy to relay; users must change it on first
// login. Avoids ambiguous characters.
export function generateTempPassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const suffix = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `Kambi-${suffix}`;
}

import { getSystemBillState, type SystemBillState } from './systemBilling';

// "platform" covers the super admin hosting bill. Storage and live-class
// add-ons were removed; the old names are still accepted so callers don't break.
type SubscriptionGateType = 'platform' | 'storage' | 'live_class';

export interface SuperAdminBillingStatus {
  applies: boolean;
  status: 'current' | 'owing' | 'locked';
  label: string;
  message: string;
  isLocked: boolean;
  bill: SystemBillState | null;
}

const formatLagosDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Africa/Lagos',
});

export async function getSuperAdminBillingStatus(user: any, db: D1Database): Promise<SuperAdminBillingStatus> {
  if (user?.role !== 'super_admin') {
    return {
      applies: false,
      status: 'current',
      label: 'Not applicable',
      message: 'The hosting bill applies to super admin accounts only.',
      isLocked: false,
      bill: null,
    };
  }

  const bill = await getSystemBillState(db);
  const deadline = formatLagosDate(bill.lockAt);

  if (bill.isLocked) {
    return {
      applies: true,
      status: 'locked',
      label: 'Dashboard locked',
      message: `The academy subscription balance of $${bill.amountOwedUsd.toFixed(2)} (${bill.owedMonths} month${bill.owedMonths === 1 ? '' : 's'}) was not paid by ${deadline}. Pay it to unlock the dashboard.`,
      isLocked: true,
      bill,
    };
  }

  if (bill.amountOwedUsd > 0) {
    return {
      applies: true,
      status: 'owing',
      label: 'Academy subscription overdue',
      message: `$${bill.amountOwedUsd.toFixed(2)} has built up since ${formatLagosDate(bill.paidThrough)} (${bill.owedMonths} month${bill.owedMonths === 1 ? '' : 's'}). It grows by $${bill.monthlyRateUsd.toFixed(2)} each month. Pay by ${deadline} to keep the dashboard open.`,
      isLocked: false,
      bill,
    };
  }

  return {
    applies: true,
    status: 'current',
    label: 'Paid up',
    message: `Hosting is paid through ${formatLagosDate(bill.paidThrough)}.`,
    isLocked: false,
    bill,
  };
}

export async function getAuthUser(request: Request, db: D1Database) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return null;
    }
    const token = authHeader.slice(7);
    if (!token) return null;
    const row = await db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.status, u.must_change_password, u.created_at FROM users u
         JOIN user_sessions s ON u.id = s.user_id
         WHERE s.token = ? AND s.expires_at > datetime('now')`,
      )
      .bind(token)
      .first<{ id: number; name: string; email: string; role: string; status: string; must_change_password: number; created_at: string }>();
    return row || null;
  } catch (err) {
    console.error('getAuthUser ERROR:', err);
    return null;
  }
}

export async function getPrimarySuperAdminUser(db: D1Database) {
  return db
    .prepare(
      `SELECT id, name, email, role, status, must_change_password, created_at
       FROM users
       WHERE role = 'super_admin'
         AND status = 'active'
       ORDER BY created_at ASC, id ASC
       LIMIT 1`,
    )
    .first<{ id: number; name: string; email: string; role: string; status: string; must_change_password: number; created_at: string }>();
}

// Only the super admin hosting bill can block access now. Students, teachers
// and admins have no subscriptions, and storage / live classes are included.
export async function checkSubscription(user: any, db: D1Database, type: SubscriptionGateType = 'platform'): Promise<boolean> {
  if (type === 'platform' && user?.role === 'super_admin') {
    const billingStatus = await getSuperAdminBillingStatus(user, db);
    return !billingStatus.isLocked;
  }
  return true;
}

export async function checkStorageSubscription(_user: any, _db: D1Database): Promise<boolean> {
  return true;
}

export async function checkLiveClassSubscription(_user: any, _db: D1Database): Promise<boolean> {
  return true;
}

// Returns a 402 response only when the super admin dashboard is locked.
export async function requireSubscription(request: Request, db: D1Database, type: SubscriptionGateType = 'platform') {
  const user = await getAuthUser(request, db);
  if (!user) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  if (type !== 'platform' || user.role !== 'super_admin') {
    return null;
  }

  const billingStatus = await getSuperAdminBillingStatus(user, db);
  if (!billingStatus.isLocked) {
    return null;
  }

  return new Response(JSON.stringify({
    error: 'Academy subscription unpaid',
    message: billingStatus.message,
    superAdminBilling: billingStatus,
  }), {
    status: 402,
    headers: { 'Content-Type': 'application/json' }
  });
}

export const auth = async (c: any, next: any) => {
  const user = await getAuthUser(c.req, c.env.DB);
  if (!user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  c.set('user', user);
  return next();
};

// Super admin or admin (full admin privileges).
export function isFullAdmin(user: any): boolean {
  return user?.role === 'super_admin' || user?.role === 'admin';
}
