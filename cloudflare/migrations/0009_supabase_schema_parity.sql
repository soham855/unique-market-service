-- Additive schema parity for columns present in Supabase but missing from Cloudflare D1.
-- Existing rows are preserved; all new fields are nullable to match the legacy schema.
ALTER TABLE complaints ADD COLUMN updated_at TEXT;
ALTER TABLE complaints ADD COLUMN customer_name TEXT;
ALTER TABLE complaints ADD COLUMN customer_phone TEXT;
ALTER TABLE complaints ADD COLUMN company_name TEXT;
ALTER TABLE complaints ADD COLUMN complaint_no TEXT;
ALTER TABLE complaints ADD COLUMN gps_accuracy_m REAL;
ALTER TABLE complaints ADD COLUMN location_captured_at TEXT;
ALTER TABLE complaints ADD COLUMN scheduled_visit_date TEXT;
ALTER TABLE complaints ADD COLUMN scheduled_visit_at TEXT;
ALTER TABLE complaints ADD COLUMN whatsapp_visit_reminder_24h_sent_at TEXT;
ALTER TABLE complaints ADD COLUMN whatsapp_visit_reminder_1h_sent_at TEXT;

ALTER TABLE amc ADD COLUMN address TEXT;
ALTER TABLE amc ADD COLUMN pincode TEXT;

ALTER TABLE amc_contracts ADD COLUMN renewal_reminder_7d_sent_at TEXT;
ALTER TABLE amc_contracts ADD COLUMN billing_reminder_7d_sent_at TEXT;
ALTER TABLE amc_contracts ADD COLUMN source_amc_id TEXT;
ALTER TABLE amc_contracts ADD COLUMN state TEXT;
ALTER TABLE amc_contracts ADD COLUMN district TEXT;
ALTER TABLE amc_contracts ADD COLUMN address TEXT;
ALTER TABLE amc_contracts ADD COLUMN pincode TEXT;

ALTER TABLE service_reports ADD COLUMN updated_at TEXT;

ALTER TABLE whatsapp_quote_leads ADD COLUMN quoted_amount REAL;
ALTER TABLE whatsapp_quote_leads ADD COLUMN quotation_reference TEXT;
ALTER TABLE whatsapp_quote_leads ADD COLUMN reviewed_at TEXT;
ALTER TABLE whatsapp_quote_leads ADD COLUMN quoted_at TEXT;
ALTER TABLE whatsapp_quote_leads ADD COLUMN contacted_at TEXT;
ALTER TABLE whatsapp_quote_leads ADD COLUMN updated_at TEXT;

ALTER TABLE bank_amc_visits ADD COLUMN created_at TEXT;
ALTER TABLE bank_amc_visits ADD COLUMN updated_at TEXT;
