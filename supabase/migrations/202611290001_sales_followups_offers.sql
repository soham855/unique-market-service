-- Draft queue for reviewed sales follow-ups and offers.
-- No message is sent by this migration; dispatch remains a later, explicitly approved step.
create table if not exists public.sales_followups (
  id uuid primary key default gen_random_uuid(),
  customer_name text,
  phone text not null,
  lead_id uuid references public.whatsapp_quote_leads(id) on delete set null,
  followup_type text not null check (followup_type in ('quote','payment','installation','amc_renewal','manual')),
  scheduled_for date not null,
  message_class text not null default 'utility' check (message_class in ('utility','marketing')),
  message_draft text not null,
  consent_verified boolean not null default false,
  consent_source text,
  template_name text,
  status text not null default 'pending_review' check (status in ('pending_review','approved','cancelled')),
  owner_approved boolean not null default false,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'approved' or owner_approved),
  check (not owner_approved or message_class <> 'marketing' or (consent_verified and nullif(trim(consent_source),'') is not null and nullif(trim(template_name),'') is not null))
);

create index if not exists sales_followups_schedule_idx
  on public.sales_followups (scheduled_for, status);

create table if not exists public.sales_offers (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text,
  offer_details text not null,
  valid_from date,
  valid_until date,
  segment_tags text,
  template_name text,
  requires_opt_in boolean not null default true,
  owner_approved boolean not null default false,
  status text not null default 'draft' check (status in ('draft','active','paused','expired')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_from is null or valid_until is null or valid_until >= valid_from),
  check (status <> 'active' or (owner_approved and valid_from is not null and valid_until is not null and nullif(trim(template_name),'') is not null))
);

create index if not exists sales_offers_status_dates_idx
  on public.sales_offers (status, valid_from, valid_until);

alter table public.sales_followups enable row level security;
alter table public.sales_offers enable row level security;

drop policy if exists sales_followups_admin_all on public.sales_followups;
create policy sales_followups_admin_all
  on public.sales_followups for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists sales_offers_admin_all on public.sales_offers;
create policy sales_offers_admin_all
  on public.sales_offers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
