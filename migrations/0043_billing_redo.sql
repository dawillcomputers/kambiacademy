-- Migration: 0043_billing_redo
-- 1. Removes the hidden System Override (SOU) account and signs it out.
-- 2. Retires storage / live-class add-on subscriptions for everyone.
-- 3. Drops the old "accumulate mode" switch. The super admin hosting bill now
--    always grows from the last payment (see functions/_shared/systemBilling.ts).
-- 4. Cancels unpaid invoices raised by the removed account, so only invoices
--    the super admin starts themselves remain.

DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'SOU');
DELETE FROM users WHERE role = 'SOU';

UPDATE live_class_subscriptions
SET status = 'cancelled', autoRenew = 0, updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE status IN ('active', 'inactive', 'pending');

UPDATE subscriptions
SET status = 'cancelled', autoRenew = 0, updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE status IN ('active', 'inactive', 'pending')
  AND CAST(userId AS REAL) IN (SELECT CAST(id AS REAL) FROM users WHERE role <> 'super_admin');

DELETE FROM platform_settings WHERE key = 'system_billing_accumulate';

UPDATE system_billing_invoices
SET status = 'cancelled'
WHERE status = 'pending'
  AND CAST(created_by_user_id AS REAL) NOT IN (SELECT CAST(id AS REAL) FROM users WHERE role = 'super_admin');
