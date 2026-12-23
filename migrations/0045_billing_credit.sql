-- Migration: 0045_billing_credit
-- Part payments and receipts for the academy subscription (paid to Ndovera Hosting).
--   credit_used_usd     credit from earlier part payments that a full-balance checkout used
--   credit_added_usd    credit held right after this payment (money short of a whole month)
--   payment_method      e.g. Flutterwave, Bank transfer, Cash
--   payment_reference   bank or gateway reference
--   receipt_number      set when the payment is confirmed; a PDF receipt can then be downloaded
--   balance_after_usd   what was still owed right after this payment
--   paid_through_after  how far paid coverage ran right after this payment
ALTER TABLE system_billing_invoices ADD COLUMN credit_used_usd REAL NOT NULL DEFAULT 0;
ALTER TABLE system_billing_invoices ADD COLUMN credit_added_usd REAL NOT NULL DEFAULT 0;
ALTER TABLE system_billing_invoices ADD COLUMN payment_method TEXT;
ALTER TABLE system_billing_invoices ADD COLUMN payment_reference TEXT;
ALTER TABLE system_billing_invoices ADD COLUMN receipt_number TEXT;
ALTER TABLE system_billing_invoices ADD COLUMN balance_after_usd REAL;
ALTER TABLE system_billing_invoices ADD COLUMN paid_through_after TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_system_billing_invoices_receipt ON system_billing_invoices (receipt_number);
