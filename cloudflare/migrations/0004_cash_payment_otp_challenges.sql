-- D1 migration: durable, amount-bound challenges for technician cash payments.
-- Keep the amount on the challenge so a later payment edit invalidates the issued OTP.
CREATE TABLE IF NOT EXISTS cash_payment_otp_challenges_v2 (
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
