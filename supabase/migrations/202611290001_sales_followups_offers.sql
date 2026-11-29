-- AI sales leads and owner-approved reminder/offer queues.
create table if not exists public.whatsapp_sales_leads (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  category text not null default 'cctv',
  first_message text not null,
  last_message text not null,
  last_reply text,
  message_count integer not null default 1 check (message_count > 0),
  status text not null default 'new' check (status in ('new','contacted','quoted','converted','closed')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists whatsapp_sales_leads_updated_idx on public.whatsapp_sales_leads (updated_at desc);
create index if not exists whatsapp_sales_leads_phone_idx on public.whatsapp_sales_leads (phone);
alter table public.whatsapp_sales_leads enable row level security;
drop policy if exists whatsapp_sales_leads_admin_all on public.whatsapp_sales_leads;
create policy whatsapp_sales_leads_admin_all on public.whatsapp_sales_leads
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.sales_followups (
  id uuid primary key default gen_random_uuid(),
  customer_name text,
  phone text not null,
  sales_lead_id uuid references public.whatsapp_sales_leads(id) on delete set null,
  followup_type text not null check (followup_type in ('quote','payment','installation','amc_renewal','manual')),
  scheduled_for date not null,
  message_class text not null default 'utility' check (message_class in ('utility','marketing')),
  message_draft text not null,
  consent_verified boolean not null default false,
  consent_source text,
  status text not null default 'pending_review' check (status in ('pending_review','approved','sent','cancelled','failed')),
  owner_approved boolean not null default false,
  sent_at timestamptz,
  error_message text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('approved','sent') or (owner_approved and consent_verified)),
  check (message_class <> 'marketing' or not owner_approved or nullif(trim(consent_source),'') is not null)
);
create index if not exists sales_followups_schedule_idx on public.sales_followups (scheduled_for, status);
alter table public.sales_followups enable row level security;
drop policy if exists sales_followups_admin_all on public.sales_followups;
create policy sales_followups_admin_all on public.sales_followups
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.sales_offers (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text,
  offer_details text not null,
  valid_from date not null,
  valid_until date not null,
  segment_tags text,
  requires_opt_in boolean not null default true,
  owner_approved boolean not null default false,
  status text not null default 'draft' check (status in ('draft','active','paused','expired')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_until >= valid_from),
  check (status <> 'active' or owner_approved)
);
create index if not exists sales_offers_status_dates_idx on public.sales_offers (status, valid_from, valid_until);
alter table public.sales_offers enable row level security;
drop policy if exists sales_offers_admin_all on public.sales_offers;
create policy sales_offers_admin_all on public.sales_offers
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.sales_offer_deliveries (
  offer_id uuid not null references public.sales_offers(id) on delete cascade,
  phone text not null,
  status text not null default 'sent' check (status in ('sent','failed')),
  sent_at timestamptz not null default now(),
  error_message text,
  primary key (offer_id, phone)
);
alter table public.sales_offer_deliveries enable row level security;
drop policy if exists sales_offer_deliveries_admin_all on public.sales_offer_deliveries;
create policy sales_offer_deliveries_admin_all on public.sales_offer_deliveries
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
