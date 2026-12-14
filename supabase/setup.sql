-- =====================================================================
-- A83 marketplace: database setup
-- Run this ONCE in your Supabase project:
--   Supabase dashboard → SQL Editor → New query → paste this whole file → Run
-- It is safe to run again later: it only adds what is missing.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Admins: people who can moderate ads and switch on paid plans
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;
-- No policies on purpose: nobody can read or change this table from the
-- website. You add admins from the SQL Editor (see the end of this file).

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
grant execute on function public.is_admin() to anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. Ads
-- ---------------------------------------------------------------------
create table if not exists public.ads (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title          text not null check (char_length(title) between 3 and 90),
  category       text not null check (category in
                   ('fashion','electronics','food','home','beauty','vehicles','property','services','other')),
  price          numeric(12,2) check (price is null or price >= 0),
  region         text not null check (region in
                   ('Ahafo','Ashanti','Bono','Bono East','Central','Eastern','Greater Accra','North East',
                    'Northern','Oti','Savannah','Upper East','Upper West','Volta','Western','Western North')),
  location       text not null default '' check (char_length(location) <= 60),
  description    text not null default '' check (char_length(description) <= 1500),
  seller_name    text not null check (char_length(seller_name) between 2 and 60),
  phone          text not null check (char_length(phone) between 7 and 20),
  email          text not null default '' check (char_length(email) <= 120),
  photo_path     text not null default '',
  plan           text not null default 'free' check (plan in ('free','boost','featured')),
  plan_until     timestamptz,
  requested_plan text check (requested_plan in ('boost','featured')),
  hidden         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists ads_created_idx on public.ads (created_at desc);
create index if not exists ads_user_idx    on public.ads (user_id);

alter table public.ads enable row level security;

grant select on public.ads to anon, authenticated;
grant insert, update, delete on public.ads to authenticated;

drop policy if exists "Anyone can read visible ads" on public.ads;
create policy "Anyone can read visible ads" on public.ads
  for select using (not hidden or user_id = auth.uid() or public.is_admin());

drop policy if exists "Signed-in users post their own ads" on public.ads;
create policy "Signed-in users post their own ads" on public.ads
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Owners and admins edit ads" on public.ads;
create policy "Owners and admins edit ads" on public.ads
  for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "Owners and admins delete ads" on public.ads;
create policy "Owners and admins delete ads" on public.ads
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());


-- ---------------------------------------------------------------------
-- 3. Guard: sellers cannot give themselves a paid plan, un-hide an ad an
--    admin hid, or post more than 10 ads a day. Admins can do anything.
-- ---------------------------------------------------------------------
create or replace function public.ads_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();

  -- SQL Editor and server-side jobs (no signed-in user) and admins pass.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.user_id    := auth.uid();
    new.plan       := 'free';
    new.plan_until := null;
    new.hidden     := false;
    new.created_at := now();
    if (select count(*) from public.ads
          where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
      raise exception 'You can post up to 10 ads a day. Please try again tomorrow.';
    end if;
  else
    new.user_id    := old.user_id;
    new.plan       := old.plan;
    new.plan_until := old.plan_until;
    new.hidden     := old.hidden;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists ads_guard on public.ads;
create trigger ads_guard
  before insert or update on public.ads
  for each row execute function public.ads_guard();


-- ---------------------------------------------------------------------
-- 4. Photo storage: a public bucket; each seller writes only to their
--    own folder (named after their user id). Max 2 MB per photo.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-photos', 'ad-photos', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "A83 photos are public" on storage.objects;
create policy "A83 photos are public" on storage.objects
  for select using (bucket_id = 'ad-photos');

drop policy if exists "A83 sellers upload own photos" on storage.objects;
create policy "A83 sellers upload own photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'ad-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "A83 sellers change own photos" on storage.objects;
create policy "A83 sellers change own photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'ad-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "A83 sellers delete own photos" on storage.objects;
create policy "A83 sellers delete own photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ad-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));


-- ---------------------------------------------------------------------
-- 5. Visitor counts: anonymous. No cookies, names, phone numbers or IP
--    addresses are stored, only what happened, to which ad, and when.
--    Visitors can add a count but never read one; admins see totals
--    in the website's Admin panel (Visitors).
-- ---------------------------------------------------------------------
create table if not exists public.events (
  id    uuid primary key default gen_random_uuid(),
  at    timestamptz not null default now(),
  kind  text not null check (kind in ('visit','view','contact')),
  ad_id uuid references public.ads (id) on delete set null
);
create index if not exists events_at_idx on public.events (at);
alter table public.events enable row level security;

-- Visitors may only fill in "kind" and "ad_id"; the time is always now.
revoke all on public.events from anon, authenticated;
grant insert (kind, ad_id) on public.events to anon, authenticated;

drop policy if exists "Anyone can add a visitor count" on public.events;
create policy "Anyone can add a visitor count" on public.events
  for insert to anon, authenticated with check (true);

create or replace function public.visit_stats(days int default 30)
returns table (day date, visits bigint, views bigint, contacts bigint)
language sql
stable
security definer
set search_path = public
as $$
  select (e.at at time zone 'Africa/Accra')::date,
         count(*) filter (where e.kind = 'visit'),
         count(*) filter (where e.kind = 'view'),
         count(*) filter (where e.kind = 'contact')
  from public.events e
  where public.is_admin()
    and e.at > now() - make_interval(days => least(greatest(days, 1), 366))
  group by 1
  order by 1 desc;
$$;
revoke execute on function public.visit_stats(int) from public, anon;
grant execute on function public.visit_stats(int) to authenticated;


-- =====================================================================
-- MAKE YOURSELF AN ADMIN
-- 1. Create your account on the website first (Sign in → Create account).
-- 2. Then run ONLY the line below in a new query, with your own email:
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'YOUR-EMAIL-HERE' on conflict do nothing;
-- =====================================================================
