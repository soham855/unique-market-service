-- Cloudflare-backed OpenWA bridge state.
-- Existing production tables are preserved; this is safe to apply with IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS whatsapp_conversation_sessions (
  phone TEXT PRIMARY KEY NOT NULL,
  step TEXT NOT NULL,
  state TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS whatsapp_openwa_processed_events (
  idempotency_key TEXT PRIMARY KEY NOT NULL,
  message_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_openwa_processed_events_created_at
  ON whatsapp_openwa_processed_events(created_at);
