-- Migration: 0042_system_billing_invoices
-- This table was created on the live database on 2026-11-05 by a deploy whose
-- source never reached GitHub. This file matches the live table so the repo and
-- the database agree. IF NOT EXISTS keeps it safe on the live database.
CREATE TABLE IF NOT EXISTS system_billing_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  billing_user_id INTEGER NOT NULL,
  created_by_user_id INTEGER NOT NULL,
  amount_usd REAL NOT NULL,
  months INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  charged_currency TEXT NOT NULL,
  charged_amount REAL NOT NULL,
  fx_rate REAL,
  status TEXT NOT NULL DEFAULT 'pending',
  transaction_ref TEXT NOT NULL UNIQUE,
  payment_url TEXT NOT NULL,
  gateway_transaction_id TEXT,
  email_sent_at TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_system_billing_invoices_user_status
  ON system_billing_invoices (billing_user_id, status, created_at DESC);
