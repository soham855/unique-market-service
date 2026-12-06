alter table public.service_feedback
  add column if not exists publish_to_website boolean not null default false;

create or replace function public.get_public_service_reviews()
returns table (
  customer_name text,
  rating smallint,
  feedback text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    nullif(btrim(c.name), '') as customer_name,
    sf.rating,
    left(btrim(sf.comment), 500) as feedback,
    sf.created_at
  from public.service_feedback sf
  join public.customers c on c.id = sf.customer_id
  where sf.rating >= 4
    and sf.publish_to_website = true
    and nullif(btrim(sf.comment), '') is not null
    and nullif(btrim(c.name), '') is not null
  order by sf.created_at desc
  limit 12;
$$;

revoke all on function public.get_public_service_reviews() from public;
grant execute on function public.get_public_service_reviews() to anon, authenticated;
