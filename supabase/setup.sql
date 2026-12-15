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

-- Who can read ads is set in section 3, after the ad limits.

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
-- 3. Ad limits and the Seller plan
--    A free account keeps up to 5 ads at once. The Seller plan (paid
--    monthly by Mobile Money, switched on by an admin in the website's
--    Admin panel) allows up to 30. Admins have no limit.
--    If a Seller plan ends while someone has more ads than 5, their 5
--    newest ads stay up and the rest are paused (hidden from buyers)
--    until they delete some or renew. Boosted and Featured ads are
--    never paused while their plan runs.
--    To change the numbers, edit ad_limit() and admin_seller_plan()
--    below, and freeAds / sellerAds / sellerDays in site/config.js.
-- ---------------------------------------------------------------------
create table if not exists public.seller_plans (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  ends_at      timestamptz,
  requested_at timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.seller_plans enable row level security;
revoke all on public.seller_plans from anon, authenticated;
-- No policies on purpose: the website reads and changes this table only
-- through the functions below.

create or replace function public.ad_limit(uid uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.admins d where d.user_id = uid) then 1000000
    when exists (select 1 from public.seller_plans s where s.user_id = uid and s.ends_at > now()) then 30
    else 5
  end;
$$;
revoke execute on function public.ad_limit(uuid) from public, anon, authenticated;

-- Is this ad shown to buyers? (Hidden ads are handled by the policy.)
create or replace function public.ad_is_live(uid uuid, made timestamptz, aid uuid, aplan text, auntil timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (aplan <> 'free' and (auntil is null or auntil > now()))
      or (select count(*) from public.ads b
            where b.user_id = uid and not b.hidden
              and (b.created_at > made or (b.created_at = made and b.id > aid))) < public.ad_limit(uid);
$$;
grant execute on function public.ad_is_live(uuid, timestamptz, uuid, text, timestamptz) to anon, authenticated;

drop policy if exists "Anyone can read visible ads" on public.ads;
create policy "Anyone can read visible ads" on public.ads
  for select using (
    (not hidden and public.ad_is_live(user_id, created_at, id, plan, plan_until))
    or user_id = auth.uid() or public.is_admin());

-- The signed-in seller's own plan: when it ends, whether they asked for
-- it, and how many ads they may keep.
create or replace function public.my_seller_plan()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'ends_at',   (select s.ends_at from public.seller_plans s where s.user_id = auth.uid()),
    'requested', coalesce((select s.requested_at is not null from public.seller_plans s where s.user_id = auth.uid()), false),
    'limit',     public.ad_limit(auth.uid()));
$$;
revoke execute on function public.my_seller_plan() from public, anon;
grant execute on function public.my_seller_plan() to authenticated;

-- A seller asks for the Seller plan (they then pay by Mobile Money).
create or replace function public.request_seller_plan()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in first.';
  end if;
  insert into public.seller_plans as s (user_id, requested_at)
  values (auth.uid(), now())
  on conflict (user_id) do update set requested_at = now(), updated_at = now();
end;
$$;
revoke execute on function public.request_seller_plan() from public, anon;
grant execute on function public.request_seller_plan() to authenticated;

-- Admin panel: every seller, with their plan, request and number of ads.
create or replace function public.admin_seller_plans()
returns table (user_id uuid, email text, seller_name text, phone text,
               ends_at timestamptz, requested_at timestamptz, ads bigint)
language sql
stable
security definer
set search_path = public
as $$
  select k.uid, u.email::text, last_ad.seller_name, last_ad.phone, s.ends_at, s.requested_at,
         (select count(*) from public.ads x where x.user_id = k.uid and not x.hidden)
  from (select p.user_id as uid from public.seller_plans p
        union
        select a.user_id from public.ads a) k
  join auth.users u on u.id = k.uid
  left join public.seller_plans s on s.user_id = k.uid
  left join lateral (select a.seller_name, a.phone from public.ads a
                     where a.user_id = k.uid order by a.created_at desc limit 1) last_ad on true
  where public.is_admin()
  order by (s.requested_at is not null) desc, s.requested_at desc nulls last, s.ends_at desc nulls last, 7 desc;
$$;
revoke execute on function public.admin_seller_plans() from public, anon;
grant execute on function public.admin_seller_plans() to authenticated;

-- Admin panel: add 30 days ('add'), end the plan ('end') or clear a
-- request without switching it on ('clear').
create or replace function public.admin_seller_plan(uid uuid, action text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  e timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Only admins can do this.';
  end if;
  if action = 'add' then
    insert into public.seller_plans as s (user_id, ends_at, requested_at)
    values (uid, now() + interval '30 days', null)
    on conflict (user_id) do update
      set ends_at = greatest(now(), coalesce(s.ends_at, now())) + interval '30 days',
          requested_at = null, updated_at = now()
    returning s.ends_at into e;
  elsif action = 'end' then
    update public.seller_plans set ends_at = null, updated_at = now() where seller_plans.user_id = uid;
  elsif action = 'clear' then
    update public.seller_plans set requested_at = null, updated_at = now() where seller_plans.user_id = uid;
  else
    raise exception 'Unknown action';
  end if;
  return e;
end;
$$;
revoke execute on function public.admin_seller_plan(uuid, text) from public, anon;
grant execute on function public.admin_seller_plan(uuid, text) to authenticated;


-- ---------------------------------------------------------------------
-- 4. Guard: sellers cannot give themselves a paid plan, un-hide an ad an
--    admin hid, keep more ads than their limit (section 3), or post more
--    than 10 ads a day (30 on the Seller plan). Admins can do anything.
-- ---------------------------------------------------------------------
create or replace function public.ads_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  lim int;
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
    lim := public.ad_limit(auth.uid());
    if (select count(*) from public.ads
          where user_id = auth.uid() and not hidden) >= lim then
      raise exception 'A83_LIMIT %', lim;
    end if;
    if (select count(*) from public.ads
          where user_id = auth.uid() and created_at > now() - interval '1 day') >= greatest(10, lim) then
      raise exception 'You can post up to % ads a day. Please try again tomorrow.', greatest(10, lim);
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
-- 5. Photo storage: a public bucket; each seller writes only to their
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
-- 6. Visitor counts: anonymous. No cookies, names, phone numbers or IP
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


-- ---------------------------------------------------------------------
-- 7. Reports: buyers flag an ad (scam, sold, wrong details, offensive).
--    Anonymous: no names, accounts or IP addresses are stored. Anyone
--    can send a report; only admins can read or clear them, in the
--    website's Admin panel (Reports). Reports never hide an ad by
--    themselves: an admin decides.
-- ---------------------------------------------------------------------
create table if not exists public.reports (
  id     uuid primary key default gen_random_uuid(),
  ad_id  uuid not null references public.ads (id) on delete cascade,
  reason text not null check (reason in ('scam','sold','wrong','offensive','other')),
  note   text not null default '' check (char_length(note) <= 300),
  at     timestamptz not null default now()
);
create index if not exists reports_ad_idx on public.reports (ad_id);
alter table public.reports enable row level security;

-- Visitors may only fill in the ad, the reason and a short note.
revoke all on public.reports from anon, authenticated;
grant insert (ad_id, reason, note) on public.reports to anon, authenticated;
grant select, delete on public.reports to authenticated;

drop policy if exists "Anyone can report an ad" on public.reports;
create policy "Anyone can report an ad" on public.reports
  for insert to anon, authenticated with check (true);

drop policy if exists "Admins read reports" on public.reports;
create policy "Admins read reports" on public.reports
  for select to authenticated using (public.is_admin());

drop policy if exists "Admins clear reports" on public.reports;
create policy "Admins clear reports" on public.reports
  for delete to authenticated using (public.is_admin());

-- Flood guard: at most 20 reports are kept per ad and 300 an hour in
-- total; extra ones are quietly dropped.
create or replace function public.reports_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.at := now();
  if (select count(*) from public.reports r where r.ad_id = new.ad_id) >= 20
     or (select count(*) from public.reports r where r.at > now() - interval '1 hour') >= 300 then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists reports_guard on public.reports;
create trigger reports_guard
  before insert on public.reports
  for each row execute function public.reports_guard();

-- =====================================================================
-- MAKE YOURSELF AN ADMIN
-- 1. Create your account on the website first (Sign in → Create account).
-- 2. Then run ONLY the line below in a new query, with your own email:
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'YOUR-EMAIL-HERE' on conflict do nothing;
-- =====================================================================
