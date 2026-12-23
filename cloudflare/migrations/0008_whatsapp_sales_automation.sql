-- Cloudflare D1 parity for WhatsApp sales automation tables.
-- Schema-only migration: data copy is a separate, verified step.
CREATE TABLE IF NOT EXISTS whatsapp_sales_leads (
  id TEXT PRIMARY KEY NOT NULL,
  phone TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'cctv',
  first_message TEXT NOT NULL,
  last_message TEXT NOT NULL,
  last_reply TEXT,
  message_count INTEGER NOT NULL DEFAULT 1 CHECK (message_count > 0),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','quoted','converted','closed')),
  last_message_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS whatsapp_sales_leads_updated_idx ON whatsapp_sales_leads(updated_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_sales_leads_phone_idx ON whatsapp_sales_leads(phone);

CREATE TABLE IF NOT EXISTS sales_followups (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  customer_name TEXT,
  phone TEXT NOT NULL,
  sales_lead_id TEXT,
  followup_type TEXT NOT NULL CHECK (followup_type IN ('quote','payment','installation','amc_renewal','manual')),
  scheduled_for TEXT NOT NULL,
  message_class TEXT NOT NULL DEFAULT 'utility' CHECK (message_class IN ('utility','marketing')),
  message_draft TEXT NOT NULL,
  consent_verified INTEGER NOT NULL DEFAULT 0 CHECK (consent_verified IN (0,1)),
  consent_source TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','approved','sent','cancelled','failed')),
  owner_approved INTEGER NOT NULL DEFAULT 0 CHECK (owner_approved IN (0,1)),
  sent_at TEXT,
  error_message TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (status NOT IN ('approved','sent') OR (owner_approved=1 AND consent_verified=1)),
  CHECK (message_class <> 'marketing' OR owner_approved=0 OR (consent_source IS NOT NULL AND length(trim(consent_source))>0))
);
CREATE INDEX IF NOT EXISTS sales_followups_schedule_idx ON sales_followups(scheduled_for,status);

CREATE TABLE IF NOT EXISTS sales_offers (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  title TEXT NOT NULL,
  category TEXT,
  offer_details TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  segment_tags TEXT,
  requires_opt_in INTEGER NOT NULL DEFAULT 1 CHECK (requires_opt_in IN (0,1)),
  owner_approved INTEGER NOT NULL DEFAULT 0 CHECK (owner_approved IN (0,1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','expired')),
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (valid_until >= valid_from),
  CHECK (status <> 'active' OR owner_approved=1)
);
CREATE INDEX IF NOT EXISTS sales_offers_status_dates_idx ON sales_offers(status,valid_from,valid_until);

CREATE TABLE IF NOT EXISTS sales_offer_deliveries (
  offer_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','failed')),
  sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  error_message TEXT,
  PRIMARY KEY (offer_id,phone)
);
