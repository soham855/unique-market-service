CREATE TABLE IF NOT EXISTS whatsapp_bot_leases (
  lease_name TEXT PRIMARY KEY,
  holder_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_bot_leases_expires_at
  ON whatsapp_bot_leases(expires_at);
