-- D1 migration: ensure the canonical cash-payment OTP challenge table exists.
-- Production already has this table; do not create a parallel *_v2 table.
-- Existing deployments retain their rows. Fresh installs receive the full schema.
CREATE TABLE IF NOT EXISTS cash_payment_otp_challenges (
  payment_id TEXT PRIMARY KEY NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  used_at TEXT,
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  amount REAL NOT NULL CHECK (amount > 0),
  verified_by TEXT,
  verified_at TEXT,
  locked_at TEXT
);
